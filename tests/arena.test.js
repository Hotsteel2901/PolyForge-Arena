import test from 'node:test';
import assert from 'node:assert/strict';
import { Room } from '../host/room.js';
import { Host } from '../js/host.js';
import { RelayRoomAdapter } from '../js/net.js';
import { killPlayer, damagePlayer, spawnPlayer } from '../host/player.js';
import { updateKing } from '../host/finale.js';
import { performShot } from '../host/hitscan.js';
import { MAPS } from '../shared/maps/index.js';
import { movePlayer } from '../shared/physics.js';
import { BUILTIN_WEAPONS, WeaponRuntime, applySpread } from '../shared/weapons.js';
import { createModContext } from '../host/mods.js';
import vampire from '../mods/server/vampire-arena/mod.js';

function room(mode = 'tdm', mapId = 'pit') {
  const r = new Room({ id: 'test', mode, mapId, botCount: 0, config: { mods: false } });
  r.log = () => {};
  const a = r.addPlayer('A', 'ct'),
    b = r.addPlayer('B', 't');
  r.startRound();
  return { r, a, b };
}
for (const m of Object.values(MAPS))
  test(m.id + ' spawn and objective connectivity', () => {
    const start = m.nav.find((n) => n.x === m.hill.pos.x && n.y === m.hill.pos.y && n.z === m.hill.pos.z);
    const seen = new Set([start]);
    for (const n of seen)
      for (const i of n.links) {
        const next = m.nav[i];
        assert(Math.abs(next.y - n.y) <= 0.40001);
        seen.add(next);
      }
    assert.equal(m.sites.length, 2);
    for (const p of [
      ...Object.values(m.spawns).flat(),
      m.dropPoint,
      ...[...m.sites, ...m.healthBoxes, ...m.ammoBoxes].map((b) => b.pos),
    ]) {
      assert([...seen].some((n) => n.x === p.x && n.z === p.z && n.y === p.y));
      const player = { pos: { ...p }, vel: { x: 0, y: 0, z: 0 }, grounded: true, yaw: 0 };
      movePlayer(player, { mv: [0, 0, 0, 0] }, 1 / 30, m.colliders);
      assert(
        player.grounded && Math.hypot(player.pos.x - p.x, player.pos.z - p.z, player.pos.y - p.y) < 0.025,
        JSON.stringify(p)
      );
    }
  });
for (const mode of ['tdm', 'ffa', 'gungame', 'sniper', 'koth'])
  test(mode + ' kills once and respawns', () => {
    const { r, a, b } = room(mode);
    a.hp = 40;
    if (mode === 'ffa') b.team = a.team;
    damagePlayer(r, a, b, 999);
    killPlayer(r, a, b);
    assert.equal(a.kills, 1);
    assert.equal(b.deaths, 1);
    if (mode === 'ffa') assert.equal(a.hp, 65);
    if (mode === 'gungame') assert.equal(a.ggLevel, 1);
    if (mode === 'sniper') {
      assert.equal(r.rules.gravity, 0.68);
      assert.equal(r.core.scores.CT, 1);
    }
    for (let i = 0; i < 100; i++) r.step(1 / 30);
    assert(b.alive && b.weapons.has(b.activeSlot));
    if (mode === 'sniper') assert.equal(b.weapons.get(2).def.id, 'longshot');
  });
