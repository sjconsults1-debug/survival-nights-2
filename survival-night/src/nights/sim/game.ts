/**
 * The simulation: one self-contained, Phaser-free game state machine that all
 * three modes run on. The renderer only reads it, the DOM only sends commands,
 * and the tests drive it directly.
 *
 * Fixed rules:
 *  - everything advances from `dt` (seconds), so 30 fps and 144 fps play the same
 *  - bullets, pickups and damage numbers are pooled, never allocated per shot
 *  - the player state machine (movement → aim → weapon → animation) is explicit
 *  - enemies path with A*, collide with the map and never overlap each other
 */

import { clamp, clamp01, damp, dirFromAngle, dist, normalizeMove, type Dir4 } from '../core/math';
import { mulberry32, randInt, randRange, chance, type Rng } from '../core/rng';
import { ABILITIES, MODES, STRUCTURES, SUPPLIES_TO_WIN, SUPPLY_PRICES, abilityCost, abilityEffects, type AbilityId, type ModeDef, type StructureId, type SupplyKind } from '../data/modes';
import { ENEMIES, isBossNight, kindsForNight, nightScale, type EnemyKind } from '../data/enemies';
import { MAX_LEVEL, WEAPONS, WEAPON_ORDER, upgradePrice, weaponStats, type WeaponId } from '../data/weapons';
import type { InputState } from '../core/input';
import type { ModeId } from '../core/storage';
import { circleBlocked, moveBody, separateBodies } from './collide';
import { directLine, findPath } from './path';
import { generateMap, isSolid, type Cell, type WorldMap } from './worldgen';

export type Phase = 'playing' | 'paused' | 'intermission' | 'victory' | 'defeat';
export type AnimName = 'idle' | 'walk' | 'run' | 'attack' | 'reload' | 'hurt' | 'heal' | 'death';
export type DayPhase = 'day' | 'night';

export const PLAYER_RADIUS = 0.34;
export const WALK_SPEED = 3.2;
export const SPRINT_SPEED = 5.0;
export const MOVE_ACCEL = 18;
export const SPRINT_DRAIN = 20;
export const STAMINA_REGEN = 13;
export const MAX_ALIVE_ENEMIES = 14;
export const BULLET_POOL = 256;
export const PICKUP_POOL = 96;

export interface GameEvent {
  type:
    | 'shot'
    | 'empty'
    | 'reload'
    | 'reloaded'
    | 'hit'
    | 'enemyDeath'
    | 'playerHurt'
    | 'playerHeal'
    | 'pickup'
    | 'supply'
    | 'nightStart'
    | 'nightClear'
    | 'dayStart'
    | 'baseHit'
    | 'build'
    | 'buy'
    | 'denied'
    | 'victory'
    | 'defeat'
    | 'boss';
  x?: number;
  y?: number;
  /** Extra flavour: weapon id, enemy kind, reason string. */
  tag?: string;
}

export interface PlayerState {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  hp: number;
  maxHp: number;
  stamina: number;
  maxStamina: number;
  alive: boolean;
  /** Screen-space aim, radians. */
  aimAngle: number;
  dir: Dir4;
  moving: boolean;
  sprinting: boolean;
  /** True after stamina hits zero; cleared once it recovers past the floor. */
  exhausted: boolean;
  speed: number;
  hurtTimer: number;
  healTimer: number;
  attackTimer: number;
  invuln: number;
  anim: AnimName;
  animTime: number;
  weapon: WeaponId;
  owned: Record<WeaponId, boolean>;
  levels: Record<WeaponId, number>;
  mag: number;
  reserve: number;
  reloading: number;
  fireCooldown: number;
  kills: number;
}

export interface EnemyState {
  id: number;
  kind: EnemyKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  hp: number;
  maxHp: number;
  speed: number;
  damage: number;
  attackInterval: number;
  attackTimer: number;
  reach: number;
  mass: number;
  baseDps: number;
  coins: number;
  score: number;
  dir: Dir4;
  state: 'spawn' | 'chase' | 'attack' | 'hurt' | 'dead';
  spawnTimer: number;
  hurtTimer: number;
  deathTimer: number;
  slow: number;
  path: { x: number; y: number }[];
  repathTimer: number;
  targetCell: Cell | null;
  alive: boolean;
}

export interface BulletState {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  damage: number;
  pierce: number;
  from: 'player' | 'turret';
  radius: number;
}

export interface PickupState {
  active: boolean;
  x: number;
  y: number;
  kind: 'coin' | 'ammo' | 'medkit' | 'supply';
  amount: number;
  bob: number;
  life: number;
}

export interface StructureState {
  id: number;
  kind: StructureId;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  cooldown: number;
  alive: boolean;
}

export interface BaseState {
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  upgrades: number;
}

export interface GameState {
  mode: ModeId;
  def: ModeDef;
  world: WorldMap;
  seed: number;
  rng: Rng;
  phase: Phase;
  phaseReason: string;
  player: PlayerState;
  enemies: EnemyState[];
  bullets: BulletState[];
  pickups: PickupState[];
  structures: StructureState[];
  base: BaseState | null;
  abilities: Record<AbilityId, number>;
  coins: number;
  score: number;
  kills: number;
  night: number;
  wave: number;
  /** Enemies still to spawn this night. */
  spawnRemaining: number;
  spawnTimer: number;
  nightPhase: DayPhase;
  /** Seconds left in the current day or night (mode 2 only). */
  cycleTimer: number;
  grace: number;
  supplies: number;
  collectedSupplies: Set<number>;
  bossAlive: boolean;
  time: number;
  events: GameEvent[];
  /** Bumped whenever a restart happens so the renderer can rebuild. */
  generation: number;
  nextId: number;
}

export interface CreateOptions {
  seed?: number;
  abilities?: Partial<Record<AbilityId, number>>;
}

const emptyAbilities = (): Record<AbilityId, number> => ({
  vitality: 0,
  endurance: 0,
  swiftness: 0,
  marksman: 0,
});

