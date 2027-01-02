import {
  BED_LEVELS,
  DOOR_LEVELS,
  PLAYER,
  SHIELD,
  SHOP_EFFECTS,
  SURVIVORS,
  type ShopItemId,
  type TowerId,
} from '../game/GameConfig';
import { createBotRuntime, type BotRuntime } from '../game/botTypes';
import type { RoomDef } from '../game/World';
import { Bed } from './Bed';
import { Door } from './Door';
import { Building } from './Building';

export type Facing = 'down' | 'up' | 'left' | 'right';

/** One survivor: the human player or one of the five bots. */
export class Player {
  readonly index: number;
  readonly isBot: boolean;
  readonly name: string;
  readonly colours: { skin: string; hair: string; cloth: string; trim: string };
  /** Hairstyle 0-5 and outfit 0-2, so all six survivors look different. */
  readonly hairStyle: number;
  readonly outfit: number;

  alive = true;
  roomId: number;
  health: number = PLAYER.hp;
  gold: number = PLAYER.startingGold;
  energy: number = PLAYER.startingEnergy;
  shards: number = PLAYER.startingShards;

  readonly bed = new Bed();
  readonly door = new Door();
  readonly buildings: Building[] = [];
  readonly shopItems = new Set<ShopItemId>();

  /** Position in tile units (float, so movement is smooth). */
  x = 0;
  y = 0;
  facing: Facing = 'down';
  moving = false;
  animTime = 0;
  /** Looping work animation: placing, upgrading or channelling a repair. */
  action: 'build' | 'upgrade' | 'repair' | null = null;
  actionTimer = 0;

  /** Brief red flash when the hunter lands a hit (render only). */
  hitFlash = 0;
  repairRemaining = 0;
  repairCooldown = 0;
  shieldTimer = 0;
  shieldCooldown = 0;
  botThinkTimer = 0;
  botRepairCooldown = 0;
  /** State machine + pathing state, driven by `systems/BotBrain`. */
  readonly bot: BotRuntime;
  /** Fractional energy waiting to be credited and its indicator timer. */
  energyPending = 0;
  energyIndicatorTimer = 0;
  /** Set when the player opens their bed panel (used by the first mission). */
  bedInspected = false;

  // ------------------------------------------------------------------- sleep
  /**
   * The human is asleep unless walking. Everything automatic (stations,
   * purchases, upgrades, reloads) happens while they stay curled up.
   */
  sleeping = true;
  /** 'night' | 'moving' | 'arrived' | 'safe' | 'hurt' — drives the pose. */
  sleepReason: 'night' | 'moving' | 'arrived' | 'safe' | 'hurt' = 'night';
  /** Seconds spent asleep, used by the breathing animation. */
  sleepTimer = 0;
  /** Grace period after being hurt before curling up again. */
  wakeTimer = 0;
  /** Mouse-route waypoints, walked one tile at a time. */
  route: { x: number; y: number }[] = [];
  routeGoal: { x: number; y: number } | null = null;
  /** Seconds until the route is re-planned (throttles drag steering). */
  routeCooldown = 0;
  /** Lifetime counters for the result screen. */
  totalGoldEarned = 0;
  buildingsBuilt = 0;

  constructor(index: number, room: RoomDef) {
    this.index = index;
    this.isBot = index !== 0;
    this.name = SURVIVORS[index].name;
    this.colours = SURVIVORS[index];
    this.hairStyle = SURVIVORS[index].hairStyle;
    this.outfit = SURVIVORS[index].outfit;
    this.roomId = room.id;
    this.x = room.spawn.x + 0.5;
    this.y = room.spawn.y + 0.5;
    this.bot = createBotRuntime(this.x, this.y);
  }

  get bedIncome(): number {
    return this.bed.income;
  }

  get doorAlive(): boolean {
    return this.door.alive;
  }

  get shielded(): boolean {
    return this.shieldTimer > 0;
  }

  get shieldDuration(): number {
    return SHIELD.duration * (this.hasShopItem('aegis') ? 1 + SHOP_EFFECTS.aegisShieldBonus : 1);
  }

  hasShopItem(id: ShopItemId): boolean {
    return this.shopItems.has(id);
  }

  hasBuilding(type: TowerId): boolean {
    return this.buildings.some((building) => building.type === type);
  }

  buildingAt(cell: { x: number; y: number }): Building | null {
    return this.buildings.find((b) => b.cell.x === cell.x && b.cell.y === cell.y) ?? null;
  }

  countOf(type: TowerId): number {
    return this.buildings.filter((b) => b.type === type).length;
  }

  /** All turrets that can shoot (Mimics that became turrets included). */
  get turrets(): Building[] {
    return this.buildings.filter((b) => b.isTurret);
  }

  /** Total gold production per second (bed + ATM-style passives are event based). */
  get goldPerSecond(): number {
    return this.bed.income;
  }

  get energyPerSecond(): number {
    const moon = this.buildings.filter((b) => b.type === 'moon');
    return moon.reduce((sum, b) => sum + (b.level === 1 ? 2 : 4), 0);
  }

  get doorUpgradeLabel(): string {
    return this.door.next ? this.door.next.name : 'Maxed';
  }

  get bedUpgradeLabel(): string {
    return this.bed.next ? this.bed.next.name : 'Maxed';
  }

  /** Bed upgrades are gated behind door levels, exactly as the reference shows. */
  canUpgradeBed(): { ok: boolean; reason?: string } {
    if (this.bed.isMaxed) return { ok: false, reason: 'Already the best bed' };
    if (this.door.level < this.bed.requiresDoorLevel) {
      return { ok: false, reason: `Needs door level ${this.bed.requiresDoorLevel}` };
    }
    if (this.gold < this.bed.upgradeCost) return { ok: false, reason: 'Not enough gold' };
    return { ok: true };
  }

  canUpgradeDoor(): { ok: boolean; reason?: string } {
    if (this.door.maxLevel) return { ok: false, reason: 'Door is maxed' };
    if (this.gold < this.door.upgradeCost) return { ok: false, reason: 'Not enough gold' };
    return { ok: true };
  }

  /** Door level gate used by building validation. */
  get doorLevel(): number {
    return this.door.level;
  }

  /** Cost of the next bed level, useful for UI. */
  get nextBedIncome(): number {
    return this.bed.next ? this.bed.next.income : this.bed.income;
  }

  nextDoorHp(): number {
    return this.door.next ? this.door.next.hp : this.door.maxHp;
  }

  /** Sanity guard used by tests: nothing may go negative or exceed caps. */
  clampResources(): void {
    this.gold = Math.max(0, this.gold);
    this.energy = Math.max(0, this.energy);
    this.shards = Math.max(0, this.shards);
    this.health = Math.max(0, Math.min(PLAYER.hp, this.health));
    this.door.hp = Math.max(0, Math.min(this.door.maxHp, this.door.hp));
  }

  describeBed(): string {
    return `${this.bed.name} — ${BED_LEVELS[this.bed.level - 1].income}/s`;
  }

  describeDoor(): string {
    return `${this.door.name} — ${DOOR_LEVELS[this.door.level - 1].hp} HP`;
  }
}
