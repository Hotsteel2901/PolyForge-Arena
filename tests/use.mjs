import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
const browser = await chromium.launch({
  executablePath: process.env.CHROME || '/usr/bin/chromium',
  args: ['--no-sandbox', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage({ viewport: { width: 384, height: 720 }, isMobile: true, hasTouch: true });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (e) => {
  if (e.type() === 'error') errors.push(e.text());
});
try {
  await page.addInitScript(() =>
    localStorage.setItem(
      'pfa-settings',
      JSON.stringify({ music: false, quality: 'low', shadow: false, vol: 0 }),
    ),
  );
  await page.route('**/js/main.js*', async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      body:
        (await response.text()) +
        `
    window.checkUse = () => {
      const r=net.host.room, p=r.players.get(state.selfId);
      clearInterval(r.timer);
      if (r.mode === 'defusal') {
        r.startRound();
        p.pos={...r.map.sites[0].pos};
        p.bombCarrier=true;
      }
      net.dispatch(r.snapshot());
      const events=[];
      net.on('use_progress',m=>events.push(m));
      const btn=document.querySelector('#use-btn');
      const root=document.querySelector('#use-progress');
      function touch(type){
        const t=new Touch({identifier:42,target:btn,clientX:10,clientY:10});
        btn.dispatchEvent(new TouchEvent(type,{changedTouches:[t],bubbles:true,cancelable:true}));
        net.host.lastInputAt.clear();
        updateSelf(0,state.lastInputAt+40);
      }
      function run(n){
        for(let i=0;i<n;i++){r.time+=1/30;r.processUse(p,1/30)}
      }
      const hidden=()=>getComputedStyle(root).display==='none';
      if (r.mode === 'zombie') {
        p.pos={...r.healthBoxes[0].pos};
        p.hp=20;
        p.lastHitAt=r.time-3;
        touch('touchstart');
        run(100);
        const restored=p.hp===p.maxHp && hidden();
        touch('touchend');
        p.pos={...r.ammoBoxes[0].pos};
        const w=p.weapons.get(2);
        w.reserve=0;
        touch('touchstart');
        run(100);
        const ammo=w.reserve>0 && hidden();
        touch('touchend');
        return {restored,ammo,progress:events.length};
      }
      touch('touchstart');
      run(46);
      const half=root.querySelector('i').getBoundingClientRect().width/(root.querySelector('#use-progress-bar').clientWidth||1);
      const overlap=root.getBoundingClientRect().bottom>document.querySelector('#bottom-left').getBoundingClientRect().top;
      const old=events.at(-1);
      hud.updateUseProgress(performance.now()+650);
      const expired=hidden();
      run(3);
      if(hidden()) throw new Error('missing refresh after late packet');
      touch('touchcancel');
      const cancelled=hidden();
      touch('touchstart');
      run(90);
      net.dispatch(old);
      const planted=r.core.bombPlanted && hidden();
      touch('touchend');
      p.team=1;
      touch('touchstart');
      run(76);
      const label=root.textContent.trim();
      run(74);
      run(180);
      const defused=r.core.reason==='defused' && hidden();
      touch('touchend');
      return {half,overlap,expired,cancelled,planted,label,defused};
    };
  `,
    });
  });
  await page.goto('http://127.0.0.1:8072/');
  await page.waitForFunction(() => window.checkUse !== undefined);
  await page.selectOption('#mode-select', 'defusal');
  await page.selectOption('#team-select', 't');
  await page.selectOption('#bot-select', '0');
  await page.click('#offline-btn');
  await page.waitForSelector('#use-btn');
  const result = await page.evaluate(() => window.checkUse());
  console.log(result, errors);
  assert(result.half > 0.49 && result.half < 0.53 && !result.overlap);
  assert(result.expired && result.cancelled && result.planted && result.defused);
  assert.match(result.label, /拆除炸弹.*2.5/);
  await page.reload();
  await page.waitForFunction(() => window.checkUse !== undefined);
  await page.selectOption('#mode-select', 'zombie');
  await page.selectOption('#map-select', 'vertex');
  await page.selectOption('#bot-select', '3');
  await page.click('#offline-btn');
  await page.waitForSelector('#use-btn');
  const supply = await page.evaluate(() => window.checkUse());
  console.log(supply, errors);
  assert.deepEqual(supply, {restored:true,ammo:true,progress:0});
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
