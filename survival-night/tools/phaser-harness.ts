/**
 * Headless Phaser harness.
 *
 * jsdom supplies the DOM and `@napi-rs/canvas` supplies a real Skia-backed 2D
 * context, which is enough to boot the actual game (`BootScene` → `PlayScene`)
 * and render real frames outside a browser. Used by `tools/phaser-shot.ts`
 * (the committed preview image) and by `tests/phaser-render.test.ts`.
 */

import { JSDOM, VirtualConsole } from 'jsdom';
import { createCanvas, type Canvas, type SKRSContext2D } from '@napi-rs/canvas';

const VIEW_WIDTH = 420;
const VIEW_HEIGHT = 760;

export interface NapiCanvasElement extends HTMLCanvasElement {
  __napi?: { canvas: Canvas; ctx: SKRSContext2D };
}

export interface RenderOptions {
  /** Seconds of simulated night to play before the frame is captured. */
  seconds?: number;
  /** Difficulty for the five bots. */
  difficulty?: 'easy' | 'medium' | 'hard' | 'expert';
  /** Stage the board before the capture (spawn a horde, build stations...). */
  setup?: (match: import('../src/game/Match').Match) => void;
}

export interface RenderResult {
  png: Buffer;
  width: number;
  height: number;
  textures: number;
  anims: number;
  sprites: number;
  torches: number;
  fx: { spawned: number; created: number; released: number; pooled: number };
  matchTime: number;
  enemies: number;
  players: number;
  destroy: () => void;
}

