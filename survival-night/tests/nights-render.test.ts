/**
 * SURVIVAL NIGHTS — rendering tests.
 *
 * These run the real painters against a Skia-backed canvas (the same backend the
 * browser uses), so the isometric projection, the generated sprite sheets and
 * the ground bake are all verified headlessly.
 */

import { createCanvas } from '@napi-rs/canvas';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createGame } from '../src/nights/sim/game';
import {
  BLOCK_H,
  TILE_H,
  TILE_W,
  ambientTint,
  hash2,
  isoBounds,
  isoToScreen,
  paintGround,
  paintProp,
  paintShadow,
  paintTile,
  screenToIso,
  type Ctx2D,
} from '../src/nights/render/iso';
import type { Prop, PropKind } from '../src/nights/sim/worldgen';
import {
  ACTOR_CELL,
  CLIP_FRAMES,
  DIRS,
  ENEMY_CLIPS,
  PLAYER_CLIPS,
  SHEET_COLUMNS,
  bakeEnemySheet,
  bakeItemSprite,
  bakePlayerSheet,
  bakeWeaponSprite,
  frameIndex,
  frameForTime,
  poseFor,
  rowFor,
  sheetSizeFor,
  weaponOffset,
} from '../src/nights/render/actors';
import { WEAPON_ORDER } from '../src/nights/data/weapons';
import { ENEMY_ORDER } from '../src/nights/data/enemies';

const PROP_KINDS: PropKind[] = ['tree', 'pine', 'rock', 'car', 'crate', 'barrel', 'lamp', 'fence', 'wall', 'supply'];

const canvasOf = (width: number, height: number) => {
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext('2d') as unknown as Ctx2D;
  return { canvas, ctx };
};

const hasPixels = (ctx: Ctx2D, width: number, height: number): number => {
  const data = (ctx as unknown as { getImageData: (x: number, y: number, w: number, h: number) => { data: Uint8ClampedArray } }).getImageData(
    0,
    0,
    width,
    height,
  ).data;
  let painted = 0;
  for (let i = 3; i < data.length; i += 4) if (data[i] > 8) painted += 1;
  return painted;
};

beforeAll(() => {
  // The sheet bakers only need `createElement('canvas')`; Skia canvases already
  // expose `width`, `height` and a 2D context, and drawImage accepts them.
  const globals = globalThis as unknown as { document?: unknown };
  globals.document = {
    createElement: (tag: string) => {
      if (tag !== 'canvas') throw new Error(`unexpected element ${tag}`);
      return createCanvas(1, 1);
    },
  };
});

afterAll(() => {
  delete (globalThis as unknown as { document?: unknown }).document;
});

describe('isometric projection', () => {
  it('maps cells to screen space and back', () => {
    const bounds = isoBounds({ w: 30, h: 30 });
    // A 30×30 grid spans 30 tiles across the iso diamond.
    expect(bounds.width).toBeGreaterThanOrEqual(TILE_W * 30);
    expect(bounds.height).toBeGreaterThanOrEqual(TILE_H * 30);
    expect(bounds.offsetX).toBeGreaterThan(0);
    for (const [x, y] of [
      [0, 0],
      [1, 0],
      [0, 1],
      [7.5, 3.25],
      [29, 29],
    ] as const) {
      const screen = isoToScreen(x, y, bounds);
      const back = screenToIso(screen.x, screen.y, bounds);
      expect(back.x).toBeCloseTo(x, 5);
      expect(back.y).toBeCloseTo(y, 5);
    }
  });

  it('draws a tile on the diagonal grid with the documented block height', () => {
    const bounds = isoBounds({ w: 4, h: 4 });
    const a = isoToScreen(0, 0, bounds);
    const b = isoToScreen(1, 0, bounds);
    const c = isoToScreen(0, 1, bounds);
    expect(b.x - a.x).toBeCloseTo(TILE_W / 2, 5);
    expect(b.y - a.y).toBeCloseTo(TILE_H / 2, 5);
    expect(c.x - a.x).toBeCloseTo(-TILE_W / 2, 5);
    expect(c.y - a.y).toBeCloseTo(TILE_H / 2, 5);
    expect(BLOCK_H).toBeGreaterThan(0);
  });

  it('hashes deterministically', () => {
    expect(hash2(3, 4, 7)).toBe(hash2(3, 4, 7));
    expect(hash2(3, 4, 7)).not.toBe(hash2(4, 3, 7));
    expect(hash2(1, 2)).toBeGreaterThanOrEqual(0);
    expect(hash2(1, 2)).toBeLessThanOrEqual(1);
  });

  it('returns a mode specific ambient tint', () => {
    expect(ambientTint('lone')).not.toBe(ambientTint('zombie'));
    expect(ambientTint('guard')).not.toBe(ambientTint('lone'));
  });
});

