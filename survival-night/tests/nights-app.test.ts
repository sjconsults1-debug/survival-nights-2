/**
 * SURVIVAL NIGHTS — whole-app boot test.
 *
 * Mounts the real `nights.html` body in jsdom (Skia canvases via the shared Phaser
 * harness) and imports the real `nights/main.ts`, then drives the game the way a
 * player would: wait for the menu, start a run, hold fire, pause, open the shop,
 * buy, resume and restart.
 */

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { installDom } from '../tools/phaser-harness';

const HTML = readFileSync(resolve(process.cwd(), 'nights.html'), 'utf8');
const BODY = HTML.slice(HTML.indexOf('<body'), HTML.indexOf('</body>'))
  .replace(/^<body[^>]*>/, '')
  .replace(/<script type="module" src="\/src\/nights\/main.ts"><\/script>/, '');

const { dom } = installDom();
const { window } = dom;
window.document.body.className = 'nights-body';
window.document.body.innerHTML = BODY;

// Advertise a coarse pointer so the touch controls are enabled for the last test.
const mediaList = (query: string): MediaQueryList =>
  ({
    matches: query.includes('coarse'),
    media: query,
    onchange: null,
    addListener: () => undefined,
    removeListener: () => undefined,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    dispatchEvent: () => false,
  }) as unknown as MediaQueryList;
(window as unknown as { matchMedia: (query: string) => MediaQueryList }).matchMedia = mediaList;

const wait = (ms: number): Promise<void> => new Promise((done) => window.setTimeout(done, ms));
const $ = (id: string): HTMLElement => window.document.getElementById(id) as HTMLElement;
const visible = (id: string): boolean => !$(id).classList.contains('hidden');

interface DebugHandle {
  state(): import('../src/nights/sim/game').GameState | null;
  startRun(mode: 'lone' | 'zombie' | 'guard'): void;
  scene(): unknown;
  progress(): import('../src/nights/core/storage').Progress;
}

const debugHandle = (): DebugHandle => (window as unknown as { survivalNights: DebugHandle }).survivalNights;

/** Bakes the ground for a new map, so frames are slow in jsdom: poll, do not sleep. */
async function waitFor(predicate: () => boolean, timeoutMs = 12_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!predicate() && Date.now() < deadline) await wait(50);
}

await import('../src/nights/main');

afterAll(() => {
  dom.window.close();
});

