import test from 'node:test';
import assert from 'node:assert/strict';
import { Room } from '../host/room.js';
import { MODE } from '../shared/constants.js';
import { movePlayer } from '../shared/physics.js';
import { createModContext } from '../host/mods.js';
import mutator from '../mods/server/mutator/mod.js';

function actor(y = 0) {
  return { pos: {x:0,y,z:0}, vel: {x:0,y:0,z:0}, grounded:true, yaw:0 };
}
function slab(bottom, top, x = -2) {
  return { min:{x,y:bottom,z:-2}, max:{x:2,y:top,z:2} };
}
function room(mode) {
  const r = new Room({id:'jump',mapId:'pit',mode,botCount:0});
  r.log = () => {};
  return r;
}

for (const mode of Object.values(MODE)) {
  test(mode + ' jump height and airtime on ground and platforms', () => {
    const r = room(mode);
    for (const isZombie of mode === MODE.ZOMBIE ? [false,true] : [false]) {
      const peak = isZombie ? .99225 : mode === MODE.SNIPER ? 1.153 : .784;
      const duration = isZombie ? .63 : mode === MODE.SNIPER ? .82353 : .56;
      for (const hz of [20,30,60,120,240]) for (const y of [0,2]) {
        const p = actor(y);
        p.isZombie = isZombie;
        const boxes = y ? [slab(1,y)] : [];
        let max = 0, ticks = 0;
        do {
          movePlayer(p,{mv:[],j:ticks===0},1/hz,boxes,r.rules);
          max = Math.max(max,p.pos.y-y);
          ticks++;
        } while (!p.grounded && ticks < hz*2);
        assert(Math.abs(max-peak)<.007);
        assert(Math.abs(ticks/hz-duration)<=1/hz+1e-6);
        assert.equal(p.pos.y,y);
        assert.equal(p.vel.y,0);
      }
    }
  });
}

test('short steps, ceiling clearance and crouch release',()=>{
  for (const top of [.15,.4]) {
    const p = actor();
    movePlayer(p,{mv:[0,0,0,1]},1/30,[slab(0,top,.37)]);
    assert.equal(p.pos.y,top);
    assert(p.grounded);
  }
  const p = actor();
  const tunnel = [slab(1.5,1.6)];
  movePlayer(p,{mv:[],c:1},1/30,tunnel);
  movePlayer(p,{mv:[]},1/30,tunnel);
  assert(p.crouch);
  movePlayer(p,{mv:[]},1/30,[]);
  assert(!p.crouch);
  for(let i=0;i<30;i++) {
    movePlayer(p,{mv:[],j:i===0},1/30,[slab(2,2.01)]);
    assert(p.pos.y<=.2 && p.pos.y>=0);
  }
  assert(p.grounded);
});

test('one jump input consumed once even without another packet',()=>{
  const r = room('tdm');
  const p = r.addPlayer('A','ct');
  r.addPlayer('B','t');
  r.startRound();
  p.edge.j=1;
  r.step(1/30);
  assert(!p.grounded);
  assert.equal(p.input.j,0);
  assert.equal(p.edge.j,0);
});

test('mutator gravity is opt-in, persists across rounds and restores per mode', async()=>{
  for(const mode of ['tdm','sniper']) {
    const r = room(mode);
    const normal = mode === 'tdm' ? 1 : .68;
    await mutator.init(createModContext(r,mutator));
    assert.equal(r.rules.gravity,normal);
    r.tryCommand({},'!lowgrav');
    r.startRound();
    assert.equal(r.rules.gravity,.55);
    r.tryCommand({},'!grav reset');
    for(const value of [0,-1,Infinity,NaN]) r.setRule('gravity',value);
    assert.equal(r.rules.gravity,normal);
  }
});
