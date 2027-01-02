/**
 * One collision model for every actor (human, bots, hunter).
 *
 * Everything here is expressed in tile units against `World`, so the renderer
 * and the simulation can never disagree about where a wall is: walls, void and
 * closed doors block, broken (open) doors do not, and beds/buildings are solid
 * furniture that nobody may stand inside.
 *
 * Kept free of Phaser and of the DOM so it is unit-testable in Node.
 */

import type { Player } from '../entities/Player';
import type { MatchContext } from '../game/types';
import type { Cell, RoomDef } from '../game/World';

/** Anything that moves on the floor. */
export interface Body {
  x: number;
  y: number;
  roomId: number;
}

/** Margin kept from the outer edge of the map so nobody leaves the playfield. */
export const MAP_MARGIN = 0.4;

/**
 * Solid furniture: every survivor's bed and every placed building, whoever owns
 * it. Furniture is per-room, so in practice only the owner can bump into it.
 */
export function solidObjectAt(ctx: MatchContext, cell: Cell): boolean {
  for (const player of ctx.players) {
    const room = ctx.world.roomById(player.roomId);
    if (cell.x === room.bed.x && cell.y === room.bed.y) return true;
    if (player.buildings.some((b) => b.cell.x === cell.x && b.cell.y === cell.y)) return true;
  }
  return false;
}

/** Room that owns a doorway, or null when the cell is not a doorway. */
export function doorRoomAt(ctx: MatchContext, cell: Cell): RoomDef | null {
  return ctx.world.roomByDoorCell(cell.x, cell.y);
}

/** True while a doorway is open — i.e. its door has been smashed. */
export function doorOpenAt(ctx: MatchContext, cell: Cell): boolean {
  const room = doorRoomAt(ctx, cell);
  if (!room) return false;
  const owner = ctx.players.find((player) => player.roomId === room.id);
  return Boolean(owner && !owner.door.alive);
}

/** A doorway cell of `room` (used by the repair/door logic). */
export function isOwnDoorway(ctx: MatchContext, player: Player, cell: Cell): boolean {
  const room = doorRoomAt(ctx, cell);
  return Boolean(room && room.id === player.roomId);
}

/** Can a body of `radius` stand centred at (x, y) without overlapping anything solid? */
export function canStandAt(ctx: MatchContext, x: number, y: number, radius: number): boolean {
  return !ctx.world.circleHitsSolid(
    x,
    y,
    radius,
    (cell) => doorOpenAt(ctx, cell),
    (cell) => solidObjectAt(ctx, cell),
  );
}

export const BODY_RADIUS = 0.33;

/**
 * Axis-separated movement: each axis is tested on its own, so an actor slides
 * along a wall instead of sticking to it. Positions are clamped to the map.
 */
export function tryMoveActor(
  ctx: MatchContext,
  body: Body,
  dx: number,
  dy: number,
  radius = BODY_RADIUS,
): { movedX: number; movedY: number } {
  const beforeX = body.x;
  const beforeY = body.y;

  const nextX = body.x + dx;
  if (dx !== 0 && canStandAt(ctx, nextX, body.y, radius)) body.x = nextX;
  const nextY = body.y + dy;
  if (dy !== 0 && canStandAt(ctx, body.x, nextY, radius)) body.y = nextY;

  body.x = Math.max(MAP_MARGIN, Math.min(ctx.world.cols - MAP_MARGIN, body.x));
  body.y = Math.max(MAP_MARGIN, Math.min(ctx.world.rows - MAP_MARGIN, body.y));

  // A clamp could have pushed the body into geometry; fall back to the last
  // legal position rather than leaving it embedded in a wall.
  if (!canStandAt(ctx, body.x, body.y, radius)) {
    body.x = beforeX;
    body.y = beforeY;
  }
  return { movedX: body.x - beforeX, movedY: body.y - beforeY };
}

/** Distance from a body's centre to the centre of a cell. */
export function distanceToCell(body: { x: number; y: number }, cell: Cell): number {
  return Math.hypot(body.x - (cell.x + 0.5), body.y - (cell.y + 0.5));
}

/** True when the body is close enough to count as standing on that cell. */
export function isAtCell(body: { x: number; y: number }, cell: Cell, tolerance = 0.75): boolean {
  return distanceToCell(body, cell) <= tolerance;
}

