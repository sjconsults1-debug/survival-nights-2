/**
 * SURVIVAL NIGHTS — hybrid campaign data.
 *
 * Single source of truth for the 15-night campaign, the enemy roster, the six
 * automatic weapon stations and the hazard schedule. Every number here is
 * balance data: systems read it, nothing hard-codes its own copy.
 *
 * The campaign formulas, boss nights, unlock nights and weapon base values are
 * the ones supplied with the hybrid brief. Enemy HP/damage tables are the
 * balancing constants the brief leaves to implementation; they are documented
 * per entry and validated by `tests/hybrid-config.test.ts` and the headless
 * 15-night simulation test.
 */

import type { Rng } from './rng';

// --------------------------------------------------------------------- enemies

export type EnemyId =
  | 'walker'
  | 'runner'
  | 'spitter'
  | 'brute'
  | 'bloater'
  | 'wraith'
  | 'butcher'
  | 'abomination'
  | 'behemoth';

export type BossId = 'butcher' | 'abomination' | 'behemoth';

export type EnemyTrait = 'melee' | 'ranged' | 'explode' | 'blink' | 'boss';

export interface EnemyDef {
  id: EnemyId;
  name: string;
  /** Short description used by the codex/HUD. */
  blurb: string;
  /** Base (night 1) health, before `hpMul`. */
  hp: number;
  /** Tiles per second, before night scaling. */
  speed: number;
  /** Damage per attack on a survivor or a structure. */
  damage: number;
  /** Damage applied to a door per door hit. */
  doorDamage: number;
  /** Seconds between attacks. */
  attackInterval: number;
  /** Fist/strike reach in tiles. */
  reach: number;
  /** Collision radius in tiles. */
  radius: number;
  /** Separation weight: brutes shove, runners get shoved. */
  mass: number;
  /** Gold awarded to the killer. */
  bounty: number;
  /** Score awarded to the killer. */
  score: number;
  /** First night this enemy can appear (never used for bosses). */
  unlockNight: number;
  /** Relative spawn weight inside a night's pool. */
  weight: number;
  traits: EnemyTrait[];
  /** Ranged enemies: projectile range, speed and cooldown. */
  projectile?: { range: number; speed: number; cooldown: number; damage: number; kind: 'spit' | 'bolt' };
  /** Bloater: telegraph then detonate. */
  explode?: { radius: number; damage: number; fuse: number };
  /** Wraith: short blink towards its goal. */
  blink?: { cooldown: number; distance: number };
  /** Boss phases: thresholds (0-1 of max HP) that change behaviour. */
  phases?: { at: number; label: string; speedMul: number; damageMul: number }[];
  /** Sprite tint family for the renderer. */
  colours: { body: string; cloth: string; accent: string };
  /** Sprite scale multiplier. */
  scale: number;
}

/**
 * Roster. HP is intentionally spread over ~5× from walker to brute so weapon
 * stations feel different; boss HP is set so a 6-second focused station kill is
 * never possible before night 5.
 */
