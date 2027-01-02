/**
 * Map generation for the three modes.
 *
 * The maps are isometric tile grids; "solid" is baked into a `Uint8Array` so the
 * simulation can test collision in O(cells under the body) instead of walking
 * object lists. Props are kept separately for the renderer.
 */

import { randInt, randRange, type Rng } from '../core/rng';
import type { ModeId } from '../core/storage';

export type TileKind = 'ground' | 'grass' | 'road' | 'floor' | 'rubble' | 'water';

export type PropKind =
  | 'tree'
  | 'pine'
  | 'rock'
  | 'car'
  | 'crate'
  | 'barrel'
  | 'lamp'
  | 'fence'
  | 'wall'
  | 'supply';

export interface Prop {
  x: number;
  y: number;
  kind: PropKind;
  solid: boolean;
  /** Visual scale. */
  scale: number;
  /** Deterministic decoration variation. */
  variant: number;
}

export interface Cell {
  x: number;
  y: number;
}

export interface WorldMap {
  mode: ModeId;
  w: number;
  h: number;
  tiles: TileKind[];
  solid: Uint8Array;
  props: Prop[];
  spawn: Cell;
  base: Cell | null;
  supplySpots: Cell[];
  seed: number;
}

const idx = (w: number, x: number, y: number): number => y * w + x;

export function tileAt(world: WorldMap, x: number, y: number): TileKind | null {
  if (x < 0 || y < 0 || x >= world.w || y >= world.h) return null;
  return world.tiles[idx(world.w, x, y)];
}

export function isSolid(world: WorldMap, x: number, y: number): boolean {
  if (x < 0 || y < 0 || x >= world.w || y >= world.h) return true;
  return world.solid[idx(world.w, x, y)] === 1;
}

export function setSolid(world: WorldMap, x: number, y: number, solid: boolean): void {
  if (x < 0 || y < 0 || x >= world.w || y >= world.h) return;
  world.solid[idx(world.w, x, y)] = solid ? 1 : 0;
}

export function isWalkable(world: WorldMap, x: number, y: number): boolean {
  return !isSolid(world, x, y);
}

/** 4-directional flood fill from a cell; returns the reachable set as a mask. */
export function reachableFrom(world: WorldMap, start: Cell): Uint8Array {
  const mask = new Uint8Array(world.w * world.h);
  if (isSolid(world, start.x, start.y)) return mask;
  const queue: Cell[] = [start];
  mask[idx(world.w, start.x, start.y)] = 1;
  while (queue.length > 0) {
    const cell = queue.pop() as Cell;
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const) {
      const nx = cell.x + dx;
      const ny = cell.y + dy;
      if (nx < 0 || ny < 0 || nx >= world.w || ny >= world.h) continue;
      if (mask[idx(world.w, nx, ny)] === 1) continue;
      if (isSolid(world, nx, ny)) continue;
      mask[idx(world.w, nx, ny)] = 1;
      queue.push({ x: nx, y: ny });
    }
  }
  return mask;
}

function addProp(world: WorldMap, prop: Prop): void {
  world.props.push(prop);
  if (prop.solid) setSolid(world, prop.x, prop.y, true);
}

/** Removes every solid prop standing on a cell (used to guarantee connectivity). */
function clearCell(world: WorldMap, x: number, y: number): void {
  const before = world.props.length;
  world.props = world.props.filter((prop) => !(prop.x === x && prop.y === y));
  if (world.props.length !== before) setSolid(world, x, y, false);
}

/** Bresenham-ish carve so an important cell can always be reached. */
function carveLine(world: WorldMap, from: Cell, to: Cell): void {
  let x = from.x;
  let y = from.y;
  const guard = world.w * world.h;
  for (let step = 0; step < guard; step++) {
    clearCell(world, x, y);
    if (x === to.x && y === to.y) return;
    if (x !== to.x) x += Math.sign(to.x - x);
    else y += Math.sign(to.y - y);
  }
}

