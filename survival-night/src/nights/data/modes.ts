/**
 * The three game modes and the ability tree. Mode rules live in `sim/game.ts`,
 * but every number that shapes a run is here.
 */

import type { ModeId } from '../core/storage';

export interface ModeDef {
  id: ModeId;
  title: string;
  tagline: string;
  brief: string;
  bullets: string[];
  /** Map size in tiles. */
  width: number;
  height: number;
  /** Nights to survive before the run is won. */
  nights: number;
  /** Enemies in night 1. */
  baseWave: number;
  /** Extra enemies per night. */
  waveGrowth: number;
  /** Multiplier on enemy spawn count. */
  spawnMul: number;
  bossEvery: number;
  /** Night Guard: the base the horde walks towards. */
  hasBase: boolean;
  /** Zombie Survival: day/night cycle, supplies and loot. */
  hasDayNight: boolean;
  hasResources: boolean;
  /** Day phase length in seconds (mode 2). */
  dayLength: number;
  nightLength: number;
  /** Seconds of calm at the start of a run. */
  grace: number;
  accent: string;
}

export const MODES: Record<ModeId, ModeDef> = {
  lone: {
    id: 'lone',
    title: 'Lone Survivor',
    tagline: 'One survivor. Ten nights. No rescue.',
    brief:
      'Hold a ruined plaza against escalating waves. Spend coins between nights on weapons and abilities, and put down the Night Stalker that arrives every third night.',
    bullets: ['Solo arena defence', '10 nights, boss every 3rd', 'Shop between waves'],
    width: 30,
    height: 30,
    nights: 10,
    baseWave: 5,
    waveGrowth: 3,
    spawnMul: 1,
    bossEvery: 3,
    hasBase: false,
    hasDayNight: false,
    hasResources: false,
    dayLength: 0,
    nightLength: 0,
    grace: 3,
    accent: '#7fe3d4',
  },
  zombie: {
    id: 'zombie',
    title: 'Zombie Survival',
    tagline: 'Scavenge the dead city. Live through the dark.',
    brief:
      'Explore a large ruined district, loot supply crates for coins and ammunition, and survive the nights when the horde comes out. Bring home eight supplies to call it a win.',
    bullets: ['Open explorable map', 'Loot, day/night cycle', 'Survive 4 nights'],
    width: 44,
    height: 44,
    nights: 4,
    baseWave: 4,
    waveGrowth: 2,
    spawnMul: 1.15,
    bossEvery: 4,
    hasBase: false,
    hasDayNight: true,
    hasResources: true,
    dayLength: 34,
    nightLength: 46,
    grace: 4,
    accent: '#c9e36a',
  },
  guard: {
    id: 'guard',
    title: 'Night Guard',
    tagline: 'The base falls, you fall.',
    brief:
      'Fortify the generator at the centre of the camp. Build barricades, spikes and automatic turrets with scavenged coins, and keep the base standing for eight nights.',
    bullets: ['Defend a central base', 'Build barricades and turrets', '8 nights, base HP matters'],
    width: 32,
    height: 32,
    nights: 8,
    baseWave: 6,
    waveGrowth: 4,
    spawnMul: 1.25,
    bossEvery: 4,
    hasBase: true,
    hasDayNight: false,
    hasResources: true,
    dayLength: 0,
    nightLength: 0,
    grace: 6,
    accent: '#ffb45c',
  },
};

export const MODE_ORDER: ModeId[] = ['lone', 'zombie', 'guard'];

/** Supplies needed to win Zombie Survival. */
export const SUPPLIES_TO_WIN = 8;

// ------------------------------------------------------------------ abilities

export type AbilityId = 'vitality' | 'endurance' | 'swiftness' | 'marksman';

export interface AbilityDef {
  id: AbilityId;
  name: string;
  blurb: string;
  baseCost: number;
  maxLevel: number;
  /** Human-readable effect per level. */
  perLevel: string;
}

export const ABILITIES: Record<AbilityId, AbilityDef> = {
  vitality: {
    id: 'vitality',
    name: 'Vitality',
    blurb: 'Thicker hide. More maximum health.',
    baseCost: 120,
    maxLevel: 5,
    perLevel: '+18 max HP',
  },
  endurance: {
    id: 'endurance',
    name: 'Endurance',
    blurb: 'A bigger stamina pool before you have to walk.',
    baseCost: 100,
    maxLevel: 5,
    perLevel: '+20 max stamina',
  },
  swiftness: {
    id: 'swiftness',
    name: 'Swiftness',
    blurb: 'Quicker on your feet, in and out of a sprint.',
    baseCost: 140,
    maxLevel: 5,
    perLevel: '+6 % move speed',
  },
  marksman: {
    id: 'marksman',
    name: 'Marksman',
    blurb: 'Every weapon hits harder.',
    baseCost: 160,
    maxLevel: 5,
    perLevel: '+8 % weapon damage',
  },
};

export const ABILITY_ORDER: AbilityId[] = ['vitality', 'endurance', 'swiftness', 'marksman'];

export const abilityCost = (def: AbilityDef, level: number): number =>
  Math.round(def.baseCost * Math.pow(1.6, Math.max(0, level)));

/** Effects of the ability tree at its current levels. */
export function abilityEffects(levels: Record<AbilityId, number>): {
  maxHp: number;
  maxStamina: number;
  speed: number;
  damage: number;
} {
  return {
    maxHp: 100 + 18 * (levels.vitality ?? 0),
    maxStamina: 100 + 20 * (levels.endurance ?? 0),
    speed: 1 + 0.06 * (levels.swiftness ?? 0),
    damage: 0.08 * (levels.marksman ?? 0),
  };
}

// ------------------------------------------------------------------ structures

export type StructureId = 'barricade' | 'spikes' | 'turret';

export interface StructureDef {
  id: StructureId;
  name: string;
  blurb: string;
  price: number;
  hp: number;
  /** Turrets only. */
  damage: number;
  range: number;
  fireRate: number;
  /** Barricades and spikes slow or damage attackers. */
  slow: number;
  contactDamage: number;
}

export const STRUCTURES: Record<StructureId, StructureDef> = {
  barricade: {
    id: 'barricade',
    name: 'Barricade',
    blurb: 'A wall of scrap that soaks up the horde.',
    price: 60,
    hp: 320,
    damage: 0,
    range: 0,
    fireRate: 0,
    slow: 0.45,
    contactDamage: 0,
  },
  spikes: {
    id: 'spikes',
    name: 'Spike Strip',
    blurb: 'Tears at anything that walks over it.',
    price: 90,
    hp: 160,
    damage: 9,
    range: 0.9,
    fireRate: 1.2,
    slow: 0.25,
    contactDamage: 9,
  },
  turret: {
    id: 'turret',
    name: 'Auto Turret',
    blurb: 'Fires on its own. The backbone of any defence.',
    price: 240,
    hp: 220,
    damage: 16,
    range: 6.5,
    fireRate: 2.4,
    slow: 0,
    contactDamage: 0,
  },
};

export const STRUCTURE_ORDER: StructureId[] = ['barricade', 'spikes', 'turret'];

// ------------------------------------------------------------------- supplies

export type SupplyKind = 'medkit' | 'ammo';

export const SUPPLY_PRICES: Record<SupplyKind, number> = { medkit: 70, ammo: 45 };
