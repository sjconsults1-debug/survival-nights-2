/**
 * All balance numbers live here so they can be tuned (and unit-tested)
 * independently of gameplay code.
 */

import type { EnemyKind, TrapKind, TurretKind } from './types';

export const START_GOLD = 80;
export const SLEEP_MULTIPLIER = 2.6;
export const AWAKE_INCOME_FRACTION = 0.18;
export const BUILD_TIME_BASE = 30;
export const BUILD_TIME_MIN = 18;

export const MAX_LEVEL = 10;

// ---------------------------------------------------------------- bed / gold

export const BED = {
  baseIncome: 3.4,
  incomeGrowth: 1.42,
  baseCost: 55,
  costGrowth: 1.48,
};

/** Gold per second while asleep. */
export function bedIncome(level: number): number {
  return round2(BED.baseIncome * Math.pow(BED.incomeGrowth, Math.max(0, level - 1)));
}

export function sleepRate(level: number): number {
  return round2(bedIncome(level) * SLEEP_MULTIPLIER);
}

export function awakeRate(level: number): number {
  return round2(bedIncome(level) * AWAKE_INCOME_FRACTION);
}

export function bedUpgradeCost(level: number): number {
  return Math.round(BED.baseCost * Math.pow(BED.costGrowth, Math.max(0, level - 1)));
}

// ---------------------------------------------------------------------- door

export const DOOR = {
  baseHp: 280,
  hpLinear: 190,
  hpQuadratic: 55,
  baseCost: 70,
  costGrowth: 1.5,
  /** Gold buys this much door HP back. */
  hpPerGold: 2.2,
};

export function doorMaxHp(level: number): number {
  const l = Math.max(0, level - 1);
  return Math.round(DOOR.baseHp + DOOR.hpLinear * l + DOOR.hpQuadratic * l * l);
}

export function doorUpgradeCost(level: number): number {
  return Math.round(DOOR.baseCost * Math.pow(DOOR.costGrowth, Math.max(0, level - 1)));
}

/** Cost to repair `missingHp` damage, rounded up, never free. */
export function repairCost(missingHp: number): number {
  if (missingHp <= 0) return 0;
  return Math.max(1, Math.ceil(missingHp / DOOR.hpPerGold));
}

export function repairAmount(gold: number): number {
  return Math.floor(gold * DOOR.hpPerGold);
}

// ------------------------------------------------------------------- turrets

export interface TurretDef {
  kind: TurretKind;
  name: string;
  blurb: string;
  cost: number;
  dmg: number;
  interval: number;
  range: number;
  color: string;
  splash: number;
  slowFactor: number;
  slowTime: number;
  chain: number;
  unlockWave: number;
}

export const TURRETS: Record<TurretKind, TurretDef> = {
  nailgun: {
    kind: 'nailgun',
    name: 'Nailgun',
    blurb: 'Cheap, fast single-target rounds.',
    cost: 45,
    dmg: 10,
    interval: 0.32,
    range: 3.0,
    color: '#8ef06a',
    splash: 0,
    slowFactor: 0,
    slowTime: 0,
    chain: 0,
    unlockWave: 1,
  },
  cannon: {
    kind: 'cannon',
    name: 'Boom Cannon',
    blurb: 'Slow shells, splash damage.',
    cost: 95,
    dmg: 30,
    interval: 1.15,
    range: 3.3,
    color: '#ffab4d',
    splash: 0.95,
    slowFactor: 0,
    slowTime: 0,
    chain: 0,
    unlockWave: 2,
  },
  cryo: {
    kind: 'cryo',
    name: 'Cryo Sprayer',
    blurb: 'Chills monsters to a crawl.',
    cost: 75,
    dmg: 7,
    interval: 0.55,
    range: 2.9,
    color: '#67d7ff',
    splash: 0,
    slowFactor: 0.45,
    slowTime: 1.7,
    chain: 0,
    unlockWave: 3,
  },
  coil: {
    kind: 'coil',
    name: 'Tesla Coil',
    blurb: 'Arcs lightning across 3 targets.',
    cost: 140,
    dmg: 20,
    interval: 0.8,
    range: 2.8,
    color: '#c489ff',
    splash: 0,
    slowFactor: 0,
    slowTime: 0,
    chain: 3,
    unlockWave: 5,
  },
};

