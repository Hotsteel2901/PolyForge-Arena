import test from 'node:test';
import assert from 'node:assert/strict';
import { Host } from '../js/host.js';
import { Room } from '../host/room.js';
import { killPlayer } from '../host/player.js';
import { DEFUSE_REWARD, WIN_REWARD } from '../shared/economy.js';

function scenario(mode = 'defusal') {
  const r = new Room({ id: 'use', mapId: 'vertex', mode, botCount: 0 });
  r.log = () => {};
  const ct = r.addPlayer('CT', 'ct'),
    t = r.addPlayer('T', 't');
  r.startRound();
  const messages = [];
  for (const p of [ct, t]) r.connections.set(p.id, (json) => messages.push(JSON.parse(json)));
  t.pos = { ...r.map.sites[0].pos };
  t.bombCarrier = true;
  ct.pos = { ...t.pos };
  function run(p, n, u = 1) {
    p.input.u = u;
    for (let i = 0; i < n; i++) {
      r.time += 1 / 30;
      r.processUse(p, 1 / 30);
    }
  }
  return { ct, t, r, messages, run, progress: () => messages.filter((m) => m.type === 'use_progress') };
}

test('3s plant and 5s defuse at 30Hz, no duplicate payout or restart after resolution', () => {
  const { ct, t, r, run, progress, messages } = scenario();
  run(t, 45);
  assert(Math.abs(t.useProgress - 1.5) < 1e-8);
  run(t, 44);
  assert(!r.core.bombPlanted);
  run(t, 1);
  assert(r.core.bombPlanted);
  assert.equal(progress().at(-1).action, null);
  const money = ct.money;
  run(ct, 149);
  assert.equal(r.core.state, 'live');
  run(ct, 1);
  assert.equal(r.core.reason, 'defused');
  const count = progress().length;
  assert.equal(progress().at(-1).action, null);
  run(ct, 350);
  run(ct, 1, 0);
  run(ct, 170);
  assert.equal(progress().length, count);
  assert.equal(ct.money, money + WIN_REWARD + DEFUSE_REWARD);
  assert.equal(messages.filter((m) => m.type === 'bomb_defused').length, 2);
  const events = progress();
  for (let i = 1; i < events.length; i++) assert(events[i].seq > events[i - 1].seq);
  assert.equal(events.filter((m) => m.action === 'plant').length, 30);
  assert.equal(events.filter((m) => m.action === 'defuse').length, 50);
});
for (const reason of ['release', 'range', 'switch', 'death', 'timeout', 'site']) {
  test('cancel planting on ' + reason, () => {
    const { r, t, ct, run, progress } = scenario();
    run(t, 30);
    if (reason === 'release') run(t, 1, 0);
    if (reason === 'range') {
      t.pos.y += 3;
      run(t, 1);
    }
    if (reason === 'site') {
      t.pos = { ...r.map.sites[1].pos };
      run(t, 1);
    }
    if (reason === 'switch') {
      t.edge.sw = 0;
      r.processInput(t);
    }
    if (reason === 'death') killPlayer(r, ct, t);
    if (reason === 'timeout') r.core.end('CT', 'timeout');
    assert.equal(t.useTarget, null);
    assert.equal(t.useProgress, 0);
    assert.equal(progress().at(-1).action, null);
    if (!['death', 'timeout'].includes(reason)) {
      t.pos = { ...r.map.sites[0].pos };
      if (reason !== 'release') {
        run(t, 95);
        assert(!r.core.bombPlanted);
      }
      run(t, 1, 0);
      run(t, 89);
      assert(!r.core.bombPlanted);
      run(t, 1);
      assert(r.core.bombPlanted);
    }
  });
}
test('instant health and ammo have no persistent UI and trigger once per player press', () => {
  const { r, ct, run, progress } = scenario('tdm');
  for (const box of [r.healthBoxes[0], r.ammoBoxes[0]]) {
    ct.pos = { ...box.pos };
    ct.hp = 10;
    const w = ct.weapons.get(2);
    w.reserve = 0;
    run(ct, 1, 0);
    run(ct, 1);
    assert(!box.available);
    box.available = true;
    ct.hp = 10;
    w.reserve = 0;
    run(ct, 90);
    assert(box.available);
    run(ct, 1, 0);
    run(ct, 1);
    assert(!box.available);
  }
  assert.equal(progress().length, 0);
  assert.equal(ct.useTarget, null);
});

test('lost key-up between presses cannot transfer progress', () => {
  const { r, t, run } = scenario();
  const host = new Host({});
  host.room = r;
  host.peerToPlayer.set('test', t.id);
  const press = (seq, useId) => {
    host.lastInputAt.clear();
    host.handleInput({ seq, u: 1, useId }, 'test');
  };
  press(10, 10);
  run(t, 30);
  press(20, 10);
  run(t, 30);
  assert(Math.abs(t.useProgress - 2) < 1e-8);
  press(40, 40);
  run(t, 30);
  assert(!r.core.bombPlanted);
  assert(Math.abs(t.useProgress - 1) < 1e-8);
  host.handleInput({ release: true, seq: 41 }, 'test');
  assert.equal(t.useProgress, 0);
});