test('team balancing does not count the player being assigned', () => {
  const r = new Room({ id: 'test', mode: 'koth', mapId: 'citadel' });
  r.fillBots();
  r.startRound();
  assert.equal([...r.players.values()].filter((p) => p.team === 1).length, 4);
});
test('hill ignores other floors and freezes under contest', () => {
  const { r, a, b } = room('koth', 'citadel');
  a.pos = { ...r.map.hill.pos, y: 0 };
  for (let i = 0; i < 32; i++) r.step(1 / 30);
  assert.equal(r.capture, 0);
  a.pos = { ...r.map.hill.pos };
  for (let i = 0; i < 61; i++) r.step(1 / 30);
  assert.equal(r.capture, 2);
  b.pos = { ...a.pos };
  r.step(1);
  assert.equal(r.capture, 2);
  assert(r.contested);
});
test('FFA timeout retains individual identity', () => {
  const { r, b } = room('ffa');
  b.kills = 4;
  r.core.timeLeft = 0.01;
  r.step(1 / 30);
  assert.equal(r.core.winnerName, 'B');
});
test('planted bomb survives elimination and can be defused', () => {
  const { r, a, b } = room('defusal');
  b.bombCarrier = true;
  b.pos = { ...r.map.sites[0].pos };
  b.input.u = 1;
  for (let i = 0; i < 92; i++) r.processUse(b, 1 / 30);
  assert(r.core.bombPlanted);
  killPlayer(r, a, b);
  assert.equal(r.core.state, 'live');
  a.pos = { ...b.pos };
  a.input.u = 1;
  for (let i = 0; i < 151; i++) r.processUse(a, 1 / 30);
  assert.equal(r.core.reason, 'defused');
});
test('refund of overwritten purchase cannot resurrect a free rifle', () => {
  const { r, a } = room('defusal');
  r.beginBuyPhase();
  a.money = 8000;
  for (const id of ['arc17', 'vx9']) assert(r.handleBuy(a, id).ok);
  for (const id of ['arc17', 'vx9']) assert(r.handleRefund(a, id).ok);
  assert(!a.weapons.has(2));
  assert.equal(a.money, 8000);
  assert(!r.handleRefund(a, 'vx9').ok);
});
test('spawn clears old lag compensation, slow and input state', () => {
  const { r, a } = room();
  a.history.push(0, {});
  a.input.fire = 1;
  a.slowTicks = 32;
  spawnPlayer(r, a, 1, r.map.spawns.CT[0]);
  assert.equal(a.history.get(0), null);
  assert(!a.input.fire && !a.slowTicks);
});
test('melee blocked by solid wall', () => {
  const { r, a, b } = room();
  a.pos = { x: 0, y: 0, z: 1 };
  b.pos = { x: 0, y: 0, z: -1 };
  a.yaw = 0;
  r.map = { colliders: [{ min: { x: -1, y: 0, z: -0.1 }, max: { x: 1, y: 3, z: 0.1 } }] };
  performShot(r, a, BUILTIN_WEAPONS.fang);
  assert.equal(b.hp, 100);
  r.map.colliders = [];
  performShot(r, a, BUILTIN_WEAPONS.fang);
  assert(b.hp < 100);
});
test('zombie boost, scoreboard and king counterplay', () => {
  const { r } = room('zombie');
  const [king, h] = [...r.players.values()].sort((a, b) => b.isZombie - a.isZombie);
  king.score = 81;
  r.triggerZombieBoost(king);
  const e = r.snapshot().p.find((p) => p.i === king.id);
  assert.equal(e.sc, 81);
  assert(e.sk > 0);
  r.activateFinale();
  r.map = { colliders: [] };
  king.pos = { x: 0, y: 0, z: 0 };
  h.pos = { x: 2, y: 0, z: 0 };
  updateKing(r, king);
  assert(king.slam);
  damagePlayer(r, h, king, 5, { headshot: true });
  assert(!king.slam);
  r.time = 10;
  updateKing(r, king);
  const hp = h.hp;
  r.time = 12;
  updateKing(r, king);
  assert(h.hp < hp);
});
test('all finite magazines conserve ammo and honor reload duration', () => {
  for (const def of Object.values(BUILTIN_WEAPONS)) {
    if (!Number.isFinite(def.magSize) || !def.reserve) continue;
    const w = new WeaponRuntime(def);
    const total = w.ammo + w.reserve;
    assert(w.fire(0).ok);
    assert(!w.fire(0.001).ok);
    assert(w.startReload(0.1).ok);
    assert(!w.canFire(0.2));
    w.update(0.11 + def.reloadTime);
    assert.equal(w.ammo + w.reserve, total - 1);
  }
  const d = BUILTIN_WEAPONS.bruiser;
  assert(applySpread(d, false, () => 1, 15) < applySpread(d, false, () => 1, 1));
});
test('host rejects old sequences and releases held buttons after packet loss', () => {
  const { r, a } = room();
  const host = new Host({});
  host.room = r;
  host.peerToPlayer.set('client', a.id);
  host.handleInput({ seq: 10, fire: 1, yaw: Infinity, mv: [1, 0, 0, 0] }, 'client');
  host.lastInputAt.clear();
  host.handleInput({ seq: 9, fire: 0 }, 'client');
  assert(a.input.fire);
  assert(Number.isFinite(a.yaw));
  for (let i = 0; i < 16; i++) r.step(1 / 30);
  assert(!a.input.fire && !a.input.mv.some(Boolean));
});
test('dual delivery, replay and unexpected sender filtered', () => {
  const channel = {};
  const relay = new RelayRoomAdapter('TEST', 'self', false, null, channel);
  const events = [];
  relay.onMessage((m) => events.push(m.type));
  const data = { kind: 'msg', fromHost: true, from: 'host', seq: 2, data: { type: 'welcome' } };
  for (const env of [data, data, { ...data, seq: 1 }, { ...data, from: 'else' }])
    channel.onmessage({ data: env });
  assert.deepEqual(events, ['welcome']);
});
test('vampire mod hooks death once, registry collisions fail', () => {
  const { r, a, b } = room();
  const ctx = createModContext(r, vampire);
  vampire.init(ctx);
  a.hp = 40;
  killPlayer(r, a, b);
  assert.equal(a.hp, 75);
  assert.equal(a.vampStreak, 1);
  assert.throws(() => ctx.registerWeapon(BUILTIN_WEAPONS.k9));
});
test('server and viewmodel share zombie melee definition', async () => {
  const { weaponDef } = await import('../js/weapon-registry.js');
  const { r } = room('zombie');
  const z = [...r.players.values()].find((p) => p.isZombie);
  assert.equal(z.weapons.get(0).def, weaponDef('zclaw'));
  assert(weaponDef('zclaw').melee);
});
test('a short fire tap survives release before tick', () => {
  const { r, a } = room();
  const host = new Host({});
  host.room = r;
  host.peerToPlayer.set('client', a.id);
  const w = a.weapons.get(2);
  host.handleInput({ seq: 1, fire: 1 }, 'client');
  host.lastInputAt.clear();
  host.handleInput({ seq: 2, fire: 0 }, 'client');
  r.step(1 / 30);
  r.step(1 / 30);
  assert.equal(w.ammo, w.def.magSize - 1);
});
test('cancelled reload cannot transfer rounds in the background', () => {
  const { r, a } = room();
  const w = a.weapons.get(2);
  w.fire(0);
  w.startReload(1);
  a.edge.sw = 1;
  r.processInput(a);
  assert.equal(w.update(4), null);
  assert.equal(w.ammo, w.def.magSize - 1);
});
test('stopping before asynchronous startup prevents an orphan timer', async () => {
  const r = new Room({ id: 'lifecycle', mode: 'tdm', mapId: 'pit', config: { mods: false } });
  r.log = () => {};
  const starting = r.start();
  r.stop();
  await starting;
  assert.equal(r.timer, undefined);
});

