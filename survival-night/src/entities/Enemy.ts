/**
 * One enemy in the horde.
 *
 * `Enemy` is deliberately dumb: position, health, target and the timers its
 * brain (`systems/EnemyAI.ts`) needs. All numbers come from `HybridConfig`, so
 * balance changes never touch this file.
 */

import { ENEMIES, scaledStats, type BossId, type EnemyDef, type EnemyId } from '../game/HybridConfig';
import type { Cell } from '../game/World';

export type EnemyState =
  | 'spawning'
  | 'hunting'
  | 'attackingDoor'
  | 'breaching'
  | 'attackingPlayer'
  | 'fleeing'
  | 'dying'
  | 'dead';

export interface BurnState {
  dps: number;
  remaining: number;
  source: string;
}

export interface EnemyOptions {
  id: EnemyId;
  night: number;
  x: number;
  y: number;
  index?: number;
  isBoss?: boolean;
}

let nextEnemyId = 1;

export function resetEnemyIds(value = 1): void {
  nextEnemyId = value;
}

export class Enemy {
  readonly uid: number;
  readonly def: EnemyDef;
  readonly id: EnemyId;
  readonly isBoss: boolean;
  readonly night: number;

  x: number;
  y: number;
  facing = 1;
  radius: number;

  hp: number;
  maxHp: number;
  baseDamage: number;
  baseDoorDamage: number;
  baseSpeed: number;

  state: EnemyState = 'spawning';
  /** Spawn animation timer; the enemy cannot act until it reaches 0. */
  spawnTimer = 0.55;
  targetIndex: number | null = null;
  path: Cell[] = [];
  pathCooldown = 0;
  attackTimer = 0;
  attackWindup = 0;
  stunTimer = 0;
  hitFlash = 0;
  stuckTimer = 0;
  repathTimer = 0;

  /** Ranged enemies. */
  shootCooldown = 0;
  /** Wraith blink. */
  blinkCooldown = 0;
  blinkTell = 0;
  /** Bloater / behemoth detonation. */
  fuse = 0;
  /** 0-1 progress into the current boss phase. */
  phase = 0;

  burn: BurnState | null = null;
  /** Bookkeeping so rewards are paid exactly once. */
  rewarded = false;
  /** Who killed it, for score attribution; null when the horde gets it. */
  killerIndex: number | null = null;
  /** Distance walked, used by the animation layer to pick a cadence. */
  walked = 0;

  constructor(options: EnemyOptions) {
    this.uid = nextEnemyId++;
    this.id = options.id;
    this.def = ENEMIES[options.id];
    this.isBoss = options.isBoss ?? this.def.traits.includes('boss');
    this.night = options.night;
    this.x = options.x;
    this.y = options.y;
    this.radius = this.def.radius;
    const stats = scaledStats(options.id, options.night);
    this.maxHp = stats.hp;
    this.hp = stats.hp;
    this.baseDamage = stats.damage;
    this.baseDoorDamage = stats.doorDamage;
    this.baseSpeed = stats.speed;
    this.phase = 0;
  }

  get bossId(): BossId | null {
    return this.isBoss ? (this.id as BossId) : null;
  }

  get alive(): boolean {
    return this.state !== 'dead' && this.state !== 'dying' && this.hp > 0;
  }

  get hpRatio(): number {
    return this.maxHp > 0 ? Math.max(0, this.hp / this.maxHp) : 0;
  }

  get damage(): number {
    return this.baseDamage * this.phaseDamageMul;
  }

  get doorDamage(): number {
    return this.baseDoorDamage * this.phaseDamageMul;
  }

  get speed(): number {
    return this.baseSpeed * this.phaseSpeedMul * (this.burn ? 1 : 1);
  }

  get phaseSpeedMul(): number {
    if (!this.def.phases?.length) return 1;
    const sorted = [...this.def.phases].sort((a, b) => b.at - a.at);
    let mul = 1;
    for (const phase of sorted) {
      if (this.hpRatio <= phase.at) mul = phase.speedMul;
    }
    return mul;
  }

  get phaseDamageMul(): number {
    if (!this.def.phases?.length) return 1;
    const sorted = [...this.def.phases].sort((a, b) => b.at - a.at);
    let mul = 1;
    for (const phase of sorted) {
      if (this.hpRatio <= phase.at) mul = phase.damageMul;
    }
    return mul;
  }

  get phaseLabel(): string {
    if (!this.def.phases?.length) return '';
    const sorted = [...this.def.phases].sort((a, b) => b.at - a.at);
    let label = sorted[0].label;
    for (const phase of sorted) {
      if (this.hpRatio <= phase.at) label = phase.label;
    }
    return label;
  }

  /**
   * Apply damage and return the damage actually dealt. Never kills twice:
   * a corpse stays a corpse.
   */
  applyDamage(amount: number): number {
    if (!this.alive || amount <= 0) return 0;
    const dealt = Math.min(this.hp, amount);
    this.hp -= dealt;
    this.hitFlash = 0.18;
    if (this.hp <= 0) this.state = 'dying';
    return dealt;
  }

  heal(amount: number): void {
    if (!this.alive) return;
    this.hp = Math.min(this.maxHp, this.hp + Math.max(0, amount));
  }

  addBurn(dps: number, seconds: number, source: string): void {
    if (!this.alive) return;
    if (!this.burn || dps >= this.burn.dps) {
      this.burn = { dps, remaining: seconds, source };
    } else {
      this.burn.remaining = Math.max(this.burn.remaining, seconds);
    }
  }

  /** True when this enemy currently stands in a doorway it can walk through. */
  get reach(): number {
    return this.def.reach;
  }

  get traits(): EnemyDef['traits'] {
    return this.def.traits;
  }
}
