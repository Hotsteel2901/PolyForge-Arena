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
   window.trackJump=()=>{
     const room=net.host.room, player=room.players.get(state.selfId);
     const initial=player.pos.y;
     window.stats={peak:0,jumps:0,landings:0};
     room.on('tick',()=>{
       const h=player.pos.y-initial;
       if(h>0 && !stats.air) stats.jumps++;
       if(h===0 && stats.air) stats.landings++;
       stats.air=h>0;
       stats.peak=Math.max(stats.peak,h);
     });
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
  await page.evaluate(() => window.trackJump());
  await page.keyboard.down('Space');
  await page.waitForFunction(() => window.stats.landings === 1);
  // 模拟按住空格时的系统重复按键，再松开重按。
  await page.keyboard.down('Space');
  await page.waitForTimeout(900);
  const first = await page.evaluate(() => window.stats);
  assert.equal(first.jumps, 1);
  assert(Math.abs(first.peak - 0.784) < 0.004);
  await page.keyboard.up('Space');
  await page.keyboard.press('Space');
  await page.waitForFunction(() => window.stats.landings >= 2);
  console.log(await page.evaluate(() => window.stats));
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
