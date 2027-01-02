/**
 * Every balance number, name and colour in the game lives here so the whole
 * design can be retuned (or replaced by the real game's values) in one place.
 * Values marked "spec" come from the reference video; the rest are proposed
 * balance for the web version.
 */

import {
  MAX_STATION_LEVEL,
  WEAPONS,
  stationCooldown,
  stationDamageMul,
  stationRangeMul,
  stationUpgradeCost,
} from './HybridConfig';

export const TILE = 30;
export const SIM_STEP = 1 / 20; // fixed simulation update (§19)
export const VIEW = { width: 420, height: 760 };

export const PALETTE = {
  background: '#06070a',
  void: '#040507',
  corridor: '#2a2a27',
  corridorAlt: '#32322d',
  roomFloor: '#38443c',
  roomFloorAlt: '#3f4d44',
  roomLight: 'rgba(150, 210, 170, 0.06)',
  wall: '#16181c',
  wallTop: '#22262c',
  wallEdge: '#07080a',
  outline: '#05060a',
  gold: '#d9a441',
  goldDark: '#8a6420',
  energy: '#59b8ff',
  shard: '#b98bf0',
  green: '#6fe08b',
  red: '#e0464b',
  redDark: '#7b1f24',
  shield: '#4f9de8',
  repair: '#5fd07a',
  panel: '#11131a',
  panelEdge: '#2a2d38',
  text: '#e8e2d2',
  textDim: '#9b968a',
  selected: '#6fe08b',
  hpBack: '#1b1d22',
  blood: '#8d2027',
} as const;

// ---------------------------------------------------------------------------
// Players
// ---------------------------------------------------------------------------

export const PLAYER_COUNT = 6;

export const PLAYER = {
  name: 'You',
  hp: 100,
  radius: 0.33,
  speed: 4.2,
  runSpeed: 6.2,
  acceleration: 26,
  /** Gold the player starts with so the first tower is affordable (spec: Ballista I = 8). */
  startingGold: 60,
  startingEnergy: 0,
  startingShards: 0,
} as const;

/**
 * Bot behaviour tuning. Bots are survivors, not chess engines: they walk at a
 * believable speed, take a moment to react and give up on an unreachable goal.
 * All distances are tiles, all times are seconds of simulation.
 */
export const BOT = {
  /** Walk speed. Slightly below PLAYER.speed so the human always feels quicker. */
  speed: 3.6,
  /** Collision radius used for bot bodies (same as the human). */
  radius: 0.33,
  /** How close to a goal cell counts as "arrived". */
  arriveRadius: 0.3,
  /** Seconds without measurable progress before RECOVER kicks in. */
  stuckLimit: 2.5,
  /** How long a bot will wait for a walk goal before acting from where it is. */
  patience: 4,
  /** Health ratio that makes a bot flee a breached room. */
  escapeHealth: 0.5,
  /** Minimum gap (tiles) a bot keeps between a build cell and its own body. */
  buildClearance: 1.2,
  /** How many route plans may fail in a row before RECOVER. */
  planFailures: 2,
  /** Seconds a bot stays in RECOVER before it starts working again. */
  recoverHold: 0.8,
} as const;

export interface PlayerNameDef {
  name: string;
  skin: string;
  hair: string;
  cloth: string;
  trim: string;
  /** 0-5: bowl, long, bun, ponytail, spikes, beanie. */
  hairStyle: number;
  /** 0-2: scarf, apron, belt. */
  outfit: number;
}

/** Original survivor cast (the reference roster is not copied). */
export const SURVIVORS: PlayerNameDef[] = [
  {
    name: 'You',
    skin: '#e7bf9f',
    hair: '#2a1a14',
    cloth: '#2f6f76',
    trim: '#b5423f',
    hairStyle: 0,
    outfit: 0,
  },
  {
    name: 'Corvin',
    skin: '#d9b394',
    hair: '#3c2a1d',
    cloth: '#5b4a7a',
    trim: '#d9a441',
    hairStyle: 1,
    outfit: 2,
  },
  {
    name: 'Marrow',
    skin: '#c9a78d',
    hair: '#1d1a17',
    cloth: '#7a4340',
    trim: '#8fb0c8',
    hairStyle: 2,
    outfit: 1,
  },
  {
    name: 'Vesper',
    skin: '#e3c3a6',
    hair: '#6b3a2a',
    cloth: '#3f5b4a',
    trim: '#c9a35c',
    hairStyle: 3,
    outfit: 0,
  },
  {
    name: 'Lumen',
    skin: '#eccdb0',
    hair: '#d7c9a8',
    cloth: '#40566f',
    trim: '#e0e5ec',
    hairStyle: 4,
    outfit: 1,
  },
  {
    name: 'Ash',
    skin: '#bfa08c',
    hair: '#221d24',
    cloth: '#4a3f52',
    trim: '#8d2027',
    hairStyle: 5,
    outfit: 2,
  },
];

