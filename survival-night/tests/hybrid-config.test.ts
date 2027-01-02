import { describe, expect, it } from 'vitest';
import {
  BOSS_NIGHTS,
  ENEMIES,
  HAZARDS,
  MAX_NIGHTS,
  MAX_STATION_LEVEL,
  STANDARD_ENEMIES,
  WEAPONS,
  WEAPON_ORDER,
  isBoss,
  nightConfig,
  pickEnemy,
  scaledStats,
  stationCooldown,
  stationDamageMul,
  stationFireRateMul,
  stationRangeMul,
  stationUpgradeCost,
} from '../src/game/HybridConfig';
import { Enemy, resetEnemyIds } from '../src/entities/Enemy';
import type { EnemyId } from '../src/game/HybridConfig';
import { WaveDirector } from '../src/systems/WaveDirector';
import { mulberry32 } from '../src/game/rng';

describe('campaign curve', () => {
  it('runs 15 nights with bosses on 5/10/15', () => {
    expect(MAX_NIGHTS).toBe(15);
    expect(Object.keys(BOSS_NIGHTS)).toEqual(['5', '10', '15']);
    for (let night = 1; night <= MAX_NIGHTS; night += 1) {
      const config = nightConfig(night);
      if (BOSS_NIGHTS[night]) expect(config.boss).toBe(BOSS_NIGHTS[night]);
      else expect(config.boss).toBeUndefined();
    }
  });

  it('matches the supplied duration/interval/group/cap formulas', () => {
    const config = nightConfig(10);
    expect(config.duration).toBe(38 + 30);
    expect(config.interval).toBeCloseTo(Math.max(0.32, (1.5 - 0.75) / 0.9), 5);
    expect(config.group).toBe(1 + Math.floor(10 / 4));
    expect(config.maxAlive).toBe(Math.round((16 + 40) * 0.9));
    expect(config.hpMul).toBeCloseTo(1 + 0.11 * 9, 5);
    expect(config.dmgMul).toBeCloseTo(1 + 0.06 * 9, 5);
  });

  it('applies the mode multipliers and clamps the interval floor', () => {
    expect(nightConfig(1, 'guard').maxAlive).toBe(Math.round(20 * 0.9));
    expect(nightConfig(1, 'zombie').maxAlive).toBe(Math.round(20 * 1.05));
    expect(nightConfig(15, 'guard').interval).toBeGreaterThanOrEqual(0.32);
    for (let n = 1; n <= 15; n += 1) expect(nightConfig(n).interval).toBeGreaterThanOrEqual(0.32);
  });

  it('unlocks enemies on the nights the brief lists', () => {
    const unlocks: Record<string, number> = {};
    for (const id of STANDARD_ENEMIES) unlocks[id] = ENEMIES[id].unlockNight;
    expect(unlocks).toMatchObject({ walker: 1, runner: 2, spitter: 4, brute: 6, bloater: 8, wraith: 11 });
    expect(nightConfig(1).pool.map((entry) => entry.id)).toEqual(['walker']);
    expect(nightConfig(3).pool.map((entry) => entry.id)).toEqual(['walker', 'runner']);
    expect(nightConfig(12).pool.map((entry) => entry.id)).toContain('wraith');
    expect(nightConfig(12).pool.map((entry) => entry.id)).not.toContain('butcher');
  });

  it('never rolls a boss in a normal pool', () => {
    const rng = mulberry32(7);
    for (let n = 1; n <= MAX_NIGHTS; n += 1) {
      const config = nightConfig(n);
      for (let i = 0; i < 200; i += 1) expect(isBoss(pickEnemy(config, rng))).toBe(false);
    }
  });

  it('scales health and damage with the night, bosses excepted', () => {
    expect(scaledStats('walker', 1).hp).toBe(ENEMIES.walker.hp);
    expect(scaledStats('walker', 11).hp).toBe(Math.round(ENEMIES.walker.hp * 2.1));
    expect(scaledStats('walker', 11).damage).toBe(Math.round(ENEMIES.walker.damage * 1.6));
    expect(scaledStats('butcher', 5).hp).toBe(ENEMIES.butcher.hp);
  });

  it('schedules the three hazards on nights 3, 9 and 12', () => {
    expect(HAZARDS[3].id).toBe('burning');
    expect(HAZARDS[9].id).toBe('lightning');
    expect(HAZARDS[12].id).toBe('bloodmoon');
    expect(nightConfig(2).hazard).toBeUndefined();
    expect(nightConfig(3).hazard?.id).toBe('burning');
    for (const night of [3, 9, 12]) expect(nightConfig(night).hazard?.telegraph).toBeGreaterThanOrEqual(0);
    expect(nightConfig(3).hazard!.telegraph).toBeGreaterThan(0.5);
  });
});