export function installDom(): { dom: JSDOM; contexts: Map<HTMLCanvasElement, Canvas> } {
  const virtualConsole = new VirtualConsole();
  // jsdom has no window manager; Phaser's visibility handler calls focus().
  virtualConsole.on('jsdomError', () => undefined);
  virtualConsole.on('error', () => undefined);

  const dom = new JSDOM(
    `<!doctype html><html><body><div id="stage"><div id="game"></div></div></body></html>`,
    { pretendToBeVisual: true, url: 'http://localhost/', virtualConsole },
  );
  const { window } = dom;
  const contexts = new Map<HTMLCanvasElement, Canvas>();

  // jsdom never decodes image data URLs, and Phaser's TextureManager waits for
  // its built-in 1×1 placeholder images to load before the game will start.
  // A Skia canvas doubles as an "image" that drawImage accepts directly.
  function createShimmerImage(): Record<string, unknown> {
    const canvas = createCanvas(1, 1) as unknown as Record<string, unknown>;
    canvas.complete = true;
    canvas.crossOrigin = '';
    canvas.decode = () => Promise.resolve();
    canvas.addEventListener = (_type: string, handler: () => void) => queueMicrotask(handler);
    canvas.removeEventListener = () => undefined;
    let source = '';
    Object.defineProperty(canvas, 'src', {
      get: () => source,
      set: (value: string) => {
        source = value;
        queueMicrotask(() => (canvas.onload as ((event: unknown) => void) | null)?.({ type: 'load' }));
      },
      configurable: true,
    });
    return canvas;
  }

  class ShimmerImage {
    constructor() {
      return createShimmerImage() as unknown as ShimmerImage;
    }
  }

  const globals: Record<string, unknown> = {
    window,
    document: window.document,
    navigator: window.navigator,
    location: window.location,
    HTMLElement: window.HTMLElement,
    HTMLCanvasElement: window.HTMLCanvasElement,
    HTMLImageElement: window.HTMLImageElement,
    HTMLVideoElement: window.HTMLVideoElement ?? class {},
    HTMLAudioElement: window.HTMLAudioElement ?? class {},
    Audio: class {},
    WebGLRenderingContext: undefined,
    Image: ShimmerImage as unknown as typeof Image,
    Element: window.Element,
    Node: window.Node,
    Event: window.Event,
    MouseEvent: window.MouseEvent,
    KeyboardEvent: window.KeyboardEvent,
    TouchEvent: window.Event,
    CustomEvent: window.CustomEvent,
    DOMParser: window.DOMParser,
    XMLSerializer: window.XMLSerializer,
    getComputedStyle: window.getComputedStyle.bind(window),
    requestAnimationFrame: (cb: FrameRequestCallback) => window.setTimeout(() => cb(Date.now()), 16),
    cancelAnimationFrame: (id: number) => window.clearTimeout(id),
    screen: window.screen,
    innerWidth: VIEW_WIDTH,
    innerHeight: VIEW_HEIGHT,
    outerWidth: VIEW_WIDTH,
    outerHeight: VIEW_HEIGHT,
    scrollX: 0,
    scrollY: 0,
    matchMedia:
      typeof window.matchMedia === 'function'
        ? window.matchMedia.bind(window)
        : (query: string) => ({ matches: false, media: query, onchange: null, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false }),
    devicePixelRatio: 1,
  };
  for (const [key, value] of Object.entries(globals)) {
    Object.defineProperty(globalThis, key, { value, writable: true, configurable: true });
  }
  // Phaser gates its Canvas renderer on `window.CanvasRenderingContext2D`
  // existing; jsdom does not provide it, so advertise the real 2D backend.
  (window as unknown as Record<string, unknown>).CanvasRenderingContext2D = class {};
  (globalThis as unknown as Record<string, unknown>).CanvasRenderingContext2D = class {};
  (globalThis as { window: unknown }).window = window;
  (window as unknown as { focus: () => void }).focus = () => undefined;
  (window as unknown as Record<string, unknown>).globalThis = globalThis;

  const proto = window.HTMLCanvasElement.prototype;

  /** Resolve a drawImage source to something Skia accepts. */
  const toDrawable = (source: unknown): CanvasImageSource => {
    const element = source as NapiCanvasElement | null;
    if (element && element.__napi) return element.__napi.canvas as unknown as CanvasImageSource;
    return source as CanvasImageSource;
  };

  proto.getContext = function getContext(this: NapiCanvasElement, type: string) {
    if (type !== '2d') return null;
    if (!this.__napi) {
      const canvas = createCanvas(Math.max(1, this.width), Math.max(1, this.height));
      this.__napi = { canvas, ctx: canvas.getContext('2d') };
      contexts.set(this, canvas);
    }
    const context = this.__napi.ctx;
    // Painter code passes jsdom canvas elements to drawImage; Skia needs the
    // backing canvas object, so translate at the boundary.
    return new Proxy(context, {
      get(target, prop) {
        if (prop === 'drawImage') {
          return (source: unknown, ...rest: unknown[]) =>
            (target.drawImage as (...args: unknown[]) => void)(toDrawable(source), ...rest);
        }
        const value = Reflect.get(target, prop, target);
        return typeof value === 'function' ? value.bind(target) : value;
      },
      set(target, prop, value) {
        Reflect.set(target, prop, value, target);
        return true;
      },
    }) as unknown as CanvasRenderingContext2D;
  } as never;

  // keep the backing Skia canvas in step with element resizes (Phaser and our
  // sheet painter both size canvases by assignment)
  for (const prop of ['width', 'height'] as const) {
    const descriptor = Object.getOwnPropertyDescriptor(
      Object.getPrototypeOf(window.document.createElement('canvas')),
      prop,
    );
    Object.defineProperty(proto, prop, {
      get(this: NapiCanvasElement) {
        return descriptor?.get?.call(this) ?? 0;
      },
      set(this: NapiCanvasElement, value: number) {
        if (process.env.PHASER_SHOT_DEBUG) console.log('set', prop, value, new Error().stack?.split('\n')[2]?.trim());
        descriptor?.set?.call(this, value);
        if (this.__napi) {
          const { canvas, ctx } = this.__napi;
          canvas.width = Math.max(1, value === this.width ? value : value);
          void ctx;
        }
      },
      configurable: true,
    });
  }

  proto.toDataURL = function toDataURL(this: NapiCanvasElement) {
    const canvas = this.__napi?.canvas;
    return canvas ? `data:image/png;base64,${canvas.toBuffer('image/png').toString('base64')}` : '';
  };

  return { dom, contexts };
}