// ---------------------------------------------------------------------------
// Beds (gold generation) — spec §6
// ---------------------------------------------------------------------------

export interface BedLevel {
  id: string;
  name: string;
  /** Gold per second. */
  income: number;
  /** Cost in gold to reach this level from the previous one. */
  upgradeCost: number;
  /** Door level required before this bed can be built/upgraded. */
  requiresDoorLevel: number;
}

export const BED_LEVELS: BedLevel[] = [
  { id: 'damp', name: 'Damp Cot', income: 2, upgradeCost: 0, requiresDoorLevel: 1 },
  { id: 'rusty', name: 'Rusty Cot', income: 4, upgradeCost: 25, requiresDoorLevel: 2 },
  { id: 'torn', name: 'Torn Bed', income: 8, upgradeCost: 60, requiresDoorLevel: 2 },
  { id: 'standard', name: 'Standard Bed', income: 16, upgradeCost: 120, requiresDoorLevel: 3 },
  { id: 'premium', name: 'Premium Comfort Bed', income: 32, upgradeCost: 200, requiresDoorLevel: 4 },
  { id: 'royal', name: 'Royal Dream Bed', income: 64, upgradeCost: 400, requiresDoorLevel: 5 },
];

// ---------------------------------------------------------------------------
// Doors — spec §7
// ---------------------------------------------------------------------------

export interface DoorLevel {
  name: string;
  hp: number;
  upgradeCost: number;
}

export const DOOR_LEVELS: DoorLevel[] = [
  { name: 'Basic Door', hp: 500, upgradeCost: 0 },
  { name: 'Iron Door II', hp: 1200, upgradeCost: 100 },
  { name: 'Iron Door III', hp: 2500, upgradeCost: 250 },
  { name: 'Reinforced Door', hp: 5000, upgradeCost: 600 },
  { name: 'Advanced Security Door', hp: 10000, upgradeCost: 1500 },
];

// ---------------------------------------------------------------------------
// Buildings — spec §8, §9, §10, §11
// ---------------------------------------------------------------------------

export type TowerId =
  // Automatic weapon stations (hybrid campaign).
  | 'pistol'
  | 'smg'
  | 'shotgun'
  | 'rifle'
  | 'flame'
  | 'plasma'
  // Legacy support buildings, still valid to place and upgrade.
  | 'ballista'
  | 'cannon'
  | 'moon'
  | 'repairBench'
  | 'radar'
  | 'scripture'
  | 'devilsBook'
  | 'mimic'
  | 'aegis'
  | 'spiderNet';

export type BuildCategory = 'Basics' | 'Earn Gold' | 'High Tech' | 'Cool Tech' | 'Workshop';

export interface TowerLevelDef {
  name: string;
  /** Damage per shot (0 for non-combat buildings). */
  damage: number;
  /** Range in tiles (0 for non-combat buildings). */
  range: number;
  fireRate: number;
  upgradeCost: number;
}

export interface TowerDef {
  id: TowerId;
  name: string;
  category: BuildCategory;
  description: string;
  /** Gold cost; 0 means it is paid for with energy. */
  goldCost: number;
  energyCost: number;
  levelRequiresDoor: number;
  /** Technology requirement: another building that must already exist. */
  requiresBuilding?: TowerId;
  levels: TowerLevelDef[];
}

