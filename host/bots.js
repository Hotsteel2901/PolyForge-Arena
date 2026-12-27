// Bot：A* 导航寻路 + 索敌交火 + 目标行为（安放/拆除/拾取/追逃/回血）。

import { canUseHealthBox } from './player.js';
import { TEAM } from '../shared/constants.js';
import { distance, angLerp } from '../shared/math.js';
import { traceWorld } from './hitscan.js';

// 难度标定：0=休闲 1=普通 2=高手
// Times in seconds. Cadence includes a recovery window between automatic bursts.
const SKILL = [
  { err: 1.65, converge: .58, cadence: 1.55, reaction: .5, burst: 3, recovery: .57 },
  { err: 1.19, converge: .82, cadence: 1.22, reaction: .34, burst: 5, recovery: .36 },
  { err: .81, converge: 1.04, cadence: 1.04, reaction: .21, burst: 7, recovery: .22 },
];

// Reserve short firing windows per zombie. Other defenders can still reposition,
// and nobody has to ignore the last visible enemy for the entire encounter.
function reserveBurst(room, target, range) {
  const slots = target.defenderSlots ??= [];
  // One firing lane against a player on normal, two on expert. A burst
  // cannot outlive its reservation even when the shooter changes weapons.
  const limit = target.isBot ? (range < 9 || room.finaleActive ? 2 : 1) : [1, 1, 2][room.botSkill];
  let active = 0;
  for (const until of slots) if (until > room.time) active++;
  if (active >= limit) return false;
  const free = slots.findIndex(until => until <= room.time);
  slots[free < 0 ? slots.length : free] = room.time + (target.isBot ? .65 : [.95, .82, .7][room.botSkill]);
  return true;
}

function skillOf(room) {
  return SKILL[room.botSkill ?? 1] || SKILL[1];
}

// 二叉堆：导航图自动生成后有 800~1500 个节点，
// 旧的"线性扫最小值"Dijkstra 是 O(n²)，8 个 Bot 每 1.2s 各跑一次会明显吃 CPU。
class MinHeap {
  constructor() {
    this.a = [];
  }

  push(node, d) {
    this.a.push([d, node]);
    let i = this.a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.a[p][0] <= this.a[i][0]) break;
      [this.a[p], this.a[i]] = [this.a[i], this.a[p]];
      i = p;
    }
  }

  pop() {
    const top = this.a[0];
    const last = this.a.pop();
    if (!this.a.length) return top;
    this.a[0] = last;
    let i = 0;
    for (;;) {
      const l = i * 2 + 1;
      const r = l + 1;
      let m = i;
      if (l < this.a.length && this.a[l][0] < this.a[m][0]) m = l;
      if (r < this.a.length && this.a[r][0] < this.a[m][0]) m = r;
      if (m === i) break;
      [this.a[m], this.a[i]] = [this.a[i], this.a[m]];
      i = m;
    }
    return top;
  }

  get size() {
    return this.a.length;
  }
}

export function createBotBrain() {
  return {
    goal: null,
    patrol: null,
    patrolUntil: 0,
    postCenter: null,
    supply: null,
    supplyUntil: 0,
    supplyRetry: 0,
    bombGoal: false,
    path: [],
    nextNode: null,
    decideAt: 0,
    strafeDir: 1,
    strafeAt: 0,
    attackAt: 0,
    roundsLeft: 0,
    burstUntil: 0,
    lastNodes: [],
    target: null,
    aimErrX: 0,       // 瞄准误差（持续小漂移，避免“锁头”死锁）
    aimErrY: 0,
    aimRefreshAt: 0,
  };
}