export const ENEMIES: Record<EnemyId, EnemyDef> = {
  walker: {
    id: 'walker',
    name: 'Walker',
    blurb: 'Balanced shambler. The baseline of every night.',
    hp: 60,
    speed: 1.5,
    damage: 8,
    doorDamage: 20,
    attackInterval: 1.15,
    reach: 0.8,
    radius: 0.3,
    mass: 1,
    bounty: 8,
    score: 10,
    unlockNight: 1,
    weight: 6,
    traits: ['melee'],
    colours: { body: '#7f9a6b', cloth: '#3d3a45', accent: '#c8d7a4' },
    scale: 1,
  },
  runner: {
    id: 'runner',
    name: 'Runner',
    blurb: 'Fast and fragile; punishes a weak door.',
    hp: 40,
    speed: 3.05,
    damage: 6,
    doorDamage: 12,
    attackInterval: 0.7,
    reach: 0.7,
    radius: 0.26,
    mass: 0.7,
    bounty: 9,
    score: 14,
    unlockNight: 2,
    weight: 5,
    traits: ['melee'],
    colours: { body: '#b0925c', cloth: '#4a2f36', accent: '#ffe6a1' },
    scale: 0.9,
  },
  spitter: {
    id: 'spitter',
    name: 'Spitter',
    blurb: 'Keeps its distance and lobs acid at the door.',
    hp: 55,
    speed: 1.25,
    damage: 9,
    doorDamage: 10,
    attackInterval: 1.9,
    reach: 1,
    radius: 0.28,
    mass: 0.9,
    bounty: 12,
    score: 18,
    unlockNight: 4,
    weight: 4,
    traits: ['ranged'],
    projectile: { range: 5.5, speed: 5.5, cooldown: 2.2, damage: 12, kind: 'spit' },
    colours: { body: '#8fae6a', cloth: '#2f4038', accent: '#c6ff8a' },
    scale: 0.95,
  },
  brute: {
    id: 'brute',
    name: 'Brute',
    blurb: 'Slow, enormous, and built to break doors.',
    hp: 230,
    speed: 1.0,
    damage: 20,
    doorDamage: 65,
    attackInterval: 1.7,
    reach: 1,
    radius: 0.42,
    mass: 2.6,
    bounty: 26,
    score: 40,
    unlockNight: 6,
    weight: 3,
    traits: ['melee'],
    colours: { body: '#8a7a5c', cloth: '#3a3630', accent: '#ffb45c' },
    scale: 1.35,
  },
  bloater: {
    id: 'bloater',
    name: 'Bloater',
    blurb: 'Detonates when it reaches your defences.',
    hp: 150,
    speed: 0.95,
    damage: 22,
    doorDamage: 34,
    attackInterval: 1.6,
    reach: 0.9,
    radius: 0.38,
    mass: 1.6,
    bounty: 22,
    score: 32,
    unlockNight: 8,
    weight: 2.5,
    traits: ['explode'],
    explode: { radius: 1.7, damage: 34, fuse: 0.75 },
    colours: { body: '#9aa860', cloth: '#4a4a2c', accent: '#d6ff5c' },
    scale: 1.2,
  },
  wraith: {
    id: 'wraith',
    name: 'Wraith',
    blurb: 'Blinks through the dark; watch for its tell.',
    hp: 95,
    speed: 2.55,
    damage: 14,
    doorDamage: 16,
    attackInterval: 0.85,
    reach: 0.75,
    radius: 0.27,
    mass: 0.8,
    bounty: 24,
    score: 34,
    unlockNight: 11,
    weight: 2,
    traits: ['blink'],
    blink: { cooldown: 3.4, distance: 2.2 },
    colours: { body: '#9fb8d8', cloth: '#20283a', accent: '#a8e6ff' },
    scale: 1.02,
  },
  butcher: {
    id: 'butcher',
    name: 'The Butcher',
    blurb: 'Boss of night 5. Cleaves doors in two swings.',
    hp: 1500,
    speed: 1.35,
    damage: 34,
    doorDamage: 110,
    attackInterval: 1.25,
    reach: 1.15,
    radius: 0.55,
    mass: 4,
    bounty: 220,
    score: 500,
    unlockNight: 5,
    weight: 0,
    traits: ['melee', 'boss'],
    phases: [
      { at: 1, label: 'Cleaver', speedMul: 1, damageMul: 1 },
      { at: 0.55, label: 'Frenzy', speedMul: 1.25, damageMul: 1.2 },
    ],
    colours: { body: '#b06a5a', cloth: '#40201c', accent: '#ff7b5c' },
    scale: 1.75,
  },
  abomination: {
    id: 'abomination',
    name: 'Abomination',
    blurb: 'Boss of night 10. Spits acid between charges.',
    hp: 2800,
    speed: 1.15,
    damage: 40,
    doorDamage: 140,
    attackInterval: 1.5,
    reach: 1.2,
    radius: 0.62,
    mass: 5,
    bounty: 320,
    score: 900,
    unlockNight: 10,
    weight: 0,
    traits: ['melee', 'ranged', 'boss'],
    projectile: { range: 6.5, speed: 6, cooldown: 2.6, damage: 26, kind: 'spit' },
    phases: [
      { at: 1, label: 'Grasping', speedMul: 1, damageMul: 1 },
      { at: 0.6, label: 'Acid rage', speedMul: 1.15, damageMul: 1.25 },
      { at: 0.25, label: 'Dying fury', speedMul: 1.35, damageMul: 1.5 },
    ],
    colours: { body: '#7fa06a', cloth: '#2a3a24', accent: '#a6ff6a' },
    scale: 2.05,
  },
  behemoth: {
    id: 'behemoth',
    name: 'The Behemoth',
    blurb: 'Boss of night 15. The last thing in the mansion.',
    hp: 4200,
    speed: 1.05,
    damage: 55,
    doorDamage: 190,
    attackInterval: 1.7,
    reach: 1.35,
    radius: 0.7,
    mass: 6,
    bounty: 500,
    score: 1500,
    unlockNight: 15,
    weight: 0,
    traits: ['melee', 'explode', 'boss'],
    explode: { radius: 2.1, damage: 60, fuse: 1.1 },
    phases: [
      { at: 1, label: 'Warden', speedMul: 1, damageMul: 1 },
      { at: 0.66, label: 'Quake', speedMul: 1.12, damageMul: 1.25 },
      { at: 0.33, label: 'Annihilation', speedMul: 1.28, damageMul: 1.55 },
    ],
    colours: { body: '#9a6a52', cloth: '#301c14', accent: '#ff8f4d' },
    scale: 2.5,
  },
};

