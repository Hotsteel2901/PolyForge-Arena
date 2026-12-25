import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
const browser = await chromium.launch({
  executablePath: process.env.CHROME || '/usr/bin/chromium',
  args: ['--no-sandbox', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage({ viewport: { width: 812, height: 375 }, isMobile: true, hasTouch: true });
const errors = [];
page.on('pageerror', (e) => errors.push(e.stack));
page.on('console', (e) => {
  if (e.type() === 'error') errors.push(e.text());
});
const shot = (name) => page.screenshot({ path: 'shots/mobile/' + name + '.jpg', quality: 90 });
try {
  await page.addInitScript(() => {
    localStorage.setItem(
      'pfa-settings',
      JSON.stringify({ quality: 'low', shadow: false, music: false, vol: 0 })
    );
    Object.defineProperty(document, 'exitPointerLock', { value: undefined });
  });
  page.setDefaultTimeout(30000);
  await page.goto('http://127.0.0.1:8072/');
  await page.waitForFunction(() => window.__gameState);
  await page.selectOption('#mode-select', 'tdm');
  await page.selectOption('#bot-select', '0');
  await page.tap('#offline-btn');
  await page.waitForFunction(() => window.__self?.alive && window.__roomState().time > 2);
  const hit = await page.locator('#pause-btn').evaluate((b) => {
    const r = b.getBoundingClientRect();
    return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2).id;
  });
  console.log('pause hit:', hit);
  await shot('landscape');
  assert.equal(hit, 'pause-btn');
  const cdp = await page.context().newCDPSession(page);
  const touch = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
  const center = (id, n) =>
    page.locator(id).evaluate((el, id) => {
      const r = el.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2, id };
    }, n);
  const joy = await center('#joy-base', 1);
  const fire = await center('#fire-btn', 2);
  const pause = await center('#pause-btn', 3);
  const forward = { ...joy, y: joy.y - 82, x: joy.x + 3 };
  const aim = { ...fire, x: fire.x - 90 };
  await touch('touchStart', [joy, fire]);
  const yaw = await page.evaluate(() => window.__input.yaw);
  await touch('touchMove', [forward, aim]);
  assert(
    await page.evaluate(
      (yaw) =>
        window.__input.fire &&
        window.__input.yaw !== yaw &&
        window.__input.sprintTouch &&
        !window.__input.mvTouch[3],
      yaw
    )
  );
  await touch('touchStart', [forward, aim, pause]);
  await page.waitForFunction(() => window.__roomState().paused);
  await touch('touchEnd', []);
  const frozen = await page.evaluate(() => window.__roomState().time);
  await shot('pause');
  await page.waitForTimeout(400);
  assert.equal(await page.evaluate(() => window.__roomState().time), frozen);
  assert(
    await page.evaluate(
      () => !window.__input.fire && !window.__input.sprintTouch && !window.__input.mvTouch?.some(Boolean)
    )
  );
  console.log('three-finger pause froze simulation and cleared input');
  await page.tap('#pause-settings-btn');
  await page.selectOption('#set-lefthand', '1');
  await page.selectOption('#set-touch-ads', 'hold');
  await page.selectOption('#set-reach', '40');
  await page.selectOption('#set-btnscale', '1.4');
  await page.tap('#settings-close');
  assert(await page.isVisible('#resume-btn'));
  await page.tap('#resume-btn');
  await page.waitForFunction((t) => window.__roomState().time > t, frozen);
  assert((await center('#fire-btn', 1)).x < 250);
  assert((await center('#joy-base', 1)).x > 550);
  await shot('left');
  const ads = await center('#ads-btn', 4);
  await touch('touchStart', [ads]);
  assert(await page.evaluate(() => window.__input.ads));
  await touch('touchCancel', []);
  assert(!(await page.evaluate(() => window.__input.ads)));
  await page.tap('#chat-btn');
  await page.tap('#chat-close');
  assert(!(await page.isVisible('#chat-input')));
  await page.tap('#score-btn');
  await page.waitForSelector('#scoreboard', { state: 'visible' });
  await page.tap('#score-btn');
  await page.waitForSelector('#scoreboard', { state: 'hidden' });
  console.log('settings, mirror, hold ADS, chat and scoreboard passed');
  for (const [width, height] of [
    [568, 320],
    [667, 375],
    [844, 390],
    [1024, 768],
    [320, 568],
    [390, 844],
  ]) {
    await page.setViewportSize({ width, height });
    await page.waitForFunction((w) => innerWidth === w, width);
    const bad = await page.evaluate(() => {
      const bad = [];
      const targets = [
        ...document.querySelectorAll('#pause-btn,#touch-ui .touch-btn:not(.hidden):not(.disabled),#joy-base'),
      ];
      for (const t of targets) {
        const r = t.getBoundingClientRect();
        const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        if (
          hit?.id !== (t.id === 'joy-base' ? 'joy-zone' : t.id) ||
          r.width < 43.9 ||
          r.height < 43.9 ||
          r.left < 0 ||
          r.right > innerWidth ||
          r.bottom > innerHeight ||
          r.top < 0
        )
          bad.push([t.id, hit?.id, r.toJSON()]);
      }
      return bad;
    });
    console.log(width, height, bad);
    assert.deepEqual(bad, []);
    if (width === 390) await shot('portrait');
    if (width === 568) await shot('short');
  }
  await page.tap('#score-btn');
  await page.waitForSelector('#scoreboard', { state: 'visible' });
  await page.tap('#score-btn');
  await page.waitForSelector('#scoreboard', { state: 'hidden' });
  await page.tap('#pause-btn');
  await page.waitForFunction(() => window.__roomState().paused);
  await page.tap('#leave-room-btn');
  await page.waitForSelector('#menu', { state: 'visible' });
  assert.equal(await page.locator('#touch-ui').count(), 0);
  console.log('portrait pause and leave passed');
} finally {
  await browser.close();
  console.log(errors);
  assert.deepEqual(errors, []);
}
