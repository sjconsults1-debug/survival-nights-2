/**
 * One campaign: six survivors, six rooms, a fifteen-night horde, a fixed-step
 * simulation. The Match is the `MatchContext` every system runs against, so a
 * whole campaign can be driven headlessly in tests without a renderer or DOM.
 */

import {
  DIFFICULTIES,
  MATCH,
  MONSTER,
  PLAYER,
  SHIELD,
  type Difficulty,
  type DifficultyDef,
  type ShopItemId,
  type TowerId,
} from './GameConfig';
import { ENEMIES, MAX_NIGHTS, nightConfig, type EnemyId, type NightConfig } from './HybridConfig';
import { World, type Cell } from './World';
import { Enemy, resetEnemyIds } from '../entities/Enemy';
import { Player } from '../entities/Player';
import { Effects } from '../systems/Effects';
import { Tutorial } from '../systems/TutorialSystem';
import { tickIncome } from '../systems/EconomySystem';
import {
  buyShopItem,
  placeBuilding,
  removeBuilding,
  resetBuildingIds,
  upgradeBed,
  upgradeBuilding,
  upgradeDoor,
} from '../systems/BuildingSystem';
import { tickBots } from '../systems/BotBrain';
import { BODY_RADIUS, canStandAt, keepSurvivorInside, tryMoveActor, unstickActor } from '../systems/Collision';
import { tickEnemies } from '../systems/EnemyAI';
import {
  activateShield,
  beginReload,
  makeProjectilePool,
  startRepair,
  tickProjectiles,
  tickStations,
  tickUpkeep,
  type Projectile,
} from '../systems/CombatSystem';
import { resetHazardIds, spawnHazardZone, tickHazards, type HazardZone } from '../systems/HazardSystem';
import { WaveDirector } from '../systems/WaveDirector';
import { mulberry32 } from './rng';
import type { ActionResult, MatchContext, NotificationKind } from './types';

export type MatchState = 'playing' | 'intermission' | 'victory' | 'defeat';

export interface Notification {
  id: number;
  text: string;
  kind: NotificationKind;
  age: number;
  life: number;
}

export interface MoveInput {
  x: number;
  y: number;
}

export interface MatchStats {
  goldEarned: number;
  buildingsBuilt: number;
  monstersFelled: number;
  /** Alias used by the hybrid result screen. */
  kills: number;
  eliminations: number;
  bosses: number;
  roomsSurviving: number;
  nightReached: number;
  survivalSeconds: number;
  score: number;
}

/** Gold granted for surviving a night. */
export const nightClearBonus = (night: number): number => 40 + night * 12;

/** Seconds of calm between nights. */
export const INTERMISSION_SECONDS = 8;

export class Match implements MatchContext {
  readonly world = new World();
  readonly players: Player[] = [];
  readonly enemies: Enemy[] = [];
  readonly projectiles: Projectile[] = makeProjectilePool();
  readonly effects = new Effects();
  readonly tutorial = new Tutorial();
  readonly notifications: Notification[] = [];
  readonly portal: Cell = { x: MONSTER.portal.x, y: MONSTER.portal.y };
  readonly mode: 'guard' | 'zombie' | 'lone';
  readonly hazardZones: HazardZone[] = [];
  waves: WaveDirector;

  time = 0;
  night = 1;
  /** Why the human lost, shown on the defeat screen. */
  defeatCause: string | null = null;
  state: MatchState = 'playing';
  eliminations = 0;
  enemiesFelled = 0;
  bossesFelled = 0;
  intermissionTimer = 0;
  /** Set the moment the campaign is won, so the result screen can celebrate. */
  campaignWon = false;

  private readonly rng: () => number;
  difficulty: Difficulty;
  private notificationId = 1;

  constructor(options: { rng?: () => number; difficulty?: Difficulty; mode?: 'guard' | 'zombie' | 'lone'; seed?: number } = {}) {
    this.difficulty = options.difficulty ?? 'medium';
    this.mode = options.mode ?? 'guard';
    const seed = options.seed ?? Math.floor(Math.random() * 2 ** 31);
    this.rng = options.rng ?? mulberry32(seed);
    this.waves = new WaveDirector(this.mode);
    this.reset();
  }