const BASE_TOWERS: Record<Exclude<TowerId, StationId>, TowerDef> = {
  ballista: {
    id: 'ballista',
    name: 'Ballista',
    category: 'Basics',
    description: 'Automatic bolts. Reliable damage at short range.',
    goldCost: 8,
    energyCost: 0,
    levelRequiresDoor: 1,
    levels: [
      { name: 'Ballista I', damage: 4, range: 4, fireRate: 1.1, upgradeCost: 16 },
      { name: 'Ballista II', damage: 8, range: 4.5, fireRate: 1.2, upgradeCost: 40 },
      { name: 'Ballista III', damage: 16, range: 5, fireRate: 1.3, upgradeCost: 90 },
    ],
  },
  cannon: {
    id: 'cannon',
    name: 'Cannon',
    category: 'Basics',
    description: 'Heavy shells. Needs Moon Energy before it can be built.',
    goldCost: 120,
    energyCost: 0,
    levelRequiresDoor: 2,
    requiresBuilding: 'moon',
    levels: [
      { name: 'Cannon I', damage: 32, range: 5, fireRate: 0.7, upgradeCost: 176 },
      { name: 'Cannon II', damage: 64, range: 6, fireRate: 0.8, upgradeCost: 320 },
    ],
  },
  moon: {
    id: 'moon',
    name: 'Moon Energy',
    category: 'Earn Gold',
    description: 'Condenses dream light into energy for advanced workshops.',
    goldCost: 200,
    energyCost: 0,
    levelRequiresDoor: 1,
    levels: [
      { name: 'Moon Energy I', damage: 0, range: 0, fireRate: 0, upgradeCost: 400 },
      { name: 'Moon Energy II', damage: 0, range: 0, fireRate: 0, upgradeCost: 0 },
    ],
  },
  repairBench: {
    id: 'repairBench',
    name: 'Repair Bench',
    category: 'Workshop',
    description: 'Slowly rebuilds your door without you lifting a finger.',
    goldCost: 0,
    energyCost: 64,
    levelRequiresDoor: 1,
    levels: [
      { name: 'Repair Bench I', damage: 0, range: 0, fireRate: 0, upgradeCost: 120 },
      { name: 'Repair Bench II', damage: 0, range: 0, fireRate: 0, upgradeCost: 0 },
    ],
  },
  radar: {
    id: 'radar',
    name: 'Defence Radar',
    category: 'High Tech',
    description: 'Turret range +50% while it stands.',
    goldCost: 0,
    energyCost: 150,
    levelRequiresDoor: 1,
    requiresBuilding: 'moon',
    levels: [{ name: 'Defence Radar', damage: 0, range: 0, fireRate: 0, upgradeCost: 0 }],
  },
  scripture: {
    id: 'scripture',
    name: 'Scripture',
    category: 'High Tech',
    description: 'Turret attack speed +50%.',
    goldCost: 0,
    energyCost: 150,
    levelRequiresDoor: 1,
    requiresBuilding: 'moon',
    levels: [{ name: 'Scripture', damage: 0, range: 0, fireRate: 0, upgradeCost: 0 }],
  },
  devilsBook: {
    id: 'devilsBook',
    name: "Devil's Book",
    category: 'High Tech',
    description: 'Turrets fire faster the closer the Dream Hunter gets.',
    goldCost: 0,
    energyCost: 220,
    levelRequiresDoor: 1,
    requiresBuilding: 'moon',
    levels: [{ name: "Devil's Book", damage: 0, range: 0, fireRate: 0, upgradeCost: 0 }],
  },
  mimic: {
    id: 'mimic',
    name: 'Mimic',
    category: 'Cool Tech',
    description: 'Cheap chest that turns into a random building once placed.',
    goldCost: 10,
    energyCost: 0,
    levelRequiresDoor: 1,
    levels: [{ name: 'Mimic', damage: 0, range: 0, fireRate: 0, upgradeCost: 0 }],
  },
  aegis: {
    id: 'aegis',
    name: 'Aegis',
    category: 'Cool Tech',
    description: 'Door plating and a longer shield.',
    goldCost: 0,
    energyCost: 180,
    levelRequiresDoor: 1,
    requiresBuilding: 'moon',
    levels: [{ name: 'Aegis', damage: 0, range: 0, fireRate: 0, upgradeCost: 0 }],
  },
  spiderNet: {
    id: 'spiderNet',
    name: 'Spider Net',
    category: 'Workshop',
    description: 'Webs the corridor: the Dream Hunter crawls near your door.',
    goldCost: 0,
    energyCost: 120,
    levelRequiresDoor: 1,
    requiresBuilding: 'moon',
    levels: [{ name: 'Spider Net', damage: 0, range: 6, fireRate: 0, upgradeCost: 0 }],
  },
};

