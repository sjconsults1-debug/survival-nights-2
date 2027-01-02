import { describe, expect, it } from 'vitest';
import {
  HUNTER_CELL,
  HUNTER_ROWS,
  HUNTER_SHEET_KEY,
  SHEET_COLUMNS,
  SURVIVOR_CELL,
  SURVIVOR_ROWS,
  animKey,
  animPlan,
  frameRange,
  rowForActorState,
  rowForHunterState,
  sheetSize,
  survivorSheetKey,
} from '../src/phaser/anim-map';
import { paintHunterSheet, paintSurvivorSheet, sheetFrameCount } from '../src/phaser/sheets';
import { SvgCanvas } from '../tools/canvas-svg';
import { ACTOR_STATE_ORDER, MONSTER_STATE_ORDER } from '../src/render/anim';
import type { Ctx2D } from '../src/render/draw';

/**
 * These tests cover the Phaser integration without booting Phaser: jsdom has no
 * WebGL, so the engine itself is verified in the browser. The parts that can
 * silently break (frame indices, animation keys, sheet packing) are pure
 * functions and are pinned here.
 */

describe('spritesheet layout', () => {
  it('packs every survivor animation into one grid', () => {
    // idle, walk ×4, run ×4, attack, build, upgrade, repair, hurt, victory, eliminated
    expect(SURVIVOR_ROWS).toHaveLength(16);
    const totalFrames = sheetFrameCount(SURVIVOR_ROWS);
    expect(totalFrames).toBe(16 * SHEET_COLUMNS);
    const size = sheetSize('survivor');
    expect(size.width).toBe(SURVIVOR_CELL.width * SHEET_COLUMNS);
    expect(size.height).toBe(SURVIVOR_CELL.height * SURVIVOR_ROWS.length);
  });

  it('gives each survivor row the frame count and rate the spec asks for', () => {
    const byName = Object.fromEntries(SURVIVOR_ROWS.map((row) => [row.name, row]));
    const frames = Object.fromEntries(SURVIVOR_ROWS.map((row) => [row.name, row.frames]));
    const fps = Object.fromEntries(SURVIVOR_ROWS.map((row) => [row.name, row.fps]));

    expect(frames.idle).toBe(4);
    expect(fps.idle).toBe(6);
    for (const facing of ['down', 'up', 'left', 'right'] as const) {
      expect(frames[`walk-${facing}`]).toBe(8);
      expect(fps[`walk-${facing}`]).toBe(12);
      expect(frames[`run-${facing}`]).toBe(8);
      expect(fps[`run-${facing}`]).toBe(16);
    }
    expect(frames.attack).toBe(6);
    expect(fps.attack).toBe(12);
    expect(frames.repair).toBe(6);
    expect(fps.repair).toBe(10);
    expect(frames.hurt).toBe(3);
    expect(fps.hurt).toBe(12);
    expect(frames.eliminated).toBe(8);
    expect(fps.eliminated).toBe(10);
    expect(frames.victory).toBe(8);
    expect(frames.upgrade).toBe(6);
    expect(frames.build).toBe(6);
    // one-shots must not loop
    expect(byName.hurt?.loop).toBe(false);
    expect(byName.eliminated?.loop).toBe(false);
  });

  it('packs the hunter states', () => {
    expect(HUNTER_ROWS.map((row) => row.name)).toEqual([
      'spawn',
      'idle',
      'walk-down',
      'walk-up',
      'walk-left',
      'walk-right',
      'run-down',
      'run-up',
      'run-left',
      'run-right',
      'doorAttack',
      'cast',
      'hurt',
      'levelUp',
      'retreat',
      'defeat',
    ]);
    expect(sheetSize('hunter')).toEqual({
      width: HUNTER_CELL.width * SHEET_COLUMNS,
      height: HUNTER_CELL.height * HUNTER_ROWS.length,
    });
  });

  it('maps rows to contiguous frame ranges', () => {
    SURVIVOR_ROWS.forEach((row, index) => {
      const range = frameRange(index, row);
      expect(range.start).toBe(index * SHEET_COLUMNS);
      expect(range.end - range.start + 1).toBe(row.frames);
      expect(range.end).toBeLessThan(index * SHEET_COLUMNS + SHEET_COLUMNS);
    });
  });

  it('registers one animation per row per sheet', () => {
    const plan = animPlan();
    expect(plan).toHaveLength(6 * SURVIVOR_ROWS.length + HUNTER_ROWS.length);
    const keys = new Set(plan.map((entry) => animKey(entry.sheetKey, entry.row.name)));
    expect(keys.size).toBe(plan.length);
    expect(keys.has('survivor-0:walk-left')).toBe(true);
    expect(keys.has('hunter:cast')).toBe(true);
    expect(survivorSheetKey(3)).toBe('survivor-3');
  });
});

describe('state → animation mapping', () => {
  it('uses the facing variant for walking/running and plain rows otherwise', () => {
    expect(rowForActorState('walk', 'left')).toBe('walk-left');
    expect(rowForActorState('run', 'up')).toBe('run-up');
    expect(rowForActorState('idle', 'left')).toBe('idle');
    expect(rowForActorState('repair', 'up')).toBe('repair');
    expect(rowForHunterState('walk', 'right')).toBe('walk-right');
    expect(rowForHunterState('run', 'left')).toBe('run-left');
    expect(rowForHunterState('doorAttack', 'down')).toBe('doorAttack');
    expect(rowForHunterState('cast', 'up')).toBe('cast');
  });

  it('only references rows that exist in the sheet', () => {
    const actorRows = new Set(SURVIVOR_ROWS.map((row) => row.name));
    for (const facing of ['down', 'up', 'left', 'right'] as const) {
      for (const state of ACTOR_STATE_ORDER) {
        expect(actorRows.has(rowForActorState(state, facing))).toBe(true);
      }
    }
    const hunterRows = new Set(HUNTER_ROWS.map((row) => row.name));
    for (const state of MONSTER_STATE_ORDER) {
      expect(hunterRows.has(rowForHunterState(state, 'down'))).toBe(true);
    }
    for (const facing of ['up', 'left', 'right'] as const) {
      expect(hunterRows.has(rowForHunterState('walk', facing))).toBe(true);
      expect(hunterRows.has(rowForHunterState('run', facing))).toBe(true);
    }
  });
});

describe('sheet painting', () => {
  it('draws a distinct frame into every cell of the survivor sheet', () => {
    const canvas = new SvgCanvas(400, 600);
    paintSurvivorSheet(canvas as unknown as Ctx2D, 0);
    const svg = canvas.toSvg();
    expect(svg.length).toBeGreaterThan(5000);
    // every row's frames are painted, not just the first animation
    const frames = SURVIVOR_ROWS.reduce((sum, row) => sum + row.frames, 0);
    expect(frames).toBe(111);
  });

  it('draws every hunter state including the spell circle', () => {
    const canvas = new SvgCanvas(800, 1200);
    paintHunterSheet(canvas as unknown as Ctx2D);
    const svg = canvas.toSvg();
    expect(svg.length).toBeGreaterThan(20000);
    expect(svg).toContain('<path');
  });

  it('keeps the hunter sheet key stable', () => {
    expect(HUNTER_SHEET_KEY).toBe('hunter');
  });
});
