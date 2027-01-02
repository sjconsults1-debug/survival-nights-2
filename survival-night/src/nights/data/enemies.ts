/** The bestiary. Five silhouettes, five behaviours, one difficulty ladder. */

export type EnemyKind = 'walker' | 'runner' | 'brute' | 'elite' | 'boss';

export interface EnemyDef {
  kind: EnemyKind;
  name: string;
  hp: number;
  /** Tiles per second. */
  speed: number;
  /** Melee damage per hit. */
  damage: number;
  /** Seconds between swings. */
  attackInterval: number;
  /** Reach in tiles. */
  reach: number;
  radius: number;
  /** Collision separation weight: brutes shove, walkers get shoved. */
  mass: number;
  /** Body palette. */
  skin: string;
  cloth: string;
  accent: string;
  /** Sprite scale multiplier. */
  scale: number;
  /** Damage the enemy deals to the base per second while it is attacking it. */
  baseDps: number;
  coins: number;
  score: number;
  /** Minimum night before this kind can appear. */
  fromNight: number;
}

export const ENEMIES: Record<EnemyKind, EnemyDef> = {
  walker: {
    kind: 'walker',
    name: 'Shambler',
    hp: 60,
    speed: 1.55,
    damage: 8,
    attackInterval: 1.15,
    reach: 0.75,
    radius: 0.32,
    mass: 1,
    skin: '#7f9a6b',
    cloth: '#3d3a45',
    accent: '#b6c39a',
    scale: 1,
    baseDps: 6,
    coins: 6,
    score: 10,
    fromNight: 1,
  },
  runner: {
    kind: 'runner',
    name: 'Sprinter',
    hp: 42,
    speed: 3.15,
    damage: 6,
    attackInterval: 0.75,
    reach: 0.7,
    radius: 0.27,
    mass: 0.7,
    skin: '#9a8f5f',
    cloth: '#4a2f36',
    accent: '#e0d39a',
    scale: 0.92,
    baseDps: 5,
    coins: 8,
    score: 15,
    fromNight: 1,
  },
  brute: {
    kind: 'brute',
    name: 'Brute',
    hp: 220,
    speed: 1.05,
    damage: 20,
    attackInterval: 1.7,
    reach: 0.95,
    radius: 0.46,
    mass: 2.4,
    skin: '#6d7a55',
    cloth: '#2f2a33',
    accent: '#c96a5a',
    scale: 1.22,
    baseDps: 14,
    coins: 20,
    score: 40,
    fromNight: 2,
  },
  elite: {
    kind: 'elite',
    name: 'Elite Hunter',
    hp: 150,
    speed: 2.1,
    damage: 14,
    attackInterval: 0.95,
    reach: 0.8,
    radius: 0.34,
    mass: 1.3,
    skin: '#5f7f86',
    cloth: '#1f2c33',
    accent: '#7fe3d4',
    scale: 1.06,
    baseDps: 10,
    coins: 26,
    score: 55,
    fromNight: 3,
  },
  boss: {
    kind: 'boss',
    name: 'Night Stalker',
    hp: 900,
    speed: 1.5,
    damage: 32,
    attackInterval: 1.25,
    reach: 1.35,
    radius: 0.72,
    mass: 4,
    skin: '#4a4450',
    cloth: '#1a1520',
    accent: '#ff5d5d',
    scale: 1.75,
    baseDps: 34,
    coins: 180,
    score: 400,
    fromNight: 3,
  },
};

export const ENEMY_ORDER: EnemyKind[] = ['walker', 'runner', 'brute', 'elite', 'boss'];

/** Health/speed scaling applied per night so the run keeps escalating. */
export function nightScale(night: number): { hp: number; damage: number; speed: number } {
  const n = Math.max(0, night - 1);
  return {
    hp: 1 + 0.16 * n,
    damage: 1 + 0.09 * n,
    speed: 1 + Math.min(0.35, 0.03 * n),
  };
}

/** Which kinds may spawn on a given night. */
export function kindsForNight(night: number): EnemyKind[] {
  return ENEMY_ORDER.filter((kind) => kind !== 'boss' && ENEMIES[kind].fromNight <= night);
}

export const isBossNight = (night: number, bossEvery = 3): boolean => night % bossEvery === 0;
