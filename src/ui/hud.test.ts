// @vitest-environment jsdom
/**
 * DOM smoke test: boots the real HUD + renderer against jsdom with a stubbed
 * 2D context, then drives the same interactions a player would perform.
 */

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { Game } from '../game/game';
import { Renderer } from '../render/renderer';
import { Hud, type HudHooks } from './hud';

function stubContext(): CanvasRenderingContext2D {
  const gradient = { addColorStop: () => undefined };
  const base: Record<string | symbol, unknown> = {
    measureText: (text: string) => ({ width: text.length * 6 }),
    createLinearGradient: () => gradient,
    createRadialGradient: () => gradient,
    createPattern: () => null,
    getImageData: () => ({ data: new Uint8ClampedArray(4) }),
  };
  return new Proxy(base, {
    get(target, prop) {
      if (prop in target) return target[prop];
      return () => undefined;
    },
    set(target, prop, value) {
      target[prop] = value;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
}

beforeAll(() => {
  const html = readFileSync(resolve(__dirname, '../../index.html'), 'utf8');
  const body = html.slice(html.indexOf('<body>') + 6, html.indexOf('</body>'));
  document.body.innerHTML = body.replace(/<script[\s\S]*?<\/script>/g, '');

  Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
    value: () => stubContext(),
    configurable: true,
  });
  HTMLCanvasElement.prototype.getBoundingClientRect = function rect() {
    return { width: 400, height: 640, top: 0, left: 0, right: 400, bottom: 640, x: 0, y: 0, toJSON: () => ({}) } as DOMRect;
  };
});

interface Harness {
  game: Game;
  hud: Hud;
  renderer: Renderer;
  canvas: HTMLCanvasElement;
  calls: string[];
}

function boot(): Harness {
  const canvas = document.getElementById('game') as HTMLCanvasElement;
  const game = new Game();
  const renderer = new Renderer(canvas, game);
  const calls: string[] = [];
  const hooks: HudHooks = {
    onRevive: () => calls.push('revive'),
    onStart: () => calls.push('start'),
    onRetry: () => calls.push('retry'),
    onMenu: () => calls.push('menu'),
    onPause: () => calls.push('pause'),
    onResume: () => calls.push('resume'),
    onMute: (muted) => calls.push(`mute:${muted}`),
  };
  const save = { bestWave: 0, totalKills: 0, runs: 0, bestGold: 0, muted: true, seenIntro: false };
  const hud = new Hud(game, renderer, save, hooks);
  return { game, hud, renderer, canvas, calls };
}

describe('HUD + renderer', () => {
  it('renders a frame without throwing', () => {
    const h = boot();
    expect(() => h.renderer.render(0.016)).not.toThrow();
    const world = h.renderer.tileFromPoint(200, 320);
    expect(world).toEqual({ x: 5, y: 7 });
    expect(h.renderer.tileFromPoint(-500, -500)).toBeNull();
  });

  it('opens the build palette on a slot and builds a turret', () => {
    const h = boot();
    h.game.gold = 500;
    const slot = h.game.map.slots[0];
    h.hud.onWorldTap(slot);
    const panel = document.getElementById('panel') as HTMLElement;
    expect(panel.classList.contains('hidden')).toBe(false);
    const card = panel.querySelector('[data-act="build-turret"][data-kind="nailgun"]') as HTMLButtonElement;
    expect(card).toBeTruthy();
    card.click();
    expect(h.game.turrets).toHaveLength(1);
    expect(h.game.gold).toBe(455);
    h.hud.tick(0.016);
    expect((document.getElementById('gold') as HTMLElement).textContent).toBe('455');
  });

  it('places a trap through the palette', () => {
    const h = boot();
    h.game.gold = 500;
    const trap = h.game.map.trapSlots[0];
    h.hud.onWorldTap(trap);
    const card = document.querySelector('[data-act="build-trap"][data-kind="spikes"]') as HTMLButtonElement;
    card.click();
    expect(h.game.traps).toHaveLength(1);
  });

  it('sleeps and wakes from the dock', () => {
    const h = boot();
    const sleep = document.getElementById('btn-sleep') as HTMLButtonElement;
    sleep.click();
    expect(h.game.sleeping).toBe(true);
    sleep.click();
    expect(h.game.sleeping).toBe(false);
  });

  it('upgrades the door when tapped at full health and repairs when damaged', () => {
    const h = boot();
    h.game.gold = 500;
    const doorBtn = document.getElementById('btn-door') as HTMLButtonElement;
    doorBtn.click();
    expect(h.game.doorLevel).toBe(2);
    h.game.damageDoor(200);
    const before = h.game.doorHp;
    doorBtn.click();
    expect(h.game.doorHp).toBeGreaterThan(before);
  });

  it('shows the game over screen with run stats', () => {
    const h = boot();
    h.game.damageDoor(999999);
    h.hud.handleEvents(h.game.drainEvents());
    h.hud.tick(0.016);
    const over = document.getElementById('overlay-over') as HTMLElement;
    expect(over.classList.contains('hidden')).toBe(false);
    expect((document.getElementById('over-stats') as HTMLElement).textContent).toContain('MONSTERS KILLED');
  });

  it('offers a single second wind after dying', () => {
    const h = boot();
    h.game.damageDoor(999999);
    h.hud.handleEvents(h.game.drainEvents());
    const revive = document.getElementById('btn-revive') as HTMLButtonElement;
    expect(revive.classList.contains('hidden')).toBe(false);
    revive.click();
    expect(h.calls).toContain('revive');
    expect(h.game.revive()).toBe(true);
    expect(h.game.phase).toBe('build');
    expect(h.game.doorHp).toBeGreaterThan(0);
    h.game.damageDoor(999999);
    expect(h.game.revive()).toBe(false);
  });

  it('opens the pause overlay through the pause button', () => {
    const h = boot();
    (document.getElementById('btn-pause') as HTMLButtonElement).click();
    expect(h.calls).toContain('pause');
  });

  it('toggles sound through the title screen', () => {
    const h = boot();
    (document.getElementById('btn-sound') as HTMLButtonElement).click();
    expect(h.calls).toContain('mute:false');
    expect((document.getElementById('btn-sound') as HTMLElement).textContent).toBe('SOUND: ON');
  });
});
