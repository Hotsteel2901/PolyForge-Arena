import { MAPS } from '../shared/maps/index.js';
import { modeCfg } from '../shared/modes.js';
import { DEFAULT_MAP } from './host.js';

export function bindBriefing() {
  const mode = document.querySelector('#mode-select');
  const map = document.querySelector('#map-select');
  const canvas = document.querySelector('#plan');
  const ctx = canvas.getContext('2d');
  function draw() {
    const cfg = modeCfg(mode.value);
    const m = MAPS[map.value] || MAPS[DEFAULT_MAP[cfg.id]];
    document.querySelector('#location').textContent = m.name;
    document.querySelector('#mission').textContent = cfg.intro;
    const k = 432 / Math.max(m.size.x, m.size.z);
    ctx.setTransform(k, 0, 0, k, 240, 240);
    ctx.fillStyle = '#101c26';
    ctx.fillRect(-50, -50, 100, 100);
    for (let i = -40; i <= 40; i += 4) {
      ctx.fillStyle = '#233a48';
      ctx.fillRect(-40, i, 80, 0.11);
      ctx.fillRect(i, -40, 0.11, 80);
    }
    for (const { min, max, type } of m.colliders) {
      ctx.fillStyle =
        type === 'wall' ? '#a2b5c4' : type === 'step' || type === 'platform' ? '#427580' : '#587083';
      ctx.fillRect(min.x, min.z, max.x - min.x, max.z - min.z);
    }
    for (const team of cfg.id === 'zombie' ? ['HUMAN', 'ZOMBIE'] : ['CT', 'T']) {
      ctx.fillStyle = !cfg.teamBased ? '#fff' : team === 'CT' || team === 'HUMAN' ? '#75d7ff' : '#ff864b';
      for (const p of m.spawns[team]) {
        ctx.beginPath();
        ctx.arc(p.x, p.z, 0.62, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    const sites = cfg.id === 'koth' ? [m.hill] : cfg.id === 'defusal' ? m.sites : [];
    for (const { pos, id, radius } of sites) {
      ctx.fillStyle = '#ffbd66';
      ctx.beginPath();
      ctx.arc(pos.x, pos.z, radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.font = 'bold 3.3px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#10212e';
      ctx.fillText(id, pos.x, pos.z + 1.1);
    }
  }
  mode.addEventListener('change', draw);
  map.addEventListener('change', draw);
  draw();
}
