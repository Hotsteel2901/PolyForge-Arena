import { traceWorld } from './hitscan.js';
import { damagePlayer } from './player.js';

function exposed(room, origin, victim, radius) {
  if (!victim.alive || victim.isZombie) return false;
  const x = victim.pos.x - origin.x,
    y = victim.pos.y - origin.y,
    z = victim.pos.z - origin.z;
  const d = Math.hypot(x, y, z);
  return (
    d <= radius &&
    Math.abs(y) < 1.2 &&
    (d === 0 ||
      traceWorld(
        room.map,
        { x: origin.x, y: origin.y + 0.7, z: origin.z },
        { x: x / d, y: y / d, z: z / d },
        d
      ) >= d)
  );
}

// The telegraph stays where the attack started. Players can leave, jump or break LOS.
export function updateKing(room, king) {
  if (!king.alive || !king.isZombieKing || room.core.state !== 'live') return;
  if (king.slam) {
    const { pos, at, radius } = king.slam;
    if (room.time < at) return;
    king.slam = null;
    for (const p of room.players.values()) {
      if (exposed(room, pos, p, radius) && p.pos.y - pos.y < 0.55)
        damagePlayer(room, king, p, 32, { weapon: 'shockwave' });
    }
    room.broadcast({ type: 'shockwave', pos });
    return;
  }
  if (room.time < king.nextSlam) return;
  const enraged = king.hp < king.maxHp * 0.5;
  const radius = enraged ? 6 : 5;
  for (const p of room.players.values()) {
    if (!exposed(room, king.pos, p, radius)) continue;
    const delay = enraged ? 1.05 : 1.4;
    king.slam = { pos: { ...king.pos }, at: room.time + delay, radius };
    king.nextSlam = room.time + (enraged ? 6 : 9);
    room.broadcast({ type: 'slam_warning', pos: king.slam.pos, radius, delay });
    break;
  }
}