export const ENEMY_ORDER: EnemyId[] = [
  'walker',
  'runner',
  'spitter',
  'brute',
  'bloater',
  'wraith',
  'butcher',
  'abomination',
  'behemoth',
];

/** Non-boss roster, i.e. everything the wave director may roll normally. */
export const STANDARD_ENEMIES: EnemyId[] = ENEMY_ORDER.filter((id) => !ENEMIES[id].traits.includes('boss'));

export const isBoss = (id: EnemyId): boolean => ENEMIES[id].traits.includes('boss');

// --------------------------------------------------------------------- weapons

export type WeaponId = 'pistol' | 'smg' | 'shotgun' | 'rifle' | 'flame' | 'plasma';

export interface WeaponSpecial {
  /** Pellets per shot (shotgun). */
  pellets?: number;
  /** Extra targets a projectile may pass through (rifle). */
  pierce?: number;
  /** Damage over time applied on hit (flamethrower). */
  burn?: { dps: number; seconds: number };
  /** Area damage on impact (plasma cannon). */
  explode?: { radius: number; falloff: number };
  /** Radians of spread per pellet. */
  spread?: number;
}

export interface WeaponDef {
  id: WeaponId;
  name: string;
  blurb: string;
  /** Damage per projectile before station upgrades. */
  damage: number;
  /**
   * Seconds between shots at station level 1. The brief calls this `rate`;
   * classic shooters call it a cooldown, so the code derives shots per second
   * as `1 / rate` and never mixes the two up.
   */
  rate: number;
  magazine: number;
  reload: number;
  /** Tiles. */
  range: number;
  /** Tiles per second for the projectile. */
  projectileSpeed: number;
  /** Gold cost to install the station. */
  cost: number;
  /** `pickupAmmo`: rounds returned by an ammo crate for this weapon. */
  pickupAmmo: number;
  colour: string;
  special: WeaponSpecial;
}

