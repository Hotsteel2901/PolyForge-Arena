// Controlled stress test: one player-input infected versus seven defenders
// with uninterrupted sight lines. Not a measurement of human win rate.
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
const root = pathToFileURL(process.cwd() + '/');
const { Room } = await import(new URL('host/room.js', root));
let contacts = 0,
  damage = 0,
  multi = 0;
for (let seed = 1; seed <= 40; seed++) {
  let s = seed;
  Math.random = () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
  const r = new Room({ mode: 'zombie', mapId: 'vertex', id: 'test', botCount: 8 });
  r.log = () => {};
  r.fillBots();
  r.startRound();
  const players = [...r.players.values()];
  const z = players.find((p) => p.isZombie);
  z.isBot = false;
  z.botBrain = null;
  z.pos = { x: 0, y: 0, z: 18 };
  const defenders = players.filter((p) => p !== z);
  defenders.forEach((p, i) => {
    p.pos = { x: (i - 3) * 2, y: 0, z: 0 };
    p.yaw = Math.PI;
    p.botBrain.roundSeen = r.roundNum;
    p.botBrain.scanAt = 0;
    p.botBrain.coverUntil = 0;
    p.botBrain.decideAt = Infinity;
    p.botBrain.goal = { ...p.pos };
  });
  r.map = { ...r.map, colliders: [] };
  let touched = false;
  const attackers = new Set();
  r.on('player_damage', ({ attacker, victim, damage: hp }) => {
    if (victim === z) {
      damage += hp;
      attackers.add(attacker);
    }
    if (attacker === z) touched = true;
  });
  for (let i = 0; i < 180 && z.alive && !touched; i++) {
    const target = defenders[3];
    z.yaw = Math.atan2(z.pos.x - target.pos.x, z.pos.z - target.pos.z);
    z.pitch = -0.25;
    z.inputAt = r.time;
    z.input.mv = [1, 0, 0, 0];
    z.input.fire = Math.hypot(target.pos.x - z.pos.x, target.pos.z - z.pos.z) < 2 ? 1 : 0;
    r.step(1 / 30);
    if (attackers.size > 1) multi++;
    attackers.clear();
  }
  if (touched) contacts++;
}
console.log({ contacts, attempts: 40, damagePerRun: damage / 40, multi });
assert(damage > 0);
assert.equal(multi, 0, 'normal defenders should not hit a player infected in the same tick');
assert(contacts >= 20, 'at least half of these fixed scenarios should permit a claw hit');
