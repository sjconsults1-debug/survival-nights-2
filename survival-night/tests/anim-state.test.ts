import { describe, expect, it } from 'vitest';
import {
  hunterAnimState,
  isOneShot,
  locomotionTimeScale,
  shouldSnap,
  smoothTo,
  survivorAnimState,
  type HunterAnimInput,
  type SurvivorAnimInput,
} from '../src/phaser/anim-state';
import { ACTOR_STATE_ORDER, MONSTER_STATE_ORDER, type ActorState } from '../src/render/anim';
import { HUNTER_ROWS, SURVIVOR_ROWS, rowForActorState, rowForHunterState } from '../src/phaser/anim-map';

/**
 * The animation state machine is the single place that decides what every actor
 * plays. These tests pin the priority rules, the transitions and the "do not
 * restart" behaviour that stops animations from stuttering.
 */

const neutralSurvivor: SurvivorAnimInput = {
  alive: true,
  victory: false,
  hitFlash: 0,
  repairing: false,
  building: false,
  upgrading: false,
  cornered: false,
  moving: false,
  running: false,
  facing: 'down',
};

const neutralHunter: HunterAnimInput = {
  defeated: false,
  spawning: false,
  levelUp: 0,
  casting: false,
  hurt: 0,
  retreating: false,
  attacking: false,
  hasPath: false,
  chasing: false,
  facing: 'down',
};

const survivor = (patch: Partial<SurvivorAnimInput>) => survivorAnimState({ ...neutralSurvivor, ...patch });
const hunter = (patch: Partial<HunterAnimInput>) => hunterAnimState({ ...neutralHunter, ...patch });

describe('survivor animation state machine', () => {
  it('returns to idle when the actor stops', () => {
    expect(survivor({ moving: true }).state).toBe('walk');
    expect(survivor({ moving: false }).state).toBe('idle');
  });

  it('plays every state the simulation can produce', () => {
    const seen = new Set<ActorState>([
      survivor({}).state,
      survivor({ moving: true }).state,
      survivor({ moving: true, running: true }).state,
      survivor({ cornered: true }).state,
      survivor({ building: true }).state,
      survivor({ upgrading: true }).state,
      survivor({ repairing: true }).state,
      survivor({ hitFlash: 0.2 }).state,
      survivor({ victory: true }).state,
      survivor({ alive: false }).state,
    ]);
    for (const state of ACTOR_STATE_ORDER) expect(seen.has(state)).toBe(true);
  });

  it('applies the priority order: death > victory > damage > repair > upgrade > build > attack > move', () => {
    expect(survivor({ alive: false, victory: true, hitFlash: 1, repairing: true }).state).toBe('eliminated');
    expect(survivor({ victory: true, hitFlash: 1, repairing: true }).state).toBe('victory');
    expect(survivor({ hitFlash: 1, repairing: true, moving: true }).state).toBe('hurt');
    expect(survivor({ repairing: true, upgrading: true, moving: true }).state).toBe('repair');
    expect(survivor({ upgrading: true, building: true, moving: true }).state).toBe('upgrade');
    expect(survivor({ building: true, moving: true }).state).toBe('build');
    expect(survivor({ cornered: true, moving: true }).state).toBe('attack');
    expect(survivor({ moving: true }).state).toBe('walk');
  });

  it('runs only while moving in danger', () => {
    expect(survivor({ moving: true, running: true }).state).toBe('run');
    expect(survivor({ moving: false, running: true }).state).toBe('idle');
  });

  it('keeps the facing it is given and only uses it for locomotion', () => {
    expect(survivor({ moving: true, facing: 'left' }).facing).toBe('left');
    expect(survivor({ facing: 'up' }).facing).toBe('up');
  });

  it('returns frame counts and rates straight from the tables', () => {
    expect(survivor({ moving: true, running: true })).toMatchObject({ frames: 8, fps: 16, loop: true });
    expect(survivor({ hitFlash: 1 })).toMatchObject({ frames: 3, fps: 12, loop: false });
    expect(survivor({ alive: false })).toMatchObject({ frames: 8, fps: 10, loop: false });
  });
});