export const WEAPONS: Record<WeaponId, WeaponDef> = {
  pistol: {
    id: 'pistol',
    name: 'Pistol Nest',
    blurb: 'Free starter. Honest damage, cheap rounds.',
    damage: 20,
    rate: 0.26,
    magazine: 12,
    reload: 0.95,
    range: 12,
    projectileSpeed: 16,
    cost: 0,
    pickupAmmo: 24,
    colour: '#d8dee6',
    special: {},
  },
  smg: {
    id: 'smg',
    name: 'SMG Nest',
    blurb: 'Hoses rounds at close range.',
    damage: 12,
    rate: 0.075,
    magazine: 34,
    reload: 1.4,
    range: 11,
    projectileSpeed: 18,
    cost: 120,
    pickupAmmo: 68,
    colour: '#9fb6cf',
    special: { spread: 0.05 },
  },
  shotgun: {
    id: 'shotgun',
    name: 'Shotgun Nest',
    blurb: 'Seven pellets. Devastating in a doorway.',
    damage: 15,
    rate: 0.72,
    magazine: 6,
    reload: 1.7,
    range: 7,
    projectileSpeed: 14,
    cost: 200,
    pickupAmmo: 18,
    colour: '#c9a06a',
    special: { pellets: 7, spread: 0.16 },
  },
  rifle: {
    id: 'rifle',
    name: 'Marksman Rifle',
    blurb: 'Long range, pierces four bodies.',
    damage: 52,
    rate: 0.36,
    magazine: 10,
    reload: 1.6,
    range: 16,
    projectileSpeed: 26,
    cost: 320,
    pickupAmmo: 20,
    colour: '#b8d8c0',
    special: { pierce: 4 },
  },
  flame: {
    id: 'flame',
    name: 'Flamethrower',
    blurb: 'Short range, burns everything it touches.',
    damage: 7,
    rate: 0.045,
    magazine: 110,
    reload: 2.1,
    range: 4.6,
    projectileSpeed: 7,
    cost: 460,
    pickupAmmo: 220,
    colour: '#e0813c',
    special: { burn: { dps: 9, seconds: 2.4 } },
  },
  plasma: {
    id: 'plasma',
    name: 'Plasma Cannon',
    blurb: 'Slow, heavy, explodes on impact.',
    damage: 95,
    rate: 0.62,
    magazine: 8,
    reload: 1.9,
    range: 13,
    projectileSpeed: 11,
    cost: 700,
    pickupAmmo: 16,
    colour: '#b58cff',
    special: { explode: { radius: 1.9, falloff: 0.5 } },
  },
};

export const WEAPON_ORDER: WeaponId[] = ['pistol', 'smg', 'shotgun', 'rifle', 'flame', 'plasma'];

/** Highest station level a weapon can be upgraded to. */
export const MAX_STATION_LEVEL = 5;

/**
 * Damage multiplier per station level: +28 % of base per level, so a level 5
 * station does 2.12× and never becomes a one-shot machine gun.
 */
export const stationDamageMul = (level: number): number => 1 + 0.28 * (Math.max(1, level) - 1);

/** Fire-rate multiplier per level: +7 % shots per second per level. */
export const stationFireRateMul = (level: number): number => 1 + 0.07 * (Math.max(1, level) - 1);

/** Range multiplier per level: +4 % per level. */
export const stationRangeMul = (level: number): number => 1 + 0.04 * (Math.max(1, level) - 1);

/** Seconds between shots for a station at a level. */
export const stationCooldown = (weapon: WeaponDef, level: number): number =>
  Math.max(0.035, weapon.rate / stationFireRateMul(level));

/** Gold price to take a station from `level` to `level + 1`. */
export const STATION_UPGRADE_COSTS = [45, 85, 145, 230];

export function stationUpgradeCost(level: number): number {
  if (level >= MAX_STATION_LEVEL) return 0;
  return STATION_UPGRADE_COSTS[Math.max(0, Math.min(STATION_UPGRADE_COSTS.length - 1, level - 1))];
}

// ---------------------------------------------------------------------- nights

export const MAX_NIGHTS = 15;

/** Boss night → boss id. The final night's boss gates victory. */
export const BOSS_NIGHTS: Record<number, BossId> = {
  5: 'butcher',
  10: 'abomination',
  15: 'behemoth',
};

export type CampaignMode = 'guard' | 'zombie' | 'lone';

export interface HazardDef {
  night: number;
  id: 'burning' | 'lightning' | 'bloodmoon';
  name: string;
  warning: string;
  /** Seconds between hazard events. */
  interval: number;
  /** Telegraph time before the hazard bites (0 for ambient hazards). */
  telegraph: number;
  /** Tiles of effect radius for zones. */
  radius: number;
  /** Damage per tick to actors caught inside a zone (zones only). */
  damage: number;
  /** Blood moon: enemy bonus while active. */
  buff?: { speedMul: number; damageMul: number };
}

