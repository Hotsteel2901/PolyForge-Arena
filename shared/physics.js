// 玩家移动积分：服务器权威 + 客户端预测共用。

import { PHYS } from './constants.js';
import { resolveOverlap } from './math.js';

function overFootprint(pos, box) {
  return pos.x + PHYS.HALF > box.min.x && pos.x - PHYS.HALF < box.max.x &&
    pos.z + PHYS.HALF > box.min.z && pos.z - PHYS.HALF < box.max.z;
}

function hasClearance(pos, feet, height, colliders) {
  return !colliders.some(box => box.max.y > feet && box.min.y < feet + height && overFootprint(pos, box));
}

// opts.gravity：重力倍率（Mod 规则，默认 1）。客户端预测与服务端必须传同一个值，
// 否则低重力模组下会出现"客户端已经落地、服务端还在空中"的持续回拉。
export function movePlayer(p, input, dt, colliders, opts = {}) {
  if (!(dt > 0) || !Number.isFinite(dt)) return;
  // 松开蹲伏时检查头顶空间，避免被碰撞解算挤进地板。
  if (p.crouch && !input.c && hasClearance(p.pos, p.pos.y, PHYS.STAND_H, colliders)) p.crouch = false;
  if (input.c) p.crouch = true;
  const speedBase = p.speedOverride ?? (p.isZombie ? PHYS.ZOMBIE_SPEED : PHYS.SPEED * (p.weaponMoveMult ?? 1));
  let speed = speedBase;
  if (p.isZombie && p.slowTicks > 0) speed *= PHYS.ZOMBIE_SLOW_MULT;
  if (input.s && !p.isZombie && !p.crouch && input.mv[0]) speed *= PHYS.SPRINT_MULT;
  if (p.crouch && !p.isZombie) speed *= PHYS.CROUCH_MULT;

  const f = (input.mv[0] ? 1 : 0) - (input.mv[1] ? 1 : 0);
  const s = (input.mv[3] ? 1 : 0) - (input.mv[2] ? 1 : 0);
  const fx = -Math.sin(p.yaw);
  const fz = -Math.cos(p.yaw);
  const rx = -fz;
  const rz = fx;
  let wx = fx * f + rx * s;
  let wz = fz * f + rz * s;
  const wl = Math.hypot(wx, wz);
  if (wl > 0) {
    wx = (wx / wl) * speed;
    wz = (wz / wl) * speed;
  }

  const response = p.grounded ? (wl ? (p.isZombie ? 17 : 14) : 22)
    : (wl ? (opts.gravity < 1 ? 7 : 4.8) : .75);
  const accel = -Math.expm1(-dt * response);
  p.vel.x += (wx - p.vel.x) * accel;
  p.vel.z += (wz - p.vel.z) * accel;

  if (p.grounded) {
    p.vel.y = input.j ? (p.isZombie ? PHYS.ZOMBIE_JUMP : PHYS.JUMP) : 0;
    if (input.j) p.grounded = false;
  }
  const height = p.crouch ? PHYS.CROUCH_H : PHYS.STAND_H;
  p.pos.x += p.vel.x * dt;
  p.pos.z += p.vel.z * dt;

  if (p.grounded && (p.vel.x || p.vel.z)) {
    let top = p.pos.y;
    for (const box of colliders) {
      if (box.max.y > top && box.max.y <= p.pos.y + 0.40001 && overFootprint(p.pos, box)) {
        top = box.max.y;
      }
    }
    if (top > p.pos.y && hasClearance(p.pos, top, height, colliders)) p.pos.y = top;
  }

  if (!p.grounded) {
    // 起跳帧也积分重力。按触及终端速度的时间分段，保证不同帧率下高度一致。
    const gravity = PHYS.GRAVITY * (opts.gravity ?? 1);
    const t = Math.min(dt, Math.max(0, (PHYS.TERMINAL - p.vel.y) / gravity));
    const from = p.pos.y;
    p.pos.y += (p.vel.y + gravity * t / 2) * t + PHYS.TERMINAL * (dt - t);
    p.vel.y = Math.max(PHYS.TERMINAL, p.vel.y + gravity * dt);
    // 扫过的平台边缘和薄顶板必须优先于横向挤出处理。
    for (const box of colliders) {
      if (!overFootprint(p.pos, box)) continue;
      if (from >= box.max.y && p.pos.y <= box.max.y) {
        p.pos.y = box.max.y;
        p.vel.y = 0;
      } else if (from + height <= box.min.y && p.pos.y + height >= box.min.y) {
        p.pos.y = box.min.y - height;
        p.vel.y = 0;
      }
    }
  }
  for (let pass = 0; pass < 2; pass++) {
    for (const box of colliders) resolveOverlap(p.pos, p.vel, PHYS.HALF, height, box);
  }
  if (p.pos.y <= 0 && p.vel.y <= 0) {
    p.pos.y = 0;
    p.vel.y = 0;
  }
  p.grounded = p.vel.y <= 0 && (p.pos.y === 0 || colliders.some(box =>
    Math.abs(p.pos.y - box.max.y) < 1e-6 && overFootprint(p.pos, box)));
  if (p.grounded) p.vel.y = 0;
}
