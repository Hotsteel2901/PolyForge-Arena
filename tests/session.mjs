import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
const browser = await chromium.launch({
  executablePath: process.env.CHROME || '/usr/bin/chromium',
  args: [
    '--no-sandbox',
    '--enable-unsafe-swiftshader',
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding',
  ],
});
const errors = [];
try {
  const context = await browser.newContext({
    viewport: { width: 760, height: 420 },
    hasTouch: true,
    isMobile: true,
  });
  await context.addInitScript(() =>
    localStorage.setItem(
      'pfa-settings',
      JSON.stringify({ music: false, vol: 0, quality: 'low', shadow: false })
    )
  );
  async function connect(code) {
    const p = await context.newPage();
    p.on('pageerror', (e) => errors.push(e.message));
    p.on('console', (e) => {
      if (e.type() === 'error') errors.push(e.text());
    });
    await p.goto(process.argv[2] || 'http://localhost:8072/?mods=all');
    await p.selectOption('#relay-select', 'local');
    await p.selectOption('#bot-select', '0');
    await p.selectOption('#mode-select', code ? 'tdm' : 'sniper');
    if (code) await p.fill('#room-input', code);
    await p.click('#connect-btn');
    await p.waitForFunction(
      () => window.__joinResult && window.__touchDebug?.ready && window.__self?.alive,
      null,
      { timeout: 60000 }
    );
    const state = await p.evaluate(() => [
      window.__joinResult,
      window.__gameState(),
      window.__snapW,
      window.__zombieCatalog().map((x) => x.id),
    ]);
    console.log(state);
    assert.equal(state[0].isHost, !code);
    assert.equal(state[1].mode, 'sniper');
    assert.equal(state[2], 'longshot');
    assert(state[3].includes('cryo_gun'));
    return p;
  }
  const host = await connect();
  const client = await connect(await host.evaluate(() => window.__joinResult.roomId));
  await host.waitForFunction(() => window.__roomState().alive === 2);
  for (const player of [client, host]) {
    await player.tap('#pause-btn');
    await player.waitForSelector('#resume-btn');
    assert.equal(await player.textContent('.pause-title'), '对局菜单');
    const time = await host.evaluate(() => window.__roomState().time);
    await host.waitForFunction((t) => window.__roomState().time > t && !window.__roomState().paused, time);
    await player.tap('#resume-btn');
  }
  console.log('client and host menus leave the online clock running');
  await client.tap('#jump-btn');
  await client.tap('#ads-btn');
  await client.screenshot({ path: 'shots/mobile/online.jpg' });
  const cdp = await context.newCDPSession(client);
  const touch = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
  await touch('touchStart', [
    { x: 90, y: 325, id: 1 },
    { x: 442, y: 180, id: 2 },
  ]);
  await touch('touchMove', [
    { x: 90, y: 247, id: 1 },
    { x: 468, y: 160, id: 2 },
  ]);
  await touch('touchCancel', []);
  const result = await client.evaluate(() => [
    window.__touchDebug,
    window.__input.mvTouch,
    window.__input.fire,
  ]);
  console.log(result);
  assert(result[0].joyMoves && result[0].lookMoves && result[0].jump && result[0].ads);
  assert(!result[1].some(Boolean) && !result[2]);
  await client.setViewportSize({ width: 390, height: 844 });
  await client.screenshot({ path: 'shots/mobile/online-portrait.jpg' });
  await client.evaluate(() => window.dispatchEvent(new Event('blur')));
  assert.equal(await client.evaluate(() => window.__input.ads), false);
} finally {
  await browser.close();
  console.log(errors);
  assert.equal(errors.length, 0);
}