describe('tile and prop painters', () => {
  it('paints every tile kind', () => {
    const { ctx } = canvasOf(TILE_W * 2, TILE_H * 4);
    for (const kind of ['ground', 'grass', 'road', 'floor', 'rubble', 'water'] as const) {
      expect(() => paintTile(ctx, 40, 40, kind, 1, 2, 7)).not.toThrow();
    }
    expect(hasPixels(ctx, TILE_W * 2, TILE_H * 4)).toBeGreaterThan(0);
  });

  it('paints every prop kind, including shadows', () => {
    const { ctx } = canvasOf(160, 160);
    for (const kind of PROP_KINDS) {
      const prop: Prop = { x: 2, y: 3, kind, solid: false, scale: 1, variant: 1 };
      expect(() => paintProp(ctx, 80, 120, prop, 5)).not.toThrow();
    }
    paintShadow(ctx, 80, 130, 1, 0.4);
    expect(hasPixels(ctx, 160, 160)).toBeGreaterThan(0);
  });

  it('bakes the ground for all three modes without empty output', () => {
    for (const mode of ['lone', 'zombie', 'guard'] as const) {
      const state = createGame(mode, { seed: 4242 });
      const bounds = isoBounds(state.world);
      const { ctx } = canvasOf(bounds.width, bounds.height);
      paintGround(ctx, state.world, bounds, { quality: 'high' });
      const painted = hasPixels(ctx, bounds.width, bounds.height);
      expect(painted).toBeGreaterThan(bounds.width * bounds.height * 0.9);
    }
  });

  it('bakes a cheaper ground for low quality', () => {
    const state = createGame('lone', { seed: 909 });
    const bounds = isoBounds(state.world);
    const high = canvasOf(bounds.width, bounds.height);
    const low = canvasOf(bounds.width, bounds.height);
    paintGround(high.ctx, state.world, bounds, { quality: 'high' });
    paintGround(low.ctx, state.world, bounds, { quality: 'low' });
    expect(hasPixels(low.ctx, bounds.width, bounds.height)).toBeGreaterThan(0);
    // Low quality drops decorative speckles, so it paints fewer pixels.
    expect(hasPixels(low.ctx, bounds.width, bounds.height)).toBeLessThanOrEqual(
      hasPixels(high.ctx, bounds.width, bounds.height),
    );
  });
});