describe('weapon stations', () => {
  it('carries the supplied base values', () => {
    const expected = {
      pistol: [20, 0.26, 12, 0.95, 12, 0],
      smg: [12, 0.075, 34, 1.4, 11, 120],
      shotgun: [15, 0.72, 6, 1.7, 7, 200],
      rifle: [52, 0.36, 10, 1.6, 16, 320],
      flame: [7, 0.045, 110, 2.1, 4.6, 460],
      plasma: [95, 0.62, 8, 1.9, 13, 700],
    } as const;
    expect(WEAPON_ORDER).toEqual(['pistol', 'smg', 'shotgun', 'rifle', 'flame', 'plasma']);
    for (const [id, tuple] of Object.entries(expected)) {
      const weapon = WEAPONS[id as keyof typeof WEAPONS];
      expect([weapon.damage, weapon.rate, weapon.magazine, weapon.reload, weapon.range, weapon.cost]).toEqual(tuple.slice());
    }
    expect(WEAPONS.shotgun.special.pellets).toBe(7);
    expect(WEAPONS.rifle.special.pierce).toBe(4);
    expect(WEAPONS.plasma.special.explode?.radius).toBeCloseTo(1.9, 5);
    expect(WEAPONS.flame.special.burn?.dps).toBeGreaterThan(0);
  });

  it('upgrades damage +28%, fire rate +7% and range +4% per level', () => {
    expect(stationDamageMul(1)).toBeCloseTo(1, 6);
    expect(stationDamageMul(5)).toBeCloseTo(2.12, 6);
    expect(stationFireRateMul(5)).toBeCloseTo(1.28, 6);
    expect(stationRangeMul(5)).toBeCloseTo(1.16, 6);
    // Cooldown divides, so a higher level shoots faster.
    expect(stationCooldown(WEAPONS.smg, 5)).toBeLessThan(stationCooldown(WEAPONS.smg, 1));
    expect(stationCooldown(WEAPONS.smg, 1)).toBeCloseTo(0.075, 6);
    expect(MAX_STATION_LEVEL).toBe(5);
    expect([1, 2, 3, 4].map(stationUpgradeCost)).toEqual([45, 85, 145, 230]);
    expect(stationUpgradeCost(5)).toBe(0);
  });
});

