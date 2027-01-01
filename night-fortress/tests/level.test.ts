import { describe, expect, it } from 'vitest';
import { CELL, LevelGrid, MAP_ROWS, ROOM_SPECS, level } from '../src/world/level';

describe('level grid', () => {
  it('parses a rectangular, fully closed floor plan', () => {
    const rows = MAP_ROWS.length;
    expect(rows).toBe(17);
    for (const row of MAP_ROWS) expect(row.length).toBe(MAP_ROWS[0].length);
    expect(level.cols).toBe(23);
    expect(level.rows).toBe(17);
  });

  it('has four rooms with walkable interiors', () => {
    expect(ROOM_SPECS).toHaveLength(4);
    for (const room of ROOM_SPECS) {
      for (let cz = room.rect.z0; cz <= room.rect.z1; cz++) {
        for (let cx = room.rect.x0; cx <= room.rect.x1; cx++) {
          expect(level.isWalkable(cx, cz), `cell ${cx},${cz} of ${room.id}`).toBe(true);
        }
      }
    }
  });

  it('gives every room exactly one doorway that opens onto the corridor', () => {
    for (const room of ROOM_SPECS) {
      const { x, z } = room.doorway;
      expect(level.tileAt(x, z)).toBe('doorway');
      // A neighbour towards the room interior must be floor...
      const towardsRoom = z < room.rect.z0 ? z + 1 : z - 1;
      expect(level.tileAt(x, towardsRoom)).toBe('floor');
      // ...and a neighbour away from it must be corridor floor.
      const towardsCorridor = z < room.rect.z0 ? z - 1 : z + 1;
      expect(level.isWalkable(x, towardsCorridor)).toBe(true);
    }
  });

  it('is one connected space: every room is reachable from the spawn', () => {
    const spawn = level.worldToCell(0, 0);
    expect(level.isWalkable(spawn.cx, spawn.cz)).toBe(true);
    const reachable = level.reachableFrom(spawn.cx, spawn.cz);
    expect(reachable.size).toBe(level.allWalkableCells().length);
    for (const room of ROOM_SPECS) {
      const centre = level.roomRect(room);
      const cell = level.worldToCell(centre.centerX, centre.centerZ);
      expect(reachable.has(`${cell.cx},${cell.cz}`)).toBe(true);
    }
  });

  it('places the rooms symmetrically around the origin', () => {
    const centres = ROOM_SPECS.map((room) => level.roomRect(room));
    expect(centres.map((r) => [r.centerX, r.centerZ])).toEqual([
      [-13, -10],
      [13, -10],
      [-13, 10],
      [13, 10],
    ]);
    for (const rect of centres) {
      expect(rect.width).toBe(16);
      expect(rect.depth).toBe(10);
    }
  });

  it('maps world positions back to the room that contains them', () => {
    for (const room of ROOM_SPECS) {
      const rect = level.roomRect(room);
      expect(level.roomAt(rect.centerX, rect.centerZ)?.id).toBe(room.id);
      expect(level.roomAt(rect.centerX, rect.centerZ, 0.35)?.id).toBe(room.id);
    }
    expect(level.roomAt(0, 0)).toBeNull();
    // A point inside the wall that separates the corridor from the west rooms.
    expect(level.roomAt(-23 + 9 * CELL + 0.1, -10)).toBeNull();
  });

  it('round-trips between cell and world coordinates', () => {
    const grid = new LevelGrid();
    for (const { cx, cz } of grid.allWalkableCells()) {
      const world = grid.cellToWorld(cx, cz);
      expect(grid.worldToCell(world.x, world.z)).toEqual({ cx, cz });
    }
  });

  it('treats out-of-bounds as solid so nothing can be built outside the house', () => {
    expect(level.isWalkable(-1, 5)).toBe(false);
    expect(level.isWalkable(5, -1)).toBe(false);
    expect(level.isWalkable(level.cols, 5)).toBe(false);
    expect(level.isWalkable(5, level.rows)).toBe(false);
    expect(level.tileAt(-4, -4)).toBeNull();
  });

  it('rejects malformed maps', () => {
    expect(() => new LevelGrid(['###', '##'])).toThrow(/expected 3/);
    expect(() => new LevelGrid(['#X#'])).toThrow(/Unknown map character/);
  });
});