describe('hunter animation state machine', () => {
  it('covers every hunter state', () => {
    const seen = new Set([
      hunter({ spawning: true }).state,
      hunter({}).state,
      hunter({ hasPath: true }).state,
      hunter({ hasPath: true, chasing: true }).state,
      hunter({ attacking: true }).state,
      hunter({ casting: true }).state,
      hunter({ hurt: 1 }).state,
      hunter({ levelUp: 1 }).state,
      hunter({ retreating: true }).state,
      hunter({ defeated: true }).state,
    ]);
    for (const state of MONSTER_STATE_ORDER) expect(seen.has(state)).toBe(true);
  });

  it('applies the priority order and never attacks while fleeing', () => {
    expect(hunter({ defeated: true, attacking: true }).state).toBe('defeat');
    expect(hunter({ levelUp: 1, attacking: true }).state).toBe('levelUp');
    expect(hunter({ casting: true, attacking: true }).state).toBe('cast');
    expect(hunter({ hurt: 1, attacking: true }).state).toBe('hurt');
    expect(hunter({ retreating: true, attacking: true }).state).toBe('retreat');
    expect(hunter({ attacking: true, hasPath: true }).state).toBe('doorAttack');
  });

  it('walks when close and runs when chasing', () => {
    expect(hunter({ hasPath: true, chasing: false }).state).toBe('walk');
    expect(hunter({ hasPath: true, chasing: true }).state).toBe('run');
  });

  it('idles when it has nothing to do', () => {
    expect(hunter({}).state).toBe('idle');
  });
});

describe('animation playback rules', () => {
  it('marks one-shot states so the scene never loops them', () => {
    for (const state of ['hurt', 'build', 'upgrade', 'eliminated'] as const) expect(isOneShot(state)).toBe(true);
    for (const state of ['idle', 'walk', 'run', 'attack', 'repair', 'victory'] as const) expect(isOneShot(state)).toBe(false);
    expect(isOneShot('defeat')).toBe(true);
    expect(isOneShot('spawn')).toBe(true);
    expect(isOneShot('walk')).toBe(false);
  });

  it('scales locomotion playback with the real speed (no ice skating)', () => {
    expect(locomotionTimeScale('walk', 4.2, 4.2)).toBeCloseTo(1, 5);
    expect(locomotionTimeScale('walk', 2.1, 4.2)).toBeCloseTo(0.6, 5);
    expect(locomotionTimeScale('run', 6.3, 4.2)).toBeCloseTo(1.5, 5);
    // clamped so a slow actor never crawls and a fast one never spins
    expect(locomotionTimeScale('walk', 0.1, 4.2)).toBe(0.6);
    expect(locomotionTimeScale('run', 40, 4.2)).toBe(1.8);
    // non-locomotion states always play at their authored rate
    expect(locomotionTimeScale('repair', 4.2, 4.2)).toBe(1);
    expect(locomotionTimeScale('doorAttack', 99, 2.6)).toBe(1);
  });

  it('smooths 20 Hz simulation steps into render-frame motion', () => {
    // one render frame at 60 fps closes most of a 0.21 tile sim step
    let value = 0;
    const afterOneFrame = smoothTo(value, 0.21, 1 / 60);
    expect(afterOneFrame).toBeGreaterThan(0);
    expect(afterOneFrame).toBeLessThan(0.21);
    // the same time sliced into more frames converges to the same place
    value = 0;
    for (let i = 0; i < 8; i++) value = smoothTo(value, 0.21, 1 / 480);
    expect(Math.abs(value - afterOneFrame * 8 / 8)).toBeLessThan(0.12);
    // never overshoots
    const settled = smoothTo(0.2, 0.21, 1);
    expect(settled).toBeGreaterThan(0.2);
    expect(settled).toBeLessThanOrEqual(0.21);
  });

  it('snaps instead of sliding across the map after a teleport', () => {
    expect(shouldSnap(0, 0, 0.4, 0.2)).toBe(false);
    expect(shouldSnap(0, 0, 20, 20)).toBe(true);
  });

  it('only ever asks for rows that exist in the sheets', () => {
    const survivorRows = new Set(SURVIVOR_ROWS.map((row) => row.name));
    const hunterRows = new Set(HUNTER_ROWS.map((row) => row.name));
    for (const facing of ['down', 'up', 'left', 'right'] as const) {
      for (const state of ACTOR_STATE_ORDER) {
        expect(survivorRows.has(rowForActorState(state, facing))).toBe(true);
      }
      for (const state of MONSTER_STATE_ORDER) {
        expect(hunterRows.has(rowForHunterState(state, facing))).toBe(true);
      }
    }
  });
});
