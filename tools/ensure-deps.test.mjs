import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { declaredDeps, ensure, missingDeps } from './ensure-deps.mjs';

function fakeApp(manifest = { dependencies: { phaser: '^3.90.0' } }) {
  const root = mkdtempSync(join(tmpdir(), 'ensure-deps-'));
  const appDir = join(root, 'app');
  mkdirSync(appDir, { recursive: true });
  writeFileSync(join(appDir, 'package.json'), JSON.stringify(manifest));
  return { root, appDir };
}

test('reports declared dependencies', () => {
  const { root, appDir } = fakeApp({
    dependencies: { phaser: '^3.90.0' },
    devDependencies: { vitest: '^2.1.8' },
  });
  assert.deepEqual(declaredDeps(appDir).sort(), ['phaser', 'vitest']);
  rmSync(root, { recursive: true, force: true });
});

test('detects missing packages and clears once installed', () => {
  const { root, appDir } = fakeApp();
  assert.deepEqual(missingDeps(appDir, ['phaser']), ['phaser']);
  mkdirSync(join(appDir, 'node_modules', 'phaser'), { recursive: true });
  writeFileSync(join(appDir, 'node_modules', 'phaser', 'package.json'), '{"name":"phaser"}');
  assert.deepEqual(missingDeps(appDir, ['phaser']), []);
  rmSync(root, { recursive: true, force: true });
});

test('--check fails without installing when an app is incomplete', () => {
  const { root } = fakeApp();
  const ok = ensure({ check: true, root, apps: [{ dir: 'app', probes: ['phaser'], default: true }] });
  assert.equal(ok, false);
  rmSync(root, { recursive: true, force: true });
});

test('--check passes when everything is present, and skips unknown apps', () => {
  const { root, appDir } = fakeApp();
  mkdirSync(join(appDir, 'node_modules', 'phaser'), { recursive: true });
  writeFileSync(join(appDir, 'node_modules', 'phaser', 'package.json'), '{"name":"phaser"}');
  const apps = [
    { dir: 'app', probes: ['phaser'], default: true },
    { dir: 'not-installed-here', probes: ['three'], default: true },
  ];
  assert.equal(ensure({ check: true, root, apps }), true);
  rmSync(root, { recursive: true, force: true });
});