// ---------------------------------------------------------------------------
// Weapon stations — six automatic defences from the hybrid brief.
// The per-level numbers are derived from `HybridConfig` so balance lives in one
// place: damage ×(1+0.28(L-1)), fire rate ×(1+0.07(L-1)), range ×(1+0.04(L-1)).
// ---------------------------------------------------------------------------

export const STATION_IDS = ['pistol', 'smg', 'shotgun', 'rifle', 'flame', 'plasma'] as const;

export type StationId = (typeof STATION_IDS)[number];

const stationTowers = {} as Record<StationId, TowerDef>;
for (const id of STATION_IDS) {
  const weapon = WEAPONS[id];
  const levels: TowerLevelDef[] = [];
  for (let level = 1; level <= MAX_STATION_LEVEL; level += 1) {
    levels.push({
      name: `${weapon.name} ${'I'.repeat(level)}`,
      damage: Math.round(weapon.damage * stationDamageMul(level) * 10) / 10,
      range: Math.round(weapon.range * stationRangeMul(level) * 100) / 100,
      fireRate: Math.round((1 / stationCooldown(weapon, level)) * 1000) / 1000,
      upgradeCost: level < MAX_STATION_LEVEL ? stationUpgradeCost(level) : 0,
    });
  }
  stationTowers[id as StationId] = {
    id,
    name: weapon.name,
    category: 'Basics',
    description: weapon.blurb,
    goldCost: weapon.cost,
    energyCost: 0,
    levelRequiresDoor: 1,
    levels,
  };
}
/** Every building the game knows: legacy support buildings + the six stations. */
export const TOWERS: Record<TowerId, TowerDef> = { ...BASE_TOWERS, ...stationTowers };

export const TOWER_ORDER: TowerId[] = [
  ...STATION_IDS,
  'ballista',
  'cannon',
  'moon',
  'repairBench',
  'radar',
  'scripture',
  'devilsBook',
  'mimic',
  'aegis',
  'spiderNet',
];

export const MOON_ENERGY_PER_SECOND = [2, 4];

/** Buildings a Mimic can become, and the weights used to pick one. */
export const MIMIC_TABLE: { id: TowerId; weight: number; level: number }[] = [
  { id: 'ballista', weight: 40, level: 1 },
  { id: 'moon', weight: 15, level: 1 },
  { id: 'repairBench', weight: 20, level: 1 },
  { id: 'radar', weight: 12, level: 1 },
  { id: 'scripture', weight: 13, level: 1 },
];

// ---------------------------------------------------------------------------
// Combat modifiers — spec §11
// ---------------------------------------------------------------------------

export const MODIFIERS = {
  radarRangeBonus: 0.5,
  scriptureFireRateBonus: 0.5,
  devilsBookMaxBonus: 0.8,
  devilsBookFullBonusRange: 5,
  repairBenchHpPerSecond: 25,
  spiderNetSlow: 0.35,
  spiderNetRange: 6,
  aegisDoorReduction: 0.15,
  aegisShieldBonus: 0.5,
  /** Projectile travel speed in tiles per second (visual + travel time). */
  projectileSpeed: 14,
} as const;

export const REPAIR = {
  /** HP restored by one Fix press. */
  amount: 420,
  /** The repair is applied over this many seconds (a channel, not an instant heal). */
  duration: 4,
  cooldown: 18,
} as const;

export const SHIELD = {
  duration: 6,
  cooldown: 40,
  /** Door + player damage multiplier while active. */
  damageMultiplier: 0.2,
} as const;

// ---------------------------------------------------------------------------
// Dream Hunter — spec §12
// ---------------------------------------------------------------------------