export const TURRET_ORDER: TurretKind[] = ['nailgun', 'cannon', 'cryo', 'coil'];

export interface TurretStats {
  dmg: number;
  interval: number;
  range: number;
  splash: number;
  slowFactor: number;
  slowTime: number;
  chain: number;
  dps: number;
}

export function turretStats(kind: TurretKind, level: number): TurretStats {
  const def = TURRETS[kind];
  const l = Math.max(0, level - 1);
  const dmg = def.dmg * Math.pow(1.34, l);
  const interval = def.interval * Math.pow(0.965, l);
  const range = def.range + l * 0.05;
  const splash = def.splash + (def.splash > 0 ? l * 0.05 : 0);
  const slowFactor = def.slowFactor > 0 ? Math.min(0.72, def.slowFactor + l * 0.025) : 0;
  const slowTime = def.slowTime > 0 ? def.slowTime + l * 0.06 : 0;
  const chain = def.chain > 0 ? def.chain + Math.floor(l / 3) : 0;
  return {
    dmg: round2(dmg),
    interval: round2(interval),
    range: round2(range),
    splash: round2(splash),
    slowFactor: round2(slowFactor),
    slowTime: round2(slowTime),
    chain,
    dps: round2((dmg / interval) * (chain > 1 ? 1 + (chain - 1) * 0.55 : 1)),
  };
}

export function turretUpgradeCost(kind: TurretKind, level: number): number {
  const def = TURRETS[kind];
  return Math.round(def.cost * 0.85 * Math.pow(1.52, Math.max(0, level - 1)));
}

export function turretSellValue(kind: TurretKind, level: number): number {
  let invested = TURRETS[kind].cost;
  for (let i = 1; i < level; i++) invested += turretUpgradeCost(kind, i);
  return Math.floor(invested * 0.65);
}

// --------------------------------------------------------------------- traps

export interface TrapDef {
  kind: TrapKind;
  name: string;
  blurb: string;
  cost: number;
  dmg: number;
  interval: number;
  slowFactor: number;
  slowTime: number;
  color: string;
  unlockWave: number;
}

export const TRAPS: Record<TrapKind, TrapDef> = {
  spikes: {
    kind: 'spikes',
    name: 'Spike Plate',
    blurb: 'Impales anything that walks on it.',
    cost: 40,
    dmg: 18,
    interval: 1.05,
    slowFactor: 0,
    slowTime: 0,
    color: '#ff6d5e',
    unlockWave: 1,
  },
  shock: {
    kind: 'shock',
    name: 'Shock Floor',
    blurb: 'Zaps and slows the whole tile.',
    cost: 70,
    dmg: 9,
    interval: 0.85,
    slowFactor: 0.4,
    slowTime: 1.2,
    color: '#7ad4ff',
    unlockWave: 3,
  },
};

export const TRAP_ORDER: TrapKind[] = ['spikes', 'shock'];

export function trapStats(kind: TrapKind, level: number): { dmg: number; interval: number; slowFactor: number; slowTime: number } {
  const def = TRAPS[kind];
  const l = Math.max(0, level - 1);
  return {
    dmg: round2(def.dmg * Math.pow(1.4, l)),
    interval: round2(def.interval * Math.pow(0.98, l)),
    slowFactor: def.slowFactor,
    slowTime: def.slowTime,
  };
}

export function trapUpgradeCost(kind: TrapKind, level: number): number {
  return Math.round(TRAPS[kind].cost * 0.9 * Math.pow(1.5, Math.max(0, level - 1)));
}

export function trapSellValue(kind: TrapKind, level: number): number {
  let invested = TRAPS[kind].cost;
  for (let i = 1; i < level; i++) invested += trapUpgradeCost(kind, i);
  return Math.floor(invested * 0.65);
}

// ------------------------------------------------------------------- enemies

