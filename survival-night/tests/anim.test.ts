import { describe, expect, it } from 'vitest';
import {
  ACTOR_ANIMS,
  ACTOR_STATE_ORDER,
  Animator,
  MONSTER_ANIMS,
  MONSTER_STATE_ORDER,
  MonsterAnimator,
  actorPose,
  facingFromVector,
} from '../src/render/anim';

describe('animation tables (spec §4 and §6)', () => {
  it('gives every survivor state the frame counts the spec asks for', () => {
    expect(ACTOR_ANIMS.idle.frames).toBe(4);
    expect(ACTOR_ANIMS.walk.frames).toBe(8);
    expect(ACTOR_ANIMS.build.frames).toBe(6);
    expect(ACTOR_ANIMS.repair.frames).toBe(6);
    expect(ACTOR_ANIMS.hurt.frames).toBe(4);
    expect(ACTOR_ANIMS.victory.frames).toBe(8);
    expect(ACTOR_ANIMS.eliminated.frames).toBe(8);
    expect(ACTOR_STATE_ORDER).toHaveLength(7);
  });

  it('covers all nine hunter states', () => {
    expect(MONSTER_STATE_ORDER).toHaveLength(9);
    for (const state of MONSTER_STATE_ORDER) {
      expect(MONSTER_ANIMS[state].frames).toBeGreaterThanOrEqual(4);
      expect(MONSTER_ANIMS[state].fps).toBeGreaterThan(0);
    }
    expect(MONSTER_ANIMS.walk.frames).toBe(8);
    expect(MONSTER_ANIMS.spawn.frames).toBe(6);
    expect(MONSTER_ANIMS.cast.frames).toBe(6);
    expect(MONSTER_ANIMS.defeat.frames).toBe(8);
  });
});

describe('actorPose', () => {
  it('produces a different pose for every walk frame (no static sliding)', () => {
    const signatures = new Set<string>();
    for (let frame = 0; frame < ACTOR_ANIMS.walk.frames; frame++) {
      const pose = actorPose('walk', frame, (frame + 0.5) / ACTOR_ANIMS.walk.frames);
      signatures.add(
        [pose.legSwing.toFixed(3), pose.armSwing.toFixed(3), pose.bob.toFixed(3), pose.lean.toFixed(3)].join('|'),
      );
    }
    expect(signatures.size).toBeGreaterThanOrEqual(6);
  });

  it('keeps the legs moving through the whole cycle', () => {
    const swings: number[] = [];
    for (let frame = 0; frame < ACTOR_ANIMS.walk.frames; frame++) {
      swings.push(actorPose('walk', frame, frame / ACTOR_ANIMS.walk.frames).legSwing);
    }
    expect(Math.max(...swings)).toBeGreaterThan(0.5);
    expect(Math.min(...swings)).toBeLessThan(-0.5);
  });

  it('collapses the survivor in the elimination animation', () => {
    const start = actorPose('eliminated', 0, 0);
    const end = actorPose('eliminated', ACTOR_ANIMS.eliminated.frames - 1, 0.99);
    expect(end.fall).toBeGreaterThan(start.fall);
    expect(end.alpha).toBeLessThan(start.alpha);
  });

  it('raises the arms for victory and the repair tool', () => {
    expect(actorPose('victory', 2, 0.3).armsUp).toBeGreaterThan(0);
    expect(actorPose('repair', 2, 0.4).tool).toBeGreaterThan(0);
  });
});

describe('Animator', () => {
  it('advances frames at the state frame rate and loops', () => {
    const animator = new Animator();
    animator.play('walk', 'down');
    expect(animator.frame).toBe(0);
    // walk runs at 12 fps: 1/12 s per frame
    animator.update(1 / 12);
    expect(animator.frame).toBe(1);
    animator.update(1 / 12);
    expect(animator.frame).toBe(2);
    for (let i = 0; i < 8; i++) animator.update(1 / 12);
    expect(animator.frame).toBeLessThan(ACTOR_ANIMS.walk.frames);
  });

  it('switches state without replaying the same state', () => {
    const animator = new Animator();
    animator.play('walk', 'left');
    animator.update(3 / 12);
    const frame = animator.frame;
    animator.play('walk', 'left');
    expect(animator.frame).toBe(frame);
    animator.play('build');
    expect(animator.state).toBe('build');
    expect(animator.frame).toBe(0);
    // facing is remembered when a state does not specify one
    expect(animator.facing).toBe('left');
  });

  it('holds the last frame of a one-shot animation', () => {
    const animator = new Animator();
    animator.play('hurt');
    animator.update(5);
    expect(animator.frame).toBe(ACTOR_ANIMS.hurt.frames - 1);
    expect(animator.finished).toBe(true);
  });
});

describe('MonsterAnimator', () => {
  it('plays a state for its full duration and then finishes', () => {
    const animator = new MonsterAnimator();
    animator.play('spawn');
    expect(animator.state).toBe('spawn');
    const duration = MONSTER_ANIMS.spawn.frames / MONSTER_ANIMS.spawn.fps;
    animator.update(duration + 0.1);
    expect(animator.finished).toBe(true);
    animator.play('walk');
    expect(animator.finished).toBe(false);
    expect(animator.progress).toBeGreaterThanOrEqual(0);
    expect(animator.progress).toBeLessThanOrEqual(1);
  });
});

describe('facingFromVector', () => {
  it('picks the dominant axis', () => {
    expect(facingFromVector(0, -1)).toBe('up');
    expect(facingFromVector(0, 1)).toBe('down');
    expect(facingFromVector(-1, 0.2)).toBe('left');
    expect(facingFromVector(0.8, 0.1)).toBe('right');
    expect(facingFromVector(0, 0, 'up')).toBe('up');
  });
});
