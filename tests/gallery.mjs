import { chromium } from 'playwright-core';
import { mkdirSync, writeFileSync } from 'node:fs';
const dir = process.argv[3] || 'shots/reforged';
mkdirSync(dir, { recursive: true });
const browser = await chromium.launch({
  executablePath: process.env.CHROME || '/usr/bin/chromium',
  args: ['--no-sandbox', '--enable-unsafe-swiftshader'],
});
try {
  const page = await browser.newPage();
  page.on('pageerror', (e) => {
    console.error(e);
    process.exitCode = 1;
  });
  await page.goto(process.argv[2] || 'http://localhost:8072');
  for (const kind of ['models', 'maps']) {
    const result = await page.evaluate(async (kind) => {
      const T = await import('three');
      const { buildViewmodel, buildPlayer } = await import('./js/models.js');
      const { buildMapMesh } = await import('./js/maps.js');
      const { MAPS } = await import('./shared/maps/index.js');
      const maps = kind === 'maps',
        w = maps ? 480 : 360,
        h = maps ? 280 : 212;
      const ids = maps
        ? Object.keys(MAPS)
        : [
            'k9',
            'vx9',
            'arc17',
            'warden',
            'longshot',
            'bruiser',
            'fang',
            'thunder',
            'zclaw',
            'cryo_gun',
            'railgun',
            'energy_rifle',
            'plasma_shotgun',
            'CT',
            'T',
            'zombie',
            'hunter',
            'king',
            'servant',
          ];
      const renderer = new T.WebGLRenderer({ antialias: true });
      renderer.setSize(w, h);
      const board = document.createElement('canvas'),
        ctx = board.getContext('2d');
      board.width = w * (maps ? 3 : 4);
      board.height = h * (maps ? 3 : 5);
      const counts = {};
      for (const [i, id] of ids.entries()) {
        const scene = new T.Scene(),
          cam = new T.PerspectiveCamera(maps ? 70 : 34, w / h, 0.01, 220);
        scene.background = new T.Color(maps ? MAPS[id].sky.bottom : 0x293848);
        scene.add(new T.HemisphereLight(0xfffaff, 0xb1c2da, 1.65));
        const light = new T.DirectionalLight(0xfff2de, 2.3);
        light.position.set(-3, 6, 2);
        scene.add(light);
        const obj = maps
          ? buildMapMesh(MAPS[id], 'koth')
          : i >= 13
            ? buildPlayer({
                team: i === 14 ? 2 : 1,
                zombie: [15, 17, 18].includes(i),
                form: Math.max(0, i - 15),
              })
            : buildViewmodel(id);
        scene.add(obj);
        if (maps) {
          const m = MAPS[id],
            p = (m.spawns.CT || m.spawns.HUMAN)[0];
          cam.position.set(p.x, p.y + 1.62, p.z);
          const goal = m.hill?.pos || { x: 0, y: 0, z: 0 };
          cam.lookAt(goal.x, goal.y + 0.8, goal.z);
        } else {
          const box = new T.Box3().setFromObject(obj),
            center = box.getCenter(new T.Vector3()),
            size = box.getSize(new T.Vector3());
          const dir = i >= 13 ? new T.Vector3(-0.6, 0.24, -1) : new T.Vector3(-1, 0.37, 0.48);
          cam.position
            .copy(center)
            .addScaledVector(dir.normalize(), Math.max(size.y * 1.95, size.z * 1.23, size.x * 1.52));
          cam.lookAt(center);
        }
        renderer.render(scene, cam);
        counts[id] = renderer.info.render.calls;
        const x = (i * w) % board.width,
          y = Math.floor((i * w) / board.width) * h;
        ctx.drawImage(renderer.domElement, x, y);
        ctx.fillStyle = '#101921';
        ctx.fillRect(x, y, 136, 23);
        ctx.fillStyle = '#ffcd84';
        ctx.font = '14px monospace';
        ctx.fillText(id, x + 8, y + 16);
      }
      renderer.dispose();
      return [board.toDataURL('image/jpeg', 0.93), counts];
    }, kind);
    writeFileSync(dir + '/' + kind + '.jpg', Buffer.from(result[0].split(',')[1], 'base64'));
    console.log(kind, result[1]);
  }
} finally {
  await browser.close();
}
