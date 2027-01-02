/**
 * Frame-based character animation.
 *
 * Every actor in the game is animated from a pose table, exactly like a sprite
 * sheet: each animation has a fixed frame count and frame rate, and each frame
 * resolves to limb angles / offsets. The renderer only blits the resulting pose,
 * so characters never just slide around the map.
 *
 * Frame counts and frame rates follow the animation spec:
 *
 *   idle       4 frames @  6 fps  (breathing, looping)
 *   walk       8 frames @ 12 fps  (per direction)
 *   run        8 frames @ 16 fps  (per direction)
 *   attack     6 frames @ 12 fps  (cornered swing)
 *   build      6 frames @ 12 fps
 *   upgrade    6 frames @ 12 fps
 *   repair     6 frames @ 10 fps
 *   hurt       3 frames @ 12 fps  (one-shot)
 *   victory    8 frames @  8 fps
 *   eliminated 8 frames @ 10 fps  (one-shot, plays once and holds)
 *
 * All playback is driven by elapsed seconds (`Animator.update(dt)`), so frame
 * rate is independent of the render frame rate.
 */

import type { Ctx2D } from './draw';

export type Facing = 'down' | 'up' | 'left' | 'right';

export type ActorState =
  | 'idle'
  | 'walk'
  | 'run'
  | 'attack'
  | 'build'
  | 'upgrade'
  | 'repair'
  | 'hurt'
  | 'victory'
  | 'eliminated';

/** States that are played per direction (four-directional movement). */
export const DIRECTIONAL_ACTOR_STATES: ActorState[] = ['walk', 'run'];

export interface AnimDef {
  frames: number;
  fps: number;
  loop: boolean;
}

export const ACTOR_ANIMS: Record<ActorState, AnimDef> = {
  idle: { frames: 4, fps: 6, loop: true },
  walk: { frames: 8, fps: 12, loop: true },
  run: { frames: 8, fps: 16, loop: true },
  attack: { frames: 6, fps: 12, loop: true },
  build: { frames: 6, fps: 12, loop: false },
  upgrade: { frames: 6, fps: 12, loop: false },
  repair: { frames: 6, fps: 10, loop: true },
  hurt: { frames: 3, fps: 12, loop: false },
  victory: { frames: 8, fps: 8, loop: true },
  eliminated: { frames: 8, fps: 10, loop: false },
};

/** Sheet/QA order: the states in the order they are documented. */
export const ACTOR_STATE_ORDER: ActorState[] = [
  'idle',
  'walk',
  'run',
  'attack',
  'build',
  'upgrade',
  'repair',
  'hurt',
  'victory',
  'eliminated',
];

export type MonsterState =
  | 'spawn'
  | 'idle'
  | 'walk'
  | 'run'
  | 'doorAttack'
  | 'cast'
  | 'hurt'
  | 'levelUp'
  | 'retreat'
  | 'defeat';

/** The hunter's chase and flight are directional too. */
export const DIRECTIONAL_MONSTER_STATES: MonsterState[] = ['walk', 'run'];

export const MONSTER_ANIMS: Record<MonsterState, AnimDef> = {
  spawn: { frames: 6, fps: 8, loop: false },
  idle: { frames: 4, fps: 6, loop: true },
  walk: { frames: 8, fps: 12, loop: true },
  run: { frames: 8, fps: 16, loop: true },
  doorAttack: { frames: 6, fps: 12, loop: true },
  cast: { frames: 6, fps: 6, loop: true },
  hurt: { frames: 3, fps: 12, loop: false },
  levelUp: { frames: 6, fps: 12, loop: false },
  retreat: { frames: 8, fps: 16, loop: true },
  defeat: { frames: 8, fps: 10, loop: false },
};

/** Everything the character painter needs for one frame. */
/** Sheet/QA order for the Dream Hunter's animations. */
export const MONSTER_STATE_ORDER: MonsterState[] = [
  'spawn',
  'idle',
  'walk',
  'run',
  'doorAttack',
  'cast',
  'hurt',
  'levelUp',
  'retreat',
  'defeat',
];

export interface Pose {
  state: ActorState;
  frame: number;
  frames: number;
  /** 0..1 progress inside the current frame. */
  t: number;
  legSwing: number;
  armSwing: number;
  bob: number;
  lean: number;
  squash: number;
  alpha: number;
  /** 0 = standing, 1 = flat on the floor (elimination). */
  fall: number;
  /** 0..1 arm raise for celebrating. */
  armsUp: number;
  /** -1..1 tool swing for building / repairing. */
  tool: number;
}

function basePose(state: ActorState, frame: number, frames: number, t: number): Pose {
  return {
    state,
    frame,
    frames,
    t,
    legSwing: 0,
    armSwing: 0,
    bob: 0,
    lean: 0,
    squash: 1,
    alpha: 1,
    fall: 0,
    armsUp: 0,
    tool: 0,
  };
}

