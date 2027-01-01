// @vitest-environment jsdom
/**
 * Boots the real entry point (renderer + HUD + simulation + loop) inside jsdom
 * with a stubbed 2D context, then drives it like a player would.
 */

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';

function stubContext(): CanvasRenderingContext2D {
  const gradient = { addColorStop: () => undefined };
  const base: Record<string | symbol, unknown> = {
    measureText: (text: string) => ({ width: text.length * 6 }),
    createLinearGradient: () => gradient,
    createRadialGradient: () => gradient,
    createPattern: () => null,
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

interface DebugApi {
  game: {
    phase: string;
    gold: number;
    wave: number;
    turrets: unknown[];
    buildTimer: number;
    map: { slots: { x: number; y: number }[] };
    startWave: () => void;
  };
  hud: { onWorldTap: (tile: { x: number; y: number }) => void };
  renderer: { tileFromPoint: (x: number, y: number) => { x: number; y: number } | null };
}

const wait = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));

beforeAll(async () => {
  const html = readFileSync(resolve(__dirname, '../index.html'), 'utf8');
  const body = html.slice(html.indexOf('<body>') + 6, html.indexOf('</body>'));
  document.body.innerHTML = body.replace(/<script[\s\S]*?<\/script>/g, '');

  Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
    value: () => stubContext(),
    configurable: true,
  });
  HTMLCanvasElement.prototype.getBoundingClientRect = function rect() {
    return {
      width: 420,
      height: 700,
      top: 0,
      left: 0,
      right: 420,
      bottom: 700,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    } as DOMRect;
  };

  await import('./main');
  await wait(60);
});

const api = (): DebugApi => (window as unknown as { survivalNights: DebugApi }).survivalNights;

describe('game boot', () => {
  it('starts paused on the title screen', () => {
    const { game } = api();
    expect(game.phase).toBe('build');
    expect((document.getElementById('overlay-start') as HTMLElement).classList.contains('hidden')).toBe(false);
    expect(document.getElementById('stage')?.classList.contains('locked')).toBe(true);
  });

  it('plays after the start button is pressed', async () => {
    (document.getElementById('btn-play') as HTMLButtonElement).click();
    await wait(400);
    const { game } = api();
    expect((document.getElementById('overlay-start') as HTMLElement).classList.contains('hidden')).toBe(true);
    expect(document.getElementById('stage')?.classList.contains('locked')).toBe(false);
    expect(game.buildTimer).toBeLessThan(30);
    expect(game.gold).toBeGreaterThan(80);
  });

  it('can build from a world tap and start the wave', async () => {
    const { game, hud } = api();
    game.gold = 500;
    hud.onWorldTap(game.map.slots[0]);
    const card = document.querySelector('[data-act="build-turret"][data-kind="nailgun"]') as HTMLButtonElement;
    expect(card).toBeTruthy();
    card.click();
    expect(game.turrets.length).toBe(1);
    (document.getElementById('btn-ready') as HTMLButtonElement).click();
    expect(game.phase).toBe('wave');
    await wait(120);
    expect((document.getElementById('phase-label') as HTMLElement).textContent).toMatch(/FIGHT|INCOMING/);
  });
});
