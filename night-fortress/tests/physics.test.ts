import { describe, expect, it } from 'vitest';
import type RAPIER from '@dimforge/rapier3d-compat';
import { Physics } from '../src/engine/Physics';
import { GAME_CONFIG } from '../src/config/gameConfig';
import { LevelGrid } from '../src/world/level';
import { addLevelColliders, feetY, simulate } from './helpers/sim';

const level = new LevelGrid();
const spawn = level.cellToWorld(11, 8);

interface Scene {
  physics: Physics;
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
}

async function makeScene(feet = { x: spawn.x, y: 0.05, z: spawn.z }): Promise<Scene> {
  const physics = await Physics.create();
  addLevelColliders(physics, level);
  const { body, collider } = physics.createPlayer(feet);
  return { physics, body, collider };
}

describe('player physics against the real floor plan', () => {
  it('spawns at the crossing and settles on the floor', async () => {
    const { physics, body, collider } = await makeScene();
    // One safety slab, the floor, and one collider for every wall cell.
    let walls = 0;
    for (let cz = 0; cz < level.rows; cz++) {
      for (let cx = 0; cx < level.cols; cx++) if (level.isWall(cx, cz)) walls++;
    }
    expect(walls).toBe(128);
    expect(physics.staticCount).toBe(walls + 2);
    const rest = simulate(physics, body, collider, { x: 0, z: 0 }, { seconds: 1 });
    expect(feetY(rest.y)).toBeCloseTo(0, 1);
  });

  it('cannot walk through the outer east wall', async () => {
    const { physics, body, collider } = await makeScene();
    const result = simulate(physics, body, collider, { x: 1, z: 0 }, { seconds: 10 });
    expect(result.x).toBeGreaterThan(15); // it really travelled
    expect(result.x).toBeLessThan(21); // stopped by the wall face at x = 21
    expect(feetY(result.y)).toBeLessThan(0.2);
  });

  it('cannot walk through the outer north wall', async () => {
    const { physics, body, collider } = await makeScene();
    const result = simulate(physics, body, collider, { x: 0, z: -1 }, { seconds: 10 });
    expect(result.z).toBeLessThan(-10);
    expect(result.z).toBeGreaterThan(-15);
  });

  it('is blocked by an interior wall but passes through the doorway next to it', async () => {
    const blocked = await makeScene({ x: -20, y: 0.05, z: 0 });
    const stopped = simulate(blocked.physics, blocked.body, blocked.collider, { x: 0, z: -1 }, { seconds: 6 });
    expect(stopped.z).toBeGreaterThan(-3.4); // wall row at z = -3

    // The doorway of the west-north room is one cell to the east (x = -14).
    const through = await makeScene({ x: -14, y: 0.05, z: 0 });
    const entered = simulate(through.physics, through.body, through.collider, { x: 0, z: -1 }, { seconds: 6 });
    expect(entered.z).toBeLessThan(-10);
    expect(level.roomAt(entered.x, entered.z)?.id).toBe('nw');
  });

  it('falls under gravity and lands on its feet', async () => {
    const { physics, body, collider } = await makeScene({ x: 0, y: 5, z: 0 });
    const fall = simulate(physics, body, collider, { x: 0, z: 0 }, { seconds: 2 });
    expect(fall.maxY).toBeGreaterThan(4.5);
    expect(feetY(fall.y)).toBeCloseTo(0, 1);
    expect(Math.abs(feetY(fall.y))).toBeLessThan(0.15);
  });

  it('jumps roughly one metre and comes back down', async () => {
    const { physics, body, collider } = await makeScene();
    simulate(physics, body, collider, { x: 0, z: 0 }, { seconds: 0.5 });
    const before = body.translation().y;
    const jump = simulate(physics, body, collider, { x: 0, z: 0 }, { seconds: 1.6, jump: true });
    expect(jump.maxY - before).toBeGreaterThan(0.6);
    expect(jump.maxY - before).toBeLessThan(1.6);
    expect(feetY(jump.y)).toBeCloseTo(0, 1);
  });

  it('does not tunnel through walls at a poor frame rate', async () => {
    const { physics, body, collider } = await makeScene();
    const result = simulate(
      physics,
      body,
      collider,
      { x: 1, z: 0 },
      { seconds: 6, dt: 1 / 20, speed: GAME_CONFIG.player.runSpeed },
    );
    expect(result.x).toBeLessThan(21);
  });

  it('keeps the corridor walkable end to end', async () => {
    const west = await makeScene();
    const result = simulate(west.physics, west.body, west.collider, { x: -1, z: 0 }, { seconds: 12 });
    expect(result.x).toBeLessThan(-15);
    expect(result.x).toBeGreaterThan(-21);
  });
});