const ownedDefaults = (): Record<WeaponId, boolean> => ({
  pistol: true,
  smg: false,
  shotgun: false,
  rifle: false,
  flamer: false,
});

const levelsDefaults = (): Record<WeaponId, number> => ({
  pistol: 1,
  smg: 1,
  shotgun: 1,
  rifle: 1,
  flamer: 1,
});

// --------------------------------------------------------------------- setup

export function createGame(mode: ModeId, options: CreateOptions = {}): GameState {
  const def = MODES[mode];
  const seed = options.seed ?? Math.floor(Math.random() * 0xffffffff);
  const rng = mulberry32(seed);
  const world = generateMap(mode, def.width, def.height, seed, rng);
  const abilities = { ...emptyAbilities(), ...options.abilities };
  const effects = abilityEffects(abilities);
  const pistol = weaponStats('pistol', 1, effects.damage);

  const player: PlayerState = {
    x: world.spawn.x + 0.5,
    y: world.spawn.y + 0.5,
    vx: 0,
    vy: 0,
    radius: PLAYER_RADIUS,
    hp: effects.maxHp,
    maxHp: effects.maxHp,
    stamina: effects.maxStamina,
    maxStamina: effects.maxStamina,
    alive: true,
    aimAngle: 0,
    dir: 'e',
    moving: false,
    sprinting: false,
    exhausted: false,
    speed: 0,
    hurtTimer: 0,
    healTimer: 0,
    attackTimer: 0,
    invuln: 0,
    anim: 'idle',
    animTime: 0,
    weapon: 'pistol',
    owned: ownedDefaults(),
    levels: levelsDefaults(),
    mag: pistol.magSize,
    reserve: 140,
    reloading: 0,
    fireCooldown: 0,
    kills: 0,
  };

  const state: GameState = {
    mode,
    def,
    world,
    seed,
    rng,
    phase: 'playing',
    phaseReason: '',
    player,
    enemies: [],
    bullets: Array.from({ length: BULLET_POOL }, () => emptyBullet()),
    pickups: [],
    structures: [],
    base: def.hasBase && world.base ? { x: world.base.x + 0.5, y: world.base.y + 0.5, hp: 900, maxHp: 900, upgrades: 0 } : null,
    abilities,
    coins: 120,
    score: 0,
    kills: 0,
    night: 1,
    wave: 0,
    spawnRemaining: 0,
    spawnTimer: 0,
    nightPhase: def.hasDayNight ? 'day' : 'night',
    cycleTimer: def.hasDayNight ? def.dayLength : 0,
    grace: def.grace,
    supplies: 0,
    collectedSupplies: new Set<number>(),
    bossAlive: false,
    time: 0,
    events: [],
    generation: 1,
    nextId: 1,
  };

  if (def.hasDayNight) {
    state.cycleTimer = def.dayLength;
  } else {
    beginNight(state);
  }
  return state;
}

function emptyBullet(): BulletState {
  return { active: false, x: 0, y: 0, vx: 0, vy: 0, life: 0, damage: 0, pierce: 0, from: 'player', radius: 0.08 };
}

const emit = (state: GameState, event: GameEvent): void => {
  state.events.push(event);
  if (state.events.length > 48) state.events.shift();
};

/** Drains the event queue (audio, particles, floating text). */
export function drainEvents(state: GameState): GameEvent[] {
  const out = state.events.slice();
  state.events.length = 0;
  return out;
}

// --------------------------------------------------------------------- waves

export function enemyBudget(state: GameState, night = state.night): number {
  const def = state.def;
  return Math.max(1, Math.round((def.baseWave + def.waveGrowth * (night - 1)) * def.spawnMul));
}

function beginNight(state: GameState): void {
  state.wave += 1;
  state.spawnRemaining = enemyBudget(state);
  state.spawnTimer = state.grace > 0 ? 0.6 : 0.2;
  state.nightPhase = 'night';
  state.cycleTimer = state.def.hasDayNight ? state.def.nightLength : 0;
  emit(state, { type: 'nightStart', tag: String(state.night) });
  if (isBossNight(state.night, state.def.bossEvery)) {
    state.spawnRemaining += 1;
    emit(state, { type: 'boss' });
  }
}

/** Called by the UI ("Next night") after the intermission shop. */
export function startNextNight(state: GameState): void {
  if (state.phase !== 'intermission') return;
  state.phase = 'playing';
  state.grace = 0;
  beginNight(state);
}

function completeNight(state: GameState): void {
  const bonus = 45 + state.night * 30;
  state.coins += bonus;
  state.score += 120 * state.night;
  // Field patch-up: a quarter of max HP and a full tank of stamina. Without it
  // the later nights are unwinnable no matter how well you shop.
  const p = state.player;
  p.hp = Math.min(p.maxHp, p.hp + p.maxHp * 0.25);
  p.stamina = p.maxStamina;
  p.invuln = Math.max(p.invuln, 1);
  emit(state, { type: 'nightClear', tag: String(state.night) });

  if (state.def.hasDayNight) {
    if (state.night >= state.def.nights) {
      finish(state, 'victory', 'You survived every night of the outbreak.');
      return;
    }
    state.night += 1;
    state.nightPhase = 'day';
    state.cycleTimer = state.def.dayLength;
    emit(state, { type: 'dayStart' });
    return;
  }

  if (state.night >= state.def.nights) {
    finish(state, 'victory', `${state.def.nights} nights survived. Dawn is yours.`);
    return;
  }
  state.night += 1;
  state.phase = 'intermission';
}

function finish(state: GameState, phase: 'victory' | 'defeat', reason: string): void {
  state.phase = phase;
  state.phaseReason = reason;
  // `scoreOf` weights coins, kills, nights and supplies, so the only thing the
  // end of a run adds is a flat victory bonus.
  if (phase === 'victory') state.score += VICTORY_BONUS;
  emit(state, { type: phase });
}

