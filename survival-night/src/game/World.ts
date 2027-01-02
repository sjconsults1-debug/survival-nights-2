/**
 * The mansion: a tile grid with six rooms off one main corridor, plus the grid
 * maths every other system needs (occupancy, A* pathfinding, line of sight).
 *
 * Pure data + algorithms, no rendering and no DOM, so it is fully unit-testable.
 */

export interface Cell {
  x: number;
  y: number;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type TileKind = 'void' | 'floor' | 'wall';

export interface RoomDef {
  id: number;
  name: string;
  /** Interior cells. */
  rect: Rect;
  /** The two passage cells between the room and the hall (the doorway). */
  doorCells: Cell[];
  /** Hall-side cell the Dream Hunter stands on to hit the door. */
  doorAnchor: Cell;
  bed: Cell;
  spawn: Cell;
}

export const MAP = { cols: 45, rows: 32 } as const;

const ROOM_NAMES = [
  'Dust Parlour',
  'Broken Nursery',
  'Ash Library',
  'Cold Cellar',
  'Mirror Hall',
  'Rust Chancel',
];

/**
 * The mansion layout from the design reference: three rooms above and three
 * below one long main corridor, each room with a single double-width doorway
 * onto it.
 *
 *   ┌──────┐ ┌──────┐ ┌──────┐
 *   │ 0    │ │ 1    │ │ 2    │
 *   └──D───┘ └──D───┘ └──D───┘
 *   ═══════════ main corridor ═══════════
 *   ┌──D───┐ ┌──D───┐ ┌──D───┐
 *   │ 3    │ │ 4    │ │ 5    │
 *   └──────┘ └──────┘ └──────┘
 */
const ROOM_COLS = [1, 16, 31];
const ROOM_WIDTH = 13;
const ROOM_HEIGHT = 10;
/** Interior y of the two room rows. */
const TOP_Y = 2;
const BOTTOM_Y = 21;
const CORRIDOR = { x: 1, y: 13, w: 43, h: 7 };
/** Where the Dream Hunter climbs out of the dream. */
export const PORTAL: Cell = { x: 2, y: 16 };

export function buildRooms(): RoomDef[] {
  const rooms: RoomDef[] = [];
  for (let col = 0; col < ROOM_COLS.length; col++) {
    const x0 = ROOM_COLS[col];
    const doorX = x0 + Math.floor(ROOM_WIDTH / 2) - 1;

    // top rooms: door in the bottom wall, corridor below
    const topId = col;
    rooms.push({
      id: topId,
      name: ROOM_NAMES[topId],
      rect: { x: x0, y: TOP_Y, w: ROOM_WIDTH, h: ROOM_HEIGHT },
      doorCells: [
        { x: doorX, y: TOP_Y + ROOM_HEIGHT },
        { x: doorX + 1, y: TOP_Y + ROOM_HEIGHT },
      ],
      doorAnchor: { x: doorX, y: TOP_Y + ROOM_HEIGHT + 1 },
      bed: { x: x0 + 2, y: TOP_Y + 2 },
      spawn: { x: x0 + 6, y: TOP_Y + 6 },
    });

    // bottom rooms: door in the top wall, corridor above
    const bottomId = col + 3;
    rooms.push({
      id: bottomId,
      name: ROOM_NAMES[bottomId],
      rect: { x: x0, y: BOTTOM_Y, w: ROOM_WIDTH, h: ROOM_HEIGHT },
      doorCells: [
        { x: doorX, y: BOTTOM_Y - 1 },
        { x: doorX + 1, y: BOTTOM_Y - 1 },
      ],
      doorAnchor: { x: doorX, y: BOTTOM_Y - 2 },
      bed: { x: x0 + 2, y: BOTTOM_Y + ROOM_HEIGHT - 3 },
      spawn: { x: x0 + 6, y: BOTTOM_Y + 4 },
    });
  }
  return rooms;
}

export const key = (x: number, y: number): string => `${x},${y}`;

/** Hard cap on A* expansions: the mansion is small, so this is a guard, not a limit. */
export const MAX_PATH_NODES = 6000;

export class World {
  readonly cols: number;
  readonly rows: number;
  readonly tiles: TileKind[][];
  readonly rooms: RoomDef[];
  private readonly doorCells = new Set<string>();