function fillRect(world: WorldMap, x0: number, y0: number, w: number, h: number, kind: TileKind): void {
  for (let y = y0; y < y0 + h; y++) {
    for (let x = x0; x < x0 + w; x++) {
      if (x < 0 || y < 0 || x >= world.w || y >= world.h) continue;
      world.tiles[idx(world.w, x, y)] = kind;
    }
  }
}

/** A solid block of ruined building with a lighter floor interior. */
function addBuilding(world: WorldMap, x0: number, y0: number, w: number, h: number): void {
  fillRect(world, x0, y0, w, h, 'floor');
  for (let x = x0; x < x0 + w; x++) {
    for (let y = y0; y < y0 + h; y++) {
      const edge = x === x0 || y === y0 || x === x0 + w - 1 || y === y0 + h - 1;
      if (!edge) continue;
      // Leave a doorway on the side facing the middle of the map.
      const midX = x0 + Math.floor(w / 2);
      const midY = y0 + Math.floor(h / 2);
      const doorway = (x === midX && (y === y0 || y === y0 + h - 1)) || (y === midY && (x === x0 || x === x0 + w - 1));
      if (doorway) continue;
      addProp(world, { x, y, kind: 'wall', solid: true, scale: 1, variant: (x * 7 + y * 13) % 5 });
    }
  }
}

function scatter(world: WorldMap, rng: Rng, count: number, kinds: PropKind[], minFromSpawn: number): void {
  let placed = 0;
  let guard = 0;
  while (placed < count && guard < count * 40) {
    guard += 1;
    const x = randInt(rng, 1, world.w - 2);
    const y = randInt(rng, 1, world.h - 2);
    if (isSolid(world, x, y)) continue;
    if (Math.hypot(x - world.spawn.x, y - world.spawn.y) < minFromSpawn) continue;
    if (world.base && Math.hypot(x - world.base.x, y - world.base.y) < 4) continue;
    const kind = kinds[randInt(rng, 0, kinds.length - 1)];
    addProp(world, { x, y, kind, solid: true, scale: randRange(rng, 0.85, 1.2), variant: randInt(rng, 0, 6) });
    placed += 1;
  }
}

/**
 * Builds a map for a mode. The result is guaranteed to have:
 *  - a walkable spawn, base and every supply spot,
 *  - all of those in one connected region,
 *  - a solid border so the player cannot leave the playfield.
 */
