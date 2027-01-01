/**
 * Sprite-sheet exporter.
 *
 * The game draws procedurally (no image files needed at runtime), so the
 * "sprite sheets" are exported from the *same* painters the renderer uses.
 * That keeps the sheets honest: every frame shown here is a frame the game
 * actually plays, and the frame counts come from the animation tables.
 *
 *   npm run sprites        # writes docs/sprites/*.png
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { Resvg } from '@resvg/resvg-js';
import { SvgCanvas } from './canvas-svg';
import { MONSTER_ANIMS, MONSTER_STATE_ORDER, ACTOR_ANIMS, ACTOR_STATE_ORDER, actorPose } from '../src/render/anim';
import type { ActorState, Facing, MonsterState } from '../src/render/anim';
import { drawHunter, drawSurvivor } from '../src/render/actors';
import { SURVIVORS, TOWERS, type TowerId } from '../src/game/GameConfig';
import { paintBedSprite, SceneRenderer } from '../src/render/SceneRenderer';
import type { Ctx2D } from '../src/render/draw';

const OUT_DIR = new URL('../docs/sprites/', import.meta.url).pathname;
mkdirSync(OUT_DIR, { recursive: true });

const LABEL_W = 96;
const HEADER = 26;
const PAD = 26;
const BG = '#0b0d11';
const PANEL = '#12161d';
const GRID = 'rgba(217, 164, 65, 0.16)';
const TEXT = '#d9d2c2';
const DIM = '#8b8f99';

type Ctx = Ctx2D;

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface Row {
  label: string;
  sub: string;
  frames: number;
  /** Draws one frame inside the given cell box (absolute sheet coordinates). */
  draw: (ctx: Ctx, frame: number, time: number, box: Box) => void;
}

function text(ctx: Ctx, value: string, x: number, y: number, colour = TEXT, size = 10, align: 'left' | 'center' | 'right' = 'left'): void {
  ctx.fillStyle = colour;
  ctx.font = `${size}px "Inter", "Segoe UI", sans-serif`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillText(value, x, y);
}

function drawSheet(name: string, rows: Row[], cellW: number, cellH: number): { file: string; frames: number } {
  const cols = Math.max(...rows.map((row) => row.frames));
  const width = LABEL_W + cols * cellW + PAD;
  const height = HEADER + rows.length * cellH + PAD;
  const canvas = new SvgCanvas(width, height);
  const ctx = canvas as unknown as Ctx;

  ctx.fillStyle = BG;
  ctx.fillRect(0, 0, width, height);
  text(ctx, name, 8, HEADER / 2, TEXT, 13);

  let total = 0;
  rows.forEach((row, rowIndex) => {
    const top = HEADER + rowIndex * cellH;
    ctx.fillStyle = rowIndex % 2 === 0 ? PANEL : '#0f131a';
    ctx.fillRect(0, top, width, cellH);
    ctx.strokeStyle = GRID;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, top + cellH);
    ctx.lineTo(width, top + cellH);
    ctx.stroke();

    text(ctx, row.label, 8, top + cellH / 2 - 5, TEXT, 10.5);
    text(ctx, row.sub, 8, top + cellH / 2 + 7, DIM, 9);
    total += row.frames;

    for (let frame = 0; frame < row.frames; frame++) {
      const cellX = LABEL_W + frame * cellW;
      ctx.strokeStyle = rowIndex % 2 === 0 ? 'rgba(255,255,255,0.05)' : 'rgba(255,255,255,0.03)';
      ctx.beginPath();
      ctx.moveTo(cellX, top);
      ctx.lineTo(cellX, top + cellH);
      ctx.stroke();
      text(ctx, String(frame), cellX + cellW / 2, top + 7, 'rgba(217,164,65,0.55)', 7.5, 'center');
      row.draw(ctx, frame, (frame + 0.5) / row.frames, { x: cellX, y: top, w: cellW, h: cellH });
    }
  });

  const svg = canvas.toSvg();
  const png = new Resvg(svg, { fitTo: { mode: 'zoom', value: 2 } }).render().asPng();
  writeFileSync(`${OUT_DIR}${name}.png`, png);
  console.log(`wrote docs/sprites/${name}.png (${(png.length / 1024).toFixed(1)} kB, ${total} frames)`);
  return { file: `${name}.png`, frames: total };
}

const FACINGS: Facing[] = ['down', 'up', 'left', 'right'];

function survivorRows(look: (typeof SURVIVORS)[number]): Row[] {
  return ACTOR_STATE_ORDER.flatMap<Row>((state) => {
    const def = ACTOR_ANIMS[state];
    if (state !== 'walk') {
      return [
        {
          label: state,
          sub: `${def.frames} frames`,
          frames: def.frames,
          draw: (ctx, frame, time, box) => {
            drawCell(ctx, box, (inner) => {
              const pose = actorPose(state as ActorState, frame, time);
              drawSurvivor(inner, look, pose, 'down', {});
            });
          },
        },
      ];
    }
    return FACINGS.map<Row>((facing) => ({
      label: `walk ${facing}`,
      sub: `${def.frames} frames`,
      frames: def.frames,
      draw: (ctx, frame, time, box) => {
        drawCell(ctx, box, (inner) => {
          const pose = actorPose('walk', frame, time);
          drawSurvivor(inner, look, pose, facing, {});
        });
      },
    }));
  });
}