/** Resolves the pose for a given actor state and frame index. */
export function actorPose(state: ActorState, frame: number, t = 0): Pose {
  const frames = ACTOR_ANIMS[state].frames;
  const f = Math.max(0, Math.min(frames - 1, frame));
  const pose = basePose(state, f, frames, t);
  const phase = (f / frames) * Math.PI * 2;

  switch (state) {
    case 'walk': {
      pose.legSwing = Math.sin(phase);
      pose.armSwing = -Math.sin(phase) * 0.85;
      pose.bob = Math.abs(Math.sin(phase)) * 1.4 - 0.7;
      pose.lean = Math.sin(phase) * 0.05;
      break;
    }
    case 'idle': {
      const breathe = [0, 0.35, 0.6, 0.35][f] ?? 0;
      pose.bob = breathe;
      pose.squash = 1 + breathe * 0.02;
      pose.armSwing = Math.sin(phase) * 0.06;
      break;
    }
    case 'run': {
      // longer stride, bigger bounce, forward lean
      pose.legSwing = Math.sin(phase) * 1.15;
      pose.armSwing = -Math.sin(phase) * 1.05;
      pose.bob = Math.abs(Math.sin(phase)) * 2.1 - 1.05;
      pose.lean = 0.16 + Math.sin(phase) * 0.04;
      break;
    }
    case 'attack': {
      // wind up, two strikes, recover
      pose.tool = [0.4, 0.95, -0.9, 0.9, -0.35, 0.1][f] ?? 0;
      pose.armSwing = -pose.tool * 0.8;
      pose.lean = 0.12 + (pose.tool > 0 ? -0.05 : 0.08);
      pose.bob = pose.tool < 0 ? 0.9 : 0.2;
      break;
    }
    case 'upgrade': {
      pose.tool = [0.2, 0.8, 1, 0.6, 0.2, 0][f] ?? 0;
      pose.armsUp = [0, 0.2, 0.5, 0.8, 0.9, 1][f] ?? 0;
      pose.bob = -pose.armsUp * 1.6;
      pose.squash = 1 + pose.armsUp * 0.03;
      break;
    }
    case 'build': {
      pose.tool = [0.95, 0.35, -0.45, -0.95, -0.35, 0.4][f] ?? 0;
      pose.bob = [0.8, 0.4, 0.1, 0, 0.2, 0.5][f] ?? 0;
      pose.lean = 0.08;
      break;
    }
    case 'repair': {
      pose.tool = Math.sin(phase) * 0.9;
      pose.armSwing = Math.sin(phase + 1) * 0.4;
      pose.bob = 0.4 + Math.abs(Math.cos(phase)) * 0.5;
      pose.lean = 0.06;
      break;
    }
    case 'hurt': {
      const kick = [1, 0.65, 0.25][f] ?? 0;
      pose.lean = -0.26 * kick;
      pose.alpha = 1 - kick * 0.35;
      pose.bob = -1.2 * kick;
      break;
    }
    case 'victory': {
      const hop = Math.abs(Math.sin(phase));
      pose.armsUp = [0, 0.3, 0.7, 1, 1, 0.7, 0.3, 0.1][f] ?? 0;
      pose.bob = -hop * 2.6;
      pose.armSwing = Math.sin(phase) * 0.3;
      break;
    }
    case 'eliminated': {
      pose.fall = Math.min(1, f / 5);
      pose.alpha = 1 - Math.max(0, f - 4) * 0.12;
      pose.lean = pose.fall * 1.2;
      pose.bob = 0;
      break;
    }
    default:
      break;
  }
  return pose;
}

/** Drives an actor through its animations on wall-clock time. */
export class Animator {
  state: ActorState = 'idle';
  facing: Facing = 'down';
  frame = 0;
  time = 0;
  finished = false;

  play(state: ActorState, facing?: Facing, restart = false): void {
    if (facing) this.facing = facing;
    if (state === this.state && !restart) return;
    if (state !== this.state) {
      this.state = state;
      this.frame = 0;
      this.time = 0;
      this.finished = false;
    } else if (restart) {
      this.frame = 0;
      this.time = 0;
      this.finished = false;
    }
  }

  update(dt: number): void {
    const def = ACTOR_ANIMS[this.state];
    if (this.finished) return;
    this.time += Math.max(0, dt);
    const frameDuration = 1 / def.fps;
    while (this.time >= frameDuration) {
      this.time -= frameDuration;
      this.frame += 1;
      if (this.frame >= def.frames) {
        if (def.loop) this.frame = 0;
        else {
          this.frame = def.frames - 1;
          this.finished = true;
          break;
        }
      }
    }
  }

  get pose(): Pose {
    const def = ACTOR_ANIMS[this.state];
    const frameDuration = 1 / def.fps;
    return actorPose(this.state, this.frame, Math.min(1, this.time / frameDuration));
  }

  get frameCount(): number {
    return ACTOR_ANIMS[this.state].frames;
  }
}

/** Monster animation player: same idea, different table. */
export class MonsterAnimator {
  state: MonsterState = 'idle';
  facing: Facing = 'down';
  frame = 0;
  time = 0;
  finished = false;

  play(state: MonsterState, facing?: Facing, restart = false): void {
    if (facing) this.facing = facing;
    if (state === this.state && !restart) return;
    this.state = state;
    this.frame = 0;
    this.time = 0;
    this.finished = false;
  }

  update(dt: number): void {
    const def = MONSTER_ANIMS[this.state];
    if (this.finished) return;
    this.time += Math.max(0, dt);
    const frameDuration = 1 / def.fps;
    while (this.time >= frameDuration) {
      this.time -= frameDuration;
      this.frame += 1;
      if (this.frame >= def.frames) {
        if (def.loop) this.frame = 0;
        else {
          this.frame = def.frames - 1;
          this.finished = true;
          break;
        }
      }
    }
  }

  get progress(): number {
    return this.frame / MONSTER_ANIMS[this.state].frames;
  }
}

/** Convenience: a facing from a movement vector. */
export function facingFromVector(x: number, y: number, fallback: Facing = 'down'): Facing {
  if (Math.abs(x) < 1e-6 && Math.abs(y) < 1e-6) return fallback;
  if (Math.abs(x) > Math.abs(y)) return x > 0 ? 'right' : 'left';
  return y > 0 ? 'down' : 'up';
}

/** Shared helper so painters and tools agree on the actor's ground line. */
export const ACTOR_GROUND = 13;

export type { Ctx2D };