describe('animation sheets', () => {
  it('lays clips out as one row per clip and direction', () => {
    expect(DIRS).toHaveLength(4);
    expect(SHEET_COLUMNS).toBeGreaterThanOrEqual(Math.max(...Object.values(CLIP_FRAMES)));
    for (let index = 0; index < PLAYER_CLIPS.length; index++) {
      for (let dir = 0; dir < DIRS.length; dir++) {
        expect(rowFor(PLAYER_CLIPS[index], DIRS[dir])).toBe(index * DIRS.length + dir);
      }
    }
    const size = sheetSizeFor(PLAYER_CLIPS);
    expect(size.width).toBe(ACTOR_CELL.w * SHEET_COLUMNS);
    expect(size.height).toBe(ACTOR_CELL.h * PLAYER_CLIPS.length * DIRS.length);
  });

  it('produces unique, in-range frame indices that advance over time', () => {
    const size = sheetSizeFor(ENEMY_CLIPS);
    const frames = size.width / ACTOR_CELL.w;
    const rows = size.height / ACTOR_CELL.h;
    const seen = new Set<number>();
    for (const clip of ENEMY_CLIPS) {
      const indices = DIRS.map((dir) => frameIndex(clip, dir, 0, ENEMY_CLIPS));
      for (const index of indices) {
        expect(index).toBeGreaterThanOrEqual(0);
        expect(index).toBeLessThan(frames * rows);
        expect(seen.has(index)).toBe(false);
        seen.add(index);
      }
    }
    expect(frameForTime('walk', 0)).toBe(0);
    expect(frameForTime('walk', 0.5)).toBeGreaterThan(0);
    expect(frameForTime('walk', 100)).toBeLessThan(CLIP_FRAMES.walk);
  });

  it('poses every clip inside sane bounds', () => {
    for (const clip of PLAYER_CLIPS) {
      for (let frame = 0; frame < CLIP_FRAMES[clip]; frame++) {
        const pose = poseFor(clip, frame);
        expect(Number.isFinite(pose.swing)).toBe(true);
        expect(Math.abs(pose.swing)).toBeLessThanOrEqual(1.5);
        expect(pose.bob).toBeGreaterThanOrEqual(-4);
        expect(pose.bob).toBeLessThanOrEqual(12);
        expect(pose.collapse).toBeGreaterThanOrEqual(0);
        expect(pose.collapse).toBeLessThanOrEqual(1);
      }
    }
    // Death progresses from upright to flat.
    expect(poseFor('death', 0).collapse).toBe(0);
    expect(poseFor('death', CLIP_FRAMES.death - 1).collapse).toBe(1);
    // Walk alternates the stride across its cycle.
    expect(poseFor('walk', 1).swing).not.toBeCloseTo(poseFor('walk', 4).swing, 3);
  });

  it('bakes a player sheet with painted pixels in every clip and direction', () => {
    const sheet = bakePlayerSheet() as unknown as { width: number; height: number; getContext: (t: string) => Ctx2D };
    const size = sheetSizeFor(PLAYER_CLIPS);
    expect(sheet.width).toBe(size.width);
    expect(sheet.height).toBe(size.height);
    const ctx = sheet.getContext('2d');
    for (const clip of PLAYER_CLIPS) {
      for (const dir of DIRS) {
        const row = rowFor(clip, dir);
        const painted = hasPixels(ctx, size.width, size.height);
        expect(painted).toBeGreaterThan(0);
        // Each row must contain something: sample the row strip.
        const strip = (ctx as unknown as { getImageData: (x: number, y: number, w: number, h: number) => { data: Uint8ClampedArray } }).getImageData(
          0,
          row * ACTOR_CELL.h,
          size.width,
          ACTOR_CELL.h,
        ).data;
        let rowPainted = 0;
        for (let i = 3; i < strip.length; i += 4) if (strip[i] > 8) rowPainted += 1;
        expect(rowPainted).toBeGreaterThan(400);
      }
    }
  });

  it('bakes distinct enemy sheets with their own palettes', () => {
    const walker = bakeEnemySheet('walker') as unknown as { width: number; height: number };
    const boss = bakeEnemySheet('boss') as unknown as { width: number; height: number };
    expect(walker.width).toBe(boss.width);
    expect(walker.height).toBe(boss.height);
    expect(ENEMY_ORDER).toEqual(['walker', 'runner', 'brute', 'elite', 'boss']);
    for (const kind of ENEMY_ORDER) {
      const sheet = bakeEnemySheet(kind) as unknown as { getContext: (t: string) => Ctx2D };
      expect(hasPixels(sheet.getContext('2d'), walker.width, walker.height)).toBeGreaterThan(0);
    }
  });

  it('bakes a weapon sprite and item sprites for every shape', () => {
    for (const id of WEAPON_ORDER) {
      const sprite = bakeWeaponSprite(id) as unknown as { width: number; height: number; getContext: (t: string) => Ctx2D };
      expect(sprite.width).toBe(48);
      expect(hasPixels(sprite.getContext('2d'), 48, 20)).toBeGreaterThan(10);
    }
    const items = [
      'coin',
      'ammo',
      'medkit',
      'supply',
      'bullet',
      'spark',
      'shadow',
      'fog',
      'barricade',
      'spikes',
      'turret',
      'base',
      'flash',
      'muzzle',
    ] as const;
    for (const kind of items) {
      const sprite = bakeItemSprite(kind) as unknown as { getContext: (t: string) => Ctx2D };
      expect(hasPixels(sprite.getContext('2d'), 48, 48)).toBeGreaterThan(0);
    }
    expect(weaponOffset('e').x).toBeGreaterThan(0);
    expect(weaponOffset('w').x).toBeLessThan(0);
  });
});