export function generateMap(mode: ModeId, w: number, h: number, seed: number, rng: Rng): WorldMap {
  const world: WorldMap = {
    mode,
    w,
    h,
    tiles: new Array<TileKind>(w * h).fill('ground'),
    solid: new Uint8Array(w * h),
    props: [],
    spawn: { x: Math.floor(w / 2), y: Math.floor(h / 2) },
    base: null,
    supplySpots: [],
    seed,
  };

  // ---- terrain patches -------------------------------------------------
  for (let i = 0; i < Math.floor((w * h) / 26); i++) {
    const cx = randInt(rng, 0, w - 1);
    const cy = randInt(rng, 0, h - 1);
    const radius = randInt(rng, 2, 5);
    const kind: TileKind = rng() < 0.55 ? 'grass' : rng() < 0.6 ? 'rubble' : 'road';
    for (let y = cy - radius; y <= cy + radius; y++) {
      for (let x = cx - radius; x <= cx + radius; x++) {
        if (x < 0 || y < 0 || x >= w || y >= h) continue;
        if (Math.hypot(x - cx, y - cy) > radius) continue;
        world.tiles[idx(w, x, y)] = kind;
      }
    }
  }

  // ---- mode specific layout -------------------------------------------
  if (mode === 'lone') {
    // A ruined plaza: a cleared ring for fighting, junk around the edges.
    world.spawn = { x: Math.floor(w / 2), y: Math.floor(h / 2) };
    fillRect(world, world.spawn.x - 5, world.spawn.y - 5, 11, 11, 'floor');
    addBuilding(world, 3, 3, 6, 5);
    addBuilding(world, w - 10, 4, 6, 6);
    addBuilding(world, 4, h - 9, 7, 5);
    addBuilding(world, w - 11, h - 10, 7, 6);
    scatter(world, rng, Math.floor(w * 0.7), ['car', 'crate', 'barrel', 'rock'], 5);
  } else if (mode === 'zombie') {
    // A ruined district: streets between building blocks.
    world.spawn = { x: 4, y: 4 };
    for (let bx = 8; bx < w - 8; bx += 12) {
      for (let by = 7; by < h - 8; by += 12) {
        addBuilding(world, bx, by, 7, 6);
      }
    }
    fillRect(world, 0, Math.floor(h / 2) - 1, w, 2, 'road');
    fillRect(world, Math.floor(w / 2) - 1, 0, 2, h, 'road');
    scatter(world, rng, 46, ['tree', 'pine', 'car', 'rock', 'crate'], 3);
    // Supply crates, spread across the district and always reachable.
    const spots: Cell[] = [
      { x: 2, y: h - 3 },
      { x: w - 3, y: 2 },
      { x: w - 3, y: h - 3 },
      { x: Math.floor(w / 2), y: 2 },
      { x: 2, y: Math.floor(h / 2) },
      { x: w - 4, y: Math.floor(h / 2) + 3 },
      { x: Math.floor(w / 2) + 3, y: h - 3 },
      { x: Math.floor(w * 0.28), y: Math.floor(h * 0.3) },
      { x: Math.floor(w * 0.72), y: Math.floor(h * 0.7) },
      { x: Math.floor(w * 0.72), y: Math.floor(h * 0.25) },
      { x: Math.floor(w * 0.25), y: Math.floor(h * 0.75) },
    ];
    for (const spot of spots) {
      const clamped = { x: Math.min(w - 2, Math.max(1, spot.x)), y: Math.min(h - 2, Math.max(1, spot.y)) };
      clearCell(world, clamped.x, clamped.y);
      addProp(world, {
        x: clamped.x,
        y: clamped.y,
        kind: 'supply',
        solid: false,
        scale: 1,
        variant: world.supplySpots.length,
      });
      world.supplySpots.push(clamped);
    }
  } else {
    // Night Guard: open camp, base in the middle, four approach lanes.
    world.base = { x: Math.floor(w / 2), y: Math.floor(h / 2) };
    world.spawn = { x: world.base.x + 2, y: world.base.y + 2 };
    fillRect(world, world.base.x - 8, world.base.y - 8, 17, 17, 'floor');
    scatter(world, rng, 26, ['tree', 'pine', 'rock'], 9);
    scatter(world, rng, 10, ['crate', 'barrel', 'car'], 7);
    for (let i = 0; i < 6; i++) {
      const x = randInt(rng, 6, w - 7);
      const y = randInt(rng, 6, h - 7);
      if (Math.hypot(x - world.base.x, y - world.base.y) < 10) continue;
      addProp(world, { x, y, kind: 'supply', solid: false, scale: 1, variant: i });
      world.supplySpots.push({ x, y });
    }
  }

  // ---- solid border ----------------------------------------------------
  for (let x = 0; x < w; x++) {
    setSolid(world, x, 0, true);
    setSolid(world, x, h - 1, true);
  }
  for (let y = 0; y < h; y++) {
    setSolid(world, 0, y, true);
    setSolid(world, w - 1, y, true);
  }
  clearCell(world, world.spawn.x, world.spawn.y);
  if (world.base) clearCell(world, world.base.x, world.base.y);

  // ---- connectivity ----------------------------------------------------
  const important: Cell[] = [world.spawn, ...world.supplySpots];
  if (world.base) important.push(world.base);
  for (const cell of important) {
    const mask = reachableFrom(world, world.spawn);
    if (mask[idx(w, cell.x, cell.y)] === 1) continue;
    carveLine(world, world.spawn, cell);
  }

  return world;
}
