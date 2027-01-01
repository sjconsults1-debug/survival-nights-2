/**
 * Mapping between simulation states and Phaser animation keys.
 *
 * Deliberately free of Phaser imports so the naming, row layout and frame
 * ranges can be unit-tested in Node (see `tests/phaser.test.ts`).
 */

import { ACTOR_ANIMS, MONSTER_ANIMS, type ActorState, type Facing, type MonsterState } from '../render/anim';

export interface SheetRow {
  /** Animation name inside the sheet. */
  name: string;
  frames: number;
  fps: number;
  loop: boolean;
}

export const SHEET_COLUMNS = 8;

/** Survivor sheet rows, in draw order. Frame index = row * 8 + column. */
export const SURVIVOR_ROWS: SheetRow[] = [
  { name: 'idle', frames: ACTOR_ANIMS.idle.frames, fps: ACTOR_ANIMS.idle.fps, loop: true },
  { name: 'walk-down', frames: ACTOR_ANIMS.walk.frames, fps: ACTOR_ANIMS.walk.fps, loop: true },
  { name: 'walk-up', frames: ACTOR_ANIMS.walk.frames, fps: ACTOR_ANIMS.walk.fps, loop: true },
  { name: 'walk-left', frames: ACTOR_ANIMS.walk.frames, fps: ACTOR_ANIMS.walk.fps, loop: true },
  { name: 'walk-right', frames: ACTOR_ANIMS.walk.frames, fps: ACTOR_ANIMS.walk.fps, loop: true },
  { name: 'build', frames: ACTOR_ANIMS.build.frames, fps: ACTOR_ANIMS.build.fps, loop: true },
  { name: 'repair', frames: ACTOR_ANIMS.repair.frames, fps: ACTOR_ANIMS.repair.fps, loop: true },
  { name: 'hurt', frames: ACTOR_ANIMS.hurt.frames, fps: ACTOR_ANIMS.hurt.fps, loop: false },
  { name: 'victory', frames: ACTOR_ANIMS.victory.frames, fps: ACTOR_ANIMS.victory.fps, loop: true },
  { name: 'eliminated', frames: ACTOR_ANIMS.eliminated.frames, fps: ACTOR_ANIMS.eliminated.fps, loop: false },
];

export const HUNTER_ROWS: SheetRow[] = [
  { name: 'spawn', frames: MONSTER_ANIMS.spawn.frames, fps: MONSTER_ANIMS.spawn.fps, loop: false },
  { name: 'idle', frames: MONSTER_ANIMS.idle.frames, fps: MONSTER_ANIMS.idle.fps, loop: true },
  { name: 'walk-down', frames: MONSTER_ANIMS.walk.frames, fps: MONSTER_ANIMS.walk.fps, loop: true },
  { name: 'walk-up', frames: MONSTER_ANIMS.walk.frames, fps: MONSTER_ANIMS.walk.fps, loop: true },
  { name: 'walk-left', frames: MONSTER_ANIMS.walk.frames, fps: MONSTER_ANIMS.walk.fps, loop: true },
  { name: 'walk-right', frames: MONSTER_ANIMS.walk.frames, fps: MONSTER_ANIMS.walk.fps, loop: true },
  { name: 'doorAttack', frames: MONSTER_ANIMS.doorAttack.frames, fps: MONSTER_ANIMS.doorAttack.fps, loop: true },
  { name: 'cast', frames: MONSTER_ANIMS.cast.frames, fps: MONSTER_ANIMS.cast.fps, loop: true },
  { name: 'hurt', frames: MONSTER_ANIMS.hurt.frames, fps: MONSTER_ANIMS.hurt.fps, loop: false },
  { name: 'levelUp', frames: MONSTER_ANIMS.levelUp.frames, fps: MONSTER_ANIMS.levelUp.fps, loop: false },
  { name: 'retreat', frames: MONSTER_ANIMS.retreat.frames, fps: MONSTER_ANIMS.retreat.fps, loop: true },
  { name: 'defeat', frames: MONSTER_ANIMS.defeat.frames, fps: MONSTER_ANIMS.defeat.fps, loop: false },
];

export const SURVIVOR_CELL = { width: 48, height: 56 };
export const HUNTER_CELL = { width: 88, height: 96 };

export function survivorSheetKey(index: number): string {
  return `survivor-${index}`;
}

export const HUNTER_SHEET_KEY = 'hunter';

/** Phaser animation key, e.g. `survivor-0:walk-left`. */
export function animKey(sheetKey: string, rowName: string): string {
  return `${sheetKey}:${rowName}`;
}

export function rowForActorState(state: ActorState, facing: Facing): string {
  if (state === 'walk') return `walk-${facing}`;
  return state;
}

export function rowForHunterState(state: MonsterState, facing: Facing): string {
  if (state === 'walk') return `walk-${facing}`;
  return state;
}

/** Rows a sheet needs, in frame order. */
export function rowsFor(sheet: 'survivor' | 'hunter'): SheetRow[] {
  return sheet === 'survivor' ? SURVIVOR_ROWS : HUNTER_ROWS;
}

/** Inclusive Phaser frame range for one row of a sheet. */
export function frameRange(rowIndex: number, row: SheetRow): { start: number; end: number } {
  const start = rowIndex * SHEET_COLUMNS;
  return { start, end: start + row.frames - 1 };
}

export function sheetSize(sheet: 'survivor' | 'hunter'): { width: number; height: number } {
  const rows = rowsFor(sheet).length;
  const cell = sheet === 'survivor' ? SURVIVOR_CELL : HUNTER_CELL;
  return { width: SHEET_COLUMNS * cell.width, height: rows * cell.height };
}

/** Every animation the boot scene has to register. */
export function animPlan(): { sheetKey: string; row: SheetRow; rowIndex: number }[] {
  const plan: { sheetKey: string; row: SheetRow; rowIndex: number }[] = [];
  for (let index = 0; index < 6; index++) {
    SURVIVOR_ROWS.forEach((row, rowIndex) => plan.push({ sheetKey: survivorSheetKey(index), row, rowIndex }));
  }
  HUNTER_ROWS.forEach((row, rowIndex) => plan.push({ sheetKey: HUNTER_SHEET_KEY, row, rowIndex }));
  return plan;
}
