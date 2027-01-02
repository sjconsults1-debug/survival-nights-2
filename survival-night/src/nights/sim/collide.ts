/**
 * Physics: circle-vs-tile collision, axis-separated movement (so bodies slide
 * along walls instead of sticking) and pairwise separation so enemies never
 * overlap each other.
 */

import { isSolid, type WorldMap } from './worldgen';

export interface Body {
  x: number;
  y: number;
  vx: number;
  vy: number;
}

/** True when a circle at (x, y) overlaps a solid cell. */
export function circleBlocked(world: WorldMap, x: number, y: number, radius: number): boolean {
  const minX = Math.floor(x - radius);
  const maxX = Math.floor(x + radius);
  const minY = Math.floor(y - radius);
  const maxY = Math.floor(y + radius);
  for (let cy = minY; cy <= maxY; cy++) {
    for (let cx = minX; cx <= maxX; cx++) {
      if (!isSolid(world, cx, cy)) continue;
      // Closest point on the cell to the circle centre.
      const nx = Math.max(cx, Math.min(x, cx + 1));
      const ny = Math.max(cy, Math.min(y, cy + 1));
      const dx = x - nx;
      const dy = y - ny;
      if (dx * dx + dy * dy < radius * radius) return true;
    }
  }
  return false;
}

export interface MoveResult {
  movedX: number;
  movedY: number;
  hitX: boolean;
  hitY: boolean;
}

/**
 * Moves a body by (dx, dy) using one axis at a time. Velocity is zeroed on the
 * blocked axis so a body pressed against a wall does not keep accelerating.
 */
export function moveBody(
  world: WorldMap,
  body: Body,
  dx: number,
  dy: number,
  radius: number,
): MoveResult {
  let movedX = 0;
  let movedY = 0;
  let hitX = false;
  let hitY = false;

  if (dx !== 0) {
    const nx = body.x + dx;
    if (!circleBlocked(world, nx, body.y, radius)) {
      movedX = nx - body.x;
      body.x = nx;
    } else {
      hitX = true;
      body.vx = 0;
    }
  }
  if (dy !== 0) {
    const ny = body.y + dy;
    if (!circleBlocked(world, body.x, ny, radius)) {
      movedY = ny - body.y;
      body.y = ny;
    } else {
      hitY = true;
      body.vy = 0;
    }
  }

  // Keep bodies inside the playfield even if the border is ever reopened.
  const min = 0.6;
  body.x = Math.min(world.w - min, Math.max(min, body.x));
  body.y = Math.min(world.h - min, Math.max(min, body.y));
  if (circleBlocked(world, body.x, body.y, radius)) {
    body.x -= movedX;
    body.y -= movedY;
    movedX = 0;
    movedY = 0;
  }
  return { movedX, movedY, hitX, hitY };
}

export interface SeparableBody {
  x: number;
  y: number;
  radius: number;
  mass?: number;
}

/**
 * Pushes overlapping bodies apart. Heavier bodies move less, so a brute shoves
 * shamblers out of its way and nothing ever renders on top of anything else.
 */
export function separateBodies<T extends SeparableBody>(bodies: T[], iterations = 2): void {
  for (let pass = 0; pass < iterations; pass++) {
    for (let i = 0; i < bodies.length; i++) {
      const a = bodies[i];
      for (let j = i + 1; j < bodies.length; j++) {
        const b = bodies[j];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const minDist = a.radius + b.radius;
        const d2 = dx * dx + dy * dy;
        if (d2 >= minDist * minDist || d2 === 0) continue;
        const d = Math.sqrt(d2);
        const overlap = (minDist - d) / 2;
        const nx = dx / d;
        const ny = dy / d;
        const aMass = Math.max(0.2, a.mass ?? 1);
        const bMass = Math.max(0.2, b.mass ?? 1);
        const total = aMass + bMass;
        const aPush = overlap * (bMass / total) * 2;
        const bPush = overlap * (aMass / total) * 2;
        a.x -= nx * aPush;
        a.y -= ny * aPush;
        b.x += nx * bPush;
        b.y += ny * bPush;
      }
    }
  }
}

/** Smallest signed angle needed to face a point (used by turrets and enemies). */
export function angleTo(fromX: number, fromY: number, toX: number, toY: number): number {
  return Math.atan2(toY - fromY, toX - fromX);
}