  constructor(rooms: RoomDef[] = buildRooms(), cols = MAP.cols, rows = MAP.rows) {
    this.cols = cols;
    this.rows = rows;
    this.rooms = rooms;
    this.tiles = Array.from({ length: rows }, () => Array<TileKind>(cols).fill('void'));

    for (const room of rooms) {
      this.carveRect(room.rect, 'floor');
      for (const cell of room.doorCells) {
        this.set(cell.x, cell.y, 'floor');
        this.doorCells.add(key(cell.x, cell.y));
      }
    }
    this.carveRect(CORRIDOR, 'floor');

    // Anything touching a floor becomes masonry; everything else stays void.
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        if (this.tiles[y][x] !== 'void') continue;
        if (this.touchesFloor(x, y)) this.tiles[y][x] = 'wall';
      }
    }
  }

  private carveRect(rect: Rect, kind: TileKind): void {
    for (let y = rect.y; y < rect.y + rect.h; y++) {
      for (let x = rect.x; x < rect.x + rect.w; x++) this.set(x, y, kind);
    }
  }

  private set(x: number, y: number, kind: TileKind): void {
    if (x < 0 || y < 0 || x >= this.cols || y >= this.rows) return;
    this.tiles[y][x] = kind;
  }

  private touchesFloor(x: number, y: number): boolean {
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        const tile = this.tileAt(x + dx, y + dy);
        if (tile === 'floor') return true;
      }
    }
    return false;
  }

  tileAt(x: number, y: number): TileKind | null {
    if (x < 0 || y < 0 || x >= this.cols || y >= this.rows) return null;
    return this.tiles[y][x];
  }

  isFloor(x: number, y: number): boolean {
    return this.tileAt(x, y) === 'floor';
  }

  /**
   * True when a fast projectile at this point has hit masonry. Doors are
   * handled separately (an intact door blocks, a destroyed one does not).
   */
  wallBetween(x: number, y: number): boolean {
    return !this.isFloor(Math.floor(x), Math.floor(y));
  }

  isWall(x: number, y: number): boolean {
    const tile = this.tileAt(x, y);
    return tile === 'wall' || tile === null;
  }

  isDoorCell(x: number, y: number): boolean {
    return this.doorCells.has(key(x, y));
  }

  roomOf(x: number, y: number): RoomDef | null {
    for (const room of this.rooms) {
      const r = room.rect;
      if (x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h) return room;
    }
    return null;
  }

  roomByCell(cell: Cell): RoomDef | null {
    return this.roomOf(cell.x, cell.y);
  }

  /** Room that owns a doorway cell, if any. */
  roomByDoorCell(x: number, y: number): RoomDef | null {
    for (const room of this.rooms) {
      if (room.doorCells.some((cell) => cell.x === x && cell.y === y)) return room;
    }
    return null;
  }

  roomById(id: number): RoomDef {
    const room = this.rooms.find((r) => r.id === id);
    if (!room) throw new Error(`Unknown room ${id}`);
    return room;
  }

  /** Is this an interior cell of the given room (buildable space)? */
  isRoomInterior(room: RoomDef, x: number, y: number): boolean {
    const r = room.rect;
    return this.roomOf(x, y)?.id === room.id && x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h;
  }

  isHall(x: number, y: number): boolean {
    // Accepts tile coordinates and body positions (the tests and the renderer
    // both ask "is this point in the hall?").
    const cx = Math.floor(x);
    const cy = Math.floor(y);
    return (
      this.isFloor(cx, cy) &&
      cx >= CORRIDOR.x &&
      cx < CORRIDOR.x + CORRIDOR.w &&
      cy >= CORRIDOR.y &&
      cy < CORRIDOR.y + CORRIDOR.h
    );
  }

  /** The main corridor rectangle (for decorations and the portal glow). */
  get corridor(): Rect {
    return { ...CORRIDOR };
  }

  /**
   * Walkable for pathfinding. Closed doors are solid unless the caller says the
   * door in question is open (destroyed, or owned by the walker).
   */
  isWalkable(x: number, y: number, passDoor?: (cell: Cell) => boolean): boolean {
    if (!this.isFloor(x, y)) return false;
    if (this.isDoorCell(x, y) && !(passDoor && passDoor({ x, y }))) return false;
    return true;
  }

  cellCenter(cell: Cell): { x: number; y: number } {
    return { x: cell.x + 0.5, y: cell.y + 0.5 };
  }

  cellOf(x: number, y: number): Cell {
    return { x: Math.floor(x), y: Math.floor(y) };
  }

  /** Sample the cells a circle overlaps; returns true if any is solid. */
  circleHitsSolid(
    x: number,
    y: number,
    radius: number,
    passDoor?: (cell: Cell, x: number, y: number) => boolean,
    blockedCell?: (cell: Cell) => boolean,
  ): boolean {
    const minX = Math.floor(x - radius);
    const maxX = Math.floor(x + radius);
    const minY = Math.floor(y - radius);
    const maxY = Math.floor(y + radius);
    for (let cy = minY; cy <= maxY; cy++) {
      for (let cx = minX; cx <= maxX; cx++) {
        const cell = { x: cx, y: cy };
        if (!this.isFloor(cx, cy)) return true;
        if (this.isDoorCell(cx, cy) && !(passDoor && passDoor(cell, x, y))) return true;
        if (blockedCell && blockedCell(cell)) return true;
      }
    }
    return false;
  }

  /** Straight line of sight between two points (walls and closed doors block). */
  hasLineOfSight(
    from: { x: number; y: number },
    to: { x: number; y: number },
    passDoor?: (cell: Cell) => boolean,
  ): boolean {
    let x0 = Math.floor(from.x);
    let y0 = Math.floor(from.y);
    const x1 = Math.floor(to.x);
    const y1 = Math.floor(to.y);
    const dx = Math.abs(x1 - x0);
    const dy = Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1;
    const sy = y0 < y1 ? 1 : -1;
    let err = dx - dy;
    for (let guard = 0; guard < this.cols + this.rows + 4; guard++) {
      if (!this.isWalkable(x0, y0, passDoor)) return false;
      if (x0 === x1 && y0 === y1) return true;
      const e2 = 2 * err;
      if (e2 > -dy) {
        err -= dy;
        x0 += sx;
      }
      if (e2 < dx) {
        err += dx;
        y0 += sy;
      }
    }
    return false;
  }

  /**
   * A* over the tile grid (4-neighbour). Returns cells excluding `from`.
   *
   * `blocked` lets callers exclude solid furniture (beds, towers): without it a
   * route would happily run through a ballista and the walker would jam against
   * it — which is exactly how actors used to get stuck in a full room.
   */
  findPath(
    from: Cell,
    to: Cell,
    passDoor?: (cell: Cell) => boolean,
    blocked?: (cell: Cell) => boolean,
  ): Cell[] | null {
    const walkable = (x: number, y: number): boolean => {
      if (!this.isWalkable(x, y, passDoor)) return false;
      if (blocked && blocked({ x, y })) return false;
      return true;
    };
    if (!walkable(to.x, to.y)) return null;
    if (from.x === to.x && from.y === to.y) return [];

    const startKey = key(from.x, from.y);
    const goalKey = key(to.x, to.y);
    const open = new MinHeap();
    const gScore = new Map<string, number>([[startKey, 0]]);
    const cameFrom = new Map<string, string>();
    const cells = new Map<string, Cell>([[startKey, from]]);
    open.push(startKey, this.heuristic(from, to));

    let expanded = 0;
    while (open.size > 0) {
      const currentKey = open.pop() as string;
      if (currentKey === goalKey) return this.reconstruct(cameFrom, cells, currentKey);
      if (++expanded > MAX_PATH_NODES) break;
      const current = cells.get(currentKey) as Cell;
      const currentG = gScore.get(currentKey) ?? 0;
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ] as const) {
        const nx = current.x + dx;
        const ny = current.y + dy;
        if (!walkable(nx, ny)) continue;
        const nKey = key(nx, ny);
        const tentative = currentG + 1;
        if (tentative >= (gScore.get(nKey) ?? Infinity)) continue;
        gScore.set(nKey, tentative);
        cameFrom.set(nKey, currentKey);
        cells.set(nKey, { x: nx, y: ny });
        open.push(nKey, tentative + this.heuristic({ x: nx, y: ny }, to));
      }
    }
    return null;
  }

  private heuristic(a: Cell, b: Cell): number {
    return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
  }

  private reconstruct(
    cameFrom: Map<string, string>,
    cells: Map<string, Cell>,
    endKey: string,
  ): Cell[] {
    const path: Cell[] = [];
    let current: string | undefined = endKey;
    while (current) {
      path.push(cells.get(current) as Cell);
      current = cameFrom.get(current);
    }
    path.reverse();
    return path.slice(1);
  }

  /** Every floor cell of a room that is free to build on. */
  roomCells(room: RoomDef): Cell[] {
    const cells: Cell[] = [];
    for (let y = room.rect.y; y < room.rect.y + room.rect.h; y++) {
      for (let x = room.rect.x; x < room.rect.x + room.rect.w; x++) cells.push({ x, y });
    }
    return cells;
  }
}

/** Small binary heap keyed by priority, used by A*. */
class MinHeap {
  private items: { key: string; priority: number }[] = [];

  get size(): number {
    return this.items.length;
  }

  push(key: string, priority: number): void {
    this.items.push({ key, priority });
    let index = this.items.length - 1;
    while (index > 0) {
      const parent = (index - 1) >> 1;
      if (this.items[parent].priority <= this.items[index].priority) break;
      [this.items[parent], this.items[index]] = [this.items[index], this.items[parent]];
      index = parent;
    }
  }

  pop(): string | undefined {
    if (this.items.length === 0) return undefined;
    const top = this.items[0];
    const last = this.items.pop() as { key: string; priority: number };
    if (this.items.length > 0) {
      this.items[0] = last;
      let index = 0;
      for (;;) {
        const left = index * 2 + 1;
        const right = left + 1;
        let smallest = index;
        if (left < this.items.length && this.items[left].priority < this.items[smallest].priority) {
          smallest = left;
        }
        if (right < this.items.length && this.items[right].priority < this.items[smallest].priority) {
          smallest = right;
        }
        if (smallest === index) break;
        [this.items[smallest], this.items[index]] = [this.items[index], this.items[smallest]];
        index = smallest;
      }
    }
    return top.key;
  }
}
