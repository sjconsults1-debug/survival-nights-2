#!/usr/bin/env node
/**
 * Bootstrap the workspace's app dependencies.
 *
 * The repo ships three apps side by side (root prototype, `survival-night/`,
 * `night-fortress/`) and each has its own `package.json`. Installing at the root
 * alone leaves `survival-night/node_modules` empty, which surfaces as
 *
 *   [plugin:vite:import-analysis] Failed to resolve import "phaser"
 *   from "survival-night/src/phaser/game.ts"
 *
 * when the dev server starts. This script checks the app manifests and installs
 * only the ones that are actually missing, so `npm run dev` works from a fresh
 * clone (Codespaces, CI, a new machine) without a manual second install.
 *
 * Usage:
 *   node tools/ensure-deps.mjs          # the default app (survival-night)
 *   node tools/ensure-deps.mjs --all    # every app in the repo
 *   node tools/ensure-deps.mjs --check  # report only, never install
 */

import { existsSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** Apps in the repo and the packages that prove their install completed. */
export const APPS = [
  { dir: 'survival-night', probes: ['phaser'], default: true },
  { dir: 'night-fortress', probes: ['three', '@dimforge/rapier3d-compat'], default: false },
];

/** Packages declared in a package.json (dependencies + devDependencies). */
export function declaredDeps(appDir) {
  const manifest = join(appDir, 'package.json');
  if (!existsSync(manifest)) return [];
  try {
    const data = JSON.parse(readFileSync(manifest, 'utf8'));
    return Object.keys({ ...(data.dependencies ?? {}), ...(data.devDependencies ?? {}) });
  } catch {
    return [];
  }
}

/**
 * Which probe packages are not installed in `appDir`. An empty array means the
 * app is ready to run.
 */
export function missingDeps(appDir, probes) {
  return probes.filter((pkg) => !existsSync(join(appDir, 'node_modules', pkg, 'package.json')));
}

function install(appDir) {
  console.log(`[ensure-deps] installing ${appDir} …`);
  const result = spawnSync('npm', ['install', '--no-audit', '--no-fund'], {
    cwd: appDir,
    stdio: 'inherit',
    env: process.env,
  });
  return result.status === 0;
}

export function ensure({ all = false, check = false, apps: override = null, root = ROOT } = {}) {
  const apps = override ?? (all ? APPS : APPS.filter((app) => app.default));
  let ok = true;
  for (const app of apps) {
    const appDir = join(root, app.dir);
    if (!existsSync(join(appDir, 'package.json'))) continue;
    const missing = missingDeps(appDir, app.probes);
    if (missing.length === 0) continue;
    console.log(`[ensure-deps] ${app.dir} is missing: ${missing.join(', ')}`);
    if (check) {
      ok = false;
      continue;
    }
    if (!install(appDir)) {
      console.error(
        `[ensure-deps] npm install failed in ${app.dir}.\n` +
          `Run it yourself (npm --prefix ${app.dir} install) and check the output above.`,
      );
      ok = false;
      continue;
    }
    const stillMissing = missingDeps(appDir, app.probes);
    if (stillMissing.length > 0) {
      console.error(`[ensure-deps] still missing after install: ${stillMissing.join(', ')}`);
      ok = false;
    }
  }
  if (!ok && check) {
    console.error(
      '[ensure-deps] dependencies are incomplete. Run `npm run setup:full` (or ' +
        '`npm --prefix survival-night install`) before starting the dev server.',
    );
  }
  return ok;
}

const invokedDirectly =
  process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;

if (invokedDirectly) {
  const args = new Set(process.argv.slice(2));
  const ok = ensure({ all: args.has('--all'), check: args.has('--check') });
  process.exit(ok ? 0 : 1);
}
