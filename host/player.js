// 服务器玩家对象：创建、装备、生成、受伤、死亡。

import { PHYS, TEAM, FINALE } from '../shared/constants.js';
import { WeaponRuntime, BUILTIN_WEAPONS, ZOMBIE_CLAW } from '../shared/weapons.js';
import { applyArmor } from '../shared/math.js';
import { PositionHistory } from './history.js';
import { START_MONEY, MONEY_CAP, KILL_REWARD, ZOMBIE_KILL_REWARD, ZOMBIE_START_MONEY } from '../shared/economy.js';

// 被感染后到能以僵尸身份重生的间隔（秒）：给人类喘息窗口，抑制感染雪崩
const ZOMBIE_INFECT_DELAY = 8;

export function createPlayer(id, name, { isBot = false } = {}) {
  return {
    id,
    name,
    isBot,
    team: TEAM.NONE,
    teamPref: 'random',
    alive: false,
    pos: { x: 0, y: 2, z: 0 },
    vel: { x: 0, y: 0, z: 0 },
    yaw: 0,
    pitch: 0,
    grounded: true,
    crouch: false,
    hp: 100,
    maxHp: 100,
    armor: 0,
    weapons: new Map(),
    activeSlot: 1,
    grenadeCount: 1,
    money: START_MONEY,
    boughtItems: [],
    bombCarrier: false,
    isZombie: false,
    score: 0,
    kills: 0,
    deaths: 0,
    respawnAt: 0,
    lastHitAt: -99,
    input: { mv: [0, 0, 0, 0], j: 0, s: 0, c: 0, yaw: 0, pitch: 0, fire: 0, ads: 0, r: 0, sw: -1, swd: 0, u: 0 },
    edge: { sw: -1, swd: 0, r: 0, j: 0, u: 0, skill: 0 },
    switchSeq: 0,
    lastUseProgressAt: 0,
    useProgress: 0,
    useTarget: null,
    weaponMoveMult: 1,
    botBrain: null,
    history: new PositionHistory(),
    inputAt: 0,
    wasFiring: false,
    slowTicks: 0,
    selectedPrimary: null, // 生化模式选枪：重生后仍保持所选主武器
    zombieMoneyInit: false,
    zombieSince: 0,          // 成为僵尸的时刻（用于“最初始的丧尸”选尸王）
    damageMult: 1,           // 伤害倍率（琉璃猎人 / 尸王 / 尸仆）
    isCrystalHunter: false,
    isZombieKing: false,
    isZombieServant: false,
  };
}

// 取得武器定义：优先用房间武器表（含 Mod 注册的武器），退回内置表
function weaponDefOf(weapons, id) {
  if (!weapons) return BUILTIN_WEAPONS[id];
  if (typeof weapons.get === 'function') return weapons.get(id) || BUILTIN_WEAPONS[id];
  return weapons[id] || BUILTIN_WEAPONS[id];
}

export function giveLoadout(p, mode, team, weapons = null) {
  p.weapons.clear();
  p.activeSlot = 1;
  p.weaponMoveMult = 1;
  p.grenadeCount = 0;
  if (mode === 'gungame') {
    // 军备竞赛：装备完全由等级决定，随升级即时替换（见 Room.advanceGunGame）
    const ladder = (room_gungameLadder(p) || []);
    const id = ladder[Math.min(p.ggLevel || 0, Math.max(0, ladder.length - 1))];
    const def = weaponDefOf(weapons, id);
    if (def) {
      p.weapons.set(def.slot, new WeaponRuntime(def));
      p.activeSlot = def.slot;
    }
    return;
  }
  if (p.isZombie) {
    // 4 爪击杀满血人类（100HP）：单爪伤害略低于人类满血，避免 2 爪秒杀过于惩罚
    p.weapons.set(0, new WeaponRuntime(ZOMBIE_CLAW));
    p.activeSlot = 0;
    return;
  }
  p.weapons.set(0, new WeaponRuntime(BUILTIN_WEAPONS.fang));
  p.weapons.set(1, new WeaponRuntime(BUILTIN_WEAPONS.k9));
  p.weapons.set(3, new WeaponRuntime(BUILTIN_WEAPONS.thunder));
  if (mode === 'defusal') {
    // 拆弹模式开局：只持手枪（无免费主武器），主武器通过购买获得
    p.grenadeCount = 1;
    p.activeSlot = 1; // 刚进房间 / 刚创建房间时手持手枪
  } else if (mode === 'tdm') {
    // 团队死斗：直接给满配，节奏优先，不设经济
    p.weapons.set(2, new WeaponRuntime(BUILTIN_WEAPONS.arc17));
    p.grenadeCount = 2;
    p.activeSlot = 2;
  } else {
    // 生化模式：开局自带免费主武器（拆弹模式则无，需购买）
    p.weapons.set(2, new WeaponRuntime(BUILTIN_WEAPONS.arc17));
    p.grenadeCount = 3;
    p.activeSlot = 2;
  }
}