export function tickBot(room, bot) {
  const b = bot.botBrain;
  const input = bot.input;
  // 卡住检测：先记录上一帧的移动意图（随后输入会被重置）
  const wantsMove = bot.input.mv[0] || bot.input.mv[1] || bot.input.mv[2] || bot.input.mv[3];
  const moved = b.lastPos ? distance(bot.pos, b.lastPos) : 0;
  b.lastPos = { x: bot.pos.x, y: bot.pos.y, z: bot.pos.z };

  input.mv = [0, 0, 0, 0];
  input.j = 0;
  input.fire = 0;
  input.r = 0;
  input.u = 0;
  input.s = 0;
  input.c = 0;
  input.ads = 0;
  input.sw = -1;
  input.swd = 0;
  bot.edge.sw = -1;
  bot.edge.swd = 0;

  if (!bot.alive) return;

  // 新回合：清掉上一回合的点位粘滞与路径，否则携带者会沿用旧点位继续原地打转
  if (b.roundSeen !== room.roundNum) {
    Object.assign(b,createBotBrain(),{memory:null,scanAt:0,attackAt:0,coverUntil:0});
    b.roundSeen = room.roundNum;
    b.siteChoice = null;
    b.path = [];
    b.goal = null;
    b.nextNode = null;
    b.decideAt = 0;
    b.stuckFor = 0;
  }

  if (wantsMove && moved < 0.035) {
    b.stuckFor = (b.stuckFor || 0) + 1 / 30;
    const now2 = room.time;
    if (b.stuckFor > 0.8) {
      // 贴墙滑动：左右横移交替；长时间无进展才跳+转向+重新寻路
      if (!b.slideUntil || now2 >= b.slideUntil) {
        b.slideDir = b.slideDir === 1 ? -1 : 1;
        b.slideUntil = now2 + 0.55;
      }
      if (b.slideDir === 1) input.mv[3] = 1;
      else input.mv[2] = 1;
      if (b.stuckFor > 2.6) {
        b.stuckFor = 0;
        input.j = 1;
        // 解锁：朝向目标方向（而非随机转向），减少贴墙空转
        const way = b.nextNode || b.goal;
        if (way) bot.yaw = Math.atan2(-(way.x - bot.pos.x), -(way.z - bot.pos.z));
        else bot.yaw += (Math.random() - 0.5) * 1.2;
        b.path = [];
        b.nextNode = null;
        b.decideAt = 0;
        b.slideUntil = now2 + 1.2;
      }
    }
  } else {
    // 缓慢衰减而非清零：抖动/跳动的小位移不会反复重置卡住计数
    b.stuckFor = Math.max(0, (b.stuckFor || 0) - 0.05);
  }

  const now = room.time;
  if(now>=b.scanAt){
    b.scanAt = now + [.24,.16,.10][room.botSkill] + Math.random()*.035;
    const contact = findEnemy(room,bot);
    if (contact && contact !== b.target) {
      b.reactAt = now + skillOf(room).reaction + Math.random() * .14;
      if (contact.isZombie && !contact.isBot) b.reactAt += .18 + Math.random() * .24;
      b.roundsLeft = 0;
      b.aimRefreshAt = 0;
    }
    b.target=contact;
    if(contact) b.memory={...contact.pos,until:now+2.8};
  }
  const enemy = b.target?.alive && (!room.modeCfg.teamBased || b.target.team!==bot.team)
    && now>=b.target.spawnProtectUntil ? b.target : null;

  // 决策刷新：路径走完或目标改变时才重新规划（间隔 1.2~2.4s）
  if (b.supply && (!b.supply.available || !canUseHealthBox(room, bot) || now >= b.supplyUntil)) {
    b.supply = null;
    b.supplyRetry = now + 6;
    b.decideAt = 0;
  }
  if (now >= b.decideAt) {
    b.decideAt = now + 1.2 + Math.random() * 1.2;
    const prevGoal = b.goal;
    // 目标粘滞：拆弹模式选定点位后一路走到；CT 在炸弹安放后改去拆弹；T 有实体炸弹时优先去拾取
    if (room.mode === 'defusal') {
      const bombPlanted = room.core?.bombPlanted && room.bomb?.pos;
      const needPickup = bot.team === TEAM.T && !bot.bombCarrier && room.bomb && !room.bomb.planted && room.bomb.pos;
      if ((bot.team === TEAM.CT && bombPlanted) || needPickup) {
        // One runner handles the device. Nearby teammates secure different angles.
        const pos = room.bomb.pos;
        const runner = bombRunner(room, bot);
        b.goal = runner === bot ? pos : patrolGoal(room, bot, pos, 5);
        b.bombGoal = true;
      } else if (!b.goal || b.bombGoal) {
        // 点位目标永久粘滞：到位后驻守，不重新随机换点
        b.bombGoal = false;
        b.goal = chooseGoal(room, bot);
      }
    } else {
      b.goal = chooseGoal(room, bot);
    }
    const goalChanged = !prevGoal || prevGoal.x !== b.goal.x || prevGoal.z !== b.goal.z || prevGoal.y !== b.goal.y;
    if (goalChanged || b.path.length === 0) {
      b.path = planPath(room.map, bot, b.goal);
      if (b.path.length === 0 && b.goal) {
        // 寻路失败：先跳到一个中间导航点再走
        const nav = room.map.nav;
        if (nav.length) {
          const mid = nav[Math.floor(Math.random() * nav.length)];
          b.goal = { x: mid.x, z: mid.z, y: mid.y ?? 0 };
          b.path = planPath(room.map, bot, b.goal);
        }
      }
      b.nextNode = null;
    }
    b.lastNodes = [];
  }

  const distEnemy = enemy ? distance(bot.pos, enemy.pos) : Infinity;
  const visible = enemy ? hasLOS(room, bot, enemy) : false;

  const gun=bot.weapons.get(bot.activeSlot);
  if (visible && !bot.isZombie && !gun?.def.melee && room.botSkill && !bot.bombCarrier
      && (bot.hp<35 || gun?.state==='reloading') && now>=(b.coverAt||0)) {
    b.coverAt=now+4;
    const cover=room.map.nav.filter(n=>navDist(n,bot.pos)<7 && !hasLOS(room,enemy,{pos:n}));
    if(cover.length){
      cover.sort((a,c)=>navDist(a,bot.pos)-navDist(c,bot.pos));
      b.path=planPath(room.map,bot,cover[0]);
      b.nextNode=null;
      b.coverUntil=now+1.1;
      b.decideAt=b.coverUntil;
    }
  }
  if (enemy && visible && now>=b.reactAt && now>=b.coverUntil && distEnemy < 45) {
    engage(room, bot, enemy, distEnemy);
  } else {
    if(gun && gun.ammo<gun.def.magSize*.45) input.r=1;
    moveAlongPath(room, bot, b);
  }

  // 行为动作：安放/拆除/弹药箱
  handleObjective(room, bot);
}

