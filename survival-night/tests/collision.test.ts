/**
 * Collision contract (repair task §2). These tests drive the real `Match` —
 * the same code path the player uses — and check the tile grid directly, so a
 * visual-only "overlap" can never pass for collision.
 */

import { describe, expect, it } from 'vitest';
import { Match } from '../src/game/Match';
import { Enemy } from '../src/entities/Enemy';
import { MAP } from '../src/game/World';
import { PLAYER } from '../src/game/GameConfig';
import {
  canStandAt,
  cellOf,
  keepSurvivorInside,
  tryMoveActor,
  unstickActor,
} from '../src/systems/Collision';

const STEP = 1 / 20;

function advance(match: Match, seconds: number, input = { x: 0, y: 0 }): void {
  for (let i = 0; i < Math.round(seconds * 20); i++) match.update(STEP, input);
}

/** A quiet match: the horde never arrives, so the tests only see collision. */
function quietMatch(): Match {
  const match = new Match({ rng: () => 0.5 });
  match.waves.halted = true;
  return match;
}

describe('the map', () => {
  it('keeps a fixed tile grid with six rooms, one corridor and six doorways', () => {
    const match = quietMatch();
    const world = match.world;
    expect(world.cols).toBe(MAP.cols);
    expect(world.rows).toBe(MAP.rows);
    expect(world.rooms).toHaveLength(6);
    expect(new Set(world.rooms.map((room) => room.name)).size).toBe(6);
    for (const room of world.rooms) {
      expect(room.doorCells).toHaveLength(2);
      expect(room.rect.w).toBe(13);
      expect(room.rect.h).toBe(10);
    }
    // The outer ring is never walkable: masonry where it touches a room, void
    // beyond it. Either way it blocks.
    for (let x = 0; x < world.cols; x++) {
      expect(world.isFloor(x, 0)).toBe(false);
      expect(world.isFloor(x, world.rows - 1)).toBe(false);
    }
    for (let y = 0; y < world.rows; y++) {
      expect(world.isFloor(0, y)).toBe(false);
      expect(world.isFloor(world.cols - 1, y)).toBe(false);
    }
  });

  it('never spawns a survivor, bed or doorway inside a wall', () => {
    const match = quietMatch();
    for (const room of match.world.rooms) {
      expect(match.world.isFloor(room.spawn.x, room.spawn.y)).toBe(true);
      expect(match.world.isFloor(room.bed.x, room.bed.y)).toBe(true);
      expect(match.world.isFloor(room.doorAnchor.x, room.doorAnchor.y)).toBe(true);
      for (const door of room.doorCells) expect(match.world.isFloor(door.x, door.y)).toBe(true);
      expect(match.world.roomOf(room.spawn.x, room.spawn.y)?.id).toBe(room.id);
    }
    for (const player of match.players) {
      expect(canStandAt(match, player.x, player.y, PLAYER.radius)).toBe(true);
    }
  });

  it('connects every room to the corridor through its own doorway', () => {
    const match = quietMatch();
    for (const room of match.world.rooms) {
      const path = match.world.findPath(room.spawn, room.doorAnchor, (cell) =>
        room.doorCells.some((door) => door.x === cell.x && door.y === cell.y),
      );
      expect(path, `${room.name} must reach the corridor`).not.toBeNull();
    }
  });
});

describe('walls', () => {
  it('stops the player walking into masonry from any direction', () => {
    const match = quietMatch();
    const human = match.human;
    const room = match.world.roomById(human.roomId);

    for (const [dx, dy] of [
      [-1, 0],
      [1, 0],
      [0, -1],
      [0, 1],
    ] as const) {
      advance(match, 6, { x: dx, y: dy });
      const cell = cellOf(human);
      expect(match.world.isFloor(cell.x, cell.y)).toBe(true);
      expect(human.x).toBeGreaterThan(room.rect.x - 0.34);
      expect(human.x).toBeLessThan(room.rect.x + room.rect.w + 0.34);
      expect(human.y).toBeGreaterThan(room.rect.y - 0.34);
      expect(human.y).toBeLessThan(room.rect.y + room.rect.h + 0.34);
    }
  });

  it('keeps every actor inside the playable map', () => {
    const match = quietMatch();
    advance(match, 20, { x: 1, y: 1 });
    for (const player of match.players) {
      expect(player.x).toBeGreaterThan(0);
      expect(player.y).toBeGreaterThan(0);
      expect(player.x).toBeLessThan(match.world.cols);
      expect(player.y).toBeLessThan(match.world.rows);
      expect(canStandAt(match, player.x, player.y, PLAYER.radius)).toBe(true);
    }
  });
});