/** Cell the body currently occupies. */
export function cellOf(body: { x: number; y: number }): Cell {
  return { x: Math.floor(body.x), y: Math.floor(body.y) };
}

/** Floor cells of a room that nothing solid occupies. */
export function freeRoomCells(ctx: MatchContext, room: RoomDef, extraBlocked?: (cell: Cell) => boolean): Cell[] {
  const cells: Cell[] = [];
  for (let y = room.rect.y; y < room.rect.y + room.rect.h; y++) {
    for (let x = room.rect.x; x < room.rect.x + room.rect.w; x++) {
      const cell = { x, y };
      if (!ctx.world.isFloor(x, y)) continue;
      if (ctx.world.isDoorCell(x, y)) continue;
      if (solidObjectAt(ctx, cell)) continue;
      if (extraBlocked && extraBlocked(cell)) continue;
      cells.push(cell);
    }
  }
  return cells;
}

/** The interior cell just inside a room's doorway (where a survivor stands to fix it). */
export function doorstepCell(ctx: MatchContext, room: RoomDef): Cell | null {
  const candidates: Cell[] = [];
  for (const door of room.doorCells) {
    for (const [dx, dy] of [
      [0, -1],
      [0, 1],
      [-1, 0],
      [1, 0],
    ] as const) {
      const cell = { x: door.x + dx, y: door.y + dy };
      const inside = ctx.world.roomOf(cell.x, cell.y);
      if (inside?.id !== room.id) continue;
      if (!ctx.world.isFloor(cell.x, cell.y)) continue;
      if (solidObjectAt(ctx, cell)) continue;
      candidates.push(cell);
    }
  }
  return candidates[0] ?? null;
}

/**
 * Nobody may end up inside geometry. If an actor is somehow embedded in a wall,
 * a closed doorway or a piece of furniture (a building placed under it, a door
 * that was rebuilt around it) it is nudged to the nearest legal cell, keeping
 * its room.
 *
 * Returns true when a shove happened, which the tests assert on.
 */
export function unstickActor(ctx: MatchContext, body: Body, radius = BODY_RADIUS): boolean {
  if (canStandAt(ctx, body.x, body.y, radius)) return false;
  const room = ctx.world.roomById(body.roomId);
  const cell = cellOf(body);

  const candidates = [
    ...freeRoomCells(ctx, room).map((c) => ({ ...c, d: Math.hypot(c.x + 0.5 - body.x, c.y + 0.5 - body.y) })),
    ...allFreeCells(ctx)
      .filter((c) => !solidObjectAt(ctx, c))
      .map((c) => ({ ...c, d: Math.hypot(c.x + 0.5 - body.x, c.y + 0.5 - body.y) })),
    { ...cell, d: 0 },
  ].sort((a, b) => a.d - b.d);

  for (const candidate of candidates) {
    const x = candidate.x + 0.5;
    const y = candidate.y + 0.5;
    if (!canStandAt(ctx, x, y, radius)) continue;
    body.x = x;
    body.y = y;
    return true;
  }
  return false;
}

function allFreeCells(ctx: MatchContext): Cell[] {
  const cells: Cell[] = [];
  for (let y = 0; y < ctx.world.rows; y++) {
    for (let x = 0; x < ctx.world.cols; x++) {
      if (ctx.world.isFloor(x, y) && !ctx.world.isDoorCell(x, y)) cells.push({ x, y });
    }
  }
  return cells;
}

/**
 * A survivor can only ever be on its own side of its door. When a door is
 * repaired or upgraded shut while its owner is standing in the doorway or in
 * the hall, that survivor is returned to the inside of its room instead of
 * being sealed out of the only place it can play.
 */
export function keepSurvivorInside(ctx: MatchContext, player: Player): boolean {
  const room = ctx.world.roomById(player.roomId);
  if (!player.door.alive) return false;
  const cell = cellOf(player);
  const onDoorway = Boolean(ctx.world.roomByDoorCell(cell.x, cell.y));
  const inRoom = ctx.world.roomOf(cell.x, cell.y)?.id === room.id;
  if (inRoom && !onDoorway) return false;

  const target = doorstepCell(ctx, room) ?? { x: room.spawn.x, y: room.spawn.y };
  player.x = target.x + 0.5;
  player.y = target.y + 0.5;
  return true;
}
