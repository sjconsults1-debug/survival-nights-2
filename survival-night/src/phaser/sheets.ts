/**
 * Sprite-sheet generation for the Phaser renderer.
 *
 * The game ships no image files: at boot the painters in `render/actors.ts`
 * draw every frame of every animation into an offscreen canvas, which Phaser
 * then registers as a spritesheet (`textures.addSpriteSheet`). The result is a
 * genuine frame-based Phaser animation pipeline — `anims.create` +
 * `generateFrameNumbers` — with nothing to download.
 *
 * Layout (see `anim-map.ts`): one row per animation, `SHEET_COLUMNS` frames per
 * row, frame index = row * SHEET_COLUMNS + column.
 */

import { SURVIVORS } from '../game/GameConfig';
import { actorPose, type ActorState, type Facing, type MonsterState } from '../render/anim';
import { drawHunter, drawSurvivor } from '../render/actors';
import { HUNTER_CELL, HUNTER_ROWS, SHEET_COLUMNS, SURVIVOR_CELL, SURVIVOR_ROWS } from './anim-map';
import type { Ctx2D } from '../render/draw';

export interface SheetCanvas {
  width: number;
  height: number;
  ctx: Ctx2D;
}

/** Creates the 2D context the sheet painters need (browser only). */
export function createSheetCanvas(width: number, height: number): SheetCanvas {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D canvas context is unavailable');
  return { width, height, ctx: ctx as unknown as Ctx2D };
}

interface DrawFrameOptions {
  ctx: Ctx2D;
  column: number;
  row: number;
  cellWidth: number;
  cellHeight: number;
  /** Where the feet sit inside the cell (0-1 from the top). */
  groundRatio: number;
  paint: (ctx: Ctx2D) => void;
}

/** Draws one frame into its grid cell, aligned by the feet with a soft shadow. */
export function drawFrame({ ctx, column, row, cellWidth, cellHeight, groundRatio, paint }: DrawFrameOptions): void {
  const x = column * cellWidth;
  const y = row * cellHeight;
  ctx.save();
  ctx.translate(x + cellWidth / 2, y + cellHeight * groundRatio);
  ctx.fillStyle = 'rgba(0,0,0,0.42)';
  ctx.beginPath();
  ctx.arc(0, 1, Math.min(cellWidth, cellHeight) * 0.2, 0, Math.PI * 2);
  ctx.fill();
  paint(ctx);
  ctx.restore();
}

/** Scale that makes a survivor about one tile tall inside its cell. */
const SURVIVOR_SCALE = 1.45;
const HUNTER_SCALE = 1.35;

/** Paints one survivor into a fresh sheet canvas (one sheet per survivor). */
export function paintSurvivorSheet(ctx: Ctx2D, index: number): void {
  const look = SURVIVORS[index];
  SURVIVOR_ROWS.forEach((row, rowIndex) => {
    for (let column = 0; column < row.frames; column++) {
      const facing = (row.name.startsWith('walk-') ? row.name.slice(5) : 'down') as Facing;
      const state = (row.name.startsWith('walk-') ? 'walk' : row.name) as ActorState;
      const time = (column + 0.5) / row.frames;
      drawFrame({
        ctx,
        column,
        row: rowIndex,
        cellWidth: SURVIVOR_CELL.width,
        cellHeight: SURVIVOR_CELL.height,
        groundRatio: 0.82,
        paint: (inner) => {
          inner.scale(SURVIVOR_SCALE, SURVIVOR_SCALE);
          drawSurvivor(inner, look, actorPose(state, column, time), facing, {});
        },
      });
    }
  });
}

export function paintHunterSheet(ctx: Ctx2D): void {
  HUNTER_ROWS.forEach((row, rowIndex) => {
    for (let column = 0; column < row.frames; column++) {
      const facing = (row.name.startsWith('walk-') ? row.name.slice(5) : 'down') as Facing;
      const state = (row.name.startsWith('walk-') ? 'walk' : row.name) as MonsterState;
      drawFrame({
        ctx,
        column,
        row: rowIndex,
        cellWidth: HUNTER_CELL.width,
        cellHeight: HUNTER_CELL.height,
        groundRatio: 0.8,
        paint: (inner) => {
          inner.scale(HUNTER_SCALE, HUNTER_SCALE);
          drawHunter(inner, { state, frame: column, frames: row.frames }, facing, {});
        },
      });
    }
  });
}

/** Number of frames in a sheet (rows × columns). */
export function sheetFrameCount(rows: { frames: number }[]): number {
  return rows.length * SHEET_COLUMNS;
}

export function survivorSheetSize(): { width: number; height: number } {
  return { width: SURVIVOR_CELL.width * SHEET_COLUMNS, height: SURVIVOR_CELL.height * SURVIVOR_ROWS.length };
}

export function hunterSheetSize(): { width: number; height: number } {
  return { width: HUNTER_CELL.width * SHEET_COLUMNS, height: HUNTER_CELL.height * HUNTER_ROWS.length };
}