describe('doors', () => {
  it('blocks the player at a closed door', () => {
    const match = quietMatch();
    const human = match.human;
    const room = match.world.roomById(human.roomId);
    expect(human.door.alive).toBe(true);

    // Walk straight at the doorway for a long time: a closed door is a wall.
    const doorY = room.doorCells[0].y;
    for (let i = 0; i < 20 * 12; i++) {
      const dy = Math.sign(doorY + 0.5 - human.y) || 1;
      const dx = Math.sign(room.doorCells[0].x + 0.5 - human.x);
      match.update(STEP, { x: dx, y: dy });
    }
    const cell = cellOf(human);
    expect(match.world.isDoorCell(cell.x, cell.y)).toBe(false);
    expect(match.world.roomOf(cell.x, cell.y)?.id).toBe(room.id);
    expect(match.world.isHall(human.x, human.y)).toBe(false);
  });

  it('lets the player through once the door has been smashed open', () => {
    const match = quietMatch();
    const human = match.human;
    const room = match.world.roomById(human.roomId);
    human.door.hp = 0;
    expect(human.door.alive).toBe(false);

    const anchor = room.doorAnchor;
    let reachedHall = false;
    for (let i = 0; i < 20 * 12 && !reachedHall; i++) {
      const dy = Math.sign(anchor.y + 0.5 - human.y) || 1;
      const dx = Math.sign(anchor.x + 0.5 - human.x);
      match.update(STEP, { x: dx, y: dy });
      reachedHall = match.world.isHall(human.x, human.y);
    }
    expect(reachedHall).toBe(true);
    expect(match.world.isFloor(Math.floor(human.x), Math.floor(human.y))).toBe(true);
  });

  it('never seals a survivor outside its own room', () => {
    const match = quietMatch();
    const human = match.human;
    const room = match.world.roomById(human.roomId);
    // Break in, step into the corridor, then rebuild the door shut.
    human.door.hp = 0;
    human.x = room.doorAnchor.x + 0.5;
    human.y = room.doorAnchor.y + 0.5;
    expect(match.world.isHall(human.x, human.y)).toBe(true);
    human.door.hp = human.door.maxHp;
    const moved = keepSurvivorInside(match, human);
    expect(moved).toBe(true);
    expect(match.world.roomOf(...(Object.values(cellOf(human)) as [number, number]))?.id).toBe(room.id);
  });

  it('keeps the hunter out of a closed doorway', () => {
    const match = quietMatch();
    const room = match.world.roomById(match.human.roomId);
    // A closed door is not walkable for the hunter's pathfinder.
    const blocked = match.world.findPath(room.doorAnchor, room.spawn, () => false);
    expect(blocked).toBeNull();
    const open = match.world.findPath(room.doorAnchor, room.spawn, () => true);
    expect(open).not.toBeNull();
  });
});

