/**
 * A* pathfinding on the isometric tile grid (8-neighbour, no corner cutting).
 * Used by every enemy; maps are small so a per-enemy route every ~0.6 s is
 * cheaper than any flow-field bookkeeping.
 */

import type { Cell, WorldMap } from './worldgen';
import { isSolid } from './worldgen';

export interface PathNode {
  x: number;
  y: number;
}

const key = (x: number, y: number): number => (y << 16) ^ x;

class MinHeap {
  private readonly items: { k: number; p: number }[] = [];

  get size(): number {
    return this.items.length;
  }

  push(k: number, p: number): void {
    this.items.push({ k, p });
    let i = this.items.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (this.items[parent].p <= this.items[i].p) break;
      [this.items[parent], this.items[i]] = [this.items[i], this.items[parent]];
      i = parent;
    }
  }

  pop(): number {
    const top = this.items[0];
    const last = this.items.pop() as { k: number; p: number };
    if (this.items.length > 0) {
      this.items[0] = last;
      let i = 0;
      for (;;) {
        const left = i * 2 + 1;
        const right = left + 1;
        let best = i;
        if (left < this.items.length && this.items[left].p < this.items[best].p) best = left;
        if (right < this.items.length && this.items[right].p < this.items[best].p) best = right;
        if (best === i) break;
        [this.items[best], this.items[i]] = [this.items[i], this.items[best]];
        i = best;
      }
    }
    return top.k;
  }
}

const heuristic = (ax: number, ay: number, bx: number, by: number): number => {
  const dx = Math.abs(ax - bx);
  const dy = Math.abs(ay - by);
  return dx + dy + (Math.SQRT2 - 2) * Math.min(dx, dy);
};

const NEIGHBOURS: readonly (readonly [number, number, number])[] = [
  [1, 0, 1],
  [-1, 0, 1],
  [0, 1, 1],
  [0, -1, 1],
  [1, 1, Math.SQRT2],
  [1, -1, Math.SQRT2],
  [-1, 1, Math.SQRT2],
  [-1, -1, Math.SQRT2],
];

/**
 * Returns waypoints (excluding the start cell) or null when the goal cannot be
 * reached. Diagonal moves require both orthogonal cells to be open.
 */
export function findPath(world: WorldMap, from: Cell, to: Cell, maxNodes = 4000): PathNode[] | null {
  if (isSolid(world, to.x, to.y)) {
    // Walk to the nearest open neighbour of the goal so an enemy standing on a
    // blocked tile can still reach something useful.
    let best: Cell | null = null;
    let bestDist = Infinity;
    for (const [dx, dy] of NEIGHBOURS) {
      const nx = to.x + dx;
      const ny = to.y + dy;
      if (nx < 0 || ny < 0 || nx >= world.w || ny >= world.h) continue;
      if (isSolid(world, nx, ny)) continue;
      const d = Math.hypot(nx - from.x, ny - from.y);
      if (d < bestDist) {
        bestDist = d;
        best = { x: nx, y: ny };
      }
    }
    if (!best) return null;
    to = best;
  }
  if (from.x === to.x && from.y === to.y) return [];

  const start = key(from.x, from.y);
  const goal = key(to.x, to.y);
  const open = new MinHeap();
  const gScore = new Map<number, number>([[start, 0]]);
  const cameFrom = new Map<number, number>();
  const coords = new Map<number, Cell>([[start, from]]);
  open.push(start, heuristic(from.x, from.y, to.x, to.y));

  let expanded = 0;
  while (open.size > 0) {
    const current = open.pop();
    if (current === goal) return reconstruct(cameFrom, coords, current);
    if (++expanded > maxNodes) break;
    const cell = coords.get(current) as Cell;
    const g = gScore.get(current) ?? 0;
    for (const [dx, dy, cost] of NEIGHBOURS) {
      const nx = cell.x + dx;
      const ny = cell.y + dy;
      if (nx < 0 || ny < 0 || nx >= world.w || ny >= world.h) continue;
      if (isSolid(world, nx, ny)) continue;
      if (dx !== 0 && dy !== 0) {
        if (isSolid(world, cell.x + dx, cell.y) || isSolid(world, cell.x, cell.y + dy)) continue;
      }
      const nk = key(nx, ny);
      const tentative = g + cost;
      if (tentative >= (gScore.get(nk) ?? Infinity)) continue;
      gScore.set(nk, tentative);
      cameFrom.set(nk, current);
      coords.set(nk, { x: nx, y: ny });
      open.push(nk, tentative + heuristic(nx, ny, to.x, to.y));
    }
  }
  return null;
}

function reconstruct(cameFrom: Map<number, number>, coords: Map<number, Cell>, end: number): PathNode[] {
  const out: PathNode[] = [];
  let current: number | undefined = end;
  while (current !== undefined) {
    const cell = coords.get(current);
    if (!cell) break;
    out.push({ x: cell.x + 0.5, y: cell.y + 0.5 });
    current = cameFrom.get(current);
  }
  out.reverse();
  return out.slice(1);
}

/** Straight-line fallback used when A* fails (enemy in a pocket, target moved). */
export function directLine(from: { x: number; y: number }, to: { x: number; y: number }): PathNode[] {
  return [{ x: to.x, y: to.y }];
  void from;
}
