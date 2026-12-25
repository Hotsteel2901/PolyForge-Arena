import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
const browser = await chromium.launch({
  executablePath: process.env.CHROME || '/usr/bin/chromium',
  args: ['--no-sandbox', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage({ viewport: { width: 800, height: 450 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.stack));
page.on('console', (e) => {
  if (e.type() === 'error') errors.push(e.text());
});
try {
  // Only expose the host inside this Playwright context.
  await page.route('**/js/main.js*', async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, body: (await response.text()) + '\nwindow.qaRoom=()=>net.host?.room;' });
  });
  await page.addInitScript(() =>
    localStorage.setItem(
      'pfa-settings',
      JSON.stringify({ quality: 'low', shadow: false, music: false, vol: 0 })
    )
  );
  page.setDefaultTimeout(60000);
  await page.goto(process.argv[2] || 'http://localhost:8072');
  await page.waitForFunction(() => window.__gameState);
  await page.selectOption('#mode-select', 'koth');
  await page.selectOption('#bot-select', '8');
  await page.click('#offline-btn');
  await page.waitForFunction(() => window.__self?.alive && window.qaRoom().time > 3);
  await page.screenshot({ path: 'shots/reforged/combat.jpg' });
  const outcome = await page.evaluate(async () => {
    const { damagePlayer } = await import('/host/player.js');
    const room = window.qaRoom();
    const me = room.players.get(window.__gameState().selfId);
    const rival = [...room.players.values()].find((p) => p.team !== me.team && p.alive);
    for (const p of [me, rival]) p.spawnProtectUntil = 0;
    const kills = me.kills;
    damagePlayer(room, me, rival, 500, { weapon: 'arc17' });
    const second = [...room.players.values()].find((p) => p.team !== me.team && p.alive);
    damagePlayer(room, second, me, 500, { weapon: 'arc17' });
    return [room.mode, room.countBots(), me.kills - kills, me.alive, me.respawnAt > room.time];
  });
  console.log(outcome);
  assert.deepEqual(outcome, ['koth', 8, 1, false, true]);
  await page.waitForFunction(() => window.__self?.alive === false);
  await page.screenshot({ path: 'shots/reforged/death.jpg' });
  await page.waitForFunction(() => window.__self?.alive);
  console.log('respawn confirmed');
  assert(
    await page.evaluate(
      () =>
        document.querySelector('#killfeed').getBoundingClientRect().bottom <
        document.querySelector('#bottom-right').getBoundingClientRect().top
    )
  );
  await page.evaluate(() => {
    window.qaRoom().core.timeLeft = 0.15;
  });
  await page.waitForFunction(() => document.querySelector('#banner-title').textContent.includes('比赛结束'));
  console.log(await page.textContent('#banner-sub'));
  await page.screenshot({ path: 'shots/reforged/round.jpg' });
  await page.reload();
  await page.waitForFunction(() => window.__gameState);
  await page.selectOption('#mode-select', 'zombie');
  await page.click('#offline-btn');
  await page.waitForFunction(() => window.__self?.alive);
  await page.evaluate(async () => {
    const { respawnZombie } = await import('/host/player.js');
    const room = window.qaRoom();
    const me = room.players.get(window.__gameState().selfId);
    me.isZombie = true;
    respawnZombie(room, me);
  });
  await page.waitForFunction(() => window.__snapW === 'zclaw');
  await page.keyboard.press('f');
  await page.waitForFunction(() => {
    const r = window.qaRoom();
    return r.players.get(window.__gameState().selfId).skillReadyAt > r.time;
  });
  console.log('F boost confirmed');
  await page.screenshot({ path: 'shots/reforged/zombie.jpg' });
} finally {
  await browser.close();
  console.log(errors);
  assert.equal(errors.length, 0);
}
