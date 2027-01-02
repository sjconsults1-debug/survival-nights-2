/**
 * Headless harness for SURVIVAL NIGHTS.
 *
 * Boots the real `NightsScene` in jsdom with a Skia canvas, steps the real
 * simulation through the scene's own update loop, and hands back a rendered PNG
 * plus counts of what the scene built. Used by `tests/nights-phaser.test.ts` and
 * by `tools/nights-shot.ts` (the committed preview image).
 */

import { createCanvas, type Canvas } from '@napi-rs/canvas';
import { installDom, type NapiCanvasElement } from './phaser-harness';
import { emptyInput } from '../src/nights/core/input';

export interface NightsRenderOptions {
  mode?: 'lone' | 'zombie' | 'guard';
  /** Seconds of gameplay to run before capturing. */
  seconds?: number;
  width?: number;
  height?: number;
  quality?: 'high' | 'low';
  /** Extra scripted input, called every simulation step. */
  drive?: (state: unknown) => void;
}

export interface NightsRenderResult {
  png: Buffer;
  width: number;
  height: number;
  textures: number;
  anims: number;
  sprites: number;
  time: number;
  enemies: number;
  phase: string;
  kills: number;
  mode: string;
  scene: unknown;
  destroy: () => void;
}

/** Mean luminance and standard deviation of a Skia canvas, for blank-frame checks. */
export function luminance(canvas: Canvas): { mean: number; deviation: number } {
  const ctx = canvas.getContext('2d');
  const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  let sum = 0;
  let sumSquares = 0;
  let count = 0;
  for (let i = 0; i < data.length; i += 4 * 97) {
    const value = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
    sum += value;
    sumSquares += value * value;
    count += 1;
  }
  const mean = sum / Math.max(1, count);
  const variance = Math.max(0, sumSquares / Math.max(1, count) - mean * mean);
  return { mean, deviation: Math.sqrt(variance) };
}

export async function renderNightsFrame(options: NightsRenderOptions = {}): Promise<NightsRenderResult> {
  const width = options.width ?? 900;
  const height = options.height ?? 620;
  const { dom, contexts } = installDom();
  const { window } = dom;

  const Phaser = await import('phaser');
  const { NightsScene } = await import('../src/nights/render/scene');
  const sim = await import('../src/nights/sim/game');

  const state = sim.createGame(options.mode ?? 'lone', { seed: 20260101 });
  const input = emptyInput();
  let ready = false;
  let sceneRef: unknown = null;
  /** Simulated seconds, so the test does not depend on wall-clock timing. */
  let simulated = 0;

  const bridge: import('../src/nights/render/scene').NightsBridge = {
    get state() {
      return state;
    },
    tick(dtMs) {
      const dt = Math.min(0.05, dtMs / 1000);
      // Aim slightly to the side and hold fire so the capture shows muzzle
      // flashes, bullets and enemy reactions rather than an idle survivor.
      input.aiming = true;
      const target = state.enemies.find((enemy) => enemy.alive);
      input.aimX = target ? target.x : state.player.x + 3;
      input.aimY = target ? target.y : state.player.y;
      input.firing = state.enemies.some((enemy) => enemy.alive);
      input.moveX = Math.sin(simulated * 0.7) * 0.6;
      input.moveY = Math.cos(simulated * 0.5) * 0.6;
      options.drive?.(state);
      sim.updateGame(state, dt, input);
      sim.drainEvents(state);
      simulated += dt;
    },
    quality: () => options.quality ?? 'high',
    onSceneReady(readyScene) {
      ready = true;
      sceneRef = readyScene;
    },
  };

  const host = window.document.getElementById('game') as HTMLElement;
  const game = new Phaser.Game({
    type: Phaser.CANVAS,
    parent: host,
    width,
    height,
    backgroundColor: '#05070b',
    banner: false,
    audio: { noAudio: true },
    fps: { target: 60 },
    scale: { mode: Phaser.Scale.NONE, width, height },
    scene: [new NightsScene(bridge)],
  });

  const deadline = Date.now() + 20_000;
  while (!ready && Date.now() < deadline) {
    await new Promise((resolve) => window.setTimeout(resolve, 16));
  }
  if (!ready) throw new Error('NightsScene never became ready');

  const scene = game.scene.getScene('Nights') as unknown as { children: { list: unknown[] } };

  // Stepping is driven by Phaser's loop; wait for the requested amount of
  // simulated time rather than sleeping blindly.
  const target = options.seconds ?? 2;
  const simDeadline = Date.now() + 20_000;
  while (simulated < target && Date.now() < simDeadline) {
    await new Promise((resolve) => window.setTimeout(resolve, 16));
  }

  // Let the loop paint at least one more frame, and keep the Skia backer in step
  // with the canvas element (resizing a canvas clears it, so it must happen
  // before the frame we capture, never after).
  const settle = async (): Promise<void> => {
    await new Promise((resolve) => window.setTimeout(resolve, 60));
  };
  const backerOf = (): Canvas => {
    const gameCanvas = game.canvas as NapiCanvasElement;
    const backer = contexts.get(gameCanvas) ?? gameCanvas.__napi?.canvas;
    if (!backer) throw new Error('no backing canvas captured for the game canvas');
    return backer;
  };

  let backer = backerOf();
  const gameCanvas = game.canvas as NapiCanvasElement;
  if (backer.width !== gameCanvas.width || backer.height !== gameCanvas.height) {
    game.renderer.resize(gameCanvas.width, gameCanvas.height);
    await settle();
    backer = backerOf();
  }
  await settle();
  const png = backer.toBuffer('image/png');

  const result: NightsRenderResult = {
    png,
    width: backer.width,
    height: backer.height,
    textures: game.textures.getTextureKeys().length,
    anims: (game.anims as unknown as { anims: Map<string, unknown> }).anims.size,
    sprites: scene.children.list.length,
    time: state.time,
    enemies: state.enemies.length,
    phase: state.phase,
    kills: state.kills,
    mode: state.mode,
    scene: sceneRef,
    destroy: () => {
      game.destroy(true);
      dom.window.close();
    },
  };
  void createCanvas;
  return result;
}