import { WIN_REWARD, LOSS_REWARD } from '../shared/economy.js';
import { TEAM } from '../shared/constants.js';
for (const side of ['CT', 'T'])
  test('defusal rewards ' + side + ' on win', () => {
    const { r, a, b } = room('defusal');
    a.money = b.money = 0;
    r.core.end(side, 'elimination');
    for (const p of [a, b]) assert.equal(p.money, p.team === TEAM[side] ? WIN_REWARD : LOSS_REWARD);
    assert.notEqual(a.money, b.money);
  });

test('menu release clears held and queued inputs even inside the input throttle', () => {
  const { r, a } = room();
  const host = new Host({});
  host.room = r;
  host.peerToPlayer.set('client', a.id);
  host.handleInput({ seq: 11, fire: 1, j: 1, u: 1, sw: 1, mv: [1, 0, 0, 0] }, 'client');
  assert(a.edge.fire && a.input.u && a.edge.j);
  host.handleInput({ seq: 12, release: true, fire: 1, sw: 2 }, 'client');
  assert(!a.input.fire && !a.edge.fire && !a.input.mv.some(Boolean) && !a.input.u && !a.edge.j);
  assert.equal(a.edge.sw, -1);
  host.lastInputAt.clear();
  host.handleInput({ seq: 11, fire: 1 }, 'client');
  assert(!a.input.fire);
});

