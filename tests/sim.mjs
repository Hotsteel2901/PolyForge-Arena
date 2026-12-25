import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
const root = pathToFileURL(process.cwd() + '/');
const { Room } = await import(new URL('host/room.js', root));
const { MODES } = await import(new URL('shared/modes.js', root));
const { MAPS } = await import(new URL('shared/maps/index.js', root));
for (const seed of process.argv.slice(2).length ? process.argv.slice(2) : [17, 73]) {
  let i = 0;
  for (const mode of Object.keys(MODES)) {
    let s = +seed;
    Math.random = () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
    const mapId = Object.keys(MAPS)[(+seed + i++) % 9];
    const r = new Room({
      id: 'test',
      mapId,
      mode,
      botCount: +process.env.BOTS || 8,
      maxPlayers: 32,
      config: { mods: false },
    });
    r.log = () => {};
    r.fillBots();
    r.startRound();
    const ticks = [];
    while (r.core.state !== 'ended' && r.time < 700) {
      const start = performance.now();
      r.step(1 / 30);
      ticks.push(performance.now() - start);
      for (const p of r.players.values()) assert.ok(Number.isFinite(p.pos.x + p.pos.y + p.pos.z + p.hp));
    }
    ticks.sort((a, b) => a - b);
    console.log(
      JSON.stringify({
        seed: +seed,
        mode,
        mapId,
        bots: r.countBots(),
        seconds: Math.round(r.time),
        winner: r.core.winnerName || r.core.winner,
        reason: r.core.reason,
        kills: [...r.players.values()].reduce((a, p) => a + p.kills, 0),
        ms95: +ticks[Math.floor(ticks.length * 0.95)].toFixed(3),
        ms99: +ticks[Math.floor(ticks.length * 0.99)].toFixed(3),
      })
    );
    assert.equal(r.core.state, 'ended');
  }
}
