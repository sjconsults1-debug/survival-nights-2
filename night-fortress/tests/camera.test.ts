import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { Physics } from '../src/engine/Physics';
import { ThirdPersonCamera } from '../src/engine/ThirdPersonCamera';
import { GAME_CONFIG } from '../src/config/gameConfig';
import { LevelGrid } from '../src/world/level';
import { addLevelColliders } from './helpers/sim';

const level = new LevelGrid();

async function makeRig(): Promise<ThirdPersonCamera> {
  const physics = await Physics.create();
  addLevelColliders(physics, level);
  const camera = new THREE.PerspectiveCamera(62, 16 / 9, 0.1, 200);
  const rig = new ThirdPersonCamera(camera, physics);
  // The real rig starts inside the player capsule and must ignore it.
  const player = physics.createPlayer({ x: 0, y: 0.05, z: 0 });
  rig.setIgnoreCollider(player.collider);
  return rig;
}

describe('third-person camera', () => {
  it('points forward and right consistently with its yaw', async () => {
    const rig = await makeRig();
    rig.yaw = 0;
    expect(rig.forward().x).toBeCloseTo(0, 6);
    expect(rig.forward().y).toBeCloseTo(0, 6);
    expect(rig.forward().z).toBeCloseTo(-1, 6);
    expect(rig.right().x).toBeCloseTo(1, 6);
    expect(rig.right().z).toBeCloseTo(0, 6);

    rig.yaw = Math.PI / 2;
    expect(rig.forward().x).toBeCloseTo(-1, 5);
    expect(rig.forward().z).toBeCloseTo(0, 5);
    expect(rig.right().x).toBeCloseTo(0, 5);
    expect(rig.right().z).toBeCloseTo(-1, 5);
  });

  it('sits behind the player at the configured distance in open space', async () => {
    const rig = await makeRig();
    rig.yaw = Math.PI / 2; // boom points east, 8 m of room to the wall
    rig.reset(new THREE.Vector3(-13, 0, -10));
    const target = new THREE.Vector3(-13, GAME_CONFIG.camera.targetHeight, -10);
    const distance = rig.position.distanceTo(target);
    expect(distance).toBeGreaterThan(GAME_CONFIG.camera.maxDistance * 0.4);
    expect(distance).toBeCloseTo(GAME_CONFIG.camera.distance, 0);
  });

  it('pulls in instead of clipping through a wall at eye level', async () => {
    const rig = await makeRig();
    rig.yaw = 0; // boom points south: only 5 m of room left
    rig.pitch = 0.05; // near-horizontal boom, so the wall is in the way
    rig.reset(new THREE.Vector3(-13, 0, -10));
    // The room's south wall inner face is at z = -5.
    expect(rig.position.z).toBeLessThan(-5);
    expect(rig.position.z).toBeGreaterThan(-10);
    expect(rig.position.distanceTo(new THREE.Vector3(-13, 1.45, -10))).toBeLessThan(
      GAME_CONFIG.camera.distance - 0.3,
    );
  });

  it('keeps the corridor shot inside the corridor walls', async () => {
    const rig = await makeRig();
    rig.yaw = Math.PI / 2; // boom points east: 3 m to the corridor wall
    rig.reset(new THREE.Vector3(0, 0, -12));
    expect(rig.position.x).toBeLessThan(3);
    expect(rig.position.x).toBeGreaterThan(-3);
    expect(rig.position.y).toBeGreaterThan(0.4);
  });

  it('ignores the player capsule it starts inside', async () => {
    const rig = await makeRig();
    rig.yaw = Math.PI / 2; // 8 m of open room to the east wall
    rig.reset(new THREE.Vector3(-13, 0, -10));
    expect(rig.position.distanceTo(new THREE.Vector3(-13, GAME_CONFIG.camera.targetHeight, -10))).toBeGreaterThan(
      GAME_CONFIG.camera.distance - 0.4,
    );
  });

  it('clamps pitch and zoom to sane limits', async () => {
    const rig = await makeRig();
    rig.rotate(0, 10000);
    expect(rig.pitch).toBeCloseTo(GAME_CONFIG.camera.pitchMax, 6);
    rig.rotate(0, -10000);
    expect(rig.pitch).toBeCloseTo(GAME_CONFIG.camera.pitchMin, 6);

    rig.zoom(-100000);
    expect(rig.distance).toBeCloseTo(GAME_CONFIG.camera.minDistance, 6);
    rig.zoom(100000);
    expect(rig.distance).toBeCloseTo(GAME_CONFIG.camera.maxDistance, 6);
  });

  it('rotates left when the mouse moves right', async () => {
    const rig = await makeRig();
    const before = rig.yaw;
    rig.rotate(100, 0);
    expect(rig.yaw).toBeLessThan(before);
  });
});
