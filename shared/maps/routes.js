// Coordinates are shared by host scoring, bot goals and the client floor markings.
const hills = {
  vertex: [0, 0, 0],
  containment: [0, 0, 0],
  obsidian: [0, 0, 0],
  foundry: [0, 2.4, -20],
  hive: [0, 0, 0],
  pit: [0, 1.2, 0],
  citadel: [0, 3.2, 0],
  sanctum: [0, 1.6, 0],
  metro: [0, 0, 0],
};
const extraSites = {
  containment: [-15, 4],
  hive: [-15, 0],
  pit: [-10, -6],
  sanctum: [-15, -9],
};

export function flight(axis, edge, side, center, width, count) {
  return Array.from({ length: count }, (_, i) => {
    const a = edge + side * i,
      b = a + side;
    const across = axis === 'x' ? 'z' : 'x';
    return {
      type: 'step',
      min: { [axis]: Math.min(a, b), [across]: center - width / 2, y: 0 },
      max: { [axis]: Math.max(a, b), [across]: center + width / 2, y: 0.4 * (count - i) },
    };
  });
}

export function connectObjectives(map) {
  const nodes = map.nav;
  const seen = new Set();
  let main = [];
  for (const start of nodes) {
    if (seen.has(start)) continue;
    const group = [start];
    seen.add(start);
    for (const n of group)
      for (const i of n.links) {
        if (!seen.has(nodes[i])) {
          seen.add(nodes[i]);
          group.push(nodes[i]);
        }
      }
    if (group.length > main.length) main = group;
  }
  if (!main.length) throw new Error('No walkable network on ' + map.id);
  function anchor(p) {
    const dist = (n) => (n.x - p.x) ** 2 + (n.z - p.z) ** 2 + 16 * (n.y - (p.y || 0)) ** 2;
    const { x, y, z } = main.reduce((a, b) => (dist(a) < dist(b) ? a : b));
    return { x, y, z };
  }
  const [x, y, z] = hills[map.id];
  map.hill = { id: 'H', pos: anchor({ x, y, z }), radius: map.id === 'sanctum' ? 5.5 : 4.5, color: 0x4ef0ff };
  if (extraSites[map.id]) {
    const [a, b] = extraSites[map.id];
    map.sites = [1, -1].map((sign) => ({
      id: sign === 1 ? 'A' : 'B',
      pos: { x: a * sign, z: b * sign },
      radius: 2.8,
      color: sign === 1 ? 0xffaa33 : 0x4ef0ff,
    }));
  }
  for (const item of [...map.sites, ...(map.ammoBoxes || []), ...(map.healthBoxes || [])])
    item.pos = anchor(item.pos);
  const s = map.spawns;
  if (!s.CT) {
    const sorted = [...s.HUMAN].sort((a, b) => a.z - b.z);
    s.CT = sorted.slice(0, 6);
    s.T = sorted.slice(-6);
  }
  s.HUMAN ??= [...s.CT, ...s.T];
  s.ZOMBIE ??= [map.hill.pos, ...map.sites.map((v) => v.pos)];
  for (const [key, list] of Object.entries(s))
    s[key] = list.map((p) => {
      const pos = anchor(p);
      return { ...pos, yaw: Math.atan2(pos.x, pos.z) };
    });
  map.dropPoint = anchor({
    x: s.T[0].x - Math.sin(s.T[0].yaw) * 3,
    z: s.T[0].z - Math.cos(s.T[0].yaw) * 3,
    y: s.T[0].y,
  });
}