// 索敌：优先最近的敌对目标，但限制「同一实体最多同时被 3 个 bot 瞄准」，
// 避免多个 bot 集火同一个目标把玩家瞬间打蒸发。
function findEnemy(room, bot) {
  const targetCount = new Map();
  for (const p of room.players.values()) {
    if (p === bot || !p.isBot || !p.alive) continue;
    const t = p.botBrain && p.botBrain.target;
    if (t && t.id) targetCount.set(t.id, (targetCount.get(t.id) || 0) + 1);
  }
  let best = null;
  let bestD = Infinity;
  let bestOver = null;
  let bestOverD = Infinity;
  for (const p of room.players.values()) {
    if (p === bot || !p.alive) continue;
    if (p.spawnProtectUntil && room.time < p.spawnProtectUntil) continue; // 无敌期不打
    const hostile = room.mode === 'zombie'
      ? p.isZombie !== bot.isZombie
      : !room.modeCfg.teamBased
        ? true // 自由混战：除自己外全员敌对
        : p.team !== bot.team;
    if (!hostile) continue;
    const d = distance(bot.pos, p.pos);
    const brain=bot.botBrain;
    const sound=p.shotSound;
    if(sound && room.time-sound.at<.55 && sound.at>(brain.heardAt??-1) && distance(bot.pos,sound)<31){
      brain.heardAt=sound.at;
      const err=5-room.botSkill;
      brain.memory={x:sound.x+(Math.random()-.5)*err,y:sound.y,z:sound.z+(Math.random()-.5)*err,until:room.time+2};
      if(!brain.target) brain.decideAt=0;
    }
    const dot=-(p.pos.x-bot.pos.x)*Math.sin(bot.yaw)-(p.pos.z-bot.pos.z)*Math.cos(bot.yaw);
    if(d>45 || (d>3 && dot<d*(bot.isZombie?-.2:.24)) || !hasLOS(room,bot,p)) continue;
    const count = targetCount.get(p.id) || 0;
    if (count >= (p.isZombie || bot.isZombie ? 2 : 3) && d > 3) {
      // 已被 3 个 bot 瞄准的目标：仅作为兜底（没有空闲目标时才选它）
      if (d < bestOverD) {
        bestOverD = d;
        bestOver = p;
      }
    } else if (d < bestD) {
      bestD = d;
      best = p;
    }
  }
  return best || bestOver;
}