  // ---------------------------------------------------------------- context

  get human(): Player {
    return this.players.find((player) => !player.isBot) ?? this.players[0];
  }

  get alivePlayers(): Player[] {
    return this.players.filter((p) => p.alive);
  }

  get aliveCount(): number {
    return this.alivePlayers.length;
  }

  get isOver(): boolean {
    return this.state === 'victory' || this.state === 'defeat';
  }

  get nightConfig(): NightConfig {
    return nightConfig(this.night, this.mode);
  }

  /** Seconds left in the current night. */
  get nightRemaining(): number {
    return Math.max(0, this.nightConfig.duration - this.waves.elapsed);
  }

  /** Live boss, if one is on the field. */
  get boss(): Enemy | null {
    return this.waves.bossOf(this.enemies);
  }

  get aliveEnemies(): number {
    return this.enemies.filter((enemy) => enemy.alive).length;
  }

  get stats(): MatchStats {
    const rooms = this.players.filter((player) => player.door.alive).length;
    return {
      goldEarned: this.human.totalGoldEarned,
      buildingsBuilt: this.human.buildingsBuilt,
      monstersFelled: this.enemiesFelled,
      kills: this.enemiesFelled,
      eliminations: this.eliminations,
      bosses: this.bossesFelled,
      roomsSurviving: rooms,
      nightReached: this.night,
      survivalSeconds: this.time,
      score: this.score(),
    };
  }

  /** Campaign score, shown on the result screen. */
  score(): number {
    const nightBonus = (this.night - 1) * 500;
    return nightBonus + this.enemiesFelled * 25 + this.bossesFelled * 750 + this.human.gold;
  }

  setDifficulty(difficulty: Difficulty): void {
    this.difficulty = difficulty;
  }

  get difficultyDef(): DifficultyDef {
    return DIFFICULTIES[this.difficulty];
  }

  notify(text: string, kind: NotificationKind = 'info'): void {
    this.notifications.push({ id: this.notificationId++, text, kind, age: 0, life: 4.5 });
    if (this.notifications.length > 6) this.notifications.shift();
  }

  awardShards(player: Player, amount: number): void {
    if (amount <= 0) return;
    player.shards += amount;
  }

  eliminate(player: Player, cause: string): void {
    if (!player.alive) return;
    player.alive = false;
    player.health = 0;
    player.moving = false;
    player.route = [];
    player.routeGoal = null;
    player.repairRemaining = 0;
    this.eliminations += 1;
    this.effects.burst('death', player.x, player.y, 1.2, 0.9);
    this.notify(`${player.name} has been eliminated! ${cause}`, 'danger');
    if (player.isBot) {
      this.awardShards(this.human, MATCH.shardPerElimination);
    }
    if (player === this.human) {
      this.defeatCause = cause;
      this.state = 'defeat';
      this.waves.halted = true;
    }
  }

  /** Pay a kill exactly once: rewards, counters, boss bookkeeping. */
  killEnemy(enemy: Enemy, killer: Player | null): void {
    if (enemy.rewarded) return;
    enemy.rewarded = true;
    enemy.state = 'dead';
    enemy.hp = 0;
    this.enemiesFelled += 1;
    this.waves.recordKill(enemy);
    this.effects.burst('death', enemy.x, enemy.y, enemy.isBoss ? 2.4 : 0.8, 0.7);
    if (killer && killer.alive) {
      killer.gold += enemy.def.bounty;
      killer.totalGoldEarned += enemy.def.bounty;
      killer.clampResources();
      this.effects.gold(enemy.x, enemy.y - 0.4, enemy.def.bounty);
    }
    if (enemy.isBoss) {
      this.bossesFelled += 1;
      this.notify(`${enemy.def.name} is slain!`, 'level');
      this.effects.burst('levelup', enemy.x, enemy.y, 2.2, 1.2);
    }
  }

  // ------------------------------------------------------------------ loop

