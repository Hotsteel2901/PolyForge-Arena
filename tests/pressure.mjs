// Fixed firing lane. Hold positions to isolate reaction, cadence and hitscan from navigation.
import { pathToFileURL } from 'node:url';
const root = pathToFileURL(process.cwd() + '/');
const { Room } = await import(new URL('host/room.js', root));
const { tickBot } = await import(new URL('host/bots.js', root));
const { spawnPlayer } = await import(new URL('host/player.js', root));
for (const botSkill of [0, 1, 2]) {
  const times = [];
  for (let seed = 1; seed <= 60; seed++) {
    let s = seed;
    Math.random = () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
    const r = new Room({
      id: 'lane',
      mode: 'zombie',
      mapId: 'pit',
      botSkill,
      botCount: 5,
      config: { mods: false },
    });
    r.log = () => {};
    const target = r.addPlayer('target', 'auto');
    r.fillBots();
    r.startRound();
    r.map = { ...r.map, colliders: [] };
    target.isZombie = true;
    spawnPlayer(r, target, 2, { x: 0, y: 0, z: 0 });
    const bots = [...r.players.values()].filter((p) => p.isBot);
    if (bots.length !== 5) throw Error('bot count');
    bots.forEach((p, i) => {
      p.isZombie = false;
      spawnPlayer(r, p, 1, { x: (i - 2) * 1.6, y: 0, z: 7 });
      p.botBrain.roundSeen = r.roundNum;
      p.botBrain.scanAt = p.botBrain.coverUntil = 0;
      p.botBrain.decideAt = 20;
      p.botBrain.goal = target.pos;
    });
    for (let tick = 1; tick <= 450 && target.alive; tick++) {
      r.time = tick / 30;
      for (const bot of bots) {
        tickBot(r, bot);
        r.processInput(bot);
        r.processWeapons(bot);
      }
    }
    times.push(r.time);
  }
  times.sort((a, b) => a - b);
  console.log({
    botSkill,
    median: (times[29] + times[30]) / 2,
    p10: times[6],
    p90: times[54],
    censored: times.filter((t) => t === 15).length,
  });
}