function hasLOS(room, from, to) {
  // 直接朝敌人方向做视线检测（不依赖当前朝向），避免 Bot 明明看得到却不开火
  const origin = { x: from.pos.x, y: from.pos.y + 1.55, z: from.pos.z };
  const dx = to.pos.x - origin.x;
  const dy = to.pos.y + 1.3 - origin.y;
  const dz = to.pos.z - origin.z;
  const len = Math.hypot(dx, dy, dz) || 1;
  const dir = { x: dx / len, y: dy / len, z: dz / len };
  const max = distance(from.pos, to.pos);
  const t = traceWorld(room.map, origin, dir, max);
  return t >= max - 0.3;
}

function chooseGoal(room, bot) {
  const brain=bot.botBrain;
  if (room.mode === 'koth') {
    const hill = room.map.hill;
    // Spread defenders around the capture zone, keeping every post in scoring range.
    return patrolGoal(room, bot, hill.pos, Math.max(4.5, hill.radius || 6) - .6);
  }
  if (room.mode === 'defusal') {
    if (bot.team === TEAM.T) {
      if (bot.bombCarrier) {
        // 携带者选定点位后必须粘滞：旧实现每 1.2s 重随机一次 A/B，
        // 目标一变就重排路径，Bot 会在两个点之间来回横跳，永远走不到点里安放。
        const b = bot.botBrain;
        if (!b.siteChoice) b.siteChoice = room.map.sites[Math.floor(Math.random() * room.map.sites.length)];
        const site = b.siteChoice;
        return { x: site.pos.x, z: site.pos.z, y: site.pos.y ?? 0, site };
      }
      const carrier=room.players.get(room.bomb?.carrierId);
      if (carrier?.botBrain?.siteChoice && room.botSkill) {
        return patrolGoal(room, bot, carrier.botBrain.siteChoice.pos, 5);
      }
      const site = room.map.sites[Math.random() < 0.5 ? 0 : 1];
      return { x: site.pos.x, z: site.pos.z, y: site.pos.y ?? 0, site };
    }
    if (room.core?.bombPlanted && room.bomb?.pos) {
      return { x: room.bomb.pos.x, z: room.bomb.pos.z, y: room.bomb.pos.y ?? 0 };
    }
    const site = room.map.sites[Math.random() < 0.5 ? 0 : 1];
    return { x: site.pos.x, z: site.pos.z, y: site.pos.y ?? 0, site };
  }
  if (brain.supply) return brain.supply.pos;
  if (canUseHealthBox(room, bot) && room.time >= brain.supplyRetry) {
    let best = 24;
    for (const box of room.healthBoxes) {
      const d = navDist(bot.pos, box.pos);
      if (!box.available || d >= best) continue;
      // Never queue at a station or race a nearby player for the pickup.
      if ([...room.players.values()].some(p => p !== bot && p.alive &&
          (navDist(p.pos, box.pos) < 3 || p.botBrain?.supply === box))) continue;
      brain.supply = box;
      best = d;
    }
    if (brain.supply) {
      brain.supplyUntil = room.time + 8;
      return brain.supply.pos;
    }
  }
  if (brain.memory?.until > room.time) return brain.memory;
  return patrolGoal(room, bot);
}