import { directionFromAngles, randomInCone } from '../shared/math.js';

test('spread is circular and normalized for every heading', () => {
  for (const yaw of [0, Math.PI / 2, -1.25, 3.1]) {
    const axis = directionFromAngles(yaw, 0.43);
    for (const phase of [0, 0.25, 0.5, 0.75]) {
      const samples = [phase, 1];
      const d = randomInCone(axis, 0.09, () => samples.shift());
      assert(Math.abs(Math.hypot(d.x, d.y, d.z) - 1) < 1e-10);
      const dot = axis.x * d.x + axis.y * d.y + axis.z * d.z;
      assert(Math.abs(dot - 1 / Math.hypot(1, 0.09)) < 1e-10);
    }
  }
});

test('strafe, crouch and ADS share one ray between damage and the network effect', () => {
  for (const vx of [-5, 0, 5])
    for (const crouch of [false, true]) {
      const { r, a, b } = room();
      const packets = [];
      r.connections.set(a.id, (json) => packets.push(JSON.parse(json)));
      a.pos = { x: 2, y: 0, z: 0 };
      a.vel.x = vx;
      a.yaw = a.pitch = 0;
      a.grounded = true;
      a.crouch = crouch;
      a.input.ads = a.input.fire = 1;
      b.pos = { x: 2, y: 0, z: -8 };
      b.crouch = crouch;
      const wall = { min: { x: -20, y: -1, z: -12 }, max: { x: 20, y: 5, z: -11 } };
      r.map = { colliders: [wall] };
      r.time = 1;
      r.processWeapons(a);
      const fx = packets.find((m) => m.type === 'shot_fx');
      const eye = crouch ? 1.05 : 1.62;
      assert.deepEqual(fx.o, [2, eye, 0]);
      const [x, y, z, kind] = fx.rays[0];
      assert.equal(kind, 2);
      assert.equal(x, 2);
      assert.equal(y, eye);
      assert(z > -8 && z < -7 && b.hp < 100);
      b.pos.x = 12;
      const rays = [];
      performShot(r, a, BUILTIN_WEAPONS.arc17, { rays });
      assert.deepEqual(rays, [[2, eye, -11, 1]]);
      const pellets = [];
      performShot(r, a, BUILTIN_WEAPONS.warden, { rays: pellets });
      assert.equal(pellets.length, BUILTIN_WEAPONS.warden.pellets);
      assert(pellets.some(([x]) => x !== 2));
    }
});

test('bot hits do not repeatedly pin a player zombie', () => {
  const { r } = room('zombie');
  const [z, h] = [...r.players.values()].sort((a, b) => b.isZombie - a.isZombie);
  h.isBot = true;
  damagePlayer(r, h, z, 10);
  assert.equal(z.slowTicks, 5);
  z.slowTicks = 0;
  r.time += 0.3;
  damagePlayer(r, h, z, 10);
  assert.equal(z.slowTicks, 0);
  r.time += 0.6;
  damagePlayer(r, h, z, 10);
  assert.equal(z.slowTicks, 5);
});