export const VICTORY_BONUS = 600;

export function scoreOf(state: GameState): number {
  return Math.round(state.score + state.coins * 2 + state.kills * 12 + state.night * 140 + state.supplies * 45);
}

// ------------------------------------------------------------------ spawning

function findSpawnCell(state: GameState): Cell | null {
  const { world, player } = state;
  const minDistance = 7;
  for (let attempt = 0; attempt < 80; attempt++) {
    const x = randInt(state.rng, 1, world.w - 2);
    const y = randInt(state.rng, 1, world.h - 2);
    if (isSolid(world, x, y)) continue;
    if (dist(x, y, player.x, player.y) < minDistance) continue;
    return { x, y };
  }
  // Fallback: any open cell far enough away.
  for (let y = 1; y < world.h - 1; y++) {
    for (let x = 1; x < world.w - 1; x++) {
      if (isSolid(world, x, y)) continue;
      if (dist(x, y, player.x, player.y) < minDistance * 0.6) continue;
      return { x, y };
    }
  }
  return null;
}

export function spawnEnemy(state: GameState, kind: EnemyKind, cell?: Cell): EnemyState | null {
  const def = ENEMIES[kind];
  const spot = cell ?? findSpawnCell(state);
  if (!spot) return null;
  const scale = nightScale(state.night);
  const bossHpMul = kind === 'boss' ? 1 + 0.25 * Math.max(0, state.night - state.def.bossEvery) : 1;
  const enemy: EnemyState = {
    id: state.nextId++,
    kind,
    x: spot.x + 0.5,
    y: spot.y + 0.5,
    vx: 0,
    vy: 0,
    radius: def.radius,
    hp: def.hp * scale.hp * bossHpMul,
    maxHp: def.hp * scale.hp * bossHpMul,
    speed: def.speed * scale.speed,
    damage: def.damage * scale.damage,
    attackInterval: def.attackInterval,
    attackTimer: 0,
    reach: def.reach,
    mass: def.mass,
    baseDps: def.baseDps,
    coins: def.coins,
    score: def.score,
    dir: 's',
    state: 'spawn',
    spawnTimer: 0.45,
    hurtTimer: 0,
    deathTimer: 0,
    slow: 0,
    path: [],
    repathTimer: 0,
    targetCell: null,
    alive: true,
  };
  state.enemies.push(enemy);
  if (kind === 'boss') state.bossAlive = true;
  return enemy;
}

function pickEnemyKind(state: GameState): EnemyKind {
  const kinds = kindsForNight(state.night);
  const weights: number[] = kinds.map((kind) => {
    switch (kind) {
      case 'walker':
        return 10;
      case 'runner':
        return state.night >= 2 ? 6 : 3;
      case 'brute':
        return 3.5;
      case 'elite':
        return state.night >= 4 ? 3.5 : 1.5;
      default:
        return 0;
    }
  });
  const total = weights.reduce((a, b) => a + b, 0);
  let roll = state.rng() * total;
  for (let i = 0; i < kinds.length; i++) {
    roll -= weights[i];
    if (roll <= 0) return kinds[i];
  }
  return 'walker';
}

// --------------------------------------------------------------------- input

export interface UpdateContext {
  /** Extra time scale (used by the "slow motion death" flourish). */
  timeScale?: number;
}

/**
 * One simulation step. `dt` is clamped so a stalled tab cannot teleport the
 * world; everything else is proportional to time.
 */
export function updateGame(state: GameState, dtRaw: number, input: InputState, ctx: UpdateContext = {}): void {
  const dt = Math.min(0.1, Math.max(0, dtRaw)) * (ctx.timeScale ?? 1);
  if (state.phase !== 'playing' || dt <= 0) return;
  state.time += dt;

  updatePlayer(state, dt, input);
  updateWaves(state, dt);
  updateEnemies(state, dt);
  updateBullets(state, dt);
  updateStructures(state, dt);
  updatePickups(state, dt);
  updateSupplies(state, input);
  updateDayNight(state, dt);

  if (!state.player.alive && state.phase === 'playing') {
    finish(state, 'defeat', 'You were overwhelmed by the horde.');
  }
  if (state.base && state.base.hp <= 0 && state.phase === 'playing') {
    finish(state, 'defeat', 'The base was destroyed.');
  }
}

// -------------------------------------------------------------------- player

function playerAnimFor(player: PlayerState): AnimName {
  if (!player.alive) return 'death';
  if (player.hurtTimer > 0) return 'hurt';
  if (player.healTimer > 0) return 'heal';
  if (player.reloading > 0) return 'reload';
  if (player.attackTimer > 0) return 'attack';
  if (player.sprinting && player.speed > 2.4) return 'run';
  if (player.speed > 0.25) return 'walk';
  return 'idle';
}

/** Exposed for the renderer and the tests: the animation the state implies. */
export const playerAnimation = playerAnimFor;

