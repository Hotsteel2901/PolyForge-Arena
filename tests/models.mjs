import { pathToFileURL } from 'node:url';
import { registerHooks } from 'node:module';
import assert from 'node:assert/strict';
const url = (p) => pathToFileURL(process.cwd() + '/' + p).href;
registerHooks({
  resolve(id, ctx, next) {
    return id === 'three' ? { url: url('vendor/three.module.js'), shortCircuit: true } : next(id, ctx);
  },
});
const { buildViewmodel, buildPlayer } = await import(url('js/models.js'));
for (const id of [
  'k9',
  'vx9',
  'arc17',
  'warden',
  'longshot',
  'bruiser',
  'fang',
  'thunder',
  'zclaw',
  'cryo_gun',
  'railgun',
  'energy_rifle',
  'plasma_shotgun',
  'human',
  'zombie',
  'king',
  'hunter',
  'servant',
]) {
  const group = ['human', 'zombie', 'king', 'hunter', 'servant'].includes(id)
    ? buildPlayer({
        zombie: ['zombie', 'king', 'servant'].includes(id),
        form: { king: 2, hunter: 1, servant: 3 }[id],
      })
    : buildViewmodel(id);
  let triangles = 0,
    meshes = 0;
  group.traverseVisible((o) => {
    if (!o.isMesh) return;
    const g = o.geometry;
    assert(g.attributes.position.array.every(Number.isFinite));
    triangles += (g.index || g.attributes.position).count / 3;
    meshes++;
  });
  console.log(id, triangles, meshes);
}