export const MONSTER = {
  name: 'Dream Hunter',
  baseHp: 900,
  hpPerLevel: 450,
  baseDoorDamage: 55,
  doorDamagePerLevel: 18,
  /**
   * Door damage also scales with the door's own health pool, so an upgraded
   * door never becomes unbreakable for a low-level hunter: about 22 blows
   * (≈31 s of hammering) at any tier before level scaling speeds it up.
   */
  doorDamageFraction: 0.045,
  basePlayerDamage: 14,
  playerDamagePerLevel: 4,
  attackInterval: 1.4,
  minAttackInterval: 0.55,
  speed: 2.6,
  speedPerLevel: 0.18,
  /** Seconds of door beating before it gives up and hunts elsewhere. */
  patrolSeconds: 42,
  /** A door this close to breaking is worth staying for (patrol time doubles). */
  finishThreshold: 0.25,
  /** Chance the hunter ignores the "least recently hunted" rule and wanders. */
  wanderChance: 0.3,
  /**
   * Seconds at the start of the night during which the hunter will not target
   * the human survivor, giving them time to build their first defence.
   */
  humanGrace: 60,
  /**
   * Seconds before the hunter loses interest in its current victim and picks
   * another room. Without this a single repairing survivor can hold one door
   * forever and nobody ever gets eliminated.
   */
  targetRotate: 50,
  /** After escaping it heals to this fraction of max HP and gains a level. */
  escapeHealFraction: 0.5,
  /** Escape when its health drops below this fraction. */
  fleeThreshold: 0.22,
  rewardGold: 120,
  rewardShards: 2,
  /** Dream portal at the west end of the main corridor. */
  portal: { x: 2, y: 16 },
  /** From this level the hunter can channel a curse at a door. */
  castFromLevel: 2,
  /** Seconds between curses once unlocked. */
  castEvery: 11,
  /** Seconds the curse takes to channel (telegraphed, interruptible by a stun). */
  castDuration: 1.2,
  /** Bonus damage the curse adds to the next swing. */
  castBonusDamage: 45,
} as const;

export function monsterStats(level: number): {
  maxHp: number;
  doorDamage: number;
  playerDamage: number;
  attackInterval: number;
  speed: number;
} {
  const step = Math.max(0, level - 1);
  return {
    maxHp: MONSTER.baseHp + MONSTER.hpPerLevel * step,
    doorDamage: MONSTER.baseDoorDamage + MONSTER.doorDamagePerLevel * step,
    playerDamage: MONSTER.basePlayerDamage + MONSTER.playerDamagePerLevel * step,
    attackInterval: Math.max(MONSTER.minAttackInterval, MONSTER.attackInterval - 0.1 * step),
    speed: MONSTER.speed + MONSTER.speedPerLevel * step,
  };
}

// ---------------------------------------------------------------------------
// Dream Shop — spec §16
// ---------------------------------------------------------------------------

export type ShopItemId =
  | 'exorcismBell'
  | 'vampireStatue'
  | 'refrigerator'
  | 'atm'
  | 'spiderNet'
  | 'aegis'
  | 'repairBench';

export interface ShopItemDef {
  id: ShopItemId;
  name: string;
  description: string;
  price: number;
  category: 'High Tech' | 'Cool Tech' | 'Workshop';
}

export const SHOP_ITEMS: ShopItemDef[] = [
  {
    id: 'exorcismBell',
    name: 'Exorcism Bell',
    description: '25% chance to stun the Dream Hunter each time it strikes your door.',
    price: 20,
    category: 'Cool Tech',
  },
  {
    id: 'vampireStatue',
    name: 'Vampire Statue',
    description: 'Reflects 25% of the damage it deals to your door back at it.',
    price: 50,
    category: 'High Tech',
  },
  {
    id: 'refrigerator',
    name: 'Refrigerator',
    description: 'Chills the hunter: its attacks on your door are 25% slower.',
    price: 30,
    category: 'Workshop',
  },
  {
    id: 'atm',
    name: 'ATM',
    description: 'Earns 6 gold every time the Dream Hunter hits your door.',
    price: 10,
    category: 'Workshop',
  },
  {
    id: 'spiderNet',
    name: 'Spider Net',
    description: 'Webs the corridor: the hunter moves 35% slower near your room.',
    price: 50,
    category: 'Workshop',
  },
  {
    id: 'aegis',
    name: 'Aegis',
    description: 'Door takes 15% less damage and your shield lasts 50% longer.',
    price: 50,
    category: 'High Tech',
  },
  {
    id: 'repairBench',
    name: 'Repair Bench',
    description: 'Unlocks the repair bench building in the workshop.',
    price: 10,
    category: 'Workshop',
  },
];

export const SHOP_EFFECTS = {
  exorcismBellChance: 0.25,
  exorcismBellStun: 2,
  vampireReflect: 0.25,
  refrigeratorAttackSlow: 0.25,
  atmGold: 6,
  spiderNetSlow: 0.35,
  aegisDoorReduction: 0.15,
  aegisShieldBonus: 0.5,
} as const;

