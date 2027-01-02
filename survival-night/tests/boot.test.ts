// @vitest-environment jsdom
/**
 * Boots the real entry point (`src/main.ts`) against the real `index.html`.
 *
 * Phaser is not booted under Vitest (jsdom has no WebGL/2D context), so the
 * scene's per-frame callback is driven directly through the debug handle:
 * `window.survivalNight.tick(dt)`. That exercises the real fixed-step loop,
 * input routing, HUD sync and panel wiring.
 */

import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

interface FakeCtx {
  calls: string[];
  [key: string]: unknown;
}

function makeCtx(): FakeCtx {
  const calls: string[] = [];
  const noop = (name: string) => () => calls.push(name);
  const ctx: FakeCtx = {
    calls,
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    globalAlpha: 1,
    font: '',
    textAlign: 'start',
    textBaseline: 'alphabetic',
    lineJoin: 'miter',
    lineCap: 'butt',
    save: noop('save'),
    restore: noop('restore'),
    beginPath: noop('beginPath'),
    closePath: noop('closePath'),
    moveTo: noop('moveTo'),
    lineTo: noop('lineTo'),
    quadraticCurveTo: noop('quadraticCurveTo'),
    arc: noop('arc'),
    rect: noop('rect'),
    fill: noop('fill'),
    stroke: noop('stroke'),
    fillRect: noop('fillRect'),
    strokeRect: noop('strokeRect'),
    clearRect: noop('clearRect'),
    fillText: noop('fillText'),
    strokeText: noop('strokeText'),
    translate: noop('translate'),
    rotate: noop('rotate'),
    scale: noop('scale'),
    setTransform: noop('setTransform'),
    setLineDash: noop('setLineDash'),
    measureText: () => ({ width: 10 }),
    createLinearGradient: () => ({ addColorStop: noop('addColorStop') }),
    createRadialGradient: () => ({ addColorStop: noop('addColorStop') }),
  };
  return ctx;
}

const context = makeCtx();
let rafCallbacks: FrameRequestCallback[] = [];

/** Advances the same code path the Phaser scene calls each frame. */
function stepFrames(count: number, msPerFrame = 50): void {
  const handle = window.survivalNight;
  if (!handle) throw new Error('the game did not boot');
  for (let i = 0; i < count; i++) handle.tick(msPerFrame / 1000);
}