// Keep a destination long enough to complete the route. Score a bounded sample
// of the nav graph, using only friendly positions and intentions.
function patrolGoal(room, bot, center, radius) {
  const b = bot.botBrain;
  if (b.patrol && b.postCenter === center && b.patrolUntil > room.time && (center || navDist(bot.pos, b.patrol) > 1.5)) {
    return b.patrol;
  }
  const nav = room.map.nav;
  const friends = room.modeCfg.teamBased ? [...room.players.values()].filter(p =>
    p !== bot && p.alive && p.team === bot.team) : [];
  // Survivors can support a moving partner without all following the same leader.
  const escort = room.mode === 'zombie' && !bot.isZombie && !center;
  let best = -Infinity;
  let goal = center || bot.pos;
  const start = Math.floor(Math.random() * nav.length);
  for (let i = 0; i < (center ? nav.length : 12); i++) {
    const n = nav[center ? (start + i) % nav.length : Math.floor(Math.random() * nav.length)];
    if (!n?.links.length) continue;
    if (center && room.mode === 'defusal' && navDist(n, center) < 2.5) continue;
    if (center && (Math.abs(n.y - center.y) >= .8 || navDist(n, center) > radius)) continue;
    const d = navDist(n, bot.pos);
    let score = center ? 0 : -Math.abs(d - 14) * .25;
    for (const box of room.healthBoxes) if (navDist(n, box.pos) < 5) score -= 9;
    let closest = Infinity;
    for (const p of friends) {
      const gap = navDist(n, p.botBrain?.goal || p.pos);
      closest = Math.min(closest, gap);
      score -= Math.max(0, (center ? 3 : 6) - gap);
    }
    if (escort && closest < Infinity) score -= Math.abs(closest - 6) * .65;
    if (score > best) {
      best = score;
      goal = n;
      if (center && score === 0) break;
    }
  }
  b.postCenter = center;
  b.patrol = goal;
  b.patrolUntil = room.time + 6 + Math.random() * 3;
  return goal;
}

function navDist(a, b) {
  return Math.hypot(a.x - b.x, a.z - b.z) + Math.abs((a.y ?? 0) - (b.y ?? 0)) * 2;
}

