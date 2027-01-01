/**
 * Wires the engine, world, player and UI together and owns the main loop.
 * Physics runs on a fixed 1/60 s timestep; rendering interpolates between the
 * last two simulation steps.
 */

import * as THREE from 'three';
import { GAME_CONFIG } from './config/gameConfig';
import { Physics } from './engine/Physics';
import { InputManager, type ActionName, type LookDelta } from './engine/InputManager';
import { ThirdPersonCamera } from './engine/ThirdPersonCamera';
import { Player } from './entities/Player';
import { LevelGrid } from './world/level';
import { buildWorld, type BuiltWorld } from './world/WorldBuilder';
import { RoomSystem } from './systems/RoomSystem';
import { Hud } from './ui/Hud';
import { AudioManager } from './audio/AudioManager';

export interface GameOptions {
  canvas: HTMLCanvasElement;
  hud: Hud;
  audio: AudioManager;
}

export class Game {
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly renderer: THREE.WebGLRenderer;
  readonly level = new LevelGrid();
  readonly physics: Physics;
  readonly world: BuiltWorld;
  readonly player: Player;
  readonly rig: ThirdPersonCamera;
  readonly rooms: RoomSystem;
  readonly input: InputManager;
  readonly hud: Hud;
  readonly audio: AudioManager;

  private accumulator = 0;
  private lastTime = 0;
  private elapsed = 0;
  private rafId: number | null = null;
  private running = false;
  private paused = true;
  private jumpBuffer = 0;
  private stepAccumulator = 0;
  private fps = 60;
  private hudTimer = 0;
  private readonly tmpForward = new THREE.Vector3();
  private readonly tmpRight = new THREE.Vector3();
  private readonly spawn: THREE.Vector3;
  private readonly disposers: (() => void)[] = [];

