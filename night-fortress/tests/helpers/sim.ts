/**
 * Test helper: turns the level grid into static colliders without touching any
 * rendering code, so the physics tests exercise the real floor plan.
 */

import type RAPIER from '@dimforge/rapier3d-compat';
import { CELL, LevelGrid } from '../../src/world/level';
import { GAME_CONFIG } from '../../src/config/gameConfig';
import type { Physics } from '../../src/engine/Physics';

export function addLevelColliders(physics: Physics, level: LevelGrid): number {
  physics.addStaticBox(
    { x: 0, y: -0.5, z: 0 },
    { x: (level.cols * CELL) / 2, y: 0.5, z: (level.rows * CELL) / 2 },
  );
  let walls = 0;
  for (let cz = 0; cz < level.rows; cz++) {
    for (let cx = 0; cx < level.cols; cx++) {
      if (!level.isWall(cx, cz)) continue;
      const world = level.cellToWorld(cx, cz);
      physics.addStaticBox(
        { x: world.x, y: GAME_CONFIG.world.wallHeight / 2, z: world.z },
        { x: CELL / 2, y: GAME_CONFIG.world.wallHeight / 2, z: CELL / 2 },
      );
      walls++;
    }
  }
  // Freshly added colliders only enter the query pipeline after a step.
  physics.prime();
  return walls;
}

export interface SimOptions {
  seconds: number;
  speed?: number;
  dt?: number;
  /** Kick a jump a couple of steps in. */
  jump?: boolean;
  /** Teleport the character to this height first (feet position). */
  startY?: number;
}

export interface SimResult {
  x: number;
  y: number;
  z: number;
  maxY: number;
  minY: number;
}

/** Advances the character controller by hand, mirroring Player.update(). */
export function simulate(
  physics: Physics,
  body: RAPIER.RigidBody,
  collider: RAPIER.Collider,
  direction: { x: number; z: number },
  options: SimOptions,
): SimResult {
  const dt = options.dt ?? 1 / 60;
  const speed = options.speed ?? GAME_CONFIG.player.speed;
  const steps = Math.round(options.seconds / dt);
  let vertical = 0;
  let maxY = body.translation().y;
  let minY = maxY;
  const controller = physics.controller;

  for (let i = 0; i < steps; i++) {
    if (options.jump && i === 2) vertical = GAME_CONFIG.player.jumpVelocity;
    vertical += GAME_CONFIG.gravity * dt;
    controller.computeColliderMovement(collider, {
      x: direction.x * speed * dt,
      y: vertical * dt,
      z: direction.z * speed * dt,
    });
    const moved = controller.computedMovement();
    if (controller.computedGrounded() && vertical < 0) vertical = 0;
    const t = body.translation();
    body.setNextKinematicTranslation({ x: t.x + moved.x, y: t.y + moved.y, z: t.z + moved.z });
    physics.step();
    const y = body.translation().y;
    maxY = Math.max(maxY, y);
    minY = Math.min(minY, y);
  }
  const position = body.translation();
  return { x: position.x, y: position.y, z: position.z, maxY, minY };
}

/** Feet-space position (the capsule body centre sits half a body above the floor). */
export function feetY(bodyY: number): number {
  return bodyY - GAME_CONFIG.player.height / 2;
}
