/**
 * The survivor. Movement is kinetic (kinematic character controller) so the
 * capsule can never tunnel through a wall, while gravity, jumping and
 * acceleration are integrated here on the fixed timestep.
 */

import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import { GAME_CONFIG } from '../config/gameConfig';
import type { Physics, Vec3 } from '../engine/Physics';

export interface MoveIntent {
  /** Normalised world-space direction on the XZ plane. */
  x: number;
  z: number;
  run: boolean;
  jump: boolean;
}

function approach(current: number, target: number, maxDelta: number): number {
  if (Math.abs(target - current) <= maxDelta) return target;
  return current + Math.sign(target - current) * maxDelta;
}

function lerpAngle(a: number, b: number, t: number): number {
  let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
}

export class Player {
  readonly root = new THREE.Group();
  readonly body: RAPIER.RigidBody;
  readonly collider: RAPIER.Collider;

  /** Feet position of the most recent simulated step. */
  readonly position = new THREE.Vector3();
  /** Feet position at the previous fixed step (render interpolation). */
  readonly previousPosition = new THREE.Vector3();

  health = GAME_CONFIG.player.health;
  grounded = false;
  verticalSpeed = 0;
  horizontalSpeed = 0;
  facing = Math.PI;
  claimedRoomId: string | null = null;

  private velocityX = 0;
  private velocityZ = 0;
  private walkPhase = 0;
  private leftLeg?: THREE.Object3D;
  private rightLeg?: THREE.Object3D;
  private leftArm?: THREE.Object3D;
  private rightArm?: THREE.Object3D;
  private torso?: THREE.Object3D;
  private lanternLight?: THREE.PointLight;
  private readonly radius: number;

  constructor(
    private readonly physics: Physics,
    scene: THREE.Scene,
    spawn: Vec3,
  ) {
    const p = GAME_CONFIG.player;
    this.radius = p.radius;
    const created = physics.createPlayer(spawn);
    this.body = created.body;
    this.collider = created.collider;
    this.position.set(spawn.x, spawn.y, spawn.z);
    this.previousPosition.copy(this.position);
    this.buildMesh();
    this.root.position.copy(this.position);
    this.root.rotation.y = this.facing;
    scene.add(this.root);
  }

