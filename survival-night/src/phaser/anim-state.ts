/**
 * The animation state machine.
 *
 * One place decides which animation every actor plays, from the simulation
 * state alone. The renderers (Phaser scene, Canvas2D preview) only translate
 * the result into frames, so all actors — the human, the five bots, the Dream
 * Hunter — share the same rules and the same transitions.
 *
 * Rules the machine enforces:
 *
 * - **Priority order.** Death > victory > damage > action (repair/build/upgrade)
 *   > attack > movement > idle. A dead actor never plays a walk cycle, and a
 *   survivor being hit always flinches even mid-repair.
 * - **One-shots.** `hurt`, `build`, `upgrade` and `eliminated` play once and
 *   hold their last frame until the state changes (the scene does not restart
 *   them, so the flinch does not loop).
 * - **No restart on re-entry.** A state that is already playing is kept; only
 *   the transitions below restart an animation.
 * - **Direction.** `walk` and `run` are directional; every other state keeps
 *   whatever facing the actor last had, so an idle survivor keeps looking the
 *   way they walked.
 * - **Movement is state, not guesswork.** `moving` comes from the simulation's
 *   own movement flag; `running` is set when the actor is in danger (a survivor
 *   with the hunter in the room, the hunter chasing a victim). Animation never
 *   runs ahead of the simulation.
 */

import {
  ACTOR_ANIMS,
  MONSTER_ANIMS,
  type ActorState,
  type Facing,
  type MonsterState,
} from '../render/anim';

export interface SurvivorAnimInput {
  alive: boolean;
  /** The human won the night: celebrate. */
  victory: boolean;
  /** Seconds of damage flash left on the simulation entity. */
  hitFlash: number;
  /** Door repair channel is running. */
  repairing: boolean;
  /** A building was just placed. */
  building: boolean;
  /** A building, bed or door was just upgraded. */
  upgrading: boolean;
  /** The hunter is inside this survivor's room (cornered — swing at it). */
  cornered: boolean;
  /** The simulation moved this actor since the last tick. */
  moving: boolean;
  /** Moving while in danger: the panic run. */
  running: boolean;
  facing: Facing;
}

export interface HunterAnimInput {
  /** `dead` in the simulation: play the defeat animation. */
  defeated: boolean;
  /** Not yet in the mansion / respawning. */
  spawning: boolean;
  /** Level-up flash is showing. */
  levelUp: number;
  /** Channelling the curse. */
  casting: boolean;
  /** Stunned or just hit. */
  hurt: number;
  /** Walking back to the portal. */
  retreating: boolean;
  /** Standing at a door or a survivor, swinging. */
  attacking: boolean;
  /** Has a path to walk. */
  hasPath: boolean;
  /** Chasing at full speed (far from the victim). */
  chasing: boolean;
  facing: Facing;
}

export interface AnimChoice<T extends string> {
  state: T;
  facing: Facing;
  /** Frames per second for this state (already in the tables). */
  fps: number;
  frames: number;
  loop: boolean;
}

function choice<T extends string>(
  table: Record<T, { frames: number; fps: number; loop: boolean }>,
  state: T,
  facing: Facing,
): AnimChoice<T> {
  const def = table[state];
  return { state, facing, fps: def.fps, frames: def.frames, loop: def.loop };
}

/** Which survivor animation belongs to this moment. */
export function survivorAnimState(input: SurvivorAnimInput): AnimChoice<ActorState> {
  let state: ActorState;
  if (!input.alive) state = 'eliminated';
  else if (input.victory) state = 'victory';
  else if (input.hitFlash > 0) state = 'hurt';
  else if (input.repairing) state = 'repair';
  else if (input.upgrading) state = 'upgrade';
  else if (input.building) state = 'build';
  else if (input.cornered) state = 'attack';
  else if (input.moving) state = input.running ? 'run' : 'walk';
  else state = 'idle';
  return choice(ACTOR_ANIMS, state, input.facing);
}

/** Which Dream Hunter animation belongs to this moment. */
export function hunterAnimState(input: HunterAnimInput): AnimChoice<MonsterState> {
  let state: MonsterState;
  if (input.defeated) state = 'defeat';
  else if (input.levelUp > 0) state = 'levelUp';
  else if (input.spawning) state = 'spawn';
  else if (input.casting) state = 'cast';
  else if (input.hurt > 0) state = 'hurt';
  else if (input.retreating) state = 'retreat';
  else if (input.attacking) state = 'doorAttack';
  else if (input.hasPath) state = input.chasing ? 'run' : 'walk';
  else state = 'idle';
  return choice(MONSTER_ANIMS, state, input.facing);
}

/**
 * Playback speed multiplier for a locomotion animation.
 *
 * A sprite that moves 4 tiles/s and one that moves 2 tiles/s must not share a
 * step cadence, or the slow one looks like it is ice-skating. This maps the
 * actor's actual speed onto the animation's reference speed so the footfalls
 * stay locked to the ground.
 */
export function locomotionTimeScale(state: ActorState | MonsterState, speed: number, referenceSpeed: number): number {
  if (state !== 'walk' && state !== 'run') return 1;
  if (speed <= 0 || referenceSpeed <= 0) return 1;
  const scale = speed / referenceSpeed;
  return Math.max(0.6, Math.min(1.8, scale));
}

/**
 * Frame-rate independent smoothing towards a target.
 *
 * The simulation runs at a fixed 20 Hz while the renderer runs at up to 60 fps,
 * so raw sprite positions arrive in 3-frame jumps. Chasing the simulated
 * position exponentially (instead of snapping) removes that stepping without
 * adding perceptible lag, and because the factor is derived from `dt` the
 * motion looks identical at 30, 60 or 144 fps.
 */
export function smoothTo(current: number, target: number, dt: number, rate = 26): number {
  const factor = 1 - Math.exp(-rate * Math.max(0, dt));
  return current + (target - current) * factor;
}

/** How far an actor may drift from its simulated tile before it snaps. */
export const SNAP_DISTANCE = 2.5;

/** True when the gap is large enough that smoothing should be skipped. */
export function shouldSnap(currentX: number, currentY: number, targetX: number, targetY: number): boolean {
  return Math.hypot(targetX - currentX, targetY - currentY) > SNAP_DISTANCE;
}

/** True when a state is a one-shot that must not be restarted mid-play. */
export function isOneShot(state: ActorState | MonsterState): boolean {
  return state === 'hurt' || state === 'build' || state === 'upgrade' || state === 'eliminated'
    || state === 'defeat' || state === 'levelUp' || state === 'spawn';
}