export interface EnemyDef {
  kind: EnemyKind;
  name: string;
  hp: number;
  speed: number;
  dps: number;
  gold: number;
  radius: number;
  flying: boolean;
  hpGrowth: number;
  spawnWave: number;
}

export const ENEMIES: Record<EnemyKind, EnemyDef> = {
  walker: {
    kind: 'walker',
    name: 'Shambler',
    hp: 38,
    speed: 36,
    dps: 9,
    gold: 4,
    radius: 15,
    flying: false,
    hpGrowth: 1.185,
    spawnWave: 1,
  },
  runner: {
    kind: 'runner',
    name: 'Stalker',
    hp: 22,
    speed: 64,
    dps: 6,
    gold: 3,
    radius: 12,
    flying: false,
    hpGrowth: 1.16,
    spawnWave: 1,
  },
  brute: {
    kind: 'brute',
    name: 'Brute',
    hp: 135,
    speed: 24,
    dps: 24,
    gold: 13,
    radius: 20,
    flying: false,
    hpGrowth: 1.17,
    spawnWave: 3,
  },
  ghost: {
    kind: 'ghost',
    name: 'Wraith',
    hp: 60,
    speed: 46,
    dps: 11,
    gold: 9,
    radius: 16,
    flying: true,
    hpGrowth: 1.19,
    spawnWave: 4,
  },
  boss: {
    kind: 'boss',
    name: 'Devourer',
    hp: 780,
    speed: 19,
    dps: 48,
    gold: 90,
    radius: 30,
    flying: false,
    hpGrowth: 1.22,
    spawnWave: 5,
  },
};

export function enemyStats(kind: EnemyKind, wave: number): { hp: number; speed: number; dps: number; gold: number; radius: number; flying: boolean } {
  const def = ENEMIES[kind];
  const scale = Math.pow(def.hpGrowth, Math.max(0, wave - 1));
  return {
    hp: Math.round(def.hp * scale),
    speed: def.speed * (1 + Math.min(0.45, (wave - 1) * 0.012)),
    dps: def.dps * (1 + Math.min(1.4, (wave - 1) * 0.045)),
    gold: Math.round(def.gold * (1 + (wave - 1) * 0.04)),
    radius: def.radius,
    flying: def.flying,
  };
}

export function isBossWave(wave: number): boolean {
  return wave > 0 && wave % 5 === 0;
}

export function buildDuration(wave: number): number {
  return Math.max(BUILD_TIME_MIN, BUILD_TIME_BASE - (wave - 1) * 0.9);
}

export function waveReward(wave: number): number {
  return Math.round(28 + wave * 11);
}

/**
 * Composition of a wave: a small early trickle that turns into a mixed,
 * boss-anchored assault. Returned as a flat list so the spawner can space it.
 */
export function waveComposition(wave: number): EnemyKind[] {
  const list: EnemyKind[] = [];
  const total = Math.min(30, 3 + Math.round(wave * 1.7));
  for (let i = 0; i < total; i++) {
    list.push(pickKind(wave, i, total));
  }
  if (isBossWave(wave)) list.push('boss');
  return list;
}

function pickKind(wave: number, i: number, total: number): EnemyKind {
  const r = pseudoRandom(wave * 97 + i * 13 + 7);
  const runnerShare = clamp(0.12 + wave * 0.025, 0, 0.4);
  const bruteShare = wave >= 3 ? clamp(0.06 + wave * 0.012, 0, 0.24) : 0;
  const ghostShare = wave >= 4 ? clamp(0.05 + wave * 0.01, 0, 0.2) : 0;
  // Boss waves open with a light escort instead of a full swarm.
  const scaled = isBossWave(wave) ? 0.6 : 1;
  if (i > total * scaled) return 'walker';
  if (r < bruteShare) return 'brute';
  if (r < bruteShare + ghostShare) return 'ghost';
  if (r < bruteShare + ghostShare + runnerShare) return 'runner';
  return 'walker';
}

/** Deterministic value in [0, 1) so wave layouts are reproducible per wave. */
export function pseudoRandom(seed: number): number {
  const x = Math.sin(seed * 12.9898) * 43758.5453;
  return x - Math.floor(x);
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}