export async function renderGameFrame(options: RenderOptions = {}): Promise<RenderResult> {
  const { dom, contexts } = installDom();
  const { window } = dom;

  const Phaser = await import('phaser');
  const { Match } = await import('../src/game/Match');
  const { BootScene } = await import('../src/phaser/BootScene');
  const { PlayScene } = await import('../src/phaser/PlayScene');
  const { VIEW } = await import('../src/game/GameConfig');

  const match = new Match({ difficulty: options.difficulty ?? 'medium' });
  match.reset();
  options.setup?.(match);

  let ready = false;
  const errors: unknown[] = [];
  const runtime = {
    match,
    tick: (dt: number) => {
      // Phaser delivers seconds here (PlayScene divides its millisecond delta).
      const steps = Math.max(1, Math.min(10, Math.round(dt / 0.05)));
      for (let i = 0; i < steps && match.state === 'playing'; i++) match.update(0.05, { x: 0, y: 0 });
    },
    isPaused: () => false,
    isLowQuality: () => false,
    onTileClick: () => undefined,
    onTileHover: () => undefined,
    onReady: () => {
      ready = true;
    },
  };

  const host = window.document.getElementById('game') as HTMLElement;
  const game = new Phaser.Game({
    type: Phaser.CANVAS,
    parent: host,
    width: VIEW.width,
    height: VIEW.height,
    backgroundColor: '#06070a',
    banner: false,
    audio: { noAudio: true },
    fps: { target: 60 },
    scale: { mode: Phaser.Scale.NONE, width: VIEW.width, height: VIEW.height },
    scene: [new BootScene(runtime as never), new PlayScene(runtime as never)],
  });
  game.events.on('error', (error: unknown) => errors.push(error));

  if (process.env.PHASER_SHOT_DEBUG) {
    window.setTimeout(() => {
      console.log(
        'debug scenes=',
        game.scene.scenes.map((sc) => `${sc.scene.key}:${sc.scene.isActive() ? 'active' : 'idle'}`),
        'loopRunning=',
        game.loop.running,
        'textures=',
        game.textures.getTextureKeys().length,
      );
    }, 3000);
  }

  const deadline = Date.now() + 20_000;
  while (!ready && Date.now() < deadline) {
    await new Promise((resolveTick) => window.setTimeout(resolveTick, 16));
  }
  if (!ready) throw new Error(`PlayScene never became ready (errors: ${errors.length})`);

  const gameCanvas = game.canvas as NapiCanvasElement;
  const backer = contexts.get(gameCanvas) ?? gameCanvas.__napi?.canvas;
  if (backer && (backer.width !== gameCanvas.width || backer.height !== gameCanvas.height)) {
    backer.width = gameCanvas.width;
    backer.height = gameCanvas.height;
    game.renderer.resize(gameCanvas.width, gameCanvas.height);
  }


  // let the match run, then render a few frames so the scene is fully populated
  await new Promise((resolveTick) => window.setTimeout(resolveTick, (options.seconds ?? 6) * 1000));

  const scene = game.scene.getScene('PlayScene') as unknown as {
    children: { list: unknown[] };
    debugCounts?: () => { torches: number; pooled: number; fx: { spawned: number; created: number; released: number } };
  };
  const counts = scene.debugCounts?.();

  if (!backer) throw new Error('no backing canvas captured for the game canvas');
  const png = backer.toBuffer('image/png');
  return {
    png,
    width: backer.width,
    height: backer.height,
    textures: game.textures.getTextureKeys().length,
    anims: (game.anims as unknown as { anims: Map<string, unknown> }).anims.size,
    sprites: scene.children.list.length,
    torches: counts?.torches ?? 0,
    fx: {
      spawned: counts?.fx.spawned ?? 0,
      created: counts?.fx.created ?? 0,
      released: counts?.fx.released ?? 0,
      pooled: counts?.pooled ?? 0,
    },
    matchTime: match.time,
    enemies: match.enemies.length,
    players: match.players.length,
    destroy: () => {
      game.destroy(true);
      dom.window.close();
    },
  };
}