function updatePlayer(state: GameState, dt: number, input: InputState): void {
  const p = state.player;
  p.hurtTimer = Math.max(0, p.hurtTimer - dt);
  p.healTimer = Math.max(0, p.healTimer - dt);
  p.attackTimer = Math.max(0, p.attackTimer - dt);
  p.invuln = Math.max(0, p.invuln - dt);
  p.fireCooldown = Math.max(0, p.fireCooldown - dt);

  if (!p.alive) {
    p.vx = 0;
    p.vy = 0;
    p.speed = 0;
    setAnim(p, dt);
    return;
  }

  // ---- movement (acceleration based, frame-rate independent) ------------
  const move = normalizeMove(input.moveX, input.moveY);
  const wantsMove = Math.hypot(move.x, move.y) > 0.05;
  // Exhaustion stops the sprint from stuttering back on the instant one point of
  // stamina regenerates: the survivor has to recover a quarter of the bar first.
  const recoveryFloor = p.maxStamina * 0.25;
  const exhaustionFloor = p.maxStamina * 0.1;
  if (p.stamina <= exhaustionFloor) p.exhausted = true;
  else if (p.stamina >= recoveryFloor) p.exhausted = false;
  const canSprint = !p.exhausted && p.stamina > 1 && wantsMove;
  p.sprinting = Boolean(input.sprint && canSprint);
  if (p.sprinting) {
    p.stamina = Math.max(0, p.stamina - SPRINT_DRAIN * dt);
  } else {
    p.stamina = Math.min(p.maxStamina, p.stamina + STAMINA_REGEN * dt);
  }

  const effects = abilityEffects(state.abilities);
  const speedCap = (p.sprinting ? SPRINT_SPEED : WALK_SPEED) * effects.speed;
  const targetVx = move.x * speedCap;
  const targetVy = move.y * speedCap;
  p.vx = damp(p.vx, targetVx, MOVE_ACCEL, dt);
  p.vy = damp(p.vy, targetVy, MOVE_ACCEL, dt);
  if (Math.abs(p.vx) < 0.02) p.vx = 0;
  if (Math.abs(p.vy) < 0.02) p.vy = 0;

  moveBody(state.world, p, p.vx * dt, p.vy * dt, p.radius);
  p.speed = Math.hypot(p.vx, p.vy);
  p.moving = p.speed > 0.25;

  // ---- aim --------------------------------------------------------------
  if (input.aiming) {
    p.aimAngle = Math.atan2(input.aimY - p.y, input.aimX - p.x);
  } else if (p.moving) {
    p.aimAngle = Math.atan2(p.vy, p.vx);
  }
  p.dir = dirFromAngle(p.aimAngle);

  // ---- weapon -----------------------------------------------------------
  handleWeaponInput(state, dt, input);

  // E picks up loot in a slightly larger radius than walking over it.
  if (input.interactPressed) interact(state);

  setAnim(p, dt);
}

function setAnim(p: PlayerState, dt: number): void {
  const next = playerAnimFor(p);
  if (next !== p.anim) {
    p.anim = next;
    p.animTime = 0;
  }
  p.animTime += dt;
}

function handleWeaponInput(state: GameState, dt: number, input: InputState): void {
  const p = state.player;
  const stats = weaponStats(p.weapon, p.levels[p.weapon], abilityEffects(state.abilities).damage);

  if (input.switchPressed) {
    if (input.switchTo >= 0) {
      const id = WEAPON_ORDER[input.switchTo];
      if (id) switchWeapon(state, id);
    } else {
      cycleWeapon(state);
    }
  }
  if (input.reloadPressed) startReload(state);

  if (p.reloading > 0) {
    p.reloading = Math.max(0, p.reloading - dt);
    if (p.reloading === 0) {
      const need = Math.min(stats.magSize - p.mag, p.reserve);
      p.mag += need;
      p.reserve -= need;
      emit(state, { type: 'reloaded', tag: p.weapon });
    }
    return;
  }

  if (!input.firing) return;
  if (p.mag <= 0) {
    emit(state, { type: 'empty', tag: p.weapon });
    startReload(state);
    return;
  }
  if (p.fireCooldown > 0) return;

  fireWeapon(state, stats);
  p.fireCooldown = 1 / Math.max(0.1, stats.fireRate);
  p.mag -= 1;
  p.attackTimer = Math.min(0.24, 1 / Math.max(0.1, stats.fireRate) + 0.06);
  emit(state, { type: 'shot', x: p.x, y: p.y, tag: p.weapon });
}

function fireWeapon(state: GameState, stats: ReturnType<typeof weaponStats>): void {
  const p = state.player;
  const def = WEAPONS[p.weapon];
  const spreadBase = def.spread;
  for (let i = 0; i < stats.pellets; i++) {
    const angle = p.aimAngle + (state.rng() - 0.5) * stats.spread * 2;
    // Bullets leave from just in front of the body so a point-blank shot still
    // connects instead of spawning behind the enemy's centre.
    spawnBullet(state, {
      x: p.x + Math.cos(angle) * 0.18,
      y: p.y + Math.sin(angle) * 0.18,
      vx: Math.cos(angle) * stats.bulletSpeed,
      vy: Math.sin(angle) * stats.bulletSpeed,
      life: stats.range / Math.max(1, stats.bulletSpeed) + 0.05,
      damage: stats.damage,
      pierce: stats.pierce,
      from: 'player',
    });
  }
  void spreadBase;
}

export interface BulletSpawn {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  damage: number;
  pierce: number;
  from: 'player' | 'turret';
}

/** Takes a bullet from the pool (never allocates during play). */
export function spawnBullet(state: GameState, spec: BulletSpawn): BulletState | null {
  for (const bullet of state.bullets) {
    if (bullet.active) continue;
    bullet.active = true;
    bullet.x = spec.x;
    bullet.y = spec.y;
    bullet.vx = spec.vx;
    bullet.vy = spec.vy;
    bullet.life = spec.life;
    bullet.damage = spec.damage;
    bullet.pierce = spec.pierce;
    bullet.from = spec.from;
    bullet.radius = spec.from === 'player' ? 0.08 : 0.07;
    return bullet;
  }
  return null;
}

export function startReload(state: GameState): boolean {
  const p = state.player;
  if (p.reloading > 0) return false;
  const stats = weaponStats(p.weapon, p.levels[p.weapon], abilityEffects(state.abilities).damage);
  if (p.mag >= stats.magSize || p.reserve <= 0) return false;
  p.reloading = stats.reloadTime;
  emit(state, { type: 'reload', tag: p.weapon });
  return true;
}

export function switchWeapon(state: GameState, id: WeaponId): boolean {
  const p = state.player;
  if (!p.owned[id] || p.weapon === id) return false;
  p.weapon = id;
  p.reloading = 0;
  p.fireCooldown = Math.max(p.fireCooldown, 0.15);
  const stats = weaponStats(id, p.levels[id], abilityEffects(state.abilities).damage);
  p.mag = Math.min(p.mag, stats.magSize);
  return true;
}

