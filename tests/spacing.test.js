import test from 'node:test';
import assert from 'node:assert/strict';
import { Room } from '../host/room.js';
import { tickBot } from '../host/bots.js';
import { killPlayer } from '../host/player.js';
import { createModContext } from '../host/mods.js';
import vampire from '../mods/server/vampire-arena/mod.js';
import { TEAM } from '../shared/constants.js';

function setup(mode, count = 8) {
  const r = new Room({ id: 'test', mode, mapId: 'vertex', botCount: count });
  r.log = () => {};
  r.fillBots();
  r.startRound();
  const bots = [...r.players.values()].filter((p) => !p.isZombie);
  return { r, bots };
}
test('bio healing requires disengaging, even when using an ammo box at the same time', () => {
  const {
    r,
    bots: [p],
  } = setup('zombie');
  const box = r.healthBoxes[0];
  p.pos = { ...box.pos };
  p.hp = 20;
  p.lastHitAt = r.time;
  p.input.u = 1;
  r.ammoBoxes[0].pos = box.pos;
  p.weapons.get(2).reserve = 0;
  r.processUse(p, 1 / 30);
  assert.equal(r.ammoBoxes[0].available, false);
  assert.equal(p.hp, 20);
  assert(box.available);
  r.time += 3;
  p.hp = 50;
  r.processUse(p, 1 / 30);
  assert.equal(p.hp, 50);
  p.hp = 40;
  r.processUse(p, 1 / 30);
  assert.equal(p.hp, 100);
  p.pos = { ...r.healthBoxes[1].pos };
  p.hp = 30;
  r.time += 23;
  r.processUse(p, 1 / 30);
  assert.equal(p.hp, 30);
  r.time += 1;
  r.processUse(p, 1 / 30);
  assert.equal(p.hp, 100);
  p.isBot = false;
  p.hp = 80;
  p.lastHitAt = r.time;
  box.available = true;
  p.pos = { ...box.pos };
  r.processUse(p, 1 / 30);
  assert.equal(p.hp, 80);
  r.time += 2;
  r.processUse(p, 1 / 30);
  assert.equal(p.hp, 100);
});
for (const mode of ['zombie', 'tdm', 'sniper', 'ffa', 'gungame']) {
  test(mode + ' only one wounded bot routes to a free health box, cancels on pickup', () => {
    const { r, bots } = setup(mode);
    const box = r.healthBoxes[0];
    r.healthBoxes = [box];
    for (const p of r.players.values()) p.pos = { ...box.pos, x: box.pos.x + 5 };
    for (const p of bots) {
      tickBot(r, p);
      assert(!p.botBrain.supply);
      p.hp = 30;
      p.botBrain.decideAt = 0;
      tickBot(r, p);
    }
    const owners = bots.filter((p) => p.botBrain.supply === box);
    assert.equal(owners.length, 1);
    box.available = false;
    tickBot(r, owners[0]);
    assert(!owners[0].botBrain.supply);
  });
}
test('FFA builtin and vampire heal together for 35', () => {
  const {
    r,
    bots: [a, b],
  } = setup('ffa');
  vampire.init(createModContext(r, vampire));
  a.hp = 20;
  killPlayer(r, a, b);
  assert.equal(a.hp, 55);
});
test('defusal assigns one runner and replaces a fallen runner', () => {
  const { r, bots } = setup('defusal');
  const ct = bots.filter((p) => p.team === TEAM.CT);
  const pos = r.map.sites[0].pos;
  r.core.plantBomb(pos);
  r.bomb = { planted: true, pos };
  for (const p of ct) {
    p.pos = { ...pos };
    tickBot(r, p);
  }
  const active = ct.filter((p) => p.input.u);
  assert.equal(active.length, 1);
  active[0].alive = false;
  for (const p of ct) if (p.alive) tickBot(r, p);
  assert.equal(ct.filter((p) => p.alive && p.input.u).length, 1);
});
test('KOTH posts use multiple positions inside capture radius', () => {
  const { r, bots } = setup('koth');
  const hill = r.map.hill;
  const goals = new Set();
  for (const p of bots) {
    tickBot(r, p);
    const g = p.botBrain.goal;
    assert(Math.hypot(g.x - hill.pos.x, g.z - hill.pos.z) <= hill.radius);
    assert(Math.abs(g.y - hill.pos.y) < 0.85);
    goals.add(g);
  }
  assert(goals.size >= 3);
});