  update(dt: number, input: MoveInput = { x: 0, y: 0 }): void {
    if (this.state === 'defeat' || this.state === 'victory') return;
    const step = Math.max(0, Math.min(dt, 0.25));
    if (step === 0) return;
    this.time += step;

    if (this.state === 'intermission') {
      this.intermissionTimer = Math.max(0, this.intermissionTimer - step);
      this.tickQuiet(step);
      if (this.intermissionTimer <= 0) this.beginNight(this.night + 1);
      return;
    }

    tickIncome(this, step);
    tickUpkeep(this, step);
    this.moveHuman(step, input);
    this.placeSurvivorsInBounds();
    this.updateSleep(step);
    this.waves.update(step, this, this.rng);
    this.tickHazards(step);
    tickEnemies(this, step, this.rng);
    tickStations(this, step);
    tickProjectiles(this, step);
    tickBots(this, step, this.rng);
    this.tutorial.update(this, this.human);
    this.tickQuiet(step);
    this.checkNight();
  }

  private tickQuiet(step: number): void {
    this.effects.update(step);
    this.ageNotifications(step);
    this.players.forEach((p) => p.clampResources());
  }

  private ageNotifications(dt: number): void {
    for (let i = this.notifications.length - 1; i >= 0; i--) {
      const notification = this.notifications[i];
      notification.age += dt;
      if (notification.age >= notification.life) this.notifications.splice(i, 1);
    }
  }

  // ------------------------------------------------------------------ input

  /**
   * Click/drag destination. Plots an A* route through floor tiles, allows the
   * survivor's own open doorway, and refuses routes through walls, closed doors
   * or furniture.
   */
  setRoute(goal: Cell): ActionResult {
    if (this.isOver) return { ok: false, reason: 'The match is over' };
    const human = this.human;
    if (!human.alive) return { ok: false, reason: 'You are out of the match' };
    if (!this.world.isFloor(goal.x, goal.y)) return { ok: false, reason: 'You cannot walk there' };
    const from: Cell = { x: Math.floor(human.x), y: Math.floor(human.y) };
    const passDoor = (cell: Cell): boolean => {
      const room = this.world.roomByDoorCell(cell.x, cell.y);
      if (!room) return false;
      const owner = this.players.find((player) => player.roomId === room.id);
      if (!owner) return false;
      // Own doorway is passable only when the door is open; other doorways only
      // when their door has been destroyed.
      if (owner.index === human.index) return !owner.door.alive;
      return !owner.door.alive;
    };
    const path = this.world.findPath(from, goal, passDoor, (cell) => {
      // Furniture is solid, but the destination tile itself may hold the object
      // the player wants to inspect (their bed or a station).
      if (cell.x === goal.x && cell.y === goal.y) return false;
      return this.solidObjectAtFor(human, cell);
    });
    if (!path) return { ok: false, reason: 'No route there' };
    human.route = path.map((cell) => ({ x: cell.x + 0.5, y: cell.y + 0.5 }));
    human.routeGoal = { x: goal.x + 0.5, y: goal.y + 0.5 };
    human.routeCooldown = 0;
    return { ok: true };
  }

  clearRoute(): void {
    this.human.route = [];
    this.human.routeGoal = null;
  }

  private solidObjectAtFor(player: Player, cell: Cell): boolean {
    const room = this.world.roomById(player.roomId);
    if (cell.x === room.bed.x && cell.y === room.bed.y) return true;
    return this.players.some((owner) =>
      owner.buildings.some((building) => building.cell.x === cell.x && building.cell.y === cell.y),
    );
  }

