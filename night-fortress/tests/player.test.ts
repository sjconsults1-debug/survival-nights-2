import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { Physics } from '../src/engine/Physics';
import { Player } from '../src/entities/Player';
import { GAME_CONFIG } from '../src/config/gameConfig';
import { LevelGrid } from '../src/world/level';
import { addLevelColliders } from './helpers/sim';

const level = new LevelGrid();
const spawn = level.cellToWorld(11, 8);

async function makePlayer(): Promise<{ physics: Physics; scene: THREE.Scene; player: Player }> {
  const physics = await Physics.create();
  addLevelColliders(physics, level);
  const scene = new THREE.Scene();
  const player = new Player(physics, scene, { x: spawn.x, y: 0.05, z: spawn.z });
  return { physics, scene, player };
}

function runSteps(
  physics: Physics,
  player: Player,
  intent: { x: number; z: number; run?: boolean; jump?: boolean },
  seconds: number,
  jumpAt = -1,
): void {
  const steps = Math.round(seconds / GAME_CONFIG.physicsStep);
  for (let i = 0; i < steps; i++) {
    player.update(GAME_CONFIG.physicsStep, {
      x: intent.x,
      z: intent.z,
      run: intent.run ?? false,
      jump: intent.jump === true && i === jumpAt,
    });
    physics.step();
  }
}

describe('Player controller', () => {
  it('walks forward at close to the configured speed', async () => {
    const { physics, player } = await makePlayer();
    runSteps(physics, player, { x: 0, z: -1 }, 1.5);
    expect(player.horizontalSpeed).toBeGreaterThan(GAME_CONFIG.player.speed * 0.9);
    expect(player.position.z).toBeLessThan(spawn.z - 4);
  });

  it('runs faster than it walks', async () => {
    const walker = await makePlayer();
    runSteps(walker.physics, walker.player, { x: 1, z: 0 }, 2);
    const runner = await makePlayer();
    runSteps(runner.physics, runner.player, { x: 1, z: 0, run: true }, 2);
    expect(runner.player.position.x).toBeGreaterThan(walker.player.position.x + 2);
  });

  it('is stopped by walls', async () => {
    const { physics, player } = await makePlayer();
    runSteps(physics, player, { x: 1, z: 0 }, 8);
    expect(player.position.x).toBeLessThan(21);
    expect(player.position.x).toBeGreaterThan(15);
  });

  it('jumps and lands on the ground', async () => {
    const { physics, player } = await makePlayer();
    runSteps(physics, player, { x: 0, z: 0 }, 0.6);
    expect(player.grounded).toBe(true);
    let peak = player.position.y;
    const steps = Math.round(1.8 / GAME_CONFIG.physicsStep);
    for (let i = 0; i < steps; i++) {
      player.update(GAME_CONFIG.physicsStep, { x: 0, z: 0, run: false, jump: i === 1 });
      physics.step();
      peak = Math.max(peak, player.position.y);
    }
    expect(peak).toBeGreaterThan(0.6);
    expect(player.position.y).toBeLessThan(0.2);
    expect(player.grounded).toBe(true);
  });

  it('cannot jump again while airborne', async () => {
    const { physics, player } = await makePlayer();
    runSteps(physics, player, { x: 0, z: 0 }, 0.4);
    player.update(GAME_CONFIG.physicsStep, { x: 0, z: 0, run: false, jump: true });
    physics.step();
    const afterFirst = player.position.y;
    player.update(GAME_CONFIG.physicsStep, { x: 0, z: 0, run: false, jump: true });
    physics.step();
    expect(player.position.y - afterFirst).toBeLessThan(0.15);
    expect(player.grounded).toBe(false);
  });

  it('turns to face the direction it is moving', async () => {
    const { physics, player } = await makePlayer();
    runSteps(physics, player, { x: 1, z: 0 }, 1);
    // Model faces +Z at rotation 0, so +X movement means facing +PI/2.
    expect(Math.abs(player.facing - Math.PI / 2)).toBeLessThan(0.2);
  });

  it('interpolates its visual position between fixed steps', async () => {
    const { physics, player } = await makePlayer();
    runSteps(physics, player, { x: 0, z: -1 }, 1);
    player.sync(1);
    const before = player.root.position.clone();
    player.update(GAME_CONFIG.physicsStep, { x: 0, z: -1, run: false, jump: false });
    player.sync(0);
    expect(player.root.position.distanceTo(before)).toBeLessThan(0.2);
    player.sync(1);
    expect(player.root.position.z).toBeCloseTo(player.position.z, 5);
  });

  it('teleports back to spawn without leaving the physics world', async () => {
    const { physics, player } = await makePlayer();
    runSteps(physics, player, { x: 1, z: 0 }, 2);
    player.teleport({ x: spawn.x, y: 0.05, z: spawn.z });
    runSteps(physics, player, { x: 0, z: 0 }, 0.5);
    expect(player.position.x).toBeCloseTo(spawn.x, 1);
    expect(player.position.z).toBeCloseTo(spawn.z, 1);
  });
});
