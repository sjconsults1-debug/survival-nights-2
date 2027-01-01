/**
 * Thin wrapper around Rapier so the rest of the game never touches the raw API
 * directly: fixed timestep stepping, static geometry helpers, ray queries and
 * the kinematic character controller used by the player.
 */

import RAPIER from '@dimforge/rapier3d-compat';
import { GAME_CONFIG } from '../config/gameConfig';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export class Physics {
  readonly world: RAPIER.World;
  readonly controller: RAPIER.KinematicCharacterController;
  private staticBoxes = 0;

  private constructor(world: RAPIER.World, controller: RAPIER.KinematicCharacterController) {
    this.world = world;
    this.controller = controller;
  }

  static async create(): Promise<Physics> {
    await RAPIER.init();
    const gravity = { x: 0, y: GAME_CONFIG.gravity, z: 0 };
    const world = new RAPIER.World(gravity);
    world.timestep = GAME_CONFIG.physicsStep;

    const controller = world.createCharacterController(0.02);
    controller.setUp({ x: 0, y: 1, z: 0 });
    controller.enableAutostep(GAME_CONFIG.player.stepUp, 0.2, true);
    controller.enableSnapToGround(0.3);
    controller.setMaxSlopeClimbAngle((50 * Math.PI) / 180);
    controller.setMinSlopeSlideAngle((30 * Math.PI) / 180);
    controller.setApplyImpulsesToDynamicBodies(true);
    controller.setCharacterMass(70);

    const physics = new Physics(world, controller);
    // Safety net: a huge slab under the whole house so nothing can fall forever.
    physics.addStaticBox({ x: 0, y: -30, z: 0 }, { x: 200, y: 1, z: 200 });
    return physics;
  }

  /** Axis-aligned (optionally Y-rotated) static box. Returns its collider. */
  addStaticBox(
    position: Vec3,
    halfExtents: Vec3,
    rotationY = 0,
    friction = 0.85,
  ): RAPIER.Collider {
    const bodyDesc = RAPIER.RigidBodyDesc.fixed().setTranslation(position.x, position.y, position.z);
    if (rotationY !== 0) {
      const half = rotationY / 2;
      bodyDesc.setRotation({ x: 0, y: Math.sin(half), z: 0, w: Math.cos(half) });
    }
    const body = this.world.createRigidBody(bodyDesc);
    const colliderDesc = RAPIER.ColliderDesc.cuboid(
      Math.max(halfExtents.x, 0.02),
      Math.max(halfExtents.y, 0.02),
      Math.max(halfExtents.z, 0.02),
    )
      .setFriction(friction)
      .setRestitution(0);
    const collider = this.world.createCollider(colliderDesc, body);
    this.staticBoxes++;
    return collider;
  }

  createPlayer(spawn: Vec3): { body: RAPIER.RigidBody; collider: RAPIER.Collider } {
    const p = GAME_CONFIG.player;
    const halfHeight = Math.max(0.1, (p.height - p.radius * 2) / 2);
    const bodyDesc = RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(
      spawn.x,
      spawn.y + p.height / 2,
      spawn.z,
    );
    const body = this.world.createRigidBody(bodyDesc);
    const colliderDesc = RAPIER.ColliderDesc.capsule(halfHeight, p.radius)
      .setFriction(0.2)
      .setRestitution(0);
    const collider = this.world.createCollider(colliderDesc, body);
    return { body, collider };
  }

  /**
   * Rapier only refreshes the broad phase and query pipeline during a step, so
   * raycasts would miss freshly added static geometry. Call this once after
   * building the level.
   */
  prime(): void {
    this.world.step();
  }

  /** Advance the simulation by exactly one fixed step. */
  step(): void {
    this.world.step();
  }

  /**
   * Distance to the first solid hit along a normalised direction, or `null`.
   * Used by the camera boom and later by line-of-sight checks.
   */
  raycast(origin: Vec3, direction: Vec3, maxDistance: number, exclude?: RAPIER.Collider): number | null {
    const ray = new RAPIER.Ray(origin, direction);
    const hit = this.world.castRay(
      ray,
      maxDistance,
      true,
      undefined,
      undefined,
      exclude,
      undefined,
      undefined,
    );
    if (!hit) return null;
    return hit.timeOfImpact;
  }

  get staticCount(): number {
    return this.staticBoxes;
  }

  dispose(): void {
    this.world.free();
  }
}

export { RAPIER };
