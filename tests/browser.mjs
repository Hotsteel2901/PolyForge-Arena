import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';
const dir = process.argv[3] || 'shots/reforged';
mkdirSync(dir, { recursive: true });
const browser = await chromium.launch({
  executablePath: process.env.CHROME || '/usr/bin/chromium',
  args: ['--no-sandbox', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (e) => {
  if (e.type() === 'error') errors.push(e.text());
});
try {
  await page.addInitScript(() =>
    localStorage.setItem('pfa-settings', JSON.stringify({ music: false, vol: 0 }))
  );
  page.setDefaultTimeout(60000);
  await page.goto(process.argv[2] || 'http://localhost:8072');
  await page.waitForFunction(() => window.__gameState);
  const shot = (name) => page.screenshot({ path: dir + '/' + name + '.jpg', quality: 88 });
  await shot('menu');
  await page.selectOption('#mode-select', 'tdm');
  await page.selectOption('#bot-select', '0');
  await page.click('#offline-btn');
  await page.waitForFunction(() => window.__selfWeaponId());
  await page.waitForTimeout(900);
  await shot('game');
  console.log(await page.evaluate(() => [window.__gameState(), window.__selfWeaponId(), window.__self]));
  await page.keyboard.down('w');
  await page.keyboard.press('Space');
  await page.mouse.move(480, 270);
  await page.mouse.down();
  await page.waitForFunction(() => window.__shotsByWeapon?.arc17 > 0);
  await page.mouse.up();
  await page.keyboard.up('w');
  await page.keyboard.press('r');
  await page.waitForTimeout(600);
  await shot('reload');
  console.log(await page.evaluate(() => [window.__shotsByWeapon, window.__self]));
  await page.keyboard.press('2');
  await page.waitForFunction(() => window.__snapW === 'k9');
  console.log('sidearm confirmed');
  await page.keyboard.press('q');
  await page.waitForFunction(() => window.__snapW === 'arc17');
  const frames = await page.evaluate(async () => {
    const samples = [];
    let start = performance.now();
    for (let i = 0; i < 12; i++) {
      await new Promise(requestAnimationFrame);
      const now = performance.now();
      samples.push(now - start);
      start = now;
    }
    return samples;
  });
  console.log('frame ms', frames);
  for (const quality of ['low', 'medium', 'high', 'ultra']) {
    await page.evaluate((q) => {
      const el = document.querySelector('#set-quality');
      el.value = q;
      el.dispatchEvent(new Event('change'));
    }, quality);
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
    );
    await shot(quality);
  }
  await page.evaluate(() => {
    const el = document.querySelector('#set-quality');
    el.value = 'low';
    el.dispatchEvent(new Event('change'));
  });
  for (const id of [
    'vertex',
    'containment',
    'obsidian',
    'foundry',
    'hive',
    'citadel',
    'sanctum',
    'metro',
    'pit',
  ]) {
    const count = await page.evaluate(async (id) => {
      if (!window.__debugMap(id)) throw Error(id);
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      return window.__sceneChildren();
    }, id);
    console.log(id, count);
  }
} finally {
  console.log(errors);
  await browser.close();
  if (errors.length) process.exitCode = 1;
}
