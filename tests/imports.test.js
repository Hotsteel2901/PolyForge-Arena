import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
test('local module graph, Mod paths and static entry assets', () => {
  const visited = new Set(),
    stack = new Set();
  function check(path) {
    if (visited.has(path)) return;
    assert(!stack.has(path), 'Circular dependency ' + path);
    stack.add(path);
    const source = readFileSync(path, 'utf8');
    for (const [, id] of source.matchAll(/^import\s+(?:[^'"]*?from\s*)?['"]([^'"]+)['"]/gm)) {
      if (id === 'three') continue;
      check(resolve(dirname(path), id));
    }
    stack.delete(path);
    visited.add(path);
  }
  for (const dir of ['js', 'host', 'shared', 'mods']) {
    for (const file of readdirSync(dir, { recursive: true }).filter((f) => f.endsWith('.js')))
      check(resolve(dir, file));
  }
  for (const [side, mods] of Object.entries(JSON.parse(readFileSync('mods/manifest.json')))) {
    for (const { id } of mods) assert(visited.has(resolve('mods', side, id, 'mod.js')));
  }
  for (const [, file] of readFileSync('index.html', 'utf8').matchAll(/(?:src|href)="(\.\/[^"]+)"/g))
    assert(existsSync(file), file);
});
