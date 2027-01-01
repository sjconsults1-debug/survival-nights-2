/** World geometry, level layout and pathfinding. */

import type { Tile, TileKind } from './types';

export const TILE = 48;

/**
 * The house floor plan.
 *
 * `#` wall      `.` corridor floor   `S` turret slot   `t` trap slot
 * `D` door      `B` bed              `P` monster spawn point
 *
 * The player's room is the boxed-off interior in the middle. Monsters crawl
 * through the surrounding corridors from four vents to the room's two doors.
 */
export const MAP_ROWS: readonly string[] = [
  '###########',
  '#P.......P#',
  '#.........#',
  '#...ttt...#',
  '#.###D###.#',
  '#.#S.S.S#.#',
  '#.#S.B.S#.#',
  '#.#.....#.#',
  '#.#S.S.S#.#',
  '#.###D###.#',
  '#...ttt...#',
  '#.........#',
  '#.........#',
  '#P.......P#',
  '###########',
];

export const GRID_W = MAP_ROWS[0].length;
export const GRID_H = MAP_ROWS.length;
export const WORLD_W = GRID_W * TILE;
export const WORLD_H = GRID_H * TILE;

export interface GameMap {
  grid: TileKind[][];
  doors: Tile[];
  bed: Tile;
  slots: Tile[];
  trapSlots: Tile[];
  spawns: Tile[];
}

const CHAR_TO_KIND: Record<string, TileKind> = {
  '#': 'wall',
  '.': 'floor',
  S: 'slot',
  t: 'trapSlot',
  D: 'door',
  B: 'bed',
  P: 'spawn',
};

export function createMap(rows: readonly string[] = MAP_ROWS): GameMap {
  const grid: TileKind[][] = [];
  const map: GameMap = { grid, doors: [], bed: { x: 0, y: 0 }, slots: [], trapSlots: [], spawns: [] };

  for (let y = 0; y < rows.length; y++) {
    const row = rows[y];
    const cells: TileKind[] = [];
    for (let x = 0; x < row.length; x++) {
      const ch = row[x];
      const kind = CHAR_TO_KIND[ch];
      if (!kind) throw new Error(`Unknown map character "${ch}" at ${x},${y}`);
      cells.push(kind);
      const tile = { x, y };
      if (kind === 'door') map.doors.push(tile);
      else if (kind === 'bed') map.bed = tile;
      else if (kind === 'slot') map.slots.push(tile);
      else if (kind === 'trapSlot') map.trapSlots.push(tile);
      else if (kind === 'spawn') map.spawns.push(tile);
    }
    grid.push(cells);
  }
  return map;
}

export function tileAt(map: GameMap, x: number, y: number): TileKind | null {
  if (y < 0 || y >= map.grid.length) return null;
  const row = map.grid[y];
  if (x < 0 || x >= row.length) return null;
  return row[x];
}

/** Tiles enemies can walk on (and the flow field is built over). */
export function isWalkable(kind: TileKind | null): boolean {
  return kind === 'floor' || kind === 'trapSlot' || kind === 'spawn' || kind === 'door';
}

export function tileCenter(tile: Tile): { x: number; y: number } {
  return { x: (tile.x + 0.5) * TILE, y: (tile.y + 0.5) * TILE };
}

export function worldToTile(x: number, y: number): Tile {
  return { x: Math.floor(x / TILE), y: Math.floor(y / TILE) };
}

/**
 * Breadth-first flow field pointing every walkable tile at the door.
 * Enemies read one direction per tile, which keeps pathing O(1) per frame
 * and automatically re-routes around the (static) furniture.
 */
export class FlowField {
  readonly dist: Int32Array;
  /** index = tileIndex, value = index of the next tile toward the door, or -1. */
  readonly next: Int32Array;
  private readonly width: number;
  private readonly height: number;

  constructor(private readonly map: GameMap) {
    this.width = map.grid[0].length;
    this.height = map.grid.length;
    const size = this.width * this.height;
    this.dist = new Int32Array(size).fill(-1);
    this.next = new Int32Array(size).fill(-1);

    const queue: number[] = [];
    for (const door of map.doors) {
      const start = this.indexOf(door.x, door.y);
      this.dist[start] = 0;
      this.next[start] = -1;
      queue.push(start);
    }
    const dirs = [
      [0, -1],
      [1, 0],
      [0, 1],
      [-1, 0],
    ] as const;

    for (let head = 0; head < queue.length; head++) {
      const current = queue[head];
      const cx = current % this.width;
      const cy = (current / this.width) | 0;
      for (const [dx, dy] of dirs) {
        const nx = cx + dx;
        const ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= this.width || ny >= this.height) continue;
        if (!isWalkable(tileAt(this.map, nx, ny))) continue;
        const ni = this.indexOf(nx, ny);
        if (this.dist[ni] !== -1) continue;
        this.dist[ni] = this.dist[current] + 1;
        this.next[ni] = current;
        queue.push(ni);
      }
    }
  }

  private indexOf(x: number, y: number): number {
    return y * this.width + x;
  }

  /** Next tile toward the door, or null when unreachable / already there. */
  nextTile(tile: Tile): Tile | null {
    if (tile.x < 0 || tile.y < 0 || tile.x >= this.width || tile.y >= this.height) return null;
    const n = this.next[this.indexOf(tile.x, tile.y)];
    if (n < 0) return null;
    return { x: n % this.width, y: (n / this.width) | 0 };
  }

  /** Closest door tile to a world position. */
  closestDoor(x: number, y: number): Tile {
    let best = this.map.doors[0];
    let bestDist = Number.POSITIVE_INFINITY;
    for (const door of this.map.doors) {
      const c = tileCenter(door);
      const d = Math.hypot(c.x - x, c.y - y);
      if (d < bestDist) {
        bestDist = d;
        best = door;
      }
    }
    return best;
  }

  isDoor(tile: Tile): boolean {
    return this.map.doors.some((d) => d.x === tile.x && d.y === tile.y);
  }

  distanceFromDoor(tile: Tile): number {
    if (tile.x < 0 || tile.y < 0 || tile.x >= this.width || tile.y >= this.height) return -1;
    return this.dist[this.indexOf(tile.x, tile.y)];
  }
}