export const HAZARDS: Record<number, HazardDef> = {
  3: {
    night: 3,
    id: 'burning',
    name: 'Burning ground',
    warning: 'The floor is catching fire — watch the embers.',
    interval: 7.5,
    telegraph: 1.1,
    radius: 1.6,
    damage: 14,
  },
  9: {
    night: 9,
    id: 'lightning',
    name: 'Lightning storm',
    warning: 'Storm clouds gather. Lightning will strike the mansion.',
    interval: 5.5,
    telegraph: 0.9,
    radius: 1.2,
    damage: 26,
  },
  12: {
    night: 12,
    id: 'bloodmoon',
    name: 'Blood moon',
    warning: 'A blood moon rises — the dead grow stronger.',
    interval: 0,
    telegraph: 0,
    radius: 0,
    damage: 0,
    buff: { speedMul: 1.15, damageMul: 1.15 },
  },
};

export interface NightConfig {
  night: number;
  /** Seconds the night lasts. */
  duration: number;
  /** Seconds between spawn beats. */
  interval: number;
  /** Enemies per spawn beat. */
  group: number;
  /** Cap of simultaneously alive enemies. */
  maxAlive: number;
  hpMul: number;
  dmgMul: number;
  /** Weighted pool of standard enemies for this night. */
  pool: { id: EnemyId; weight: number }[];
  boss?: BossId;
  hazard?: HazardDef;
}

/**
 * The campaign curve from the brief. `mode` only tweaks length/pressure, so the
 * same table serves Night Guard (default), Zombie Survival and Lone Survivor.
 */
export function nightConfig(night: number, mode: CampaignMode = 'guard'): NightConfig {
  const n = Math.max(1, Math.min(MAX_NIGHTS, Math.floor(night)));
  const modeMultiplier = mode === 'guard' ? 0.9 : mode === 'zombie' ? 1.05 : 1;
  const duration = 38 + n * 3;
  const interval = Math.max(0.32, (1.5 - n * 0.075) / modeMultiplier);
  const group = 1 + Math.floor(n / 4);
  const maxAlive = Math.round((16 + n * 4) * modeMultiplier);
  const hpMul = 1 + 0.11 * (n - 1);
  const dmgMul = 1 + 0.06 * (n - 1);
  const pool = STANDARD_ENEMIES.filter((id) => ENEMIES[id].unlockNight <= n).map((id) => ({
    id,
    // Later nights lean on the tougher half of the roster.
    weight: ENEMIES[id].weight * (1 + 0.12 * Math.max(0, n - ENEMIES[id].unlockNight)),
  }));
  const config: NightConfig = { night: n, duration, interval, group, maxAlive, hpMul, dmgMul, pool };
  const boss = BOSS_NIGHTS[n];
  if (boss) config.boss = boss;
  const hazard = HAZARDS[n];
  if (hazard) config.hazard = hazard;
  return config;
}

/** Relative time (0-1 through the night) at which the boss appears. */
export const BOSS_INTRO_FRACTION = 0.28;

/** Night the supplied enemy roster unlocks something, for the HUD/codex. */
export function unlockedOn(night: number): EnemyId[] {
  return ENEMY_ORDER.filter((id) => ENEMIES[id].unlockNight === night && !isBoss(id));
}

/** Weighted pick from a night's pool. Never returns a boss. */
export function pickEnemy(config: NightConfig, rng: Rng): EnemyId {
  const pool = config.pool.filter((entry) => entry.weight > 0);
  const total = pool.reduce((sum, entry) => sum + entry.weight, 0);
  if (total <= 0) return 'walker';
  let roll = rng() * total;
  for (const entry of pool) {
    roll -= entry.weight;
    if (roll <= 0) return entry.id;
  }
  return pool[pool.length - 1].id;
}

/** Scaled base stats for an enemy spawned on `night`. */
export function scaledStats(id: EnemyId, night: number): { hp: number; damage: number; doorDamage: number; speed: number } {
  const def = ENEMIES[id];
  const config = nightConfig(night);
  // Boss stats already carry their own escalation, so they only take the night-1
  // multiplier to keep nights 5/10/15 distinct without double-scaling.
  const hpMul = isBoss(id) ? 1 : config.hpMul;
  const dmgMul = isBoss(id) ? 1 : config.dmgMul;
  return {
    hp: Math.round(def.hp * hpMul),
    damage: Math.round(def.damage * dmgMul),
    doorDamage: Math.round(def.doorDamage * dmgMul),
    speed: def.speed * (1 + Math.min(0.2, 0.015 * (night - 1))),
  };
}
