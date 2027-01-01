/**
 * Renders frames of the real game to PNG for visual review.
 * Run with: npx vite-node tools/preview.ts
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { JSDOM } from 'jsdom';
import { Resvg } from '@resvg/resvg-js';
import { SvgCanvas } from './canvas-svg';

const CSS_W = 540;
const CSS_H = 860;

const dom = new JSDOM('<!doctype html><html><body></body></html>', { pretendToBeVisual: true });
const g = globalThis as unknown as Record<string, unknown>;
g.window = dom.window;
g.document = dom.window.document;
g.HTMLCanvasElement = dom.window.HTMLCanvasElement;
g.HTMLElement = dom.window.HTMLElement;
g.requestAnimationFrame = (cb: (t: number) => void): number => setTimeout(() => cb(Date.now()), 16) as unknown as number;

const proto = dom.window.HTMLCanvasElement.prototype as unknown as {
  getContext: (id: string) => unknown;
  __ctx?: SvgCanvas;
};
proto.getContext = function getContext(this: HTMLCanvasElement & { __svg?: SvgCanvas }) {
  if (!this.__svg) {
    this.__svg = new SvgCanvas(this.width || 300, this.height || 150);
  }
  return this.__svg;
} as never;

const { Game } = await import('../src/game/game');
const { Renderer } = await import('../src/render/renderer');
const { turretStats } = await import('../src/game/economy');

function makeCanvas(svg: SvgCanvas): HTMLCanvasElement {
  const canvas = {
    width: 300,
    height: 150,
    getContext: () => svg,
    getBoundingClientRect: () => ({
      width: CSS_W,
      height: CSS_H,
      top: 0,
      left: 0,
      right: CSS_W,
      bottom: CSS_H,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    }),
  } as unknown as HTMLCanvasElement;
  return canvas;
}

function renderToPng(name: string, game: InstanceType<typeof Game>, setup: (game: InstanceType<typeof Game>) => void): void {
  const svg = new SvgCanvas(300, 150);
  const canvas = makeCanvas(svg);
  const renderer = new Renderer(canvas, game);
  setup(game);
  // Let effects animate a little.
  for (let i = 0; i < 40; i++) game.update(1 / 60);
  renderer.render(1 / 60);
  svg.width = canvas.width;
  svg.height = canvas.height;
  const png = new Resvg(svg.toSvg(), { fitTo: { mode: 'width', value: CSS_W * 2 } }).render().asPng();
  const outDir = resolve(process.cwd(), 'docs');
  mkdirSync(outDir, { recursive: true });
  writeFileSync(resolve(outDir, `${name}.png`), png);
  console.log(`wrote docs/${name}.png (${png.length} bytes)`);
}

// ------------------------------------------------------------------ scene 1

{
  const game = new Game();
  game.gold = 800;
  const slots = game.map.slots;
  const kinds = ['nailgun', 'nailgun', 'cannon', 'cryo', 'coil', 'nailgun', 'cannon', 'cryo'] as const;
  slots.forEach((slot, i) => game.buildTurret(slot, kinds[i % kinds.length]));
  game.turrets.forEach((t, i) => {
    for (let lv = 1; lv < (i % 3) + 1; lv++) game.upgradeTurret(t.id);
  });
  game.map.trapSlots.forEach((slot, i) => game.buildTrap(slot, i % 2 === 0 ? 'spikes' : 'shock'));
  game.bedLevel = 3;
  game.sfx; // no-op
  renderToPng('preview-build', game, () => undefined);
}

// ------------------------------------------------------------------ scene 2

{
  const game = new Game();
  game.gold = 900;
  game.wave = 7;
  const slots = game.map.slots;
  const kinds = ['nailgun', 'cannon', 'coil', 'cryo', 'nailgun', 'cannon', 'coil', 'nailgun'] as const;
  slots.forEach((slot, i) => game.buildTurret(slot, kinds[i % kinds.length]));
  game.turrets.forEach((t) => {
    for (let lv = 1; lv < 4; lv++) game.upgradeTurret(t.id);
  });
  game.map.trapSlots.forEach((slot, i) => game.buildTrap(slot, i % 2 === 0 ? 'shock' : 'spikes'));
  game.doorLevel = 4;
  game.doorHp = game.doorMax * 0.55;
  game.startWave();
  // Advance until turrets are actually firing so beams/impacts show up.
  for (let i = 0; i < 60 * 20; i++) {
    game.update(1 / 60);
    if (game.beams.length > 0 && game.enemies.length > 2) break;
  }
  for (let i = 0; i < 2; i++) game.update(1 / 60);
  game.addFloater(216, 230, '+512', '#ffd75e', 14);
  game.addFloater(300, 300, 'LEVEL UP', '#8ef06a', 14);
  renderToPng('preview-wave', game, () => undefined);
  const t = game.turrets[0];
  if (t) console.log('first turret dps', turretStats(t.kind, t.level).dps);
}
