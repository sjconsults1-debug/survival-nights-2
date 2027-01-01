/**
 * Fixed-timestep scheduling helpers.
 *
 * The render loop runs at whatever rate the display manages, but physics must
 * always advance in exact `1/60 s` slices, and a long hitch (tab switch, GC
 * pause, debugger) must never trigger a hundred catch-up steps that teleport the
 * player. `planSteps` is the whole contract, kept pure so it can be unit-tested.
 */

import { GAME_CONFIG } from '../config/gameConfig';

export interface StepPlan {
  /** Fixed steps to run this frame. */
  steps: number;
  /** Time left over after those steps, always < one step. */
  accumulator: number;
  /** Interpolation factor for the visuals (0…1). */
  alpha: number;
}

const EPSILON = 1e-9;

export function planSteps(
  accumulator: number,
  delta: number,
  step: number = GAME_CONFIG.physicsStep,
  maxSteps: number = GAME_CONFIG.maxSubSteps,
): StepPlan {
  const safeDelta = Number.isFinite(delta) ? Math.max(0, delta) : 0;
  const budget = step * Math.max(1, Math.floor(maxSteps));
  const capped = Math.min(Math.max(0, accumulator) + safeDelta, budget);
  const steps = Math.min(Math.floor((capped + EPSILON) / step), Math.floor(maxSteps));
  const leftover = Math.max(0, capped - steps * step);
  const alpha = Math.min(1, Math.max(0, leftover / step));
  return { steps, accumulator: leftover, alpha };
}

/** Clamp a frame delta so a single hitch cannot warp the simulation. */
export function clampDelta(delta: number, max = 0.1): number {
  if (!Number.isFinite(delta) || delta < 0) return 0;
  return Math.min(delta, max);
}
