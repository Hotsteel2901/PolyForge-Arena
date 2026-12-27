// 特效：弹道、火花、血液、爆炸、烟雾、弹壳、枪口焰。对象池式管理。

import * as THREE from 'three';

export class Effects {
  constructor(scene, camera) {
    this.scene = scene;
    this.camera = camera;
    this.items = [];
    this.maxItems = 420;
    this.muzzleTimer = null;
    this.anchorPoint = new THREE.Vector3();
    this._flashTex = null;
    this.muzzleLight = new THREE.PointLight(0xffb45e, 0, 9, 2);
    this.scene.add(this.muzzleLight);
  }

  release(item){
    const mesh=item.mesh;
    item.onDone?.(item);
    mesh.removeFromParent();
    if(mesh.geometry!==this._decalGeo && !mesh.isSprite) mesh.geometry?.dispose();
    if(mesh.material!==this._decalMat) mesh.material?.dispose();
  }

  clear(){
    clearTimeout(this.muzzleTimer);
    this.muzzleLight.intensity=0;
    for(const item of this.items) this.release(item);
    this.items.length=0;
  }

  _add(mesh, life, opts = {}) {
    while (this.items.length >= this.maxItems) {
      const old = this.items.shift();
      this.release(old);
    }
    const item = {
      mesh,
      anchor: opts.anchor,
      fresh: !!opts.anchor,
      life,
      maxLife: life,
      vel: opts.vel || null,
      grav: opts.grav ?? false,
      grow: opts.grow ?? 0,
      fade: opts.fade ?? false,
      spin: opts.spin || null,
      onDone: opts.onDone || null,
      userData: opts.userData || {},
    };
    this.items.push(item);
    this.scene.add(mesh);
  }