// 军备竞赛的武器阶梯由模式配置决定；player.js 不 import 模式表以避免循环依赖，
// 由 Room 在创建玩家时把阶梯挂到玩家对象上（p.ggLadder）。
function room_gungameLadder(p) {
  return p.ggLadder && p.ggLadder.length ? p.ggLadder : ['k9', 'vx9', 'arc17', 'warden', 'bruiser', 'longshot', 'fang'];
}

export function spawnPlayer(room, p, team, spawn, opts = {}) {
  p.team = team;
  p.alive = true;
  p.history.entries.length = 0;
  p.input = {mv:[0,0,0,0],fire:0,j:0,r:0,u:0};
  p.edge = {sw:-1,swd:0,j:0,r:0,skill:0};
  p.wasFiring = false;
  p.slowTicks = 0;
  p.nextStagger = 0;
  p.defenderSlots = [];
  p.lastUseProgressAt = -1;
  p.useLocked = false;
  p.shotSound = null;
  p.slam = null;
  p.nextSlam = 0;
  if(p.botBrain) p.botBrain.roundSeen = null;
  p.pos = { x: spawn.x, y: spawn.y ?? 0.05, z: spawn.z };
  p.vel = { x: 0, y: 0, z: 0 };
  p.yaw = spawn.yaw ?? 0;
  p.pitch = 0;
  p.grounded = true;
  p.crouch = false;
  p.hp = p.isZombie ? PHYS.ZOMBIE_HP : 100;
  p.maxHp = p.isZombie ? PHYS.ZOMBIE_HP : 100;
  if (opts.keepLoadout) {
    // 存活者保留上局装备与护甲，仅重置生命
    p.useProgress = 0;
    p.useTarget = null;
  } else {
    p.armor = p.isZombie ? 0 : (room.mode === 'tdm' ? 100 : 50);
    giveLoadout(p, room.mode, team, room.weapons);
  }
  p.lastHitAt = -99;
  p.healReadyAt = 0;
  p.respawnAt = 0;
  p.useProgress = 0;
  p.useTarget = null;
  p.speedOverride = undefined;
  p.boostUntil = 0;
  p.skillReadyAt = 0;
  // 复活保护：死亡到重回战场的瞬间最容易被"守尸"，给 1.2s 无敌缓冲
  p.spawnProtectUntil = opts.protect ? room.time + opts.protect : 0;
  // 触发 mod 钩子（可能替换主武器，如 energy-rifle mod 默认替换），随后再应用玩家选枪的武器，
  // 保证生化模式买的枪在重生后不被 mod 覆盖
  room.emit('player_spawn', { player: p });
  // 带上出生朝向：客户端据此把视角转向战场（否则复活后仍朝着上一局的方向）
  room.broadcast({ type: 'player_spawn', id: p.id, team: p.team, zombie: p.isZombie ? 1 : 0, yaw: p.yaw });
  // 生化模式：加入者初始 1000；人类重生后保持所选主武器（非僵尸）
  if (room.mode === 'zombie') {
    if (!p.zombieMoneyInit) {
      p.money = ZOMBIE_START_MONEY;
      p.zombieMoneyInit = true;
    }
    if (!p.isZombie && p.selectedPrimary && room.weapons.has(p.selectedPrimary)) {
      p.weapons.set(2, new WeaponRuntime(room.weapons.get(p.selectedPrimary)));
      p.activeSlot = 2;
    }
    // 琉璃决战期间新加入/重生的人类直接成为琉璃猎人
    if (room.finaleActive && !p.isZombie) {
      p.isCrystalHunter = true;
      p.hp = p.maxHp = FINALE.HUNTER_HP;
      p.armor = FINALE.HUNTER_ARMOR;
      p.damageMult = FINALE.HUNTER_DAMAGE;
    }
  }
}

// Keep path selection and the authority's E interaction on the same cooldown,
// including when a low-ammo bot tries to resupply near a health box.
export function canUseHealthBox(room, p) {
  if (!p.alive || p.isZombie || p.hp >= p.maxHp) return false;
  if (!p.isBot) return room.mode !== 'zombie' || room.time - p.lastHitAt >= 2;
  return p.hp <= p.maxHp * .45 && room.time - p.lastHitAt >= 3 &&
    room.time >= (p.healReadyAt ?? 0);
}

