import * as T from 'three';

const districts = {
  vertex: ['VX   /   TRANSFER', '#de743d'],
  containment: ['C  09   /   ISOLATION', '#daa433'],
  obsidian: ['OB   /   UPPER RING', '#7368ba'],
  foundry: ['F  04   /   CASTING', '#cd4927'],
  hive: ['H  03   /   RESEARCH', '#419569'],
  pit: ['P  01   /   CIRCUIT', '#167ca2'],
  citadel: ['C  17   /   REACTOR', '#345e9c'],
  sanctum: ['S  07   /   ATRIUM', '#92723f'],
  metro: ['M  02   /   PLATFORM', '#117c86'],
};

// A repeated five-metre facade bay. Trim stays on the existing collision plane.
export function facade(map) {
  const [name, accent] = districts[map.id];
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 512;
  const c = canvas.getContext('2d');
  const rect = (color, ...args) => {
    c.fillStyle = color;
    c.fillRect(...args);
  };
  rect('#' + (map.wallColor ?? 0x88929c).toString(16).padStart(6, '0'), 0, 0, 512, 512);
  rect('#16212c', 0, 0, 512, 28);
  rect(accent, 0, 110, 512, 66);
  rect('#263645', 0, 396, 512, 116);
  rect(accent, 0, 398, 512, 8);
  rect('#101921', 0, 486, 512, 26);
  c.fillStyle = 'white';
  c.font = 'bold 26px sans-serif';
  c.fillText(name, 46, 152);
  for (let i = 0; i < 4; i++) {
    rect('#172333', 350 + i * 27, 129, 17, 27);
    rect('#ebeff1', 350 + i * 27, 129, 17, 4);
  }
  if (map.id === 'metro') {
    for (const x of [54, 282]) {
      rect('#233240', x, 196, 175, 137);
      rect('#466173', x + 7, 203, 161, 123);
      rect('#7292a2', x + 7, 203, 161, 22);
    }
  } else {
    for (let i = 0; i < 7; i++) {
      rect('#354049', 344, 248 + i * 13, 112, 7);
      rect('#bec8c4', 344, 255 + i * 13, 112, 2);
    }
    for (let i = 0; i < 5; i++) rect('#d6d5ca', 48 + i * 17, 337, 9, i % 2 ? 20 : 29);
  }
  for (const x of [0, 256, 508]) {
    rect('#171e2666', x, 0, 4, 512);
    rect('#ffffff55', x + 4, 0, 2, 512);
    for (const y of [50, 193, 370, 432]) rect('#17212b', x + 12, y, 6, 6);
  }
  const tex = new T.CanvasTexture(canvas);
  tex.colorSpace = T.SRGBColorSpace;
  tex.wrapS = tex.wrapT = T.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

export function fittings(group, map) {
  const fixtures = [],
    braces = [];
  const dummy = new T.Object3D();
  function record(list, x, y, z, w, h, d, turn = 0) {
    dummy.position.set(x, y, z);
    dummy.rotation.y = turn;
    dummy.scale.set(w, h, d);
    dummy.updateMatrix();
    list.push(dummy.matrix.clone());
  }
  for (const { min: a, max: b, type } of map.colliders) {
    if (type !== 'wall' || b.y - a.y < 2.8) continue;
    const along = b.x - a.x > b.z - a.z;
    const length = along ? b.x - a.x : b.z - a.z;
    const bays = Math.max(1, Math.round(length / 5));
    const width = length / bays;
    if (width < 2) continue;
    for (let i = 0; i < bays; i++) {
      const at = (i + 0.5) * width;
      for (const side of [-1, 1]) {
        const x = along ? a.x + at : side === 1 ? b.x : a.x;
        const z = along ? (side === 1 ? b.z : a.z) : a.z + at;
        if (Math.abs(x) >= map.size.x / 2 || Math.abs(z) >= map.size.z / 2) continue;
        const turn = along ? 0 : Math.PI / 2;
        record(braces, x, b.y - 0.15, z, width, 0.25, 0.15, turn);
        record(braces, x, a.y + 0.21, z, width, 0.36, 0.09, turn);
        record(
          braces,
          along ? x - width / 2 : x,
          (a.y + b.y) / 2,
          along ? z : z - width / 2,
          0.13,
          b.y - a.y,
          0.12,
          turn
        );
        if (i % 2 === 0) record(fixtures, x, b.y - 0.36, z, 1.65, 0.075, 0.14, turn);
      }
    }
  }
  function instances(list, material) {
    if (!list.length) return;
    const mesh = new T.InstancedMesh(new T.BoxGeometry(), material, list.length);
    list.forEach((matrix, i) => mesh.setMatrixAt(i, matrix));
    mesh.userData.detail = true;
    group.add(mesh);
  }
  instances(braces, new T.MeshStandardMaterial({ color: 0x34414d, roughness: 0.48, metalness: 0.52 }));
  instances(
    fixtures,
    new T.MeshStandardMaterial({ color: 0xffedce, emissive: 0xffe5bf, emissiveIntensity: 1.3 })
  );
}

// Silhouettes beyond the perimeter, or above reachable indoor headroom.
export function landmarks(group, map) {
  const structure = new T.Group();
  const alloy = new T.MeshStandardMaterial({ color: 0x3b4a58, roughness: 0.56, metalness: 0.4 });
  const panel = new T.MeshStandardMaterial({ color: 0x91a1aa, roughness: 0.8 });
  const stripe = new T.MeshStandardMaterial({ color: districts[map.id][1], roughness: 0.42 });
  const snow = new T.MeshStandardMaterial({ color: 0xeaf6ff });
  const lamp = new T.MeshStandardMaterial({ color: 0xffedcf, emissive: 0xffdaa5, emissiveIntensity: 1.45 });
  function put(geometry, material, x, y, z, rx = 0, rz = 0) {
    const m = new T.Mesh(geometry, material);
    m.position.set(x, y, z);
    m.rotation.set(rx, 0, rz);
    structure.add(m);
  }
  function column(x, z, r, h, profile) {
    const curve = profile.map(([u, v]) => new T.Vector2(u * r, v * h));
    put(new T.LatheGeometry(curve, 28), panel, x, 0, z);
    put(new T.CylinderGeometry(r * 0.92, r * 0.92, 0.7, 28), stripe, x, h * 0.84, z);
  }
  const rim = map.size.z / 2 + 8;
  for (const side of [-1, 1]) {
    const z = side * rim;
    switch (map.id) {
      case 'foundry':
      case 'containment': {
        const stack = map.id === 'foundry';
        for (let i = -1; i <= 1; i++) {
          const h = stack ? 24 - 5 * Math.abs(i) : 17;
          column(
            i * 11,
            z,
            stack ? 2 : 4,
            h,
            stack
              ? [
                  [1, 0],
                  [0.98, 0.2],
                  [0.72, 0.8],
                  [0.81, 0.96],
                  [0.9, 1],
                  [0.62, 1],
                  [0.61, 0.85],
                ]
              : [
                  [1, 0],
                  [0.78, 0.35],
                  [0.68, 0.67],
                  [0.8, 0.96],
                  [0.84, 1],
                  [0.7, 1],
                  [0.59, 0.66],
                ]
          );
          put(new T.TorusGeometry(stack ? 1.8 : 3.35, 0.13, 6, 32), alloy, i * 11, h, z, Math.PI / 2);
        }
        break;
      }
      case 'metro':
        for (const x of [-3, 3]) {
          put(new T.CylinderGeometry(0.09, 0.09, 49, 10), alloy, x, 6.52, 0, Math.PI / 2);
          for (let i = -2; i <= 2; i++) put(new T.BoxGeometry(0.3, 0.14, 5), lamp, x, 6.39, i * 10);
        }
        break;
      case 'hive':
        for (const x of [-15, 0, 15]) {
          put(new T.TorusGeometry(2.6, 0.19, 8, 6), alloy, x, 5.85, side * 15, Math.PI / 2);
          put(new T.TorusGeometry(2.36, 0.07, 6, 6), lamp, x, 5.8, side * 15, Math.PI / 2);
        }
        break;
      case 'sanctum':
        for (let i = -3; i <= 3; i++) {
          const h = 18 + ((i * i * 7 + 11) % 15);
          put(new T.ConeGeometry(18, h, 6), panel, i * 17, h / 2, z * 1.75, 0, i * 0.065);
          put(new T.ConeGeometry(7.3, h * 0.42, 6), snow, i * 17, h * 0.8, z * 1.75, 0, i * 0.065);
        }
        break;
      case 'pit':
        for (const x of [-18, 18]) {
          for (const dx of [-0.8, 0.8]) put(new T.CylinderGeometry(0.12, 0.32, 12, 8), alloy, x + dx, 6, z);
          put(new T.BoxGeometry(6, 2, 0.65), alloy, x, 12, z);
          for (let i = -2; i <= 2; i++)
            put(
              new T.CylinderGeometry(0.44, 0.51, 0.55, 12),
              lamp,
              x + i * 1.08,
              12,
              z - side * 0.34,
              Math.PI / 2
            );
        }
        break;
      case 'obsidian':
        for (let i = -4; i <= 4; i++)
          put(new T.ConeGeometry(6, 16 + ((i * i) % 7), 5), alloy, i * 9, 6, z, 0, 0.25 * side);
        break;
      case 'citadel':
        for (const x of [-16, 16]) {
          column(x, z, 4, 21, [
            [1, 0],
            [1, 0.6],
            [0.75, 0.76],
            [0.75, 0.96],
            [0.5, 1],
            [0, 1],
          ]);
          for (const y of [14, 16, 19])
            put(new T.TorusGeometry(3.8, 0.22, 8, 24), stripe, x, y, z, Math.PI / 2);
          put(new T.CylinderGeometry(0.1, 0.35, 8, 8), alloy, x, 24, z);
        }
        break;
      case 'vertex':
        for (const x of [-18, 18]) put(new T.BoxGeometry(1, 12, 1), stripe, x, 6, z);
        for (const y of [10, 13]) put(new T.BoxGeometry(39, 0.45, 0.5), alloy, 0, y, z);
        for (let i = -8; i <= 8; i++)
          put(new T.BoxGeometry(0.21, 3.7, 0.26), stripe, i * 2.15, 11.5, z, 0, i % 2 ? 0.62 : -0.62);
        break;
    }
    if (map.id === 'metro') break;
  }
  structure.userData.detail = true;
  group.add(structure);
  return structure;
}