export function cycleWeapon(state: GameState): void {
  const p = state.player;
  const owned = WEAPON_ORDER.filter((id) => p.owned[id]);
  if (owned.length <= 1) return;
  const index = owned.indexOf(p.weapon);
  switchWeapon(state, owned[(index + 1) % owned.length]);
}

// ------------------------------------------------------------------- enemies

function updateEnemies(state: GameState, dt: number): void {
  const player = state.player;
  for (const enemy of state.enemies) {
    if (!enemy.alive) continue;
    enemy.hurtTimer = Math.max(0, enemy.hurtTimer - dt);
    enemy.slow = Math.max(0, enemy.slow - dt);

    if (enemy.state === 'dead') {
      enemy.deathTimer -= dt;
      continue;
    }
    if (enemy.state === 'spawn') {
      enemy.spawnTimer -= dt;
      if (enemy.spawnTimer <= 0) enemy.state = 'chase';
      continue;
    }

    // Target selection: the base in Night Guard, the player otherwise.
    const base = state.base;
    const playerDist = dist(enemy.x, enemy.y, player.x, player.y);
    const guardBase = base && playerDist > 4.5 && base.hp > 0;
    const targetX = guardBase ? base.x : player.x;
    const targetY = guardBase ? base.y : player.y;
    const reach = enemy.reach + (guardBase ? 0.9 : 0);

    enemy.repathTimer -= dt;
    const targetCell = { x: Math.floor(targetX), y: Math.floor(targetY) };
    const targetChanged =
      !enemy.targetCell || enemy.targetCell.x !== targetCell.x || enemy.targetCell.y !== targetCell.y;
    if (enemy.repathTimer <= 0 || (targetChanged && enemy.path.length === 0)) {
      const from = { x: Math.floor(enemy.x), y: Math.floor(enemy.y) };
      const path = findPath(state.world, from, targetCell);
      enemy.path = path ?? directLine(from, { x: targetX, y: targetY });
      enemy.targetCell = targetCell;
      enemy.repathTimer = randRange(state.rng, 0.45, 0.85);
    }

    const distanceToTarget = Math.hypot(targetX - enemy.x, targetY - enemy.y);
    const inReach = distanceToTarget <= reach;

    if (inReach) {
      enemy.state = 'attack';
      enemy.attackTimer -= dt;
      if (enemy.attackTimer <= 0) {
        enemy.attackTimer = enemy.attackInterval;
        if (guardBase && base) {
          base.hp = Math.max(0, base.hp - enemy.damage * 1.6);
          emit(state, { type: 'baseHit', x: base.x, y: base.y, tag: enemy.kind });
        } else {
          damagePlayer(state, enemy.damage, enemy.kind);
        }
      }
    } else {
      if (enemy.state === 'attack') enemy.state = 'chase';
      const slowFactor = enemy.slow > 0 ? 0.45 : 1;
      const dayFactor = state.def.hasDayNight && state.nightPhase === 'day' ? 0.6 : 1;
      const speed = enemy.speed * slowFactor * dayFactor;
      const waypoint = enemy.path[0];
      let dirX = 0;
      let dirY = 0;
      if (waypoint) {
        dirX = waypoint.x - enemy.x;
        dirY = waypoint.y - enemy.y;
        const d = Math.hypot(dirX, dirY);
        if (d < 0.08) {
          enemy.path.shift();
        } else {
          dirX /= d;
          dirY /= d;
        }
      } else {
        const d = Math.max(0.0001, distanceToTarget);
        dirX = (targetX - enemy.x) / d;
        dirY = (targetY - enemy.y) / d;
      }
      enemy.vx = dirX * speed;
      enemy.vy = dirY * speed;
      const before = { x: enemy.x, y: enemy.y };
      moveBody(state.world, enemy, enemy.vx * dt, enemy.vy * dt, enemy.radius);
      const moved = Math.hypot(enemy.x - before.x, enemy.y - before.y);
      if (moved < 0.0005) {
        // Blocked: try to smash whatever is in the way, then re-plan sooner.
        attackBlockingStructure(state, enemy);
        enemy.repathTimer = Math.min(enemy.repathTimer, 0.2);
      }
      if (Math.abs(enemy.vx) > Math.abs(enemy.vy)) enemy.dir = enemy.vx > 0 ? 'e' : 'w';
      else enemy.dir = enemy.vy > 0 ? 's' : 'n';
    }
  }

  // No overlapping enemies.
  separateBodies(state.enemies.filter((enemy) => enemy.alive && enemy.state !== 'dead'));

  // Re-home anything that was pushed into geometry by separation.
  for (const enemy of state.enemies) {
    if (!enemy.alive) continue;
    if (circleBlocked(state.world, enemy.x, enemy.y, enemy.radius * 0.8)) {
      enemy.x = Math.floor(enemy.x) + 0.5;
      enemy.y = Math.floor(enemy.y) + 0.5;
      enemy.path.length = 0;
      enemy.repathTimer = 0;
    }
  }

  // Remove finished corpses.
  for (let i = state.enemies.length - 1; i >= 0; i--) {
    const enemy = state.enemies[i];
    if (enemy.state === 'dead' && enemy.deathTimer <= 0) state.enemies.splice(i, 1);
  }
}

function attackBlockingStructure(state: GameState, enemy: EnemyState): void {
  for (const structure of state.structures) {
    if (!structure.alive) continue;
    if (Math.hypot(structure.x - enemy.x, structure.y - enemy.y) > enemy.reach + 0.85) continue;
    structure.hp -= enemy.damage * 0.9;
    if (structure.hp <= 0) {
      structure.alive = false;
      emit(state, { type: 'build', x: structure.x, y: structure.y, tag: 'destroyed' });
    }
    return;
  }
}