  private moveHuman(dt: number, input: MoveInput): void {
    const player = this.human;
    if (!player.alive) return;
    let dx = Number.isFinite(input.x) ? input.x : 0;
    let dy = Number.isFinite(input.y) ? input.y : 0;
    const length = Math.hypot(dx, dy);
    if (length > 1) {
      dx /= length;
      dy /= length;
    }
    const keyboard = length > 0.01;
    if (keyboard) {
      // Manual steering always wins and cancels a mouse route.
      player.route = [];
      player.routeGoal = null;
    }

    if (keyboard) {
      player.moving = true;
      player.facing = Math.abs(dx) >= Math.abs(dy) ? (dx >= 0 ? 'right' : 'left') : dy >= 0 ? 'down' : 'up';
      const distance = PLAYER.speed * dt;
      this.tryMove(player, dx * distance, dy * distance);
      return;
    }

    if (player.route.length === 0) {
      player.moving = false;
      return;
    }

    player.routeCooldown = Math.max(0, player.routeCooldown - dt);
    const next = player.route[0];
    const toX = next.x - player.x;
    const toY = next.y - player.y;
    const distance = Math.hypot(toX, toY);
    if (distance < 0.08) {
      player.route.shift();
      if (player.route.length === 0) {
        player.moving = false;
        player.routeGoal = null;
        player.sleepReason = 'arrived';
      }
      return;
    }
    player.moving = true;
    player.facing = Math.abs(toX) >= Math.abs(toY) ? (toX >= 0 ? 'right' : 'left') : toY >= 0 ? 'down' : 'up';
    const step = Math.min(distance, PLAYER.speed * dt);
    const before = { x: player.x, y: player.y };
    this.tryMove(player, (toX / distance) * step, (toY / distance) * step);
    const moved = Math.hypot(player.x - before.x, player.y - before.y);
    if (moved < step * 0.35 && player.routeCooldown <= 0) {
      // Blocked (a door was repaired, a station was placed): re-plan once.
      const goal = player.routeGoal
        ? { x: Math.floor(player.routeGoal.x), y: Math.floor(player.routeGoal.y) }
        : { x: Math.floor(player.x), y: Math.floor(player.y) };
      player.route = [];
      player.routeCooldown = 0.35;
      const retry = this.setRoute(goal);
      if (!retry.ok) {
        player.routeGoal = null;
        player.moving = false;
      }
    }
  }

  private tryMove(player: Player, dx: number, dy: number): void {
    tryMoveActor(this, player, dx, dy, PLAYER.radius);
  }

  /**
   * Sleeping is authoritative game state, not an animation detail:
   * the human is asleep unless genuinely walking, and damage wakes them only
   * for a brief moment.
   */
  private updateSleep(dt: number): void {
    for (const player of this.players) {
      if (!player.alive) {
        player.sleeping = false;
        continue;
      }
      if (player.moving) {
        player.sleeping = false;
        player.sleepReason = 'moving';
        player.sleepTimer = 0;
        continue;
      }
      if (player.wakeTimer > 0) {
        player.sleeping = false;
        player.sleepReason = 'hurt';
        continue;
      }
      if (!player.sleeping) player.sleepReason = player.isBot ? 'safe' : 'arrived';
      player.sleeping = true;
      player.sleepTimer += dt;
    }
  }

  private placeSurvivorsInBounds(): void {
    for (const player of this.players) {
      if (!player.alive) continue;
      unstickActor(this, player, BODY_RADIUS);
      keepSurvivorInside(this, player);
    }
  }

  private tickHazards(step: number): void {
    const hazard = this.waves.config.hazard;
    // Queue the telegraphed zones the director scheduled.
    while (this.waves.pendingHazards.length > 0) {
      const def = this.waves.pendingHazards.shift();
      if (!def) break;
      const zone = spawnHazardZone(this, def, this.hazardZones, this.rng);
      if (zone) this.notify(def.warning, 'danger');
    }
    tickHazards(this, this.hazardZones, step);
    if (hazard?.buff) {
      // Blood moon is ambient; the multiplier is applied in `enemySpeedMul`.
      void hazard;
    }
  }

  /** Blood-moon speed/damage multiplier for the current night. */
  get hazardBuff(): { speedMul: number; damageMul: number } | null {
    return this.waves.ambientBuff;
  }

  /** Seconds left before dawn/next night (legacy HUD field). */
  get dawnIn(): number {
    return this.nightRemaining;
  }

  /** Time on the night clock, mirrored for the HUD. */
  get countdown(): number {
    return Math.ceil(this.nightRemaining);
  }

