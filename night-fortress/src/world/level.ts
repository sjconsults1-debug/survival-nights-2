/**
 * The house floor plan. Pure data + grid maths, no rendering and no DOM, so it
 * can be unit-tested and reused to build both collision and visuals.
 *
 * `#` wall   `.` floor   `D` doorway (open passage in a wall)
 *
 * Four rooms share a cross-shaped corridor. Rooms are fully walled with a
 * single 2 m doorway onto the corridor, which is what later phases need for
 * destructible doors and monster pathing.
 */

export const CELL = 2;

export const MAP_ROWS: readonly string[] = [
  '#######################',
  '#........#...#........#',
  '#........#...#........#',
  '#........#...#........#',
  '#........#...#........#',
  '#........#...#........#',
  '####D#####...####D#####',
  '#.....................#',
  '#.....................#',
  '#.....................#',
  '####D#####...####D#####',
  '#........#...#........#',
  '#........#...#........#',
  '#........#...#........#',
  '#........#...#........#',
  '#........#...#........#',
  '#######################',
];

export type TileKind = 'wall' | 'floor' | 'doorway';

export interface CellRect {
  /** Inclusive cell bounds. */
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}

export interface RoomSpec {
  id: string;
  name: string;
  rect: CellRect;
  /** The doorway cell in the room's wall. */
  doorway: { x: number; z: number };
}

export const ROOM_SPECS: readonly RoomSpec[] = [
  { id: 'nw', name: 'Bunk Room', rect: { x0: 1, x1: 8, z0: 1, z1: 5 }, doorway: { x: 4, z: 6 } },
  { id: 'ne', name: 'Nursery', rect: { x0: 14, x1: 21, z0: 1, z1: 5 }, doorway: { x: 17, z: 6 } },
  { id: 'sw', name: 'Storage', rect: { x0: 1, x1: 8, z0: 11, z1: 15 }, doorway: { x: 4, z: 10 } },
  { id: 'se', name: 'Ward', rect: { x0: 14, x1: 21, z0: 11, z1: 15 }, doorway: { x: 17, z: 10 } },
];

export interface WorldRect {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  centerX: number;
  centerZ: number;
  width: number;
  depth: number;
}

const CHAR_TO_TILE: Record<string, TileKind> = {
  '#': 'wall',
  '.': 'floor',
  D: 'doorway',
};

export class LevelGrid {
  readonly cols: number;
  readonly rows: number;
  readonly tileSize: number;
  readonly halfWidth: number;
  readonly halfDepth: number;
  readonly tiles: TileKind[][];

  constructor(rows: readonly string[] = MAP_ROWS, tileSize: number = CELL) {
    if (rows.length === 0) throw new Error('Level needs at least one row');
    const width = rows[0].length;
    this.tileSize = tileSize;
    this.rows = rows.length;
    this.cols = width;
    this.halfWidth = (this.cols * tileSize) / 2;
    this.halfDepth = (this.rows * tileSize) / 2;
    this.tiles = rows.map((row, z) => {
      if (row.length !== width) {
        throw new Error(`Row ${z} has ${row.length} cells, expected ${width}`);
      }
      return [...row].map((ch) => {
        const tile = CHAR_TO_TILE[ch];
        if (!tile) throw new Error(`Unknown map character "${ch}" on row ${z}`);
        return tile;
      });
    });
  }

  inBounds(cx: number, cz: number): boolean {
    return cx >= 0 && cz >= 0 && cx < this.cols && cz < this.rows;
  }

  tileAt(cx: number, cz: number): TileKind | null {
    if (!this.inBounds(cx, cz)) return null;
    return this.tiles[cz][cx];
  }

  isWall(cx: number, cz: number): boolean {
    return this.tileAt(cx, cz) === 'wall';
  }

  isWalkable(cx: number, cz: number): boolean {
    const tile = this.tileAt(cx, cz);
    return tile === 'floor' || tile === 'doorway';
  }

  /** Centre of a cell in world space. */
  cellToWorld(cx: number, cz: number): { x: number; z: number } {
    return {
      x: (cx + 0.5) * this.tileSize - this.halfWidth,
      z: (cz + 0.5) * this.tileSize - this.halfDepth,
    };
  }

  worldToCell(x: number, z: number): { cx: number; cz: number } {
    return {
      cx: Math.floor((x + this.halfWidth) / this.tileSize),
      cz: Math.floor((z + this.halfDepth) / this.tileSize),
    };
  }

  cellRectToWorld(rect: CellRect): WorldRect {
    const minX = rect.x0 * this.tileSize - this.halfWidth;
    const maxX = (rect.x1 + 1) * this.tileSize - this.halfWidth;
    const minZ = rect.z0 * this.tileSize - this.halfDepth;
    const maxZ = (rect.z1 + 1) * this.tileSize - this.halfDepth;
    return {
      minX,
      maxX,
      minZ,
      maxZ,
      centerX: (minX + maxX) / 2,
      centerZ: (minZ + maxZ) / 2,
      width: maxX - minX,
      depth: maxZ - minZ,
    };
  }

  roomRect(room: RoomSpec): WorldRect {
    return this.cellRectToWorld(room.rect);
  }

  /** Room whose interior contains the world point, if any. */
  roomAt(x: number, z: number, margin = 0): RoomSpec | null {
    for (const room of ROOM_SPECS) {
      const r = this.roomRect(room);
      if (
        x >= r.minX + margin &&
        x <= r.maxX - margin &&
        z >= r.minZ + margin &&
        z <= r.maxZ - margin
      ) {
        return room;
      }
    }
    return null;
  }

  /** Breadth-first reachable cells from a start cell (used by tests and spawn validation). */
  reachableFrom(cx: number, cz: number): Set<string> {
    const seen = new Set<string>();
    if (!this.isWalkable(cx, cz)) return seen;
    const queue: [number, number][] = [[cx, cz]];
    seen.add(`${cx},${cz}`);
    const dirs = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ];
    while (queue.length > 0) {
      const [x, z] = queue.shift() as [number, number];
      for (const [dx, dz] of dirs) {
        const nx = x + dx;
        const nz = z + dz;
        const key = `${nx},${nz}`;
        if (seen.has(key) || !this.isWalkable(nx, nz)) continue;
        seen.add(key);
        queue.push([nx, nz]);
      }
    }
    return seen;
  }

  allWalkableCells(): { cx: number; cz: number }[] {
    const cells: { cx: number; cz: number }[] = [];
    for (let cz = 0; cz < this.rows; cz++) {
      for (let cx = 0; cx < this.cols; cx++) {
        if (this.isWalkable(cx, cz)) cells.push({ cx, cz });
      }
    }
    return cells;
  }
}

export const level = new LevelGrid();