export function damagePlayer(state: GameState, amount: number, tag = 'hit'): void {
  const p = state.player;
  if (!p.alive || p.invuln > 0) return;
  p.hp = Math.max(0, p.hp - amount);
  p.hurtTimer = 0.28;
  p.invuln = 0.25;
  emit(state, { type: 'playerHurt', x: p.x, y: p.y, tag });
  if (p.hp <= 0) {
    p.alive = false;
    p.speed = 0;
    p.vx = 0;
    p.vy = 0;
    p.anim = 'death';
    p.animTime = 0;
    emit(state, { type: 'defeat' });
  }
}

function killEnemy(state: GameState, enemy: EnemyState): void {
  if (enemy.state === 'dead') return;
  enemy.state = 'dead';
  enemy.deathTimer = enemy.kind === 'boss' ? 1.6 : 0.7;
  enemy.alive = false;
  state.kills += 1;
  state.player.kills += 1;
  state.score += enemy.score;
  state.coins += enemy.coins;
  if (enemy.kind === 'boss') state.bossAlive = false;
  emit(state, { type: 'enemyDeath', x: enemy.x, y: enemy.y, tag: enemy.kind });
  if (chance(state.rng, 0.22)) spawnPickup(state, enemy.x, enemy.y, 'ammo', 12);
  if (chance(state.rng, 0.1)) spawnPickup(state, enemy.x, enemy.y, 'medkit', 18);
  if (chance(state.rng, 0.18)) spawnPickup(state, enemy.x, enemy.y, 'coin', 8 + Math.round(enemy.coins * 0.5));
}

// ------------------------------------------------------------------- bullets

/**
 * Swept bullet collision. The bullet is tested as a segment between its previous
 * and new position, so a fast round cannot tunnel through a zombie, and a slow
 * one still hits exactly what it touches.
 */
function updateBullets(state: GameState, dt: number): void {
  for (const bullet of state.bullets) {
    if (!bullet.active) continue;
    bullet.life -= dt;
    if (bullet.life <= 0) {
      bullet.active = false;
      continue;
    }
    const steps = Math.max(1, Math.ceil((Math.hypot(bullet.vx, bullet.vy) * dt) / 0.3));
    const stepDt = dt / steps;
    for (let i = 0; i < steps && bullet.active; i++) {
      const fromX = bullet.x;
      const fromY = bullet.y;
      bullet.x += bullet.vx * stepDt;
      bullet.y += bullet.vy * stepDt;
      const hit = findEnemyOnSegment(state, fromX, fromY, bullet.x, bullet.y, bullet.radius);
      if (hit) {
        applyDamage(state, hit, bullet.damage);
        bullet.pierce -= 1;
        if (bullet.pierce < 0) bullet.active = false;
        else bullet.damage *= 0.75;
        continue;
      }
      if (circleBlocked(state.world, bullet.x, bullet.y, bullet.radius)) bullet.active = false;
    }
  }
}

/** Closest point on a segment to a circle centre, padded by the bullet radius. */
function segmentHitsCircle(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  radius: number,
): boolean {
  const abx = bx - ax;
  const aby = by - ay;
  const len2 = abx * abx + aby * aby;
  let t = len2 > 0 ? ((cx - ax) * abx + (cy - ay) * aby) / len2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const px = ax + abx * t;
  const py = ay + aby * t;
  const dx = cx - px;
  const dy = cy - py;
  return dx * dx + dy * dy <= radius * radius;
}

function findEnemyOnSegment(
  state: GameState,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  radius: number,
): EnemyState | null {
  let best: EnemyState | null = null;
  let bestDist = Infinity;
  for (const enemy of state.enemies) {
    if (!enemy.alive || enemy.state === 'spawn') continue;
    if (!segmentHitsCircle(ax, ay, bx, by, enemy.x, enemy.y, radius + enemy.radius + 0.06)) continue;
    const d = dist(ax, ay, enemy.x, enemy.y);
    if (d < bestDist) {
      bestDist = d;
      best = enemy;
    }
  }
  return best;
}

export function applyDamage(state: GameState, enemy: EnemyState, damage: number): void {
  if (!enemy.alive) return;
  enemy.hp -= damage;
  enemy.hurtTimer = 0.16;
  if (enemy.state === 'chase') enemy.state = 'chase';
  emit(state, { type: 'hit', x: enemy.x, y: enemy.y, tag: enemy.kind });
  if (enemy.hp <= 0) killEnemy(state, enemy);
}

// ---------------------------------------------------------------- structures

function updateStructures(state: GameState, dt: number): void {
  for (const structure of state.structures) {
    if (!structure.alive) continue;
    const def = STRUCTURES[structure.kind];
    if (def.contactDamage > 0) {
      for (const enemy of state.enemies) {
        if (!enemy.alive) continue;
        if (Math.hypot(enemy.x - structure.x, enemy.y - structure.y) > def.range + enemy.radius) continue;
        enemy.slow = Math.max(enemy.slow, 0.4);
        structure.cooldown -= dt;
        if (structure.cooldown <= 0) {
          structure.cooldown = 1 / Math.max(0.2, def.fireRate);
          applyDamage(state, enemy, def.damage);
        }
      }
    }
    if (def.damage > 0 && def.range > 1) {
      structure.cooldown -= dt;
      if (structure.cooldown > 0) continue;
      let target: EnemyState | null = null;
      let bestDist = def.range;
      for (const enemy of state.enemies) {
        if (!enemy.alive || enemy.state === 'spawn') continue;
        const d = Math.hypot(enemy.x - structure.x, enemy.y - structure.y);
        if (d > bestDist) continue;
        bestDist = d;
        target = enemy;
      }
      if (!target) continue;
      structure.cooldown = 1 / Math.max(0.2, def.fireRate);
      const angle = Math.atan2(target.y - structure.y, target.x - structure.x);
      spawnBullet(state, {
        x: structure.x,
        y: structure.y,
        vx: Math.cos(angle) * 22,
        vy: Math.sin(angle) * 22,
        life: def.range / 22 + 0.1,
        damage: def.damage,
        pierce: 0,
        from: 'turret',
      });
      emit(state, { type: 'shot', x: structure.x, y: structure.y, tag: 'turret' });
    }
  }
}