  private constructor(options: GameOptions, physics: Physics) {
    const { canvas, hud, audio } = options;
    this.hud = hud;
    this.audio = audio;
    this.physics = physics;
    this.spawn = new THREE.Vector3(
      GAME_CONFIG.world.spawn.x,
      0.05,
      GAME_CONFIG.world.spawn.z,
    );

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, GAME_CONFIG.render.maxPixelRatio));
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;

    this.camera = new THREE.PerspectiveCamera(
      GAME_CONFIG.camera.fov,
      window.innerWidth / Math.max(1, window.innerHeight),
      GAME_CONFIG.camera.near,
      GAME_CONFIG.camera.far,
    );

    this.world = buildWorld(this.scene, this.level, this.physics);
    this.player = new Player(this.physics, this.scene, this.spawn);
    this.rig = new ThirdPersonCamera(this.camera, this.physics);
    this.rig.setIgnoreCollider(this.player.collider);
    this.rooms = new RoomSystem(this.level, this.world.rooms);
    this.input = new InputManager(
      canvas,
      document.getElementById('joystick'),
      document.getElementById('joystick-knob'),
    );

    hud.setHealth(this.player.health, GAME_CONFIG.player.health);
    hud.setRooms(0, this.rooms.total);
    this.rooms.onChange(() => {
      hud.setRooms(this.rooms.claimedCount, this.rooms.total);
    });

    const onResize = (): void => this.handleResize();
    window.addEventListener('resize', onResize);
    this.disposers.push(() => window.removeEventListener('resize', onResize));

    const onVisibility = (): void => {
      if (document.hidden && this.running && !this.paused) this.setPaused(true);
    };
    document.addEventListener('visibilitychange', onVisibility);
    this.disposers.push(() => document.removeEventListener('visibilitychange', onVisibility));

    const onContextLost = (event: Event): void => {
      event.preventDefault();
      this.hud.toast('Graphics context lost — reload the page to keep playing', 'warn', 8000);
      this.setPaused(true);
    };
    canvas.addEventListener('webglcontextlost', onContextLost);
    this.disposers.push(() => canvas.removeEventListener('webglcontextlost', onContextLost));

    this.handleResize();
  }

  static async create(options: GameOptions): Promise<Game> {
    options.hud.setLoadingStatus('Setting the house on its foundations…', 0.2);
    const physics = await Physics.create();
    options.hud.setLoadingStatus('Hanging the wallpaper…', 0.6);
    const game = new Game(options, physics);
    options.hud.setLoadingStatus('Lighting the lanterns…', 0.95);
    game.rig.reset(game.player.root.position);
    // One immediate frame so the title screen sits over a real render.
    game.renderFrame(0, 0);
    return game;
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.paused = false;
    this.hud.showPause(false);
    this.hud.showHud();
    this.hud.setHealth(this.player.health, GAME_CONFIG.player.health);
    this.rig.reset(this.player.root.position);
    this.lastTime = performance.now();
    this.rafId = requestAnimationFrame(this.frame);
  }

  stop(): void {
    if (this.rafId !== null) cancelAnimationFrame(this.rafId);
    this.rafId = null;
    this.running = false;
    document.exitPointerLock?.();
  }

  setPaused(paused: boolean): void {
    if (!this.running || this.paused === paused) {
      this.hud.showPause(this.running && paused);
      return;
    }
    this.paused = paused;
    this.hud.showPause(paused);
    this.accumulator = 0;
    this.jumpBuffer = 0;
    this.input.clearQueued();
    if (paused) {
      document.exitPointerLock?.();
    } else {
      this.lastTime = performance.now();
    }
  }

  togglePause(): void {
    this.setPaused(!this.paused);
  }

  restart(): void {
    this.player.teleport({ x: this.spawn.x, y: this.spawn.y, z: this.spawn.z });
    this.player.facing = Math.PI;
    this.rooms.reset();
    this.hud.setRooms(0, this.rooms.total);
    this.hud.setHealth(this.player.health, GAME_CONFIG.player.health);
    this.hud.clearToasts();
    this.hud.setHintVisible(true);
    this.elapsed = 0;
    this.accumulator = 0;
    this.stepAccumulator = 0;
    this.rig.reset(this.player.root.position);
    this.hud.toast('Night restarted — four rooms, unclaimed', 'info');
  }

  /** Forwarded from the on-screen touch buttons. */
  press(action: ActionName): void {
    this.input.press(action);
  }

  get isPaused(): boolean {
    return this.paused;
  }

  get isRunning(): boolean {
    return this.running;
  }

  get currentFps(): number {
    return this.fps;
  }

  get elapsedSeconds(): number {
    return this.elapsed;
  }

  private frame = (time: number): void => {
    this.rafId = requestAnimationFrame(this.frame);
    const rawDelta = this.lastTime === 0 ? 0 : (time - this.lastTime) / 1000;
    this.lastTime = time;
    const delta = Math.min(Math.max(rawDelta, 0), 0.1);

    if (this.input.consume('pause')) this.togglePause();

    if (!this.paused) {
      this.applyLook(this.input.takeLookDelta());
      this.rig.zoom(this.input.takeZoomDelta());
      this.syncActions();
      this.accumulator = Math.min(this.accumulator + delta, GAME_CONFIG.physicsStep * GAME_CONFIG.maxSubSteps);
      let steps = 0;
      while (this.accumulator >= GAME_CONFIG.physicsStep && steps < GAME_CONFIG.maxSubSteps) {
        this.fixedStep();
        this.accumulator -= GAME_CONFIG.physicsStep;
        steps++;
      }
      const alpha = this.accumulator / GAME_CONFIG.physicsStep;
      this.player.sync(alpha);
      this.rig.update(delta, this.player.root.position);
      this.handleFootsteps(delta);
      this.updatePrompt();
    }

    this.renderFrame(delta, this.accumulator / GAME_CONFIG.physicsStep);
  };

  private applyLook(look: LookDelta): void {
    if (look.x !== 0 || look.y !== 0) this.rig.rotate(look.x, look.y);
  }

  private syncActions(): void {
    if (this.input.consume('interact')) this.interact();
    if (this.input.consume('jump')) this.jumpBuffer = 0.18;
    if (this.input.hasInteracted) this.hud.setHintVisible(false);
  }

  private fixedStep(): void {
    const axis = this.input.moveAxis();
    const forward = this.rig.forward(this.tmpForward);
    const right = this.rig.right(this.tmpRight);
    let x = forward.x * axis.z + right.x * axis.x;
    let z = forward.z * axis.z + right.z * axis.x;
    const length = Math.hypot(x, z);
    if (length > 0.0001) {
      x /= length;
      z /= length;
    } else {
      x = 0;
      z = 0;
    }

    const jump = this.jumpBuffer > 0 && this.player.grounded;
    if (jump) this.jumpBuffer = 0;
    this.jumpBuffer = Math.max(0, this.jumpBuffer - GAME_CONFIG.physicsStep);

    this.player.update(GAME_CONFIG.physicsStep, { x, z, run: this.input.running, jump });
    this.physics.step();
    this.elapsed += GAME_CONFIG.physicsStep;
  }

  private handleFootsteps(delta: number): void {
    const speed = this.player.speed;
    if (!this.player.grounded || speed < 0.6) {
      this.stepAccumulator = 0;
      return;
    }
    this.stepAccumulator += delta * speed;
    const stride = this.input.running ? 2.6 : 2.1;
    if (this.stepAccumulator >= stride) {
      this.stepAccumulator = 0;
      this.audio.footstep(this.input.running);
    }
  }

  private updatePrompt(): void {
    const prompt = this.rooms.promptFor(this.player.position);
    this.hud.setPrompt(prompt);
  }

  /** Interact key: claim the room the player is standing in, from its bed. */
  private interact(): void {
    const position = this.player.position;
    const inside = this.rooms.currentRoom(position);
    if (!inside) {
      this.hud.toast('No room here — step through a doorway', 'warn');
      this.audio.chime('deny');
      return;
    }
    if (inside.state === 'claimed') {
      this.hud.toast(`${inside.spec.name} is already yours`, 'info');
      this.audio.chime('deny');
      return;
    }
    const result = this.rooms.claim(inside.spec.id, position);
    if (result.ok) {
      this.hud.toast(`Claimed the ${inside.spec.name}`, 'claim');
      this.audio.chime('claim');
      this.hud.setHintVisible(false);
    } else if (result.reason === 'too-far') {
      this.hud.toast('Walk up to the bed to claim this room', 'warn');
      this.audio.chime('deny');
    } else {
      this.hud.toast('That room cannot be claimed right now', 'warn');
      this.audio.chime('deny');
    }
    this.hud.setRooms(this.rooms.claimedCount, this.rooms.total);
    this.updatePrompt();
  }

  private renderFrame(delta: number, _alpha: number): void {
    const now = performance.now();
    this.world.update(this.elapsed + now * 0.0001);
    this.renderer.render(this.scene, this.camera);

    if (delta > 0) {
      const instant = 1 / Math.max(delta, 0.0001);
      this.fps += (instant - this.fps) * 0.08;
      this.hudTimer += delta;
      if (this.hudTimer >= 0.4) {
        this.hudTimer = 0;
        this.hud.setFps(this.fps);
      }
    }
  }

  private handleResize(): void {
    const width = window.innerWidth;
    const height = Math.max(1, window.innerHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, GAME_CONFIG.render.maxPixelRatio));
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  dispose(): void {
    this.stop();
    for (const dispose of this.disposers) dispose();
    this.disposers.length = 0;
    this.input.dispose();
    this.player.dispose(this.scene);
    this.world.dispose();
    this.physics.dispose();
    this.renderer.dispose();
    this.hud.dispose();
    this.audio.dispose();
  }
}
