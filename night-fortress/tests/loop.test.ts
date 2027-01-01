import { describe, expect, it } from 'vitest';
import { GAME_CONFIG } from '../src/config/gameConfig';
import { clampDelta, planSteps } from '../src/engine/GameLoop';

const STEP = GAME_CONFIG.physicsStep;

describe('fixed-timestep scheduling', () => {
  it('runs exactly one step for one step of elapsed time', () => {
    const plan = planSteps(0, STEP);
    expect(plan.steps).toBe(1);
    expect(plan.accumulator).toBeLessThan(STEP);
    expect(plan.alpha).toBeGreaterThanOrEqual(0);
  });

  it('accumulates partial frames until a whole step is available', () => {
    let accumulator = 0;
    let total = 0;
    for (let i = 0; i < 10; i++) {
      const plan = planSteps(accumulator, STEP / 4);
      accumulator = plan.accumulator;
      total += plan.steps;
    }
    // 10 × quarter steps = 2.5 steps.
    expect(total).toBe(2);
  });

  it('keeps a 60 fps loop at one step per frame on average', () => {
    let accumulator = 0;
    let steps = 0;
    for (let i = 0; i < 120; i++) {
      const plan = planSteps(accumulator, 1 / 60);
      accumulator = plan.accumulator;
      steps += plan.steps;
    }
    expect(steps).toBe(120);
  });

  it('never runs more than the configured number of catch-up steps', () => {
    const plan = planSteps(0, 5);
    expect(plan.steps).toBe(GAME_CONFIG.maxSubSteps);
    expect(plan.accumulator).toBeLessThan(STEP);
  });

  it('does not let a backlog build up across frames', () => {
    let accumulator = 0;
    for (let i = 0; i < 30; i++) {
      accumulator = planSteps(accumulator, 2).accumulator;
    }
    expect(accumulator).toBeLessThan(STEP);
  });

  it('ignores negative and non-finite deltas', () => {
    expect(planSteps(0, -1).steps).toBe(0);
    expect(planSteps(0, Number.NaN).steps).toBe(0);
    expect(planSteps(0, Number.POSITIVE_INFINITY).steps).toBe(0);
  });

  it('reports a valid interpolation factor', () => {
    for (const delta of [0, STEP / 3, STEP, STEP * 1.7, 0.5]) {
      const plan = planSteps(0, delta);
      expect(plan.alpha).toBeGreaterThanOrEqual(0);
      expect(plan.alpha).toBeLessThan(1);
    }
  });

  it('clamps a single frame delta to 100 ms', () => {
    expect(clampDelta(0.5)).toBeCloseTo(0.1, 6);
    expect(clampDelta(-3)).toBe(0);
    expect(clampDelta(Number.NaN)).toBe(0);
    expect(clampDelta(0.016)).toBeCloseTo(0.016, 6);
  });
});