// ------------------------------------------------------------------- pickups

export function spawnPickup(state: GameState, x: number, y: number, kind: 'coin' | 'ammo' | 'medkit', amount: number): void {
  if (state.pickups.length >= PICKUP_POOL) state.pickups.shift();
  state.pickups.push({ active: true, x, y, kind, amount, bob: state.rng() * 6.28, life: 26 });
}

function updatePickups(state: GameState, dt: number): void {
  const p = state.player;
  for (let i = state.pickups.length - 1; i >= 0; i--) {
    const pickup = state.pickups[i];
    pickup.bob += dt * 2.4;
    pickup.life -= dt;
    if (pickup.life <= 0) {
      state.pickups.splice(i, 1);
      continue;
    }
    if (!p.alive) continue;
    if (Math.hypot(pickup.x - p.x, pickup.y - p.y) > 0.75) continue;
    applyPickup(state, pickup.kind, pickup.amount);
    state.pickups.splice(i, 1);
  }
}

function applyPickup(state: GameState, kind: 'coin' | 'ammo' | 'medkit' | 'supply', amount: number): void {
  const p = state.player;
  if (kind === 'coin') {
    state.coins += amount;
    state.score += 5;
  } else if (kind === 'ammo') {
    p.reserve += amount;
  } else if (kind === 'medkit') {
    p.hp = Math.min(p.maxHp, p.hp + amount);
    p.healTimer = 0.5;
  } else {
    state.supplies += 1;
    state.coins += 35;
    p.reserve += 18;
    emit(state, { type: 'supply', x: p.x, y: p.y, tag: String(state.supplies) });
    if (state.mode === 'zombie' && state.supplies >= SUPPLIES_TO_WIN) {
      finish(state, 'victory', `You scavenged ${state.supplies} supplies and made it out.`);
    }
  }
  emit(state, { type: 'pickup', tag: kind });
}

function updateSupplies(state: GameState, input: InputState): void {
  if (!state.def.hasResources) return;
  const p = state.player;
  for (let i = 0; i < state.world.props.length; i++) {
    const prop = state.world.props[i];
    if (prop.kind !== 'supply') continue;
    const index = state.world.supplySpots.findIndex((spot) => spot.x === prop.x && spot.y === prop.y);
    if (index >= 0 && state.collectedSupplies.has(index)) continue;
    const distance = Math.hypot(prop.x + 0.5 - p.x, prop.y + 0.5 - p.y);
    const near = distance < 0.9 || (input.interactPressed && distance < 1.8);
    if (!near) continue;
    if (index >= 0) state.collectedSupplies.add(index);
    applyPickup(state, 'supply', 1);
    return;
  }
}

// ---------------------------------------------------------------- day / night

function updateDayNight(state: GameState, dt: number): void {
  if (!state.def.hasDayNight) return;
  state.cycleTimer -= dt;
  if (state.cycleTimer > 0) return;
  if (state.nightPhase === 'day') {
    beginNight(state);
  } else {
    // Dawn: clear the leftovers so a new day starts quietly.
    if (state.spawnRemaining === 0 && state.enemies.every((enemy) => !enemy.alive)) {
      completeNight(state);
    } else {
      state.cycleTimer = 4;
    }
  }
}

// --------------------------------------------------------------------- waves

function updateWaves(state: GameState, dt: number): void {
  if (state.grace > 0) {
    state.grace = Math.max(0, state.grace - dt);
    return;
  }
  if (state.nightPhase === 'day') return;

  const alive = state.enemies.filter((enemy) => enemy.alive).length;
  if (state.spawnRemaining > 0) {
    state.spawnTimer -= dt;
    if (state.spawnTimer <= 0 && alive < MAX_ALIVE_ENEMIES) {
      const isBoss = isBossNight(state.night, state.def.bossEvery) && state.spawnRemaining === 1;
      spawnEnemy(state, isBoss ? 'boss' : pickEnemyKind(state));
      state.spawnRemaining -= 1;
      state.spawnTimer = Math.max(0.35, 1.25 - state.night * 0.06);
    }
    return;
  }

  if (alive === 0 && state.enemies.every((enemy) => enemy.state !== 'dead')) {
    completeNight(state);
  }
}

// ------------------------------------------------------------------ commands

export interface CommandResult {
  ok: boolean;
  reason?: string;
}

export function togglePause(state: GameState): Phase {
  if (state.phase === 'playing') state.phase = 'paused';
  else if (state.phase === 'paused') state.phase = 'playing';
  return state.phase;
}

export function buyWeapon(state: GameState, id: WeaponId): CommandResult {
  const p = state.player;
  const def = WEAPONS[id];
  if (p.owned[id]) return { ok: false, reason: 'Already owned' };
  if (state.coins < def.price) return { ok: false, reason: 'Not enough coins' };
  state.coins -= def.price;
  p.owned[id] = true;
  p.levels[id] = 1;
  p.weapon = id;
  const stats = weaponStats(id, 1, abilityEffects(state.abilities).damage);
  p.mag = stats.magSize;
  p.reserve += Math.round(stats.magSize * 1.5);
  p.reloading = 0;
  emit(state, { type: 'buy', tag: id });
  return { ok: true };
}

export function upgradeWeapon(state: GameState, id: WeaponId): CommandResult {
  const p = state.player;
  if (!p.owned[id]) return { ok: false, reason: 'Buy it first' };
  const level = p.levels[id];
  if (level >= MAX_LEVEL) return { ok: false, reason: 'Already at maximum level' };
  const price = upgradePrice(WEAPONS[id], level);
  if (state.coins < price) return { ok: false, reason: 'Not enough coins' };
  state.coins -= price;
  p.levels[id] = level + 1;
  emit(state, { type: 'buy', tag: `${id}:${level + 1}` });
  return { ok: true };
}