  update(dt) {
    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i];
      if (it.fresh) it.fresh = false;
      else it.life -= dt;
      if (it.life <= 0) {
        this.release(it);
        this.items.splice(i, 1);
        continue;
      }
      if (it.anchor) {
        // The near endpoint follows the animated barrel, the world impact stays fixed.
        it.mesh.visible = !!it.anchor.parent?.visible;
        if (it.mesh.visible) {
          const pos = it.anchor.getWorldPosition(this.anchorPoint);
          if (it.mesh.isSprite) {
            it.mesh.position.copy(pos);
            this.muzzleLight.position.copy(pos);
          } else {
            const vertices = it.mesh.geometry.attributes.position;
            vertices.setXYZ(0, pos.x, pos.y, pos.z);
            vertices.needsUpdate = true;
          }
        }
      }
      if (it.vel) {
        it.mesh.position.x += it.vel.x * dt;
        it.mesh.position.y += it.vel.y * dt;
        it.mesh.position.z += it.vel.z * dt;
        if (it.grav) it.vel.y -= 12 * dt;
      }
      if (it.grow) {
        const s = it.mesh.scale.x + it.grow * dt;
        it.mesh.scale.set(s, s, s);
      }
      if (it.spin) it.mesh.rotation.x += it.spin * dt;
      if (it.fade && it.mesh.material) {
        it.mesh.material.opacity = Math.max(0, (it.life / it.maxLife) * (it.userData.opacity ?? 1));
      }
    }
  }

  muzzle(anchor) {
    const sprite = this._flashSprite();
    sprite.position.copy(anchor.getWorldPosition(new THREE.Vector3()));
    sprite.scale.set(0.28, 0.28, 1);
    this._add(sprite, 0.06, { anchor, fade: true, userData: { opacity: 0.9 } });
    this.muzzleLight.position.copy(sprite.position);
    this.muzzleLight.intensity = 14;
    clearTimeout(this.muzzleTimer);
    this.muzzleTimer = setTimeout(() => {
      if (this.muzzleLight.intensity > 1) this.muzzleLight.intensity = 0;
    }, 40);
  }

  // 枪口焰贴图缓存：避免每次开火都新建 canvas + CanvasTexture
  _flashTexture() {
    if (!this._flashTex) {
      const c = document.createElement('canvas');
      c.width = 64;
      c.height = 64;
      const ctx = c.getContext('2d');
      const g = ctx.createRadialGradient(32, 32, 1, 32, 32, 32);
      g.addColorStop(0, 'rgba(255,255,220,1)');
      g.addColorStop(0.35, 'rgba(255,190,80,0.8)');
      g.addColorStop(1, 'rgba(255,120,30,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 64, 64);
      this._flashTex = new THREE.CanvasTexture(c);
    }
    return this._flashTex;
  }

  _flashSprite() {
    return new THREE.Sprite(new THREE.SpriteMaterial({
      map: this._flashTexture(),
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      transparent: true,
    }));
  }

  // 远端点位的枪口焰（他人开火）：只有贴图与短促光源，不带弹壳
  muzzleAt(pos, dir = null, scale = 0.26) {
    const sprite = this._flashSprite();
    sprite.position.set(pos.x, pos.y, pos.z);
    sprite.scale.set(scale, scale, 1);
    this._add(sprite, 0.06, { fade: true, userData: { opacity: 0.85 } });
    // 沿枪口方向的短烟柱：让远处的开火点更"有体积"，而不是一个纯发光点
    if (dir) {
      for (let i = 0; i < 2; i++) {
        const s = new THREE.Mesh(
          new THREE.SphereGeometry(0.06 + Math.random() * 0.04, 6, 5),
          new THREE.MeshBasicMaterial({ color: 0x8a8578, transparent: true, opacity: 0.22 })
        );
        s.position.set(pos.x + dir.x * 0.16 * i, pos.y + dir.y * 0.16 * i, pos.z + dir.z * 0.16 * i);
        this._add(s, 0.35, {
          vel: { x: dir.x * 1.4, y: 0.5, z: dir.z * 1.4 },
          grow: 1.1,
          fade: true,
          userData: { opacity: 0.22 },
        });
      }
    }
  }

  // 粗光束：磁轨 / 能量武器的贯穿弹道，用细圆柱代替 1px 线段，视觉上更"重"
  beam(from, to, color = 0x7fe0ff, radius = 0.035) {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const dz = to.z - from.z;
    const len = Math.hypot(dx, dy, dz) || 0.01;
    const geo = new THREE.CylinderGeometry(radius, radius * 0.6, len, 6, 1, true);
    const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    }));
    mesh.position.set(from.x + dx / 2, from.y + dy / 2, from.z + dz / 2);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(dx / len, dy / len, dz / len));
    this._add(mesh, 0.12, { fade: true, userData: { opacity: 0.85 } });
  }

  // 弹孔贴花：贴合命中面（用入射方向当法线），共享几何/材质，靠对象池自然回收
  decal(pos, dir = { x: 0, y: 0, z: 1 }) {
    if (!this._decalGeo) {
      this._decalGeo = new THREE.PlaneGeometry(0.17, 0.17);
      const c = document.createElement('canvas');
      c.width = 32;
      c.height = 32;
      const ctx = c.getContext('2d');
      const grd = ctx.createRadialGradient(16, 16, 1, 16, 16, 15);
      grd.addColorStop(0, 'rgba(8,8,8,0.95)');
      grd.addColorStop(0.45, 'rgba(20,18,16,0.65)');
      grd.addColorStop(1, 'rgba(20,18,16,0)');
      ctx.fillStyle = grd;
      ctx.fillRect(0, 0, 32, 32);
      this._decalTex = new THREE.CanvasTexture(c);
      this._decalMat = new THREE.MeshBasicMaterial({
        map: this._decalTex,
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -3,
        polygonOffsetUnits: -3,
      });
    }
    const m = new THREE.Mesh(this._decalGeo, this._decalMat);
    m.position.set(pos.x, pos.y, pos.z);
    m.lookAt(pos.x + dir.x, pos.y + dir.y, pos.z + dir.z);
    m.rotateZ(Math.random() * Math.PI * 2);
    this._add(m, 26, {});
  }

  // 换弹时掉落的弹匣：短促下落 + 旋转，比"枪身抖一下"更能说明在换弹
  magDrop(pos) {
    const m = new THREE.Mesh(
      new THREE.BoxGeometry(0.05, 0.14, 0.08),
      new THREE.MeshStandardMaterial({ color: 0x2f343a, metalness: 0.4, roughness: 0.5 })
    );
    m.position.set(pos.x, pos.y, pos.z);
    this._add(m, 1.1, {
      vel: { x: 0.7, y: -0.6, z: 0.15 },
      grav: true,
      spin: 5 + Math.random() * 4,
    });
  }

  localTracer(anchor, to) {
    const from = anchor.getWorldPosition(new THREE.Vector3());
    const end = new THREE.Vector3(to.x, to.y, to.z);
    const forward = this.camera.getWorldDirection(new THREE.Vector3());
    // At point-blank range the muzzle may extend through the hit surface.
    if (end.sub(from).dot(forward) <= 0) return;
    this.tracer(from, to, 0xffdfa2, anchor);
  }

  tracer(from, to, color = 0xa8d8ff, anchor = null) {
    const geo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(from.x, from.y, from.z),
      new THREE.Vector3(to.x, to.y, to.z),
    ]);
    const line = new THREE.Line(geo, new THREE.LineBasicMaterial({
      color,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }));
    if (anchor) line.frustumCulled = false;
    this._add(line, 0.07, { anchor, fade: true, userData: { opacity: 0.85 } });
  }

  // 近战挥砍轨迹：一段短促的弧形划痕（匕首偏白、尸爪偏绿），取代直线弹道。
  slash(from, to, isClaw = false) {
    const color = isClaw ? 0x9fe07a : 0xd8e8ff;
    // 以命中点为圆心，在视线方向上生成一段圆弧
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const dz = to.z - from.z;
    const len = Math.hypot(dx, dy, dz) || 1;
    const fx = dx / len, fy = dy / len, fz = dz / len;
    // 构造与视线垂直的两个基向量
    const upx = 0, upy = 1, upz = 0;
    let rx = fy * upz - fz * upy;
    let ry = fz * upx - fx * upz;
    let rz = fx * upy - fy * upx;
    const rl = Math.hypot(rx, ry, rz) || 1;
    rx /= rl; ry /= rl; rz /= rl;
    const ux = ry * fz - rz * fy;
    const uy = rz * fx - rx * fz;
    const uz = rx * fy - ry * fx;
    const radius = isClaw ? 0.85 : 0.7;
    const span = isClaw ? 1.5 : 1.15;
    const segs = 10;
    const pts = [];
    // 弧线中心略微在视线前方，形成从右上到左下的劈砍感
    const cx = from.x + fx * radius * 1.35;
    const cy = from.y + fy * radius * 1.35;
    const cz = from.z + fz * radius * 1.35;
    for (let i = 0; i <= segs; i++) {
      const a = -span / 2 + (span * i) / segs;
      const sx = Math.cos(a) * rx + Math.sin(a) * ux;
      const sy = Math.cos(a) * ry + Math.sin(a) * uy;
      const sz = Math.cos(a) * rz + Math.sin(a) * uz;
      pts.push(new THREE.Vector3(cx + sx * radius, cy + sy * radius, cz + sz * radius));
    }
    const geo = new THREE.BufferGeometry().setFromPoints(pts);
    const line = new THREE.Line(geo, new THREE.LineBasicMaterial({
      color,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }));
    this._add(line, isClaw ? 0.12 : 0.1, { fade: true, userData: { opacity: 0.9 } });
  }

  impact(pos, kind = 'spark') {
    const color = kind === 'blood' ? 0xb41f1f
      : kind === 'heal' ? 0x59e89a
        : kind === 'dust' ? 0xbfb6a2
          : 0xffd27a;
    const count = kind === 'blood' ? 10 : kind === 'dust' ? 6 : 8;
    for (let i = 0; i < count; i++) {
      const m = new THREE.Mesh(
        new THREE.SphereGeometry(0.022, 5, 4),
        new THREE.MeshBasicMaterial({ color })
      );
      m.position.set(pos.x, pos.y, pos.z);
      const dir = new THREE.Vector3(
        (Math.random() - 0.5) * 2,
        Math.random() * 1.6 + 0.2,
        (Math.random() - 0.5) * 2
      ).normalize();
      this._add(m, 0.35, {
        vel: dir.multiplyScalar(2 + Math.random() * 2.5),
        grav: kind === 'blood',
        fade: true,
        userData: { opacity: 0.95 },
      });
    }
  }

  shell(pos, dir) {
    const m = new THREE.Mesh(
      new THREE.BoxGeometry(0.018, 0.018, 0.04),
      new THREE.MeshStandardMaterial({ color: 0xd8a23f, metalness: 0.8, roughness: 0.3 })
    );
    m.position.set(pos.x, pos.y, pos.z);
    this._add(m, 0.8, {
      vel: {
        x: dir.x * (1 + Math.random()) + (Math.random() - 0.5),
        y: 1.6 + Math.random() * 0.7,
        z: dir.z * (1 + Math.random()) + (Math.random() - 0.5),
      },
      grav: true,
      spin: 8 + Math.random() * 6,
    });
  }

  explosion(pos) {
    const flash = new THREE.Mesh(
      new THREE.SphereGeometry(0.5, 14, 10),
      new THREE.MeshBasicMaterial({ color: 0xfff2b0, transparent: true, opacity: 0.95 })
    );
    flash.position.set(pos.x, pos.y + 0.3, pos.z);
    this._add(flash, 0.22, { grow: 18, fade: true, userData: { opacity: 0.95 } });
    const light = new THREE.PointLight(0xffa63d, 300, 26, 2);
    light.position.set(pos.x, pos.y + 1, pos.z);
    this._add(light, 0.3, {
      onDone: (it) => { it.mesh.intensity = 0; },
      userData: { light: true },
    });
    // 冲击环
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.6, 0.75, 32),
      new THREE.MeshBasicMaterial({ color: 0xffe0a0, transparent: true, opacity: 0.8, side: THREE.DoubleSide })
    );
    ring.position.set(pos.x, pos.y + 0.2, pos.z);
    ring.rotation.x = -Math.PI / 2;
    this._add(ring, 0.3, { grow: 30, fade: true, userData: { opacity: 0.8 } });
    // 烟雾
    for (let i = 0; i < 7; i++) {
      const s = new THREE.Mesh(
        new THREE.SphereGeometry(0.4, 8, 6),
        new THREE.MeshBasicMaterial({ color: 0x3a3a34, transparent: true, opacity: 0.32 })
      );
      s.position.set(pos.x + (Math.random() - 0.5) * 0.5, pos.y + 0.3, pos.z + (Math.random() - 0.5) * 0.5);
      this._add(s, 1.1, {
        vel: { x: (Math.random() - 0.5) * 1.4, y: 1.2 + Math.random() * 1.6, z: (Math.random() - 0.5) * 1.4 },
        grow: 1.4,
        fade: true,
        userData: { opacity: 0.32 },
      });
    }
  }

  plantBeacon(pos) {
    const sprite = this._flashSprite();
    sprite.position.set(pos.x, pos.y + 1.6, pos.z);
    sprite.scale.set(1.6, 1.6, 1);
    sprite.material.color.setHex(0xff5533);
    this._add(sprite, 1.6, { fade: true, userData: { opacity: 0.5 } });
  }
}
