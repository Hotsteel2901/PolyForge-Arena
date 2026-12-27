// Run from either checkout to compare the same seeds without changing the simulation RNG.
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
const root = pathToFileURL(process.cwd() + '/');
const { Room } = await import(new URL('host/room.js', root));
const { MAPS } = await import(new URL('shared/maps/index.js', root));
const { createModContext } = await import(new URL('host/mods.js', root));
const { default: vampire } = await import(new URL('mods/server/vampire-arena/mod.js', root));
const mode = process.env.MODE || 'zombie';
const seeds = process.argv.slice(2).map(Number);
if (!seeds.length) seeds.push(...Object.keys(MAPS).map((_, i) => i + 9));
for (const seed of seeds) {
  let s = seed;
  Math.random = () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
  const mapId = Object.keys(MAPS)[seed % 9];
  const r = new Room({ id: 'test', mapId, mode, botCount: +(process.env.BOTS || 8), maxPlayers: 32 });
  r.log = () => {};
  if (process.env.VAMP) vampire.init(createModContext(r, vampire));
  r.fillBots();
  r.startRound();
  let infections = 0;
  r.on('player_death', ({ victim }) => {
    if (mode === 'zombie' && !r.finaleActive && !victim.isZombie) infections++;
  });
  let ticks = 0,
    samples = 0,
    crowded = 0,
    near = 0,
    humans = 0,
    hits = 0,
    first = null,
    focus = 0,
    underFire = 0;
  const shooters = new Map();
  r.on('player_damage', ({ attacker, victim }) => {
    if (r.finaleActive || !attacker) return;
    if (attacker.isZombie && !victim.isZombie) {
      hits++;
      first ??= Math.round(r.time);
    }
    if (!shooters.has(victim)) shooters.set(victim, new Set());
    shooters.get(victim).add(attacker);
  });
  while (r.core.state !== 'ended' && r.time < 700) {
    r.step(1 / 30);
    if (++ticks % 30 || r.finaleActive) continue;
    samples++;
    const alive = [...r.players.values()].filter((p) => p.alive && !p.isZombie);
    humans += alive.length;
    const counts = r.healthBoxes.map(
      (b) =>
        alive.filter((p) => Math.hypot(p.pos.x - b.pos.x, p.pos.y - b.pos.y, p.pos.z - b.pos.z) < 4).length,
    );
    if (counts.some((n) => n >= 3)) crowded++;
    near += counts.reduce((a, b) => a + b, 0);
    for (const [p, set] of shooters) {
      if (mode === 'zombie' && !p.isZombie) continue;
      underFire++;
      if (set.size >= 2) focus++;
    }
    shooters.clear();
  }
  assert.equal(r.core.state, 'ended');
  console.log(
    JSON.stringify({
      seed,
      mapId,
      infections,
      winner: r.core.winner,
      seconds: Math.round(r.time),
      samples,
      crowded,
      near,
      humans,
      hits,
      first,
      focus,
      underFire,
    }),
  );
}
