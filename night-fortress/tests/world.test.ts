/**
 * Builds the real world (meshes + colliders) in Node using a stub 2D canvas.
 * This catches geometry/collider regressions without needing a GPU.
 */

import { beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { Physics } from '../src/engine/Physics';
import { LevelGrid } from '../src/world/level';
import { buildWorld, type BuiltWorld } from '../src/world/WorldBuilder';

function installCanvasStub(): void {
  const gradient = { addColorStop: () => undefined };
  const context = new Proxy(
    {},
    {
      get: (_target, prop) => {
        if (prop === 'createLinearGradient' || prop === 'createRadialGradient') return () => gradient;
        if (prop === 'measureText') return () => ({ width: 10 });
        if (prop === 'canvas') return undefined;
        return () => undefined;
      },
      set: () => true,
    },
  );
  const documentStub = {
    createElement: (tag: string) => {
      if (tag !== 'canvas') throw new Error(`unexpected element ${tag}`);
      return { width: 0, height: 0, getContext: () => context, style: {} };
    },
  };
  (globalThis as unknown as { document: unknown }).document = documentStub;
}

const level = new LevelGrid();
let physics: Physics;
let world: BuiltWorld;
let scene: THREE.Scene;

beforeAll(async () => {
  installCanvasStub();
  physics = await Physics.create();
  scene = new THREE.Scene();
  world = buildWorld(scene, level, physics);
});

describe('procedural world', () => {
  it('builds four rooms at the level positions', () => {
    expect(world.rooms).toHaveLength(4);
    const ids = world.rooms.map((room) => room.spec.id);
    expect(ids).toEqual(['nw', 'ne', 'sw', 'se']);
    for (const room of world.rooms) {
      expect(room.center.x).toBeCloseTo(room.rect.centerX, 5);
      expect(room.lamp).toBeInstanceOf(THREE.PointLight);
      // Beds must sit inside their room.
      expect(room.bedPosition.x).toBeGreaterThan(room.rect.minX);
      expect(room.bedPosition.x).toBeLessThan(room.rect.maxX);
      expect(room.bedPosition.z).toBeGreaterThan(room.rect.minZ);
      expect(room.bedPosition.z).toBeLessThan(room.rect.maxZ);
    }
  });

  it('creates a collider for every wall cell plus the floor', () => {
    let walls = 0;
    for (let cz = 0; cz < level.rows; cz++) {
      for (let cx = 0; cx < level.cols; cx++) {
        if (level.isWall(cx, cz)) walls++;
      }
    }
    expect(physics.staticCount).toBeGreaterThanOrEqual(walls + 1);
  });

  it('encloses the rooms with real geometry', () => {
    const west = world.rooms[0];
    const centre = { x: west.center.x, y: 1.2, z: west.center.z };
    // Looking north from the room centre: the wall is 5 m away.
    const hit = physics.raycast(centre, { x: 0, y: 0, z: -1 }, 20);
    expect(hit).not.toBeNull();
    expect(hit as number).toBeGreaterThan(4.5);
    expect(hit as number).toBeLessThan(5.6);

    // Looking east: 8 m of room, then the party wall.
    const east = physics.raycast(centre, { x: 1, y: 0, z: 0 }, 20);
    expect(east).not.toBeNull();
    expect(east as number).toBeGreaterThan(7.4);
    expect(east as number).toBeLessThan(8.6);
  });

  it('leaves a hole in the wall where the doorway is', () => {
    const west = world.rooms[0];
    const ray = { x: west.center.x - 1, y: 1.2, z: west.center.z };
    // Straight through the doorway into the corridor: ~11 m to the far wall.
    const throughDoor = physics.raycast(ray, { x: 0, y: 0, z: 1 }, 30);
    expect(throughDoor).not.toBeNull();
    expect(throughDoor as number).toBeGreaterThan(9);

    // One metre to the west the wall blocks immediately.
    const intoWall = physics.raycast({ ...ray, x: ray.x + 1.5 }, { x: 0, y: 0, z: 1 }, 30);
    expect(intoWall as number).toBeLessThan(6);
  });

  it('adds lights and animates them', () => {
    const lights = scene.children.filter((child) => child instanceof THREE.Light);
    expect(lights.length).toBeGreaterThanOrEqual(2);
    world.update(1.2);
    for (const room of world.rooms) {
      expect(room.lamp.intensity).toBeGreaterThan(0);
    }
  });

  it('labels rooms and can relabel them', () => {
    const sign = world.rooms[2].sign;
    expect(() => sign.draw('Room 3 — Storage', 'CLAIMED', '#8fe0a8')).not.toThrow();
  });

  it('exposes animated dust and a disposer that cleans up', () => {
    expect(world.dust).toBeInstanceOf(THREE.Points);
    expect(world.dust.geometry.getAttribute('position').count).toBeGreaterThan(100);
    expect(() => {
      world.dispose();
    }).not.toThrow();
    expect(scene.children.includes(world.group)).toBe(false);
    physics.dispose();
  });
});
