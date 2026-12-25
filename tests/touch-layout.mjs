// Exercise real markup and styles without rebuilding a WebGL context for each size.
import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
const browser = await chromium.launch({
  executablePath: process.env.CHROME || '/usr/bin/chromium',
  args: ['--no-sandbox'],
});
try {
  const page = await browser.newPage({ hasTouch: true, isMobile: true });
  await page.route('**/js/main.js*', (route) =>
    route.fulfill({
      contentType: 'text/javascript',
      body: `
 import {setupTouch} from './touch.js';
 document.querySelector('#menu').classList.add('hidden');
 document.querySelector('#hud').classList.remove('hidden');
 const ui=setupTouch({reset(){}},()=>{});
 ui.setSkillVisible(true);`,
    })
  );
  await page.goto('http://127.0.0.1:8072/');
  await page.waitForSelector('#fire-btn', { timeout: 5000 });
  for (const [width, height, side = 0, bottom = 0] of [
    [320, 568],
    [360, 640],
    [390, 844, 0, 34],
    [480, 320],
    [568, 320],
    [667, 375],
    [812, 375, 44, 21],
    [932, 430, 59, 21],
    [1024, 768],
  ]) {
    await page.setViewportSize({ width, height });
    const issues = await page.evaluate(
      ([side, bottom]) => {
        const issues = new Set();
        if (side) document.body.style.setProperty('--left', side + 'px');
        else document.body.style.removeProperty('--left');
        if (bottom) document.body.style.setProperty('--foot', bottom + 'px');
        else document.body.style.removeProperty('--foot');
        for (const left of [false, true])
          for (const size of [0.85, 1, 1.2, 1.4])
            for (const lift of [0, 18, 40]) {
              document.body.classList.toggle('touch-lefthand', left);
              document.body.style.setProperty('--btn-scale', size);
              document.body.style.setProperty('--reach', lift + 'px');
              const centers = [];
              for (const el of document.querySelectorAll('#pause-btn,#touch-ui .touch-btn,#joy-base')) {
                const { x, y, width: w, height: h } = el.getBoundingClientRect();
                const cx = x + w / 2,
                  cy = y + h / 2;
                const hit = document.elementFromPoint(cx, cy);
                if (hit?.id !== (el.id === 'joy-base' ? 'joy-zone' : el.id))
                  issues.add(el.id + ' blocked by ' + hit?.id);
                if (
                  w < 43.9 ||
                  h < 43.9 ||
                  x < side ||
                  y < 0 ||
                  x + w > innerWidth ||
                  y + h > innerHeight - bottom
                )
                  issues.add(el.id + ' bounds');
                for (const c of centers)
                  if (Math.hypot(c.x - cx, c.y - cy) < (c.d + w) / 2) issues.add(el.id + ' overlaps ' + c.id);
                centers.push({ x: cx, y: cy, d: w, id: el.id });
              }
            }
        return [...issues];
      },
      [side, bottom]
    );
    console.log(width, height, issues);
    assert.deepEqual(issues, []);
  }
} finally {
  await browser.close();
}