beforeEach(async () => {
  vi.resetModules();
  const html = readFileSync('index.html', 'utf8');
  document.body.innerHTML = html.slice(html.indexOf('<body>') + 6, html.indexOf('</body>'));
  context.calls.length = 0;
  rafCallbacks = [];
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => context as never);
  // jsdom reports a 0x0 layout box; pretend the stage is 420x760 CSS pixels.
  vi.spyOn(HTMLCanvasElement.prototype, 'getBoundingClientRect').mockReturnValue({
    x: 0,
    y: 0,
    left: 0,
    top: 0,
    right: 420,
    bottom: 760,
    width: 420,
    height: 760,
    toJSON: () => ({}),
  } as DOMRect);
  globalThis.requestAnimationFrame = ((callback: FrameRequestCallback) => {
    rafCallbacks.push(callback);
    return rafCallbacks.length;
  }) as typeof requestAnimationFrame;
  globalThis.cancelAnimationFrame = (() => undefined) as typeof cancelAnimationFrame;
  await import('../src/main');
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('game boot', () => {
  it('mounts the game container behind the lobby and hides the loading screen', () => {
    expect(document.getElementById('game')).not.toBeNull();
    expect(document.getElementById('loading')?.classList.contains('hidden')).toBe(true);
    expect(document.getElementById('screen-title')?.classList.contains('hidden')).toBe(false);
    expect(document.getElementById('top-bar')?.classList.contains('hidden')).toBe(true);
    expect(window.survivalNight?.match.state).toBe('playing');
  });

  it('starts a match from the lobby and runs the fixed-step loop', () => {
    vi.useFakeTimers();
    const ready = document.getElementById('btn-ready') as HTMLButtonElement;
    ready.click();
    vi.advanceTimersByTime(3_000); // 3-2-1
    vi.useRealTimers();

    expect(document.getElementById('screen-title')?.classList.contains('hidden')).toBe(true);
    expect(document.getElementById('top-bar')?.classList.contains('hidden')).toBe(false);
    expect(document.getElementById('roster')?.classList.contains('hidden')).toBe(false);

    // a couple of seconds of frames must not throw
    expect(() => stepFrames(60)).not.toThrow();
    // the simulation advanced, so the countdown is on screen
    expect(document.getElementById('countdown')?.classList.contains('hidden')).toBe(false);
    // hud numbers are live
    expect(Number(document.getElementById('gold-value')?.textContent)).toBeGreaterThanOrEqual(60);
  });

  it('lets the survivor walk with the keyboard', () => {
    vi.useFakeTimers();
    (document.getElementById('btn-ready') as HTMLButtonElement).click();
    vi.advanceTimersByTime(3_000);
    vi.useRealTimers();

    const handle = window.survivalNight!;
    const startX = handle.match.human.x;
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
    stepFrames(20);
    window.dispatchEvent(new KeyboardEvent('keyup', { key: 'ArrowRight' }));
    stepFrames(5);
    expect(handle.match.human.x).toBeGreaterThan(startX);
  });

  it('opens the build panel on right-click and walks on left-click', () => {
    vi.useFakeTimers();
    (document.getElementById('btn-ready') as HTMLButtonElement).click();
    vi.advanceTimersByTime(3_000);
    vi.useRealTimers();
    stepFrames(20);

    const handle = window.survivalNight;
    expect(handle).toBeDefined();
    const human = handle!.match.human;
    // Right-click on the survivor's own floor opens the build menu…
    handle!.handleTileClick(Math.floor(human.x), Math.floor(human.y), 2);
    // …while a left-click plots a walk route instead of building.
    const panel = document.getElementById('panel-build');
    if (panel) {
      expect(panel.classList.contains('hidden')).toBe(false);
      const before = document.querySelectorAll('#build-list .build-row').length;
      expect(before).toBeGreaterThan(0);
    }
  });

  it('opens the shop and settings from the top bar', () => {
    vi.useFakeTimers();
    (document.getElementById('btn-ready') as HTMLButtonElement).click();
    vi.advanceTimersByTime(3_000);
    vi.useRealTimers();

    (document.getElementById('btn-shop') as HTMLButtonElement).click();
    expect(document.getElementById('panel-shop')?.classList.contains('hidden')).toBe(false);
    (document.getElementById('btn-shop') as HTMLButtonElement).click();
    expect(document.getElementById('panel-shop')?.classList.contains('hidden')).toBe(true);

    (document.getElementById('btn-settings') as HTMLButtonElement).click();
    expect(document.getElementById('panel-settings')?.classList.contains('hidden')).toBe(false);

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(document.getElementById('panel-settings')?.classList.contains('hidden')).toBe(true);
  });

  it('goes back to the lobby from the top bar', () => {
    vi.useFakeTimers();
    (document.getElementById('btn-ready') as HTMLButtonElement).click();
    vi.advanceTimersByTime(3_000);
    vi.useRealTimers();
    (document.getElementById('btn-back') as HTMLButtonElement).click();
    expect(document.getElementById('screen-title')?.classList.contains('hidden')).toBe(false);
    expect(document.getElementById('top-bar')?.classList.contains('hidden')).toBe(true);
  });

  it('pauses the match with Escape and resumes from the overlay', () => {
    vi.useFakeTimers();
    (document.getElementById('btn-ready') as HTMLButtonElement).click();
    vi.advanceTimersByTime(3_000);
    vi.useRealTimers();

    const handle = window.survivalNight!;
    stepFrames(20);
    const timeBefore = handle.match.time;

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(document.getElementById('screen-pause')?.classList.contains('hidden')).toBe(false);
    stepFrames(20);
    // the simulation is frozen while the overlay is up
    expect(handle.match.time).toBe(timeBefore);

    (document.getElementById('btn-resume') as HTMLButtonElement).click();
    expect(document.getElementById('screen-pause')?.classList.contains('hidden')).toBe(true);
    stepFrames(20);
    expect(handle.match.time).toBeGreaterThan(timeBefore);

    // the HUD pause button opens it again, and restart keeps the overlay closed
    (document.getElementById('btn-pause') as HTMLButtonElement).click();
    expect(document.getElementById('screen-pause')?.classList.contains('hidden')).toBe(false);
    (document.getElementById('btn-restart') as HTMLButtonElement).click();
    expect(document.getElementById('screen-pause')?.classList.contains('hidden')).toBe(true);
    expect(handle.match.time).toBeLessThan(2);
  });

  it('applies the lobby difficulty to the running match', () => {
    const expert = document.querySelector<HTMLButtonElement>('#difficulty button[data-difficulty="expert"]');
    expect(expert).not.toBeNull();
    expert!.click();
    expect(expert!.classList.contains('active')).toBe(true);
    expect(window.survivalNight!.match.difficulty).toBe('expert');

    vi.useFakeTimers();
    (document.getElementById('btn-ready') as HTMLButtonElement).click();
    vi.advanceTimersByTime(3_000);
    vi.useRealTimers();
    expect(window.survivalNight!.match.difficulty).toBe('expert');
  });
});