describe('furniture', () => {
  it('blocks walking through a bed or a built tower', () => {
    const match = quietMatch();
    const human = match.human;
    const room = match.world.roomById(human.roomId);
    // Stand next to the bed and push into it.
    human.x = room.bed.x + 1.5;
    human.y = room.bed.y + 0.5;
    for (let i = 0; i < 20 * 3; i++) match.update(STEP, { x: -1, y: 0 });
    expect(cellOf(human)).not.toEqual({ x: room.bed.x, y: room.bed.y });

    // Same for a tower placed a few tiles away.
    const spot = { x: room.rect.x + 8, y: room.rect.y + 6 };
    const built = match.place('ballista', spot);
    expect(built.ok).toBe(true);
    human.x = spot.x + 2.5;
    human.y = spot.y + 0.5;
    for (let i = 0; i < 20 * 3; i++) match.update(STEP, { x: -1, y: 0 });
    expect(cellOf(human)).not.toEqual(spot);
  });

  it('refuses to place a building under a survivor', () => {
    const match = quietMatch();
    const human = match.human;
    const cell = cellOf(human);
    const result = match.place('ballista', cell);
    expect(result.ok).toBe(false);
    expect(result.reason).toContain('standing there');
  });

  it('pushes an embedded actor back onto legal floor', () => {
    const match = quietMatch();
    const human = match.human;
    const room = match.world.roomById(human.roomId);
    // Force the body into masonry, then let one simulation step run.
    human.x = 0.5;
    human.y = 0.5;
    expect(canStandAt(match, human.x, human.y, PLAYER.radius)).toBe(false);
    advance(match, 0.1);
    expect(canStandAt(match, human.x, human.y, PLAYER.radius)).toBe(true);
    expect(match.world.roomOf(...(Object.values(cellOf(human)) as [number, number]))).not.toBeNull();
    void room;
  });

  it('moves an actor out of furniture without teleporting it across the room', () => {
    const match = quietMatch();
    const bot = match.players[1];
    const room = match.world.roomById(bot.roomId);
    bot.x = room.bed.x + 0.5;
    bot.y = room.bed.y + 0.5;
    bot.bot.goal = null;
    const before = { x: bot.x, y: bot.y };
    const shoved = unstickActor(match, bot, PLAYER.radius);
    expect(shoved).toBe(true);
    expect(canStandAt(match, bot.x, bot.y, PLAYER.radius)).toBe(true);
    expect(Math.hypot(bot.x - before.x, bot.y - before.y)).toBeLessThan(2.5);
  });

  it('slides along geometry instead of sticking to it', () => {
    const match = quietMatch();
    const human = match.human;
    const room = match.world.roomById(human.roomId);
    human.x = room.rect.x + 0.5;
    human.y = room.rect.y + 5.5;
    const before = human.y;
    // Diagonal into the left wall: x is blocked, y must still slide.
    const moved = tryMoveActor(match, human, -0.2, 0.2, PLAYER.radius);
    expect(moved.movedX).toBe(0);
    expect(moved.movedY).toBeGreaterThan(0);
    expect(human.y).toBeGreaterThan(before);
    expect(canStandAt(match, human.x, human.y, PLAYER.radius)).toBe(true);
  });
});

describe('the horde', () => {
  it('cannot walk through masonry even when its route is stale', () => {
    const match = quietMatch();
    const monster = new Enemy({ id: 'walker', night: 1, x: match.portal.x + 0.5, y: match.portal.y + 0.5 });
    monster.state = 'hunting';
    monster.targetIndex = match.human.index;
    match.enemies.push(monster);
    // A route straight into the void must be ignored, not followed.
    monster.path = [{ x: 0, y: 0 }];
    const before = { x: monster.x, y: monster.y };
    for (let i = 0; i < 20; i++) match.update(STEP, { x: 0, y: 0 });
    expect(match.world.isFloor(Math.floor(monster.x), Math.floor(monster.y))).toBe(true);
    expect(canStandAt(match, monster.x, monster.y, 0.4)).toBe(true);
    expect(Math.hypot(monster.x - before.x, monster.y - before.y)).toBeLessThan(6);
  });

  it('walks around furniture instead of standing inside it', () => {
    const match = quietMatch();
    const human = match.human;
    const room = match.world.roomById(human.roomId);
    // Fill the middle of the room with towers the hunter has to respect.
    for (const cell of [
      { x: room.rect.x + 3, y: room.rect.y + 4 },
      { x: room.rect.x + 4, y: room.rect.y + 4 },
      { x: room.rect.x + 5, y: room.rect.y + 4 },
    ]) {
      match.place('ballista', cell);
    }
    // Start a walker in the hall, then let it hunt for a while.
    const monster = new Enemy({ id: 'walker', night: 1, x: room.doorAnchor.x + 0.5, y: room.doorAnchor.y + 0.5 });
    monster.state = 'hunting';
    monster.targetIndex = human.index;
    match.enemies.push(monster);
    for (let i = 0; i < 20 * 8; i++) {
      match.update(STEP, { x: 0, y: 0 });
      if (!monster.alive) break;
      const cell = { x: Math.floor(monster.x), y: Math.floor(monster.y) };
      expect(match.world.isFloor(cell.x, cell.y)).toBe(true);
    }
  });
});
