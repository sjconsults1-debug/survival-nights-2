/**
 * WaveDirector — owns the 15-night campaign clock.
 *
 * Responsibilities, in order of importance:
 *  1. Never spawn after the night has ended (timer expiry, victory or defeat).
 *  2. Spawn exactly one boss per boss night, announced by the caller.
 *  3. Keep pressure inside the night's `maxAlive` and `group` envelope.
 *  4. Roll the night's weighted pool with the injected RNG, so a seeded run is
 *     reproducible and tests can assert on it.
 *
 * It never touches the map or the renderer: the caller supplies `spawn()`.
 */

import {
  BOSS_INTRO_FRACTION,
  HAZARDS,
  MAX_NIGHTS,
  nightConfig,
  pickEnemy,
  type CampaignMode,
  type EnemyId,
  type HazardDef,
  type NightConfig,
} from '../game/HybridConfig';
import type { Enemy } from '../entities/Enemy';
import type { Rng } from '../game/rng';

/** Seconds after dawn before unreachable stragglers are cleared. */
export const STRAGGLER_GRACE = 25;

export interface WaveSpawnApi {
  enemies: readonly Enemy[];
  /**
   * Create an enemy of `id` for `night`. Returns null when there is genuinely
   * nowhere legal to put it; the director simply retries on the next beat.
   */
  spawn(id: EnemyId, night: number, isBoss: boolean): Enemy | null;
  notify(text: string, kind?: 'info' | 'danger' | 'good' | 'level'): void;
}

export interface WaveSnapshot {
  night: number;
  elapsed: number;
  duration: number;
  spawnedTotal: number;
  killedTotal: number;
  bossSpawned: boolean;
  bossAlive: boolean;
  timeUp: boolean;
  finished: boolean;
  maxAlive: number;
  group: number;
  interval: number;
}

export class WaveDirector {
  night = 1;
  elapsed = 0;
  spawnClock = 0;
  hazardClock = 0;
  spawnedTotal = 0;
  killedTotal = 0;
  bossSpawned = false;
  bossKilled = false;
  /** Hazard events waiting to be turned into telegraphed zones. */
  pendingHazards: HazardDef[] = [];
  /** True once the campaign's final boss is dead, i.e. the run is won. */
  campaignComplete = false;
  /** Set by the match when the human dies; freezes all further spawning. */
  halted = false;

  private configCache: NightConfig | null = null;
  private started = false;

  constructor(private readonly mode: CampaignMode = 'guard') {}

  /** Begin (or restart) a night. Deterministic: no RNG is consumed here. */
  start(night: number): NightConfig {
    this.night = Math.max(1, Math.min(MAX_NIGHTS, Math.floor(night)));
    this.configCache = nightConfig(this.night, this.mode);
    this.elapsed = 0;
    // A short grace beat so the player hears the night start before the first
    // shambler arrives.
    this.spawnClock = 1.4;
    this.hazardClock = this.configCache.hazard ? Math.min(6, this.configCache.duration * 0.25) : 0;
    this.spawnedTotal = 0;
    this.killedTotal = 0;
    this.bossSpawned = false;
    this.bossKilled = false;
    this.pendingHazards = [];
    this.campaignComplete = false;
    this.halted = false;
    this.started = true;
    return this.configCache;
  }

  get config(): NightConfig {
    if (!this.configCache) this.configCache = nightConfig(this.night, this.mode);
    return this.configCache;
  }

  get bossIntroAt(): number {
    return this.config.duration * BOSS_INTRO_FRACTION;
  }

  get timeUp(): boolean {
    return this.elapsed >= this.config.duration;
  }

  /** True while a live boss from this night is on the field. */
  bossOf(enemies: readonly Enemy[]): Enemy | null {
    return enemies.find((enemy) => enemy.alive && enemy.isBoss) ?? null;
  }

  /**
   * The night is over only when the clock has run out *and* the field is empty.
   * On a boss night the boss must die — a timeout alone keeps the fight going.
   */
  canAdvance(enemies: readonly Enemy[]): boolean {
    if (this.halted) return false;
    if (!this.timeUp) return false;
    if (this.config.boss && !this.bossKilled) return false;
    if (!enemies.some((enemy) => enemy.alive)) return true;
    // Dawn sweeps the stragglers away: a cornered enemy that cannot reach a
    // door must never soft-lock the campaign.
    return this.elapsed >= this.config.duration + STRAGGLER_GRACE;
  }

  /** Force the night open (used after the campaign boss dies). */
  finishNow(): void {
    this.elapsed = this.config.duration;
  }

  update(dt: number, api: WaveSpawnApi, rng: Rng): void {
    if (!this.started || this.halted) return;
    this.elapsed += dt;

    const config = this.config;
    const alive = api.enemies.filter((enemy) => enemy.alive).length;

    if (this.elapsed < config.duration) {
      // Boss arrives once, mid-night, and is announced before it walks in.
      if (config.boss && !this.bossSpawned && this.elapsed >= this.bossIntroAt) {
        const boss = api.spawn(config.boss, this.night, true);
        if (boss) {
          this.bossSpawned = true;
          api.notify(`${boss.def.name} has entered the mansion!`, 'danger');
        }
      }

      // Spawn beats. One beat per frame at most, so a long frame (tab wake,
      // slow step) can never dump the whole night's horde in one tick.
      this.spawnClock -= dt;
      if (this.spawnClock <= 0) {
        this.spawnClock += config.interval;
        if (this.spawnClock <= 0) this.spawnClock = config.interval;
        if (alive < config.maxAlive) {
          const room = Math.min(config.group, config.maxAlive - alive);
          for (let i = 0; i < room; i += 1) {
            const enemy = api.spawn(pickEnemy(config, rng), this.night, false);
            if (!enemy) break;
            this.spawnedTotal += 1;
          }
        }
      }

      // Hazard schedule. The def is queued; the hazard system telegraphs it.
      const hazard = config.hazard;
      if (hazard && hazard.interval > 0) {
        this.hazardClock -= dt;
        if (this.hazardClock <= 0) {
          this.hazardClock += hazard.interval;
          this.pendingHazards.push(hazard);
        }
      }
    }
  }

  /** Record a kill so the campaign can report progress and the boss gate works. */
  recordKill(enemy: Enemy): void {
    this.killedTotal += 1;
    if (enemy.isBoss) {
      this.bossKilled = true;
      if (this.night >= MAX_NIGHTS) this.campaignComplete = true;
    }
  }

  /** Blood moon is ambient: it buffs everything for the whole night. */
  get ambientBuff(): { speedMul: number; damageMul: number } | null {
    const hazard = HAZARDS[this.night];
    return hazard?.buff ?? null;
  }

  snapshot(enemies: readonly Enemy[]): WaveSnapshot {
    return {
      night: this.night,
      elapsed: this.elapsed,
      duration: this.config.duration,
      spawnedTotal: this.spawnedTotal,
      killedTotal: this.killedTotal,
      bossSpawned: this.bossSpawned,
      bossAlive: Boolean(this.bossOf(enemies)),
      timeUp: this.timeUp,
      finished: this.canAdvance(enemies),
      maxAlive: this.config.maxAlive,
      group: this.config.group,
      interval: this.config.interval,
    };
  }
}