  private checkNight(): void {
    if (this.state !== 'playing') return;
    if (!this.human.alive) {
      this.state = 'defeat';
      return;
    }
    if (!this.waves.canAdvance(this.enemies)) return;

    const bonus = nightClearBonus(this.night);
    this.human.gold += bonus;
    this.human.totalGoldEarned += bonus;
    this.effects.gold(this.human.x, this.human.y - 0.8, bonus);
    for (const player of this.players) {
      if (!player.alive) continue;
      player.door.repair(player.door.maxHp * 0.25);
      player.health = Math.min(PLAYER.hp, player.health + 20);
      player.clampResources();
    }
    // Dawn clears the field: stragglers that could not reach a door dissolve.
    for (const enemy of this.enemies) {
      if (enemy.alive) this.effects.burst('cast', enemy.x, enemy.y, 0.6, 0.5);
    }
    this.enemies.length = 0;
    if (this.night >= MAX_NIGHTS) {
      this.state = 'victory';
      this.campaignWon = true;
      this.notify('The Behemoth falls. Dawn breaks over the mansion — you survived all 15 nights.', 'level');
      return;
    }
    this.state = 'intermission';
    this.intermissionTimer = INTERMISSION_SECONDS;
    this.notify(`Night ${this.night} survived (+${bonus} gold). Catch your breath.`, 'level');
  }

  /** Start (or restart) an arbitrary night. Used by tests and debug tools. */
  beginNight(night: number): NightConfig {
    this.night = Math.max(1, Math.min(MAX_NIGHTS, Math.floor(night)));
    this.enemies.length = 0;
    this.hazardZones.length = 0;
    for (const projectile of this.projectiles) projectile.active = false;
    const config = this.waves.start(this.night);
    this.state = 'playing';
    this.intermissionTimer = 0;
    this.notify(`Night ${this.night} begins. ${Math.round(config.duration)}s until dawn.`, 'info');
    return config;
  }

  // -------------------------------------------------------------- commands

  place(type: TowerId, cell: Cell): ActionResult {
    if (this.isOver) return { ok: false, reason: 'The match is over' };
    return placeBuilding(this, this.human, type, cell, this.rng);
  }

  upgradeBuilding(id: number): ActionResult {
    if (this.isOver) return { ok: false, reason: 'The match is over' };
    return upgradeBuilding(this, this.human, id);
  }

  removeBuilding(id: number): ActionResult {
    if (this.isOver) return { ok: false, reason: 'The match is over' };
    return removeBuilding(this, this.human, id);
  }

  upgradeBed(): ActionResult {
    if (this.isOver) return { ok: false, reason: 'The match is over' };
    return upgradeBed(this, this.human);
  }

  upgradeDoor(): ActionResult {
    if (this.isOver) return { ok: false, reason: 'The match is over' };
    return upgradeDoor(this, this.human);
  }

  buyShopItem(id: ShopItemId): ActionResult {
    if (this.isOver) return { ok: false, reason: 'The match is over' };
    return buyShopItem(this, this.human, id, this.rng);
  }

  repair(): { ok: boolean; reason?: string } {
    if (this.isOver) return { ok: false, reason: 'The match is over' };
    return startRepair(this, this.human);
  }

  shield(): { ok: boolean; reason?: string } {
    if (this.isOver) return { ok: false, reason: 'The match is over' };
    return activateShield(this, this.human);
  }

  /**
   * Manual reload of one station. Free, instant to start, and it never wakes
   * the human: the station animates, the survivor keeps sleeping.
   */
  reloadStation(id: number): ActionResult {
    if (this.isOver) return { ok: false, reason: 'The match is over' };
    const station = this.human.buildings.find((building) => building.id === id);
    if (!station) return { ok: false, reason: 'No such station' };
    if (!station.isStation) return { ok: false, reason: 'That building has no magazine' };
    if (station.reloadTimer > 0) return { ok: false, reason: 'Already reloading' };
    if (station.magazine >= station.magazineSize) return { ok: false, reason: 'Magazine is full' };
    beginReload(station);
    return { ok: true, message: `${station.name} reloading` };
  }

  inspectBed(): void {
    this.human.bedInspected = true;
  }

  /** Debug/QA helper: drop one enemy next to the portal immediately. */
  summonMonster(id: EnemyId = 'walker'): Enemy | null {
    return this.spawnEnemy(id, false);
  }

  /** WaveDirector spawn hook. */
  spawn(id: EnemyId, night: number, isBoss: boolean): Enemy | null {
    void night;
    return this.spawnEnemy(id, isBoss);
  }

