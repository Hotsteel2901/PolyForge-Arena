import { pathToFileURL } from 'node:url';
const { Room } = await import(pathToFileURL(process.cwd() + '/host/room.js'));
for (const botCount of [8, 20]) {
  let seed = 17;
  Math.random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const r = new Room({
    id: 'bench',
    mode: 'tdm',
    mapId: 'pit',
    botCount,
    maxPlayers: 32,
    config: { mods: false },
  });
  r.log = () => {};
  r.fillBots();
  r.startRound();
  let bytes = 0;
  r.connections.set('observer', (json) => {
    bytes += Buffer.byteLength(json);
    JSON.parse(json);
  });
  const samples = [];
  for (let i = 0; i < 3600; i++) {
    const start = performance.now();
    r.step(1 / 30);
    if (i >= 300) samples.push(performance.now() - start);
  }
  samples.sort((a, b) => a - b);
  const percentile = (q) => +samples[Math.floor(samples.length * q)].toFixed(3);
  console.log(
    JSON.stringify({
      botCount,
      bytes,
      mean: +(samples.reduce((a, b) => a + b, 0) / samples.length).toFixed(3),
      p95: percentile(0.95),
      p99: percentile(0.99),
    })
  );
}