  private buildMesh(): void {
    const coat = new THREE.MeshStandardMaterial({ color: 0x2f6f76, roughness: 0.82, metalness: 0.05 });
    const coatDark = new THREE.MeshStandardMaterial({ color: 0x214f55, roughness: 0.85 });
    const skin = new THREE.MeshStandardMaterial({ color: 0xe7c2a5, roughness: 0.75 });
    const hair = new THREE.MeshStandardMaterial({ color: 0x35211a, roughness: 0.9 });
    const trousers = new THREE.MeshStandardMaterial({ color: 0x2b3242, roughness: 0.9 });
    const boots = new THREE.MeshStandardMaterial({ color: 0x14181f, roughness: 0.7 });
    const scarf = new THREE.MeshStandardMaterial({ color: 0xb5423f, roughness: 0.8 });
    const brass = new THREE.MeshStandardMaterial({ color: 0xd9a441, roughness: 0.4, metalness: 0.6, emissive: 0x3a2405 });

    const torso = new THREE.Group();
    const chest = new THREE.Mesh(new THREE.CapsuleGeometry(0.22, 0.34, 6, 12), coat);
    chest.position.y = 1.16;
    chest.castShadow = true;
    torso.add(chest);
    const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.235, 0.235, 0.1, 12), coatDark);
    belt.position.y = 0.94;
    torso.add(belt);
    const scarfMesh = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.06, 8, 14), scarf);
    scarfMesh.rotation.x = Math.PI / 2;
    scarfMesh.position.y = 1.38;
    torso.add(scarfMesh);

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.185, 16, 12), skin);
    head.position.y = 1.55;
    head.castShadow = true;
    torso.add(head);
    const hairMesh = new THREE.Mesh(new THREE.SphereGeometry(0.196, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.62), hair);
    hairMesh.position.y = 1.57;
    torso.add(hairMesh);

    const armGeo = new THREE.CapsuleGeometry(0.062, 0.30, 4, 8);
    const leftArm = new THREE.Group();
    const leftArmMesh = new THREE.Mesh(armGeo, coat);
    leftArmMesh.position.y = -0.2;
    leftArmMesh.castShadow = true;
    leftArm.add(leftArmMesh);
    leftArm.position.set(-0.28, 1.33, 0);

    const rightArm = new THREE.Group();
    const rightArmMesh = new THREE.Mesh(armGeo, coat);
    rightArmMesh.position.y = -0.2;
    rightArmMesh.castShadow = true;
    rightArm.add(rightArmMesh);
    rightArm.position.set(0.28, 1.33, 0);

    const legGeo = new THREE.CapsuleGeometry(0.085, 0.44, 4, 8);
    const leftLeg = new THREE.Group();
    const leftLegMesh = new THREE.Mesh(legGeo, trousers);
    leftLegMesh.position.y = -0.32;
    leftLegMesh.castShadow = true;
    leftLeg.add(leftLegMesh);
    const leftBoot = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.12, 0.28), boots);
    leftBoot.position.set(0, -0.6, 0.04);
    leftBoot.castShadow = true;
    leftLeg.add(leftBoot);
    leftLeg.position.set(-0.11, 0.92, 0);

    const rightLeg = new THREE.Group();
    const rightLegMesh = new THREE.Mesh(legGeo, trousers);
    rightLegMesh.position.y = -0.32;
    rightLegMesh.castShadow = true;
    rightLeg.add(rightLegMesh);
    const rightBoot = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.12, 0.28), boots);
    rightBoot.position.set(0, -0.6, 0.04);
    rightBoot.castShadow = true;
    rightLeg.add(rightBoot);
    rightLeg.position.set(0.11, 0.92, 0);

    // Lantern hanging from the right hand: the only moving light in the house.
    const lantern = new THREE.Group();
    const cage = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, 0.22, 8, 1, true), brass);
    lantern.add(cage);
    const glass = new THREE.Mesh(
      new THREE.SphereGeometry(0.09, 10, 8),
      new THREE.MeshStandardMaterial({ color: 0xffd79a, emissive: 0xffb347, emissiveIntensity: 2.4 }),
    );
    lantern.add(glass);
    lantern.position.set(0.02, -0.52, 0.06);
    rightArm.add(lantern);

    const light = new THREE.PointLight(0xffc887, 14, 13, 1.6);
    light.position.set(0, 1.1, 0.2);
    this.lanternLight = light;

    this.root.add(torso, leftArm, rightArm, leftLeg, rightLeg, light);
    this.torso = torso;
    this.leftArm = leftArm;
    this.rightArm = rightArm;
    this.leftLeg = leftLeg;
    this.rightLeg = rightLeg;
  }

  /** World-space eye height point, used by the camera and interaction prompts. */
  eyePosition(target = new THREE.Vector3()): THREE.Vector3 {
    return target.set(this.position.x, this.position.y + GAME_CONFIG.camera.targetHeight, this.position.z);
  }

  forwardVector(target = new THREE.Vector3()): THREE.Vector3 {
    return target.set(Math.sin(this.facing), 0, Math.cos(this.facing));
  }

  /** One fixed physics step. Call before `physics.step()`. */
  update(dt: number, intent: MoveIntent): void {
    const p = GAME_CONFIG.player;
    this.previousPosition.copy(this.position);

    const targetSpeed = intent.run ? p.runSpeed : p.speed;
    const targetVx = intent.x * targetSpeed;
    const targetVz = intent.z * targetSpeed;
    const accel = (this.grounded ? p.acceleration : p.airControl) * dt;
    this.velocityX = approach(this.velocityX, targetVx, accel);
    this.velocityZ = approach(this.velocityZ, targetVz, accel);

    if (intent.jump && this.grounded) {
      this.verticalSpeed = p.jumpVelocity;
      this.grounded = false;
    }
    this.verticalSpeed += GAME_CONFIG.gravity * dt;
    if (this.verticalSpeed < -45) this.verticalSpeed = -45;

    const desired = {
      x: this.velocityX * dt,
      y: this.verticalSpeed * dt,
      z: this.velocityZ * dt,
    };
    this.physics.controller.computeColliderMovement(this.collider, desired);
    const moved = this.physics.controller.computedMovement();
    const wasGrounded = this.grounded;
    this.grounded = this.physics.controller.computedGrounded();

    if (this.grounded && this.verticalSpeed < 0) this.verticalSpeed = 0;
    // Head bump: stop rising if the controller ate our upward movement.
    if (!this.grounded && this.verticalSpeed > 0 && moved.y < desired.y * 0.5) this.verticalSpeed = 0;

    const translation = this.body.translation();
    this.body.setNextKinematicTranslation({
      x: translation.x + moved.x,
      y: translation.y + moved.y,
      z: translation.z + moved.z,
    });

    // Predicted feet position for the next step's camera/animation.
    this.position.set(translation.x + moved.x, translation.y + moved.y - p.height / 2, translation.z + moved.z);

    const speed = Math.hypot(this.velocityX, this.velocityZ);
    this.horizontalSpeed = speed;
    if (speed > 0.15) {
      const targetFacing = Math.atan2(this.velocityX, this.velocityZ);
      this.facing = lerpAngle(this.facing, targetFacing, Math.min(1, p.turnSpeed * dt));
    }
    if (wasGrounded !== this.grounded) {
      this.verticalSpeed = Math.min(this.verticalSpeed, 0);
    }

    this.walkPhase += speed * dt * 2.4;
  }

  /** Interpolate the visual model between the last two fixed steps. */
  sync(alpha: number): void {
    this.root.position.set(
      THREE.MathUtils.lerp(this.previousPosition.x, this.position.x, alpha),
      THREE.MathUtils.lerp(this.previousPosition.y, this.position.y, alpha),
      THREE.MathUtils.lerp(this.previousPosition.z, this.position.z, alpha),
    );
    this.root.rotation.y = this.facing;

    const speed = this.horizontalSpeed;
    const swing = Math.min(1, speed / GAME_CONFIG.player.speed);
    const phase = this.walkPhase;
    if (this.leftLeg) this.leftLeg.rotation.x = Math.sin(phase) * 0.75 * swing;
    if (this.rightLeg) this.rightLeg.rotation.x = -Math.sin(phase) * 0.75 * swing;
    if (this.leftArm) this.leftArm.rotation.x = -Math.sin(phase) * 0.55 * swing;
    if (this.rightArm) this.rightArm.rotation.x = Math.sin(phase) * 0.4 * swing;
    if (this.torso) {
      this.torso.position.y = Math.abs(Math.sin(phase)) * 0.035 * swing;
      this.torso.rotation.z = Math.sin(phase) * 0.03 * swing;
    }
    if (this.lanternLight) {
      this.lanternLight.intensity = 13 + Math.sin(performance.now() * 0.004) * 1.1 + (this.grounded ? 0 : 0.8);
    }
  }

  teleport(pos: Vec3): void {
    const p = GAME_CONFIG.player;
    this.body.setTranslation({ x: pos.x, y: pos.y + p.height / 2, z: pos.z }, true);
    this.body.setNextKinematicTranslation({ x: pos.x, y: pos.y + p.height / 2, z: pos.z });
    this.position.set(pos.x, pos.y, pos.z);
    this.previousPosition.copy(this.position);
    this.velocityX = 0;
    this.velocityZ = 0;
    this.verticalSpeed = 0;
    this.root.position.copy(this.position);
  }

  get speed(): number {
    return this.horizontalSpeed;
  }

  get radiusValue(): number {
    return this.radius;
  }

  dispose(scene: THREE.Scene): void {
    scene.remove(this.root);
    this.root.traverse((child) => {
      if (child instanceof THREE.Mesh) {
        child.geometry.dispose();
        const material = child.material;
        if (Array.isArray(material)) material.forEach((m) => m.dispose());
        else material.dispose();
      }
    });
    this.physics.world.removeRigidBody(this.body);
  }
}
