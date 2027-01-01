/**
 * One match: six survivors, one Dream Hunter, a fixed 20 Hz simulation.
 * The Match is also the context every system runs against, so tests can drive a
 * whole game headlessly without touching the renderer or the DOM.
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
import { World, type Cell } from './World';
import { Player } from '../entities/Player';
import { DreamHunter } from '../entities/DreamHunter';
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
import { tickMonster } from '../systems/MonsterAI';
import { activateShield, startRepair, tickTurrets, tickUpkeep } from '../systems/CombatSystem';
import type { ActionResult, MatchContext, NotificationKind } from './types';

export type MatchState = 'playing' | 'victory' | 'defeat';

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
  eliminations: number;
  survivalSeconds: number;
}

export class Match implements MatchContext {
  readonly world = new World();
  readonly players: Player[] = [];
  readonly monster = new DreamHunter();
  readonly effects = new Effects();
  readonly tutorial = new Tutorial();
  readonly notifications: Notification[] = [];

  time = 0;
  /** Why the human lost, shown on the defeat screen. */
  defeatCause: string | null = null;
  state: MatchState = 'playing';
  eliminations = 0;
  monstersFelled = 0;

  private readonly rng: () => number;
  /** Difficulty the five bots play at (chosen in the lobby). */
  difficulty: Difficulty;
  private notificationId = 1;

  constructor(options: { rng?: () => number; difficulty?: Difficulty } = {}) {
    this.difficulty = options.difficulty ?? 'medium';
    this.rng = options.rng ?? Math.random;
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
    return this.state !== 'playing';
  }

  /** Seconds until the Dream Hunter arrives (0 once it is in the mansion). */
  get countdown(): number {
    return this.monster.state === 'waiting' ? Math.ceil(this.monster.spawnTimer) : 0;
  }

  get stats(): MatchStats {
    return {
      goldEarned: this.human.totalGoldEarned,
      buildingsBuilt: this.human.buildingsBuilt,
      monstersFelled: this.monstersFelled,
      eliminations: this.eliminations,
      survivalSeconds: this.time,
    };
  }

  /** Lobby hook: change the bots' skill level before a match starts. */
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
    } else {
      this.checkVictory();
    }
  }

  // ------------------------------------------------------------------ loop

  update(dt: number, input: MoveInput = { x: 0, y: 0 }): void {
    if (this.state !== 'playing') return;
    const step = Math.max(0, Math.min(dt, 0.25));
    if (step === 0) return;
    this.time += step;

    tickIncome(this, step);
    tickUpkeep(this, step);
    this.moveHuman(step, input);
    tickMonster(this, step, this.rng);
    tickTurrets(this, step);
    tickBots(this, step, this.rng);
    this.tutorial.update(this, this.human);
    this.effects.update(step);
    this.ageNotifications(step);
    this.players.forEach((p) => p.clampResources());
    this.checkVictory();
  }

  private ageNotifications(dt: number): void {
    for (let i = this.notifications.length - 1; i >= 0; i--) {
      const notification = this.notifications[i];
      notification.age += dt;
      if (notification.age >= notification.life) this.notifications.splice(i, 1);
    }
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
    player.moving = length > 0.01;
    if (player.moving) {
      player.animTime += dt;
      if (Math.abs(dx) >= Math.abs(dy)) player.facing = dx >= 0 ? 'right' : 'left';
      else player.facing = dy >= 0 ? 'down' : 'up';
      const distance = PLAYER.speed * dt;
      this.tryMove(player, dx * distance, dy * distance);
    }
  }

  /** Axis-separated collision so survivors slide along walls instead of sticking. */
  private tryMove(player: Player, dx: number, dy: number): void {
    const solid = (cell: Cell): boolean => {
      for (const other of this.players) {
        const room = this.world.roomById(other.roomId);
        if (cell.x === room.bed.x && cell.y === room.bed.y) return true;
        if (other.buildings.some((b) => b.cell.x === cell.x && b.cell.y === cell.y)) return true;
      }
      return false;
    };
    const passDoor = (cell: Cell): boolean => {
      const room = this.world.roomByDoorCell(cell.x, cell.y);
      return Boolean(room && room.id === player.roomId);
    };
    const nextX = player.x + dx;
    if (!this.world.circleHitsSolid(nextX, player.y, PLAYER.radius, passDoor, solid)) player.x = nextX;
    const nextY = player.y + dy;
    if (!this.world.circleHitsSolid(player.x, nextY, PLAYER.radius, passDoor, solid)) player.y = nextY;
    player.x = Math.max(0.4, Math.min(this.world.cols - 0.4, player.x));
    player.y = Math.max(0.4, Math.min(this.world.rows - 0.4, player.y));
  }

  /** Seconds left before dawn, never negative. */
  get dawnIn(): number {
    return Math.max(0, MATCH.dawnSeconds - this.time);
  }

  private checkVictory(): void {
    if (this.state !== 'playing') return;
    if (!this.human.alive) {
      this.state = 'defeat';
      return;
    }
    if (this.time >= MATCH.dawnSeconds) {
      this.state = 'victory';
      this.notify('Dawn breaks. The Dream Hunter retreats into the walls.', 'level');
      return;
    }
    if (this.aliveCount === 1) {
      this.state = 'victory';
      this.notify('You are the last survivor.', 'level');
    }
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

  inspectBed(): void {
    this.human.bedInspected = true;
  }

  /** Debug/QA helper: instantly finish the countdown. */
  summonMonster(): void {
    if (this.monster.state === 'waiting') this.monster.spawnTimer = 0.001;
  }

  get shieldSeconds(): number {
    return SHIELD.duration;
  }

  // --------------------------------------------------------------- restart

  reset(): void {
    resetBuildingIds();
    this.players.length = 0;
    this.world.rooms.forEach((room) => this.players.push(new Player(room.id, room)));
    // Rooms are created in a shuffled order; keep the roster indexed by player
    // index so `players[i]` and `players.find(p => p.index === i)` always agree.
    this.players.sort((a, b) => a.index - b.index);
    this.monster.reset();
    this.monster.level = DIFFICULTIES[this.difficulty].hunterLevel;
    this.monster.spawnTimer = MATCH.countdown;
    this.effects.clear();
    this.tutorial.reset();
    this.notifications.length = 0;
    this.time = 0;
    this.defeatCause = null;
    this.state = 'playing';
    this.eliminations = 0;
    this.monstersFelled = 0;
    this.notificationId = 1;
    this.notify(`The Dream Hunter arrives in ${MATCH.countdown}s. Claim your room.`, 'info');
    void MONSTER;
  }
}