export function buyAbility(state: GameState, id: AbilityId): CommandResult {
  const level = state.abilities[id] ?? 0;
  const def = ABILITIES[id];
  if (level >= def.maxLevel) return { ok: false, reason: 'Maxed out' };
  const price = abilityCost(def, level);
  if (state.coins < price) return { ok: false, reason: 'Not enough coins' };
  state.coins -= price;
  state.abilities[id] = level + 1;
  const effects = abilityEffects(state.abilities);
  // Vitality/Endurance raise the ceiling and top the player up by the same amount.
  if (id === 'vitality') {
    const gain = effects.maxHp - state.player.maxHp;
    state.player.maxHp = effects.maxHp;
    state.player.hp = Math.min(state.player.maxHp, state.player.hp + gain);
  }
  if (id === 'endurance') {
    const gain = effects.maxStamina - state.player.maxStamina;
    state.player.maxStamina = effects.maxStamina;
    state.player.stamina = Math.min(state.player.maxStamina, state.player.stamina + gain);
  }
  emit(state, { type: 'buy', tag: id });
  return { ok: true };
}

export function buySupply(state: GameState, kind: SupplyKind): CommandResult {
  const price = SUPPLY_PRICES[kind];
  if (state.coins < price) return { ok: false, reason: 'Not enough coins' };
  const p = state.player;
  if (kind === 'medkit' && p.hp >= p.maxHp) return { ok: false, reason: 'You are already at full health' };
  state.coins -= price;
  if (kind === 'medkit') {
    p.hp = Math.min(p.maxHp, p.hp + 40);
    p.healTimer = 0.6;
    emit(state, { type: 'playerHeal', x: p.x, y: p.y });
  } else {
    p.reserve += 60;
    if (p.mag === 0) startReload(state);
  }
  emit(state, { type: 'buy', tag: kind });
  return { ok: true };
}

/** Night Guard: raise the base's maximum health and patch it up. */
export function reinforceBase(state: GameState): CommandResult {
  const base = state.base;
  if (!base) return { ok: false, reason: 'This mode has no base' };
  if (base.upgrades >= 5) return { ok: false, reason: 'Base is fully reinforced' };
  const price = 150 + base.upgrades * 120;
  if (state.coins < price) return { ok: false, reason: 'Not enough coins' };
  state.coins -= price;
  base.upgrades += 1;
  base.maxHp += 200;
  base.hp = Math.min(base.maxHp, base.hp + 300);
  emit(state, { type: 'buy', tag: 'base' });
  return { ok: true };
}

export function structurePrice(id: StructureId): number {
  return STRUCTURES[id].price;
}

/**
 * Places a structure near the base (Night Guard) or the player. Structures are
 * solid, so they must not be dropped on the player or inside the horde.
 */
export function buildStructure(state: GameState, id: StructureId, x: number, y: number): CommandResult {
  const def = STRUCTURES[id];
  const cell = { x: Math.floor(x), y: Math.floor(y) };
  if (state.coins < def.price) return { ok: false, reason: 'Not enough coins' };
  if (isSolid(state.world, cell.x, cell.y)) return { ok: false, reason: 'That ground is blocked' };
  if (state.structures.some((s) => s.alive && Math.floor(s.x) === cell.x && Math.floor(s.y) === cell.y)) {
    return { ok: false, reason: 'Something is already built there' };
  }
  const anchor = state.base ?? state.player;
  if (Math.hypot(cell.x + 0.5 - anchor.x, cell.y + 0.5 - anchor.y) > 8) {
    return { ok: false, reason: 'Too far from the base' };
  }
  if (Math.hypot(cell.x + 0.5 - state.player.x, cell.y + 0.5 - state.player.y) < 0.8) {
    return { ok: false, reason: 'You are standing there' };
  }
  state.coins -= def.price;
  state.structures.push({
    id: state.nextId++,
    kind: id,
    x: cell.x + 0.5,
    y: cell.y + 0.5,
    hp: def.hp,
    maxHp: def.hp,
    cooldown: 0,
    alive: true,
  });
  emit(state, { type: 'build', x: cell.x + 0.5, y: cell.y + 0.5, tag: id });
  return { ok: true };
}

/** Collects the nearest supply crate in reach (E key / interact button). */
export function interact(state: GameState): CommandResult {
  const p = state.player;
  for (let i = 0; i < state.pickups.length; i++) {
    const pickup = state.pickups[i];
    if (Math.hypot(pickup.x - p.x, pickup.y - p.y) > 1.2) continue;
    applyPickup(state, pickup.kind, pickup.amount);
    state.pickups.splice(i, 1);
    return { ok: true };
  }
  return { ok: false, reason: 'Nothing to pick up' };
}

// -------------------------------------------------------------------- restart

/** A completely fresh run: new map, new player, no leftover state. */
export function restartGame(state: GameState, seed = Math.floor(Math.random() * 0xffffffff)): GameState {
  const next = createGame(state.mode, { seed });
  next.generation = state.generation + 1;
  next.abilities = { ...state.abilities };
  const effects = abilityEffects(next.abilities);
  next.player.maxHp = effects.maxHp;
  next.player.hp = effects.maxHp;
  next.player.maxStamina = effects.maxStamina;
  next.player.stamina = effects.maxStamina;
  return next;
}

/** Convenience for the HUD: how many enemies are still coming this night. */
export function enemiesLeft(state: GameState): number {
  return state.enemies.filter((enemy) => enemy.alive).length + state.spawnRemaining;
}

/** 0..1 night progress for the HUD bar. */
export function nightProgress(state: GameState): number {
  const total = enemyBudget(state) + (isBossNight(state.night, state.def.bossEvery) ? 1 : 0);
  if (total <= 0) return 1;
  return clamp01(1 - enemiesLeft(state) / total);
}

export { clamp, clamp01 };
