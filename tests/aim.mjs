import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';

const browser = await chromium.launch({
  executablePath: process.env.CHROME || '/usr/bin/chromium',
  args: ['--no-sandbox', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage({ viewport: { width: 720, height: 405 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (e) => {
  if (e.type() === 'error') errors.push(e.text());
});
try {
  await page.route('**/js/main.js*', async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      body:
        (await response.text()) +
        `
   window.samples=[];
   const updateFX=effects.update.bind(effects);
   effects.update=dt=>{
     updateFX(dt);
     for(const it of effects.items){
       if(!it.anchor || !it.mesh.visible) continue;
       const point=it.anchor.getWorldPosition(new THREE.Vector3());
       const start=it.mesh.isSprite ? it.mesh.position : new THREE.Vector3().fromBufferAttribute(it.mesh.geometry.attributes.position,0);
       window.samples.push({lateral:renderer.camera.worldToLocal(point.clone()).x,type:it.mesh.type,error:point.distanceTo(start),x:state.self.pos.x,z:state.self.pos.z});
     }
   };`,
    });
  });
  await page.addInitScript(() =>
    localStorage.setItem(
      'pfa-settings',
      JSON.stringify({ music: false, vol: 0, quality: 'low', shadow: false })
    )
  );
  await page.goto('http://127.0.0.1:8072/');
  await page.waitForFunction(() => window.__gameState);
  await page.selectOption('#mode-select', 'tdm');
  await page.selectOption('#bot-select', '0');
  await page.click('#offline-btn');
  await page.waitForFunction(() => window.__self?.alive);
  await page.mouse.move(360, 203);
  await page.keyboard.down('d');
  await page.mouse.down();
  await page.waitForFunction(() => window.samples.filter((s) => s.type === 'Line').length >= 3);
  await page.keyboard.up('d');
  await page.keyboard.down('a');
  await page.waitForFunction(() => window.samples.filter((s) => s.type === 'Line').length >= 6);
  await page.mouse.up();
  await page.keyboard.up('a');
  const samples = await page.evaluate(() => window.samples);
  const max = Math.max(...samples.map((s) => s.error));
  const lateral = samples.filter((s) => s.type === 'Sprite').map((s) => s.lateral);
  const drift = Math.max(...lateral) - Math.min(...lateral);
  console.log({ samples: samples.length, max, drift });
  assert(drift < 0.00001);
  assert(samples.some((s) => s.type === 'Sprite'));
  assert(max < 0.00001);
  assert(samples.some((s) => Math.hypot(s.x - samples[0].x, s.z - samples[0].z) > 0.05));
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  console.log(errors);
}