// ---------------------------------------------------------------------------
// Match — spec §20
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Bot difficulty — spec §5 (Easy / Medium / Hard / Expert)
// ---------------------------------------------------------------------------

export type Difficulty = 'easy' | 'medium' | 'hard' | 'expert';

export interface DifficultyDef {
  id: Difficulty;
  label: string;
  blurb: string;
  /** Seconds between a bot's decisions. */
  thinkInterval: number;
  /** Door health ratio at which a bot spends its Fix channel. */
  repairAt: number;
  /** Multiplier on the gold a bot keeps back for its next door upgrade. */
  reserveFactor: number;
  /** Ballistas the bot insists on having before anything else. */
  minTurrets: number;
  /** How many ballistas the bot will build. */
  maxTurrets: number;
  /** Door level it aims for before spending on turrets/tech. */
  doorTarget: number;
  /** 0-1: how eagerly it buys energy tech once a Moon well exists. */
  techEagerness: number;
  /** 0-1: chance per decision to spend dream shards. */
  shopEagerness: number;
  /** Uses the Shield ability when its door is close to breaking. */
  usesShield: boolean;
  /**
   * Dream Hunter level when the night begins. Difficulty has to change the
   * threat, not just the bots, or a passive player never feels it.
   */
  hunterLevel: number;
  /** Multiplier on the Dream Hunter's gold reward at this difficulty. */
  hunterReward: number;
}

export const DIFFICULTIES: Record<Difficulty, DifficultyDef> = {
  easy: {
    id: 'easy',
    label: 'Easy',
    blurb: 'Slow decisions, basic upgrades, thin defences.',
    thinkInterval: 3.2,
    repairAt: 0.35,
    reserveFactor: 0.6,
    minTurrets: 1,
    maxTurrets: 2,
    doorTarget: 2,
    techEagerness: 0.2,
    shopEagerness: 0.1,
    usesShield: false,
    hunterLevel: 1,
    hunterReward: 1,
  },
  medium: {
    id: 'medium',
    label: 'Medium',
    blurb: 'Balanced income and defence, repairs under attack.',
    thinkInterval: 2.0,
    repairAt: 0.6,
    reserveFactor: 1,
    minTurrets: 2,
    maxTurrets: 4,
    doorTarget: 3,
    techEagerness: 0.55,
    shopEagerness: 0.35,
    usesShield: false,
    hunterLevel: 1,
    hunterReward: 1.15,
  },
  hard: {
    id: 'hard',
    label: 'Hard',
    blurb: 'Saves for key upgrades, reacts quickly to danger.',
    thinkInterval: 1.3,
    repairAt: 0.75,
    reserveFactor: 1.15,
    minTurrets: 2,
    maxTurrets: 5,
    doorTarget: 4,
    techEagerness: 0.8,
    shopEagerness: 0.6,
    usesShield: true,
    hunterLevel: 2,
    hunterReward: 1.3,
  },
  expert: {
    id: 'expert',
    label: 'Expert',
    blurb: 'Optimises spending, stacks defensive technology, anticipates attacks.',
    thinkInterval: 0.9,
    repairAt: 0.85,
    reserveFactor: 1.25,
    minTurrets: 3,
    maxTurrets: 6,
    doorTarget: 5,
    techEagerness: 1,
    shopEagerness: 0.85,
    usesShield: true,
    hunterLevel: 3,
    hunterReward: 1.5,
  },
};

export const DIFFICULTY_ORDER: Difficulty[] = ['easy', 'medium', 'hard', 'expert'];

export const MATCH = {
  /** Seconds before the Dream Hunter first appears. */
  countdown: 21,
  /** Shards awarded for each survivor that is eliminated. */
  shardPerElimination: 3,
  /** Bots think this often (seconds). */
  botThinkInterval: 1.5,
  /** Seconds before a felled or escaped Dream Hunter returns, stronger. */
  respawnDelay: 6,
  /**
   * Campaign length is data-driven (`HybridConfig.nightConfig`): 38 + 3n
   * seconds for night n, 15 nights, bosses on 5/10/15. This legacy constant is
   * kept only so old tooling that asks for "dawn" still gets a finite answer.
   */
  dawnSeconds: 420,
} as const;

export const CAMERA = {
  smoothing: 8,
  /** Camera keeps the player slightly below centre so more of the room is visible ahead. */
  offsetY: 40,
} as const;
