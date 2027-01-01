// @vitest-environment jsdom
/**
 * Phaser interop checks.
 *
 * jsdom has no WebGL and no real 2D context, so the engine itself cannot render
 * here. What *can* go subtly wrong — and silently black-screen a game — is the
 * import shape (Phaser exposes named exports only in its ESM build) and our
 * scenes failing to extend the engine's `Scene` class. Both are pinned below by
 * importing the real Phaser bundle and instantiating the real scenes.
 */

import { describe, expect, it, beforeAll } from 'vitest';

/**
 * Minimal 2D context so Phaser's feature detection can run under jsdom.
 * Unknown members resolve to no-ops, which is enough for detection code.
 */
function stubCanvas(): void {
  const imageData = { data: new Uint8ClampedArray(4), width: 1, height: 1, colorSpace: 'srgb' };
  const base = {
    canvas: null as HTMLCanvasElement | null,
    fillStyle: '#000',
    strokeStyle: '#000',
    globalAlpha: 1,
    globalCompositeOperation: 'source-over',
    font: '10px sans-serif',
    lineWidth: 1,
    getImageData: () => imageData,
    createImageData: () => imageData,
    putImageData: () => undefined,
    measureText: () => ({ width: 8 }),
    createLinearGradient: () => ({ addColorStop: () => undefined }),
    createRadialGradient: () => ({ addColorStop: () => undefined }),
    createPattern: () => null,
    getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }),
    setTransform: () => undefined,
  };
  HTMLCanvasElement.prototype.getContext = function getContext(this: HTMLCanvasElement) {
    base.canvas = this;
    return new Proxy(base, {
      get(target, prop) {
        if (prop in target) return (target as Record<string | symbol, unknown>)[prop];
        return () => undefined;
      },
      set(target, prop, value) {
        Reflect.set(target, prop, value);
        return true;
      },
    }) as unknown as CanvasRenderingContext2D;
  } as never;
}

beforeAll(() => {
  stubCanvas();
});

describe('phaser interop', () => {
  it('imports Phaser as a namespace with the classes the game uses', async () => {
    const Phaser = await import('phaser');
    expect(typeof Phaser.Game).toBe('function');
    expect(typeof Phaser.Scene).toBe('function');
    expect(typeof Phaser.AUTO).toBe('number');
    expect(typeof Phaser.Scale.FIT).toBe('number');
    expect(typeof Phaser.Math.Linear).toBe('function');
  });

  it('builds our scenes on top of the real Scene class', async () => {
    const Phaser = await import('phaser');
    const { BootScene } = await import('../src/phaser/BootScene');
    const { PlayScene } = await import('../src/phaser/PlayScene');
    const { Match } = await import('../src/game/Match');

    const match = new Match();
    match.reset();
    const runtime = {
      match,
      tick: () => undefined,
      isPaused: () => true,
      isLowQuality: () => false,
      onTileClick: () => undefined,
      onTileHover: () => undefined,
    };

    const boot = new BootScene(runtime);
    const play = new PlayScene(runtime);
    expect(boot).toBeInstanceOf(Phaser.Scene);
    expect(play).toBeInstanceOf(Phaser.Scene);
    // the scene key is read by `scene.start('PlayScene')` from the boot scene
    expect((boot as unknown as { sys: { settings: { key: string } } }).sys.settings.key).toBe('BootScene');
    expect((play as unknown as { sys: { settings: { key: string } } }).sys.settings.key).toBe('PlayScene');
  });

  it('exposes a game config with the portrait stage the CSS expects', async () => {
    const { VIEW } = await import('../src/game/GameConfig');
    const Phaser = await import('phaser');
    const { createGame } = await import('../src/phaser/game');
    expect(typeof createGame).toBe('function');
    expect(typeof Phaser.Scale.CENTER_BOTH).toBe('number');
    expect(VIEW.width).toBe(420);
    expect(VIEW.height).toBe(760);
  });
});