function nearestNav(nav, pos) {
  let best = 0;
  let bestD = Infinity;
  for (let i = 0; i < nav.length; i++) {
    const d = navDist(nav[i], { x: pos.x, y: pos.y ?? 0, z: pos.z });
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return best;
}

// 最短路径（A* + 二叉堆）。导航图很小但节点较多，堆比线性扫描快一个数量级。
// 沿走廊走，不再贪心斜穿墙体。
function planPath(map, bot, goal) {
  if (!goal) return [];
  const nav = map.nav;
  if (!nav.length) return [];
  const start = nearestNav(nav, bot.pos);
  const goalIdx = nearestNav(nav, goal);
  if (start === goalIdx) return [nav[start]];
  const dist = new Array(nav.length).fill(Infinity);
  const prev = new Array(nav.length).fill(-1);
  const done = new Array(nav.length).fill(false);
  dist[start] = 0;
  const heap = new MinHeap();
  heap.push(start, 0);
  while (heap.size) {
    const [, u] = heap.pop();
    const d = dist[u];
    if (done[u]) continue;
    done[u] = true;
    if (u === goalIdx) break;
    for (const li of nav[u].links || []) {
      if (done[li]) continue;
      const nd = d + navDist(nav[u], nav[li]);
      if (nd < dist[li]) {
        dist[li] = nd;
        prev[li] = u;
        heap.push(li, nd + navDist(nav[li],nav[goalIdx]));
      }
    }
  }
  if (dist[goalIdx] === Infinity) return [];
  const path = [];
  let cur = goalIdx;
  let guard = 0;
  while (cur !== start && cur !== -1 && guard++ < nav.length * 2) {
    path.unshift(nav[cur]);
    cur = prev[cur];
  }
  path.unshift(nav[start]);
  return path;
}

function moveAlongPath(room, bot, b) {
  const nav = room.map.nav;
  if (!nav.length) return;
  let waypoint = b.nextNode;
  if (!waypoint || distance(bot.pos, waypoint) < .74) {
    if (b.path.length) {
      waypoint = b.path.shift();
      b.nextNode = waypoint;
    } else {
      waypoint = b.goal || nav[0];
    }
  }
  if (!waypoint) return;
  const dx = waypoint.x - bot.pos.x;
  const dz = waypoint.z - bot.pos.z;
  const dy = (waypoint.y ?? 0) - bot.pos.y;
  const hDist = Math.hypot(dx, dz);
  // 明显更高的平台（如箱子顶部）且靠近时才跳跃；台阶交给自动上台阶系统，不再随机乱跳
  if (dy > 0.5 && hDist < 2.4 && dy < 2.2) bot.input.j = 1;
  if(hDist<.45) {
    bot.yaw+=.032;
    return;
  }
  bot.yaw = Math.atan2(-dx, -dz);
  bot.input.mv[0]=1;
  for(const other of room.players.values()){
    if(other===bot || !other.alive || distance(other.pos,bot.pos)>1.05) continue;
    if((other.pos.x-bot.pos.x)*dx+(other.pos.z-bot.pos.z)*dz>0){
      bot.input.mv[bot.id<other.id?2:3]=1;
      break;
    }
  }
}

function engage(room, bot, enemy, distEnemy) {
  const b = bot.botBrain;
  const now = room.time;
  const skill = skillOf(room);

  if (bot.isZombie) {
    // 丧尸 Bot 追击时使用 F 加速技能（20s 冷却，4~18m 拉近距离用，随机错峰触发）
    if (distEnemy > 7 && distEnemy < 18 && room.time >= (bot.skillReadyAt || 0) && Math.random() < [.004,.009,.018][room.botSkill]) {
      bot.edge.skill = 1;
    }
    // 面向敌人追击，但带与人类 Bot 一致的瞄准误差：
    // 旧的"零误差锁定"让丧尸贴脸后爪爪必中，人类毫无生还可能。
    if (now >= b.aimRefreshAt) {
      b.aimRefreshAt = now + 0.2 + Math.random() * 0.25;
      const errScale = Math.min(0.42, 0.14 + distEnemy * 0.007) * skill.err;
      b.aimErrX = (Math.random() - 0.5) * errScale;
      b.aimErrY = (Math.random() - 0.5) * errScale * 0.5;
    }
    const zdx = enemy.pos.x - bot.pos.x;
    const zdy = enemy.pos.y + 1.2 - (bot.pos.y + 1.55);
    const zdz = enemy.pos.z - bot.pos.z;
    const zConv = Math.max(0.12, Math.min(0.8, 0.46 * skill.converge));
    bot.yaw = angLerp(bot.yaw, Math.atan2(-zdx, -zdz) + b.aimErrX, zConv);
    bot.pitch = angLerp(bot.pitch, Math.atan2(zdy, Math.hypot(zdx, zdz)) + b.aimErrY, zConv);
    if (distEnemy < 2.4) {
      // 挥爪有节奏：不再持续按住，给人类反击与拉开距离的窗口
      bot.input.fire = now >= (b.attackAt || 0) ? 1 : 0;
      if(bot.input.fire) b.attackAt = now + (1.4 + Math.random() * .28) * skill.cadence;
      bot.input.mv = [1, 0, 0, 0];
    } else {
      moveToward(room, bot, enemy.pos);
    }
    return;
  }

  // 远距离保留换弹进度。近距离用手枪应急，脱离后切回主武器换弹。
  const primary = bot.weapons.get(2);
  const pistol = bot.weapons.get(1);
  let wantSlot = bot.activeSlot;
  if (primary) {
    const primReady = primary.state === 'ready' && primary.ammo > 0;
    const pistolReady = pistol && pistol.state === 'ready' && pistol.ammo > 0;
    if (wantSlot === 2 && !primReady && pistolReady && (!primary.reserve || distEnemy < 5)) wantSlot = 1;
    else if (wantSlot === 1 && primReady) wantSlot = 2;
    else if (wantSlot === 1 && (!pistolReady || distEnemy > 9) && primary.reserve) wantSlot = 2;
  } else if (pistol && wantSlot !== 1) {
    wantSlot = 1;
  }
  if (wantSlot !== bot.activeSlot) bot.edge.sw = wantSlot;

  // 瞄准：带缓慢刷新的持续误差（远距离误差更大），并平滑转向 → 准但不锁头。
  // 对玩家感染者留出脱离火线的窗口。纯 Bot 交火单独标定，防止感染过快滚雪球。
  const zombieMode = room.mode === 'zombie';
  if (now >= b.aimRefreshAt) {
    b.aimRefreshAt = now + 0.2 + Math.random() * 0.25;
    // 误差为 [-errScale/2, errScale/2] 均匀分布，实际平均偏量约 errScale/4。
    const base = zombieMode
      ? Math.min(0.4, 0.13 + distEnemy * 0.007)
      : Math.min(0.34, 0.10 + distEnemy * 0.0055);
    const errScale = base * skill.err * (zombieMode && enemy.isBot ? .44 : 1);
    b.aimErrX = (Math.random() - 0.5) * errScale;
    b.aimErrY = (Math.random() - 0.5) * errScale;
  }
  const dx = enemy.pos.x - bot.pos.x;
  const dy = enemy.pos.y + (enemy.crouch ? .72 : 1.04) - (bot.pos.y + 1.62);
  const dz = enemy.pos.z - bot.pos.z;
  const converge = Math.max(0.14, Math.min(0.86, (zombieMode ? 0.42 : 0.5) * skill.converge));
  bot.yaw = angLerp(bot.yaw, Math.atan2(-dx, -dz) + b.aimErrX, converge);
  bot.pitch = angLerp(bot.pitch, Math.atan2(dy, Math.hypot(dx, dz)) + b.aimErrY, converge);

  const aw = bot.weapons.get(bot.activeSlot);
  const adef = aw?.def;

  // 主动换弹：弹匣过低且当前没在连发时换弹；空仓时立即换弹
  if (aw && aw.ammo === 0) {
    bot.input.r = 1;
  } else if (aw && !adef.melee && aw.reserve>0 && aw.state === 'ready' && aw.ammo <= (adef.magSize || 30) * 0.3 && now >= b.attackAt) {
    bot.input.r = 1;
    b.attackAt = now + 0.35;
  }

  if (now >= b.attackAt && aw && aw.canFire(now) && !bot.input.r && wantSlot === bot.activeSlot) {
    const defend = zombieMode && enemy.isZombie && !adef.melee;
    const pressured = defend && !enemy.isBot;
    if (!b.roundsLeft || now >= b.burstUntil) {
      if (defend && !reserveBurst(room, enemy, distEnemy)) {
        b.attackAt = now + .09 + Math.random() * .13;
      } else {
        b.roundsLeft = adef.auto ? (pressured ? [3, 3, 4][room.botSkill] : defend ? 6 : skill.burst) : 1;
        b.burstUntil = now + .58;
      }
    }
    if (now >= b.attackAt) {
      bot.input.fire = 1;
      b.roundsLeft--;
      if (adef.melee) b.attackAt = now + .06;
      else if (!adef.auto) b.attackAt = now + Math.max(.24, 84 / adef.fireRate + .08) * skill.cadence;
      else if (!b.roundsLeft) b.attackAt = now + skill.recovery + Math.random() * .14 + (pressured ? .36 : defend ? -.08 : 0);
    }
  }

  // 走位：保持中远距离施压 + 横向移动，太近后退
  if (now >= b.strafeAt) {
    b.strafeDir = Math.random() < 0.5 ? -1 : 1;
    b.strafeAt = now + 0.35 + Math.random() * 0.6;
  }
  bot.input.mv = [0, 0, 0, 0];
  if(adef?.melee){bot.input.mv[0]=distEnemy>1.25?1:0;bot.input.s=1;return}
  if(adef?.id==='longshot' || (room.botSkill && distEnemy>14)) bot.input.ads=1;
  if(room.mode==='sniper' && bot.grounded && Math.random()<.024) bot.input.j=1;
  // Backpedal directly when a bot infected closes in. Strafe if blocked.
  if (zombieMode && enemy.isBot && distEnemy < 7 && b.stuckFor < .3) {
    bot.input.mv[1] = 1;
    return;
  }
  if (distEnemy < (zombieMode?8:4)) bot.input.mv[1] = 1;
  else if (distEnemy > (zombieMode?16:8)) bot.input.mv[0] = 1;
  bot.input.mv[b.strafeDir > 0 ? 3 : 2] = 1;
}

function moveToward(room, bot, target) {
  const dy = (target.y ?? 0) - bot.pos.y;
  if (dy > 0.5 && Math.hypot(target.x - bot.pos.x, target.z - bot.pos.z) < 2.4 && dy < 2.2) {
    bot.input.j = 1;
  }
  const dx = target.x - bot.pos.x;
  const dz = target.z - bot.pos.z;
  const len = Math.hypot(dx, dz) || 1;
  const fx = -Math.sin(bot.yaw);
  const fz = -Math.cos(bot.yaw);
  const forward = (dx / len) * fx + (dz / len) * fz;
  bot.input.mv = [forward > 0 ? 1 : 0, forward <= 0 ? 1 : 0, 0, 0];
  bot.yaw = Math.atan2(-dx, -dz);
}

function bombRunner(room, bot) {
  let runner = bot;
  let best = Infinity;
  for (const p of room.players.values()) {
    if (!p.alive || p.team !== bot.team) continue;
    if (p.useTarget === 'defuse' && p.useProgress > 0) return p;
    if (!p.isBot) continue;
    const d = navDist(p.pos, room.bomb.pos);
    if (d < best) {
      runner = p;
      best = d;
    }
  }
  return runner;
}

function handleObjective(room, bot) {
  const input = bot.input;
  if (room.mode === 'defusal') {
    // 拾取：T 机器人靠近实体炸弹按 E
    if (bot.team === TEAM.T && !bot.bombCarrier && room.bomb && !room.bomb.carried && !room.bomb.planted && room.bomb.pos) {
      const d = Math.hypot(bot.pos.x - room.bomb.pos.x, bot.pos.z - room.bomb.pos.z);
      if (d < 2.4 && Math.abs(bot.pos.y-room.bomb.pos.y)<1.1 && bombRunner(room, bot) === bot) {
        input.u = 1;
        input.mv = [0, 0, 0, 0];
      }
    }
    if (bot.team === TEAM.T && bot.bombCarrier && room.core?.state === 'live' && !room.core.bombPlanted) {
      const site = room.map.sites.find((s) => {
        const d = Math.hypot(bot.pos.x - s.pos.x, bot.pos.z - s.pos.z);
        return d < s.radius && Math.abs(bot.pos.y-s.pos.y)<.85;
      });
      if (site) {
        input.u = 1;
        input.mv = [0, 0, 0, 0];
      }
    }
    if (bot.team === TEAM.CT && room.core?.bombPlanted && room.bomb?.pos) {
      const d = Math.hypot(bot.pos.x - room.bomb.pos.x, bot.pos.z - room.bomb.pos.z);
      if (d < 2.4 && Math.abs(bot.pos.y-room.bomb.pos.y)<1.1 && bombRunner(room, bot) === bot) {
        input.u = 1;
        input.mv = [0, 0, 0, 0];
      }
    }
  } else if (!bot.isZombie) {
    // 弹药不足 → 用弹药箱
    const w = bot.weapons.get(2) || bot.weapons.get(bot.activeSlot);
    if (w && w.reserve < w.def.reserve * 0.35) {
      const box = room.ammoBoxes.find((b) => b.available && Math.abs(b.pos.y - bot.pos.y) < 1 && Math.hypot(b.pos.x - bot.pos.x, b.pos.z - bot.pos.z) < 2);
      if (box) input.u = 1;
    }
    // 血量过低 → 用回血箱
    if (canUseHealthBox(room, bot)) {
      const hb = room.healthBoxes.find((b) => b.available && Math.abs(b.pos.y - bot.pos.y) < 1 && Math.hypot(b.pos.x - bot.pos.x, b.pos.z - bot.pos.z) < 2);
      if (hb) input.u = 1;
    }
  }
}