describe('the whole app', () => {
  it(
    'boots from nights.html to the menu',
    async () => {
      await waitFor(() => visible('screen-menu'));
      expect(visible('screen-menu')).toBe(true);
      expect($('screen-loading').classList.contains('hidden')).toBe(true);
      expect(debugHandle()).toBeTruthy();
    },
    20_000,
  );

  it(
    'starts a run, simulates gameplay and shows the HUD',
    async () => {
      const debug = debugHandle();
      debug.startRun('lone');
      await waitFor(() => (debug.state()?.time ?? 0) > 0.2);

      const state = debug.state();
      expect(state).toBeTruthy();
      expect(state!.phase).toBe('playing');
      // The Phaser loop is driving the simulation with real deltas.
      expect(state!.time).toBeGreaterThan(0.2);
      expect(visible('screen-menu')).toBe(false);
      expect(visible('hud')).toBe(true);
      expect(debug.scene()).toBeTruthy();
      expect($('night-chip').textContent).toContain('Night 1');
      expect($('hp-text').textContent).toMatch(/\d+ \/ \d+/);
    },
    25_000,
  );

  it(
    'pauses, opens the shop, buys a weapon and resumes',
    async () => {
      const debug = debugHandle();
      const state = debug.state()!;
      state.coins = 5000;

      $('btn-pause').click();
      await wait(150);
      expect(visible('screen-pause')).toBe(true);
      expect(state.phase).toBe('paused');
      const pausedAt = state.time;

      $('btn-pause-shop').click();
      await wait(150);
      expect(visible('screen-shop')).toBe(true);
      expect($('shop-coins').textContent).toBe('5,000');

      const buy = window.document.querySelector<HTMLButtonElement>('button[data-buy="smg"]')!;
      expect(buy.disabled).toBe(false);
      buy.click();
      await wait(150);
      expect(state.player.owned.smg).toBe(true);
      expect(state.player.weapon).toBe('smg');
      // Still paused: the purchase did not advance time or move the player.
      expect(state.phase).toBe('paused');
      expect(state.time).toBe(pausedAt);

      window.document.querySelector<HTMLButtonElement>('#screen-shop [data-close-shop]')!.click();
      await wait(150);
      expect(visible('screen-pause')).toBe(true);

      $('btn-resume').click();
      await wait(400);
      expect(visible('screen-pause')).toBe(false);
      expect(state.phase).toBe('playing');
      expect(state.time).toBeGreaterThan(pausedAt);
    },
    25_000,
  );

  it(
    'renders the other two modes and a restart',
    async () => {
      const debug = debugHandle();
      for (const mode of ['zombie', 'guard'] as const) {
        debug.startRun(mode);
        await waitFor(() => (debug.state()?.time ?? 0) > 0);
        const state = debug.state()!;
        expect(state.mode).toBe(mode);
        expect(state.phase).toBe('playing');
        expect(state.time).toBeGreaterThan(0);
      }
      const guard = debug.state()!;
      expect(guard.base).not.toBeNull();
      expect(visible('base-row')).toBe(true);

      // Pause → restart returns a fresh run in the same mode.
      $('btn-pause').click();
      await wait(120);
      $('btn-pause-restart').click();
      await waitFor(() => (debug.state()?.time ?? 0) > 0);
      const restarted = debug.state()!;
      expect(restarted.mode).toBe('guard');
      expect(restarted.night).toBe(1);
      expect(restarted.phase).toBe('playing');
      expect(visible('screen-pause')).toBe(false);
    },
    30_000,
  );

  it(
    'ends a run, saves the score, shows the results screen and restarts',
    async () => {
      const debug = debugHandle();
      const sim = await import('../src/nights/sim/game');
      debug.startRun('lone');
      await waitFor(() => (debug.state()?.time ?? 0) > 0);
      const state = debug.state()!;
      state.kills = 12;
      state.coins = 300;
      const runsBefore = debug.progress().runs;

      sim.damagePlayer(state, 999);
      await waitFor(() => visible('screen-result'));

      expect(visible('screen-result')).toBe(true);
      expect($('result-title').textContent).toBe('You died');
      expect($('result-reason').textContent!.length).toBeGreaterThan(0);
      // The run was recorded through the storage layer, not just on screen.
      expect(debug.progress().runs).toBe(runsBefore + 1);
      expect(debug.progress().highScores.lone).toBeGreaterThan(0);

      $('btn-result-restart').click();
      await waitFor(() => (debug.state()?.time ?? 0) > 0);
      expect(visible('screen-result')).toBe(false);
      expect(debug.state()!.phase).toBe('playing');
      expect(debug.state()!.player.hp).toBe(debug.state()!.player.maxHp);
    },
    30_000,
  );

  it(
    'wires the touch action buttons to the simulation',
    async () => {
      const debug = debugHandle();
      debug.startRun('zombie');
      await waitFor(() => (debug.state()?.time ?? 0) > 0);
      const state = debug.state()!;

      expect(visible('touch-controls')).toBe(true);
      state.player.mag = 1;
      state.player.reserve = 40;
      $('btn-reload').click();
      await waitFor(() => state.player.reloading > 0);
      expect(state.player.reloading).toBeGreaterThan(0);

      // SWAP cycles to the next owned weapon.
      state.player.owned.shotgun = true;
      const before = state.player.weapon;
      $('btn-switch').click();
      await waitFor(() => state.player.weapon !== before);
      expect(state.player.weapon).not.toBe(before);
    },
    30_000,
  );
});
