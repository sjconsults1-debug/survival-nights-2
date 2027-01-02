/**
 * Mapping between simulation states and Phaser animation keys.
 *
 * Deliberately free of Phaser imports so the naming, row layout and frame
 * ranges can be unit-tested in Node (see `tests/phaser.test.ts`).
 *
 * Sheet layout: one row per animation, `SHEET_COLUMNS` frames per row, frame
 * index = `row * SHEET_COLUMNS + column`. Directional states (`walk`, `run`)
 * get one row per facing.
 */

import {
  ACTOR_ANIMS,
  DIRECTIONAL_ACTOR_STATES,
  DIRECTIONAL_MONSTER_STATES,
  MONSTER_ANIMS,
  type ActorState,
  type Facing,
  type MonsterState,
} from '../render/anim';

export interface SheetRow {
  /** Animation name inside the sheet, e.g. `walk-left` or `doorAttack`. */
  name: string;
  frames: number;
  fps: number;
  loop: boolean;
  /** Which animation state this row plays. */
  state: ActorState | MonsterState;
}

export const SHEET_COLUMNS = 8;

const FACINGS: Facing[] = ['down', 'up', 'left', 'right'];

function rowsFrom<T extends string>(
  states: readonly T[],
  table: Record<T, { frames: number; fps: number; loop: boolean }>,
  directional: readonly T[],
): SheetRow[] {
  const rows: SheetRow[] = [];
  for (const state of states) {
    const def = table[state];
    if (directional.includes(state)) {
      for (const facing of FACINGS) {
        rows.push({
          name: `${state}-${facing}`,
          frames: def.frames,
          fps: def.fps,
          loop: def.loop,
          state: state as unknown as ActorState | MonsterState,
        });
      }
    } else {
      rows.push({
        name: state,
        frames: def.frames,
        fps: def.fps,
        loop: def.loop,
        state: state as unknown as ActorState | MonsterState,
      });
    }
  }
  return rows;
}

/** Survivor sheet rows, in draw order. Frame index = row * 8 + column. */
export const SURVIVOR_ROWS: SheetRow[] = rowsFrom<ActorState>(
  ['idle', 'walk', 'run', 'attack', 'build', 'upgrade', 'repair', 'hurt', 'victory', 'eliminated'],
  ACTOR_ANIMS,
  DIRECTIONAL_ACTOR_STATES,
);

export const HUNTER_ROWS: SheetRow[] = rowsFrom<MonsterState>(
  ['spawn', 'idle', 'walk', 'run', 'doorAttack', 'cast', 'hurt', 'levelUp', 'retreat', 'defeat'],
  MONSTER_ANIMS,
  DIRECTIONAL_MONSTER_STATES,
);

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

/** Row name for an actor state (directional states append the facing). */
export function rowForActorState(state: ActorState, facing: Facing): string {
  return DIRECTIONAL_ACTOR_STATES.includes(state) ? `${state}-${facing}` : state;
}

export function rowForHunterState(state: MonsterState, facing: Facing): string {
  return DIRECTIONAL_MONSTER_STATES.includes(state) ? `${state}-${facing}` : state;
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

/** Parses a row name back into its state and facing (used by the painters). */
export function parseRowName(name: string): { state: string; facing: Facing } {
  const dash = name.lastIndexOf('-');
  if (dash === -1) return { state: name, facing: 'down' };
  const facing = name.slice(dash + 1) as Facing;
  return { state: name.slice(0, dash), facing };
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
