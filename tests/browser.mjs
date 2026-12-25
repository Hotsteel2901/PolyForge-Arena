import {chromium} from 'playwright-core';
import {mkdirSync} from 'node:fs';
const dir=process.argv[3]||'shots/reforged';
mkdirSync(dir,{recursive:true});
const browser=await chromium.launch({executablePath:process.env.CHROME||'/usr/bin/chromium',args:['--no-sandbox','--enable-unsafe-swiftshader']});
const page=await browser.newPage({viewport:{width:960,height:540}});
const errors=[];
page.on('pageerror',e=>errors.push(e.message));
page.on('console',e=>{if(e.type()==='error')errors.push(e.text())});
try{
await page.addInitScript(()=>localStorage.setItem('pfa-settings',JSON.stringify({music:false,vol:0})));
await page.goto(process.argv[2]||'http://localhost:8072');
await page.waitForFunction(()=>window.__gameState);
const shot=name=>page.screenshot({path:dir+'/'+name+'.jpg',quality:88});
await shot('menu');
await page.selectOption('#mode-select','tdm');
await page.selectOption('#bot-select','3');
await page.click('#offline-btn');
await page.waitForFunction(()=>window.__selfWeaponId());
await page.waitForTimeout(900);
await shot('game');
console.log(await page.evaluate(()=>[__gameState(),__selfWeaponId(),__self]));
await page.keyboard.down('w'); await page.keyboard.press('Space'); await page.mouse.down();
await page.waitForTimeout(700); await page.mouse.up(); await page.keyboard.up('w');
await page.keyboard.press('r'); await page.waitForTimeout(600); await shot('reload');
console.log(await page.evaluate(()=>[__shotsByWeapon,__self]));
}finally{console.log(errors);await browser.close();if(errors.length)process.exitCode=1}
