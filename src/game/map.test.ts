import { describe, expect, it } from 'vitest';
import { GRID_H, GRID_W, MAP_ROWS, TILE, createMap, isWalkable, tileAt, tileCenter, worldToTile } from './map';

describe('map', () => {
  it('has consistent rectangular geometry', () => {
    expect(MAP_ROWS).toHaveLength(GRID_H);
    for (const row of MAP_ROWS) expect(row).toHaveLength(GRID_W);
    expect(tileCenter({ x: 0, y: 0 })).toEqual({ x: TILE / 2, y: TILE / 2 });
    expect(worldToTile(TILE * 2 + 1, TILE * 3 + 1)).toEqual({ x: 2, y: 3 });
  });

  it('exposes the room, door, bed, slots, traps and spawn points', () => {
    const map = createMap();
    expect(map.doors).toEqual([
      { x: 5, y: 4 },
      { x: 5, y: 9 },
    ]);
    expect(map.bed).toEqual({ x: 5, y: 6 });
    expect(map.slots).toHaveLength(8);
    expect(map.trapSlots).toHaveLength(6);
    expect(map.spawns).toHaveLength(4);
    expect(tileAt(map, 5, 4)).toBe('door');
    expect(tileAt(map, 5, 9)).toBe('door');
    expect(tileAt(map, -1, 0)).toBeNull();
  });

  it('keeps walking tiles walkable and walls blocked', () => {
    expect(isWalkable('floor')).toBe(true);
    expect(isWalkable('door')).toBe(true);
    expect(isWalkable('spawn')).toBe(true);
    expect(isWalkable('wall')).toBe(false);
    expect(isWalkable('slot')).toBe(false);
    expect(isWalkable('bed')).toBe(false);
  });
});