  /**
   * Keeps spawns on legal floor away from furniture and out of every room: the
   * horde always enters through the hall and has to break in.
   */
  spawnEnemy(id: EnemyId, isBoss: boolean): Enemy | null {
    // Hard cap: corpses still fading count towards the field limit, so a burst
    // of kills cannot let the director over-fill the mansion.
    const onField = this.enemies.filter((enemy) => enemy.state !== 'dead').length;
    if (onField >= this.nightConfig.maxAlive + 1) return null;
    const corridor = this.world.corridor;
    const candidates: Cell[] = [];
    for (let y = corridor.y; y < corridor.y + corridor.h; y += 1) {
      for (let x = corridor.x; x < corridor.x + corridor.w; x += 1) {
        if (!this.world.isFloor(x, y)) continue;
        if (this.world.isDoorCell(x, y)) continue;
        // Keep a little distance from the portal so a crowd does not stack on
        // the spawn point, and never spawn on top of a survivor.
        if (Math.hypot(x + 0.5 - this.portal.x, y + 0.5 - this.portal.y) < 1) continue;
        if (this.players.some((p) => p.alive && Math.hypot(p.x - (x + 0.5), p.y - (y + 0.5)) < 2)) continue;
        candidates.push({ x, y });
      }
    }
    if (candidates.length === 0) return null;
    for (let attempt = 0; attempt < 40; attempt += 1) {
      const cell = candidates[Math.floor(this.rng() * candidates.length) % candidates.length];
      const x = cell.x + 0.5;
      const y = cell.y + 0.5;
      if (!canStandAt(this, x, y, ENEMIES[id].radius)) continue;
      if (this.players.some((p) => p.buildings.some((b) => b.cell.x === cell.x && b.cell.y === cell.y))) continue;
      const enemy = new Enemy({ id, night: this.night, x, y, isBoss });
      this.enemies.push(enemy);
      this.effects.burst('cast', x, y, 0.5, 0.4);
      return enemy;
    }
    return null;
  }

  get shieldSeconds(): number {
    return SHIELD.duration;
  }

  // --------------------------------------------------------------- restart

  reset(): void {
    resetBuildingIds();
    resetEnemyIds();
    resetHazardIds();
    this.players.length = 0;
    this.world.rooms.forEach((room) => this.players.push(new Player(room.id, room)));
    this.players.sort((a, b) => a.index - b.index);
    // The human starts the campaign curled up *beside* the bed, never on it;
    // the bots keep their room spawn so their economy routines start centred.
    for (const player of this.players.filter((entry) => !entry.isBot)) {
      const room = this.world.roomById(player.roomId);
      const anchor = room.doorAnchor;
      const beside = this.world
        .roomCells(room)
        .filter((cell) => Math.abs(cell.x - room.bed.x) + Math.abs(cell.y - room.bed.y) === 1)
        .sort(
          (a, b) =>
            Math.abs(a.x - anchor.x) - Math.abs(b.x - anchor.x) ||
            Math.abs(a.y - anchor.y) - Math.abs(b.y - anchor.y),
        )[0];
      if (beside) {
        player.x = beside.x + 0.5;
        player.y = beside.y + 0.5;
      }
    }
    this.enemies.length = 0;
    this.hazardZones.length = 0;
    for (const projectile of this.projectiles) projectile.active = false;
    this.effects.clear();
    this.tutorial.reset();
    this.notifications.length = 0;
    this.time = 0;
    this.night = 1;
    this.defeatCause = null;
    this.state = 'playing';
    this.intermissionTimer = 0;
    this.eliminations = 0;
    this.enemiesFelled = 0;
    this.bossesFelled = 0;
    this.campaignWon = false;
    this.notificationId = 1;
    const human = this.human;
    if (human) {
      human.sleeping = true;
      human.sleepReason = 'night';
      human.sleepTimer = 0;
      human.route = [];
      human.routeGoal = null;
    }
    this.waves = new WaveDirector(this.mode);
    this.waves.start(1);
    this.notify('Night 1 of 15. Claim your room — the dead arrive shortly.', 'info');
  }

  /** Advance to the next night right now (skips the intermission). */
  nextNight(): void {
    if (this.state === 'victory' || this.state === 'defeat') return;
    if (this.night >= MAX_NIGHTS) return;
    this.beginNight(this.night + 1);
  }
}
