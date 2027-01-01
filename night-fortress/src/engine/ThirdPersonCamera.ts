/**
 * Orbiting third-person boom: mouse/touch look, zoom, and a ray-cast pull-in so
 * the camera never ends up inside a wall.
 */

import * as THREE from 'three';
import { GAME_CONFIG } from '../config/gameConfig';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { Physics } from './Physics';

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));

export class ThirdPersonCamera {
  yaw = 0;
  pitch = 0.34;
  distance: number = GAME_CONFIG.camera.distance;

  private readonly currentPosition = new THREE.Vector3();
  private readonly smoothedTarget = new THREE.Vector3();
  private readonly desiredPosition = new THREE.Vector3();
  private readonly offset = new THREE.Vector3();
  private smoothedDistance: number = GAME_CONFIG.camera.distance;
  private initialised = false;
  private ignoreCollider?: RAPIER.Collider;

  constructor(
    readonly camera: THREE.PerspectiveCamera,
    private readonly physics: Physics,
  ) {}

  /** The boom must ignore the player's own capsule, which it starts inside. */
  setIgnoreCollider(collider: RAPIER.Collider): void {
    this.ignoreCollider = collider;
  }

  rotate(deltaX: number, deltaY: number): void {
    const s = GAME_CONFIG.camera.sensitivity;
    this.yaw -= deltaX * s;
    this.pitch = clamp(this.pitch + deltaY * s, GAME_CONFIG.camera.pitchMin, GAME_CONFIG.camera.pitchMax);
  }

  zoom(delta: number): void {
    if (delta === 0) return;
    this.distance = clamp(
      this.distance + delta * GAME_CONFIG.camera.zoomSensitivity,
      GAME_CONFIG.camera.minDistance,
      GAME_CONFIG.camera.maxDistance,
    );
  }

  /** Horizontal forward direction of the view (points away from the camera). */
  forward(target = new THREE.Vector3()): THREE.Vector3 {
    return target.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
  }

  /** Horizontal right direction of the view. */
  right(target = new THREE.Vector3()): THREE.Vector3 {
    return target.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
  }

  /** Snap instantly (used on spawn and after unpausing). */
  reset(targetFeet: THREE.Vector3): void {
    this.initialised = false;
    this.smoothedDistance = this.distance;
    this.update(1, targetFeet);
  }

  update(dt: number, targetFeet: THREE.Vector3): void {
    const cfg = GAME_CONFIG.camera;
    const target = this.smoothedTarget;
    const focus = { x: targetFeet.x, y: targetFeet.y + cfg.targetHeight, z: targetFeet.z };

    if (!this.initialised) {
      target.set(focus.x, focus.y, focus.z);
    } else {
      const k = 1 - Math.exp(-cfg.smoothing * Math.min(0.1, dt));
      target.lerp(new THREE.Vector3(focus.x, focus.y, focus.z), Math.min(1, k * 1.6));
    }

    const cosPitch = Math.cos(this.pitch);
    this.offset.set(Math.sin(this.yaw) * cosPitch, Math.sin(this.pitch), Math.cos(this.yaw) * cosPitch);

    // Keep the boom out of geometry.
    const hit = this.physics.raycast(
      { x: target.x, y: target.y, z: target.z },
      { x: this.offset.x, y: this.offset.y, z: this.offset.z },
      this.distance + cfg.collisionPadding,
      this.ignoreCollider,
    );
    const allowed = hit !== null ? Math.max(cfg.minDistance * 0.7, hit - cfg.collisionPadding) : this.distance;
    const distanceK = this.initialised ? 1 - Math.exp(-18 * Math.min(0.1, dt)) : 1;
    // Pull in immediately, ease back out.
    this.smoothedDistance =
      allowed < this.smoothedDistance
        ? allowed
        : THREE.MathUtils.lerp(this.smoothedDistance, allowed, distanceK);

    this.desiredPosition.copy(target).addScaledVector(this.offset, this.smoothedDistance);
    if (this.desiredPosition.y < 0.45) this.desiredPosition.y = 0.45;

    if (!this.initialised) {
      this.currentPosition.copy(this.desiredPosition);
      this.initialised = true;
    } else {
      const k = 1 - Math.exp(-GAME_CONFIG.camera.smoothing * Math.min(0.1, dt));
      this.currentPosition.lerp(this.desiredPosition, Math.min(1, k * 1.4));
    }

    this.camera.position.copy(this.currentPosition);
    this.camera.lookAt(target);
  }

  get position(): THREE.Vector3 {
    return this.currentPosition;
  }
}