function monsterRows(): Row[] {
  return MONSTER_STATE_ORDER.flatMap<Row>((state) => {
    const def = MONSTER_ANIMS[state];
    if (state !== 'walk') {
      return [
        {
          label: state,
          sub: `${def.frames} frames`,
          frames: def.frames,
          draw: (ctx, frame, _time, box) => {
            drawCell(ctx, box, (inner) => {
              drawHunter(inner, { state: state as MonsterState, frame, frames: def.frames }, 'down', {});
            });
          },
        },
      ];
    }
    return FACINGS.map<Row>((facing) => ({
      label: `walk ${facing}`,
      sub: `${def.frames} frames`,
      frames: def.frames,
      draw: (ctx, frame, _time, box) => {
        drawCell(ctx, box, (inner) => {
          drawHunter(inner, { state: 'walk', frame, frames: def.frames }, facing, {});
        });
      },
    }));
  });
}

/** Places a painter inside a sheet cell with a ground shadow. */
function drawCell(ctx: Ctx, box: Box, paint: (ctx: Ctx) => void): void {
  ctx.save();
  ctx.translate(box.x + box.w / 2, box.y + box.h - 12);
  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  ctx.beginPath();
  ctx.arc(0, 2, Math.min(15, box.w * 0.24), 0, Math.PI * 2);
  ctx.fill();
  ctx.scale(1.6, 1.6);
  paint(ctx);
  ctx.restore();
}

// ---------------------------------------------------------------- survivors

const written: { file: string; frames: number }[] = [];
const summary: string[] = ['# Generated sprite sheets', ''];
summary.push('Every frame below is produced by the same painters the game renders with.');
summary.push('Regenerate with `npm run sprites` (writes into `docs/sprites/`).');
summary.push('');

for (const survivor of SURVIVORS) {
  const file = `survivor-${survivor.name.toLowerCase()}`;
  const result = drawSheet(file, survivorRows(survivor), 56, 66);
  written.push(result);
  summary.push(`- \`${result.file}\` — ${survivor.name}: ${result.frames} frames`);
}

const hunter = drawSheet('hunter', monsterRows(), 84, 92);
written.push(hunter);
summary.push(`- \`${hunter.file}\` — Dream Hunter: ${hunter.frames} frames`);

// ---------------------------------------------------------------- buildings

const towerOrder: TowerId[] = [
  'ballista',
  'cannon',
  'moon',
  'radar',
  'scripture',
  'repairBench',
  'devilsBook',
  'spiderNet',
  'aegis',
  'mimic',
];
const spriteRenderer = new SceneRenderer();
const buildingRows: Row[] = towerOrder.map((type) => ({
  label: TOWERS[type].name,
  sub: '4 anim frames',
  frames: 4,
  draw: (ctx, frame, time, box) => {
    ctx.save();
    ctx.translate(box.x + box.w / 2 - 15, box.y + box.h / 2 - 15 + Math.sin(time * Math.PI * 2) * 1.5);
    spriteRenderer.paintBuildingSprite(
      ctx,
      type,
      type === 'ballista' ? Math.min(3, 1 + frame) : 1,
      0,
      0,
      time * 2,
      type === 'ballista' ? Math.PI / 2 + frame * 0.5 : 0,
      frame === 3 ? 0.12 : 0,
    );
    ctx.restore();
  },
}));
// The rows above draw themselves at absolute positions, so give them empty labels.
const buildings = drawSheet(
  'buildings',
  buildingRows,
  74,
  74,
);
written.push(buildings);
summary.push(`- \`${buildings.file}\` — Buildings (levels + fire animation): ${buildings.frames} frames`);

// --------------------------------------------------------------------- beds

const bedRows: Row[] = [
  {
    label: 'beds',
    sub: '6 levels',
    frames: 6,
    draw: (ctx, frame, _time, box) => {
      paintBedSprite(ctx, frame + 1, box.x + 6, box.y + box.h / 2 - 22, box.w - 12, box.w * 0.62);
    },
  },
];
const beds = drawSheet('beds', bedRows, 74, 84);
written.push(beds);
summary.push(`- \`${beds.file}\` — Bed progression (Damp Cot → Royal Dream Bed): ${beds.frames} levels`);

writeFileSync(`${OUT_DIR}README.md`, `${summary.join('\n')}\n`);
const totalFrames = written.reduce((sum, item) => sum + item.frames, 0);
console.log(`\n${written.length} sheets, ${totalFrames} animated frames total`);