describe('WaveDirector', () => {
  const makeApi = (overrides: Partial<{ spawn: () => Enemy | null }> = {}) => {
    const enemies: Enemy[] = [];
    const notes: string[] = [];
    const api = {
      enemies,
      spawn: (id: EnemyId, night: number, boss: boolean) => {
        const enemy = new Enemy({ id, night, x: 2.5, y: 16.5, isBoss: boss });
        enemies.push(enemy);
        return enemy;
      },
      notify: (text: string) => notes.push(text),
    };
    Object.assign(api, overrides);
    return { api, enemies, notes };
  };

  it('spawns nothing before the night starts', () => {
    resetEnemyIds();
    const { api, enemies } = makeApi();
    const director = new WaveDirector();
    director.update(1, api as never, mulberry32(1));
    expect(enemies).toHaveLength(0);
    expect(director.spawnedTotal).toBe(0);
  });

  it('spawns in groups, respects the alive cap and stops at the duration', () => {
    resetEnemyIds();
    const { api, enemies } = makeApi();
    const director = new WaveDirector();
    const config = director.start(9);
    const rng = mulberry32(99);
    let minions = 0;
    for (let t = 0; t < config.duration + 5; t += 0.1) {
      director.update(0.1, api as never, rng);
      minions = enemies.filter((enemy) => !enemy.isBoss).length;
      expect(minions).toBeLessThanOrEqual(config.maxAlive);
      // Never more than one group per step.
      expect(director.spawnedTotal).toBeLessThanOrEqual(config.duration * 2);
    }
    const armed = enemies.filter((enemy) => !enemy.isBoss).length;
    const spawnedBeforeStop = armed;
    for (let t = 0; t < 5; t += 0.1) director.update(0.1, api as never, rng);
    expect(enemies.filter((enemy) => !enemy.isBoss).length).toBe(spawnedBeforeStop);
    expect(director.timeUp).toBe(true);
  });

  it('spawns exactly one boss per boss night, after the intro delay', () => {
    for (const night of [5, 10, 15]) {
      resetEnemyIds();
      const { api, enemies, notes } = makeApi();
      const director = new WaveDirector();
      const config = director.start(night);
      const rng = mulberry32(night);
      for (let t = 0; t < config.duration; t += 0.25) director.update(0.25, api as never, rng);
      const bosses = enemies.filter((enemy) => enemy.isBoss);
      expect(bosses).toHaveLength(1);
      expect(bosses[0].id).toBe(BOSS_NIGHTS[night]);
      expect(director.bossSpawned).toBe(true);
      expect(notes.some((note) => note.includes(bosses[0].def.name))).toBe(true);
      expect(director.bossIntroAt).toBeCloseTo(config.duration * 0.28, 5);
    }
  });

  it('does not spawn after the director is halted', () => {
    resetEnemyIds();
    const { api, enemies } = makeApi();
    const director = new WaveDirector();
    director.start(4);
    const rng = mulberry32(3);
    for (let t = 0; t < 3; t += 0.1) director.update(0.1, api as never, rng);
    const before = enemies.length;
    director.halted = true;
    for (let t = 0; t < 10; t += 0.1) director.update(0.1, api as never, rng);
    expect(enemies.length).toBe(before);
  });

  it('gates night completion on the boss dying', () => {
    resetEnemyIds();
    const { api, enemies } = makeApi();
    const director = new WaveDirector();
    const config = director.start(5);
    const rng = mulberry32(5);
    for (let t = 0; t < config.duration; t += 0.25) director.update(0.25, api as never, rng);
    const boss = enemies.find((enemy) => enemy.isBoss)!;
    expect(boss).toBeDefined();
    // Time is up but the boss lives: the fight continues.
    expect(director.timeUp).toBe(true);
    expect(director.canAdvance(enemies)).toBe(false);
    boss.applyDamage(boss.maxHp);
    director.recordKill(boss);
    for (const enemy of enemies) if (enemy !== boss) enemy.applyDamage(enemy.maxHp);
    expect(director.canAdvance(enemies)).toBe(true);
  });

  it('marks the campaign complete only when the night 15 boss dies', () => {
    resetEnemyIds();
    const director = new WaveDirector();
    director.start(15);
    const boss = new Enemy({ id: 'behemoth', night: 15, x: 1, y: 1, isBoss: true });
    director.recordKill(boss);
    expect(director.campaignComplete).toBe(true);
    const again = new WaveDirector();
    again.start(14);
    again.recordKill(boss);
    expect(again.campaignComplete).toBe(false);
  });

  it('is deterministic for a fixed seed', () => {
    const run = () => {
      resetEnemyIds();
      const { api, enemies } = makeApi();
      const director = new WaveDirector('zombie');
      director.start(11);
      const rng = mulberry32(1234);
      for (let t = 0; t < 40; t += 0.2) director.update(0.2, api as never, rng);
      return enemies.map((enemy) => enemy.id).join(',');
    };
    expect(run()).toBe(run());
    expect(run().length).toBeGreaterThan(0);
  });
});

describe('Enemy entity', () => {
  it('dies once and never reports a negative HP', () => {
    const enemy = new Enemy({ id: 'walker', night: 1, x: 0, y: 0 });
    expect(enemy.applyDamage(10_000)).toBe(enemy.maxHp);
    expect(enemy.hp).toBe(0);
    expect(enemy.alive).toBe(false);
    expect(enemy.applyDamage(50)).toBe(0);
    expect(enemy.hp).toBe(0);
  });

  it('escalates boss phases as health drops', () => {
    const boss = new Enemy({ id: 'behemoth', night: 15, x: 0, y: 0, isBoss: true });
    expect(boss.phaseLabel).toBe('Warden');
    boss.applyDamage(boss.maxHp * 0.45);
    expect(boss.phaseLabel).toBe('Quake');
    expect(boss.damage).toBeGreaterThan(boss.baseDamage);
    boss.applyDamage(boss.maxHp * 0.5);
    expect(boss.phaseLabel).toBe('Annihilation');
  });

  it('stacks burn without exceeding the strongest source', () => {
    const enemy = new Enemy({ id: 'walker', night: 1, x: 0, y: 0 });
    enemy.addBurn(9, 2, 'flame');
    enemy.addBurn(3, 5, 'flame');
    expect(enemy.burn?.dps).toBe(9);
    expect(enemy.burn?.remaining).toBe(5);
  });
});