export function damagePlayer(room, shooter, victim, amount, info = {}) {
  if (!victim.alive || !Number.isFinite(amount) || amount <= 0) return null;
  // 出生保护期内免疫伤害（子弹照样显示命中，但不掉血）
  if (victim.spawnProtectUntil && room.time < victim.spawnProtectUntil) return null;
  // 友伤拦截：同队伤害直接忽略（含手雷等范围伤害）。
  // 军备竞赛为自由混战，队伍只是用来分色，不能拦伤害；
  // 规则表 friendlyFire=true 时（Mod 可开）同队也吃伤害。
  if (shooter && shooter !== victim && shooter.team === victim.team
      && room.modeCfg.teamBased && !room.rules?.friendlyFire) return null;
  if (victim.isZombie && room.time >= (victim.nextStagger ?? 0)) {
    victim.slowTicks = shooter?.isBot && !victim.isBot ? 5 : PHYS.ZOMBIE_SLOW_TICKS;
    victim.nextStagger = room.time + (shooter?.isBot && !victim.isBot ? .85 : .55);
  }
  if(victim.slam && info.headshot) {
    victim.slam=null;
    room.broadcast({type:'slam_break'});
  }
  // 变身倍率（琉璃猎人 / 尸王 / 尸仆 的伤害加成）× 全局规则倍率
  const mult = (shooter && shooter !== victim ? (shooter.damageMult ?? 1) : 1) * (room.rules?.damageMult ?? 1);
  const { damage, armor } = applyArmor(Math.round(amount * mult), victim.armor);
  victim.hp -= damage;
  victim.armor = armor;
  victim.lastHitAt = room.time;
  const result = { victim, damage, armor, headshot: !!info.headshot, weapon: info.weapon ?? 'unknown' };
  room.emit('player_damage', { ...result, attacker: shooter });
  if (shooter && shooter !== victim && shooter.connected) {
    room.sendTo(shooter.id, { type: 'hit', dmg: damage, headshot: result.headshot });
  }
  room.sendTo(victim.id, { type: 'damage', hp: Math.max(0, Math.ceil(victim.hp)), armor: Math.ceil(victim.armor), from: shooter?.id });
  if (victim.hp <= 0) {
    killPlayer(room, shooter, victim, info);
  }
  return result;
}

export function killPlayer(room, killer, victim, info = {}) {
  if (!victim.alive) return;
  room.stopUse(victim);
  victim.alive = false;
  if(victim.slam){victim.slam=null;room.broadcast({type:'slam_break'})}
  victim.deaths += 1;
  room.dropBomb(victim); // 携带者阵亡 → 炸弹掉落在死亡位置
  if (killer && killer !== victim) {
    killer.kills += 1;
    killer.score += 10;
    // 生化模式：只有击杀丧尸才给 200；拆弹模式维持原有击杀奖励
    if (room.mode === 'zombie') {
      if (victim.isZombie) killer.money = Math.min(MONEY_CAP, killer.money + ZOMBIE_KILL_REWARD);
    } else {
      killer.money = Math.min(MONEY_CAP, killer.money + KILL_REWARD);
    }
  } else {
    victim.score -= 5;
  }
  const event = {
    type: 'kill',
    killer: killer?.id,
    killerName: killer?.name,
    victim: victim.id,
    victimName: victim.name,
    weapon: info.weapon ?? 'unknown',
    headshot: !!info.headshot,
    zombie: victim.isZombie ? 1 : 0,
  };
  room.emit('player_death', { killer, victim, info });
  room.broadcast(event);

  if (room.mode === 'zombie') {
    if (room.noRespawn) {
      // 琉璃决战阶段：所有实体死亡后均不能复活 / 感染
      victim.respawnAt = 0;
    } else if (!victim.isZombie) {
      victim.isZombie = true;
      victim.team = TEAM.ZOMBIE;
      victim.zombieSince = room.time;
      // 感染后有一段无法行动的"转化"时间，避免击杀瞬间立刻反扑造成雪崩式感染
      victim.respawnAt = room.time + ZOMBIE_INFECT_DELAY;
      room.core?.infect(victim.id);
      room.broadcast({ type: 'infected', id: victim.id });
    } else {
      victim.respawnAt = room.time + 6;
    }
    return;
  }

  // 团队死斗：计分 + 固定复活时间
  if (['ffa','koth','sniper'].includes(room.mode)) {
    victim.respawnAt = room.time + room.rules.respawnDelay;
    if(killer && killer !== victim) {
      if(room.mode === 'sniper') room.core.addKill(killer.team===TEAM.CT?'CT':'T');
      if(room.mode === 'ffa' && killer.alive) killer.hp=Math.min(killer.maxHp,killer.hp+room.modeCfg.killHeal);
    }
    return;
  }
  if (room.mode === 'tdm') {
    const key = killer && killer !== victim ? (killer.team === TEAM.CT ? 'CT' : 'T') : null;
    victim.respawnAt = room.time + (room.rules.respawnDelay ?? 3);
    if (key) room.core?.addKill(key);
    return;
  }

  // 军备竞赛：击杀者升级武器，最后一级（匕首）击杀直接夺冠
  if (room.mode === 'gungame') {
    victim.respawnAt = room.time + (room.rules.respawnDelay ?? 2);
    if (killer && killer !== victim) room.advanceGunGame(killer, victim);
    return;
  }

  // 拆弹模式：检查整队是否全灭
  if (room.mode === 'defusal') {
    const tAlive = [...room.players.values()].some((p) => p.alive && p.team === TEAM.T);
    const ctAlive = [...room.players.values()].some((p) => p.alive && p.team === TEAM.CT);
    if (!tAlive) room.core?.teamEliminated('T');
    else if (!ctAlive) room.core?.teamEliminated('CT');
  }
}

export function respawnZombie(room, p) {
  const spawn = room.pickSpawn('ZOMBIE');
  spawnPlayer(room, p, TEAM.ZOMBIE, spawn, { protect: 1.2 });
}

export function eyeHeight(p) {
  return p.pos.y + (p.crouch ? 1.05 : 1.62);
}
