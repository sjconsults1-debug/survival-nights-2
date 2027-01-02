/**
 * Placement, upgrades and removal. Every rule from spec §4.2, §8.4 and §19
 * (upgrade validation) is enforced here, and every command returns a reason
 * instead of silently doing nothing.
 */

import { MIMIC_TABLE, TOWERS, type ShopItemId, type TowerDef, type TowerId } from '../game/GameConfig';
import { Building } from '../entities/Building';
import type { Player } from '../entities/Player';
import type { ActionResult, MatchContext } from '../game/types';
import type { Cell } from '../game/World';

let nextBuildingId = 1;

export function resetBuildingIds(): void {
  nextBuildingId = 1;
}

export function costOf(def: TowerDef): { amount: number; currency: 'gold' | 'energy' } {
  if (def.energyCost > 0) return { amount: def.energyCost, currency: 'energy' };
  return { amount: def.goldCost, currency: 'gold' };
}

export function upgradeCurrency(def: TowerDef): 'gold' | 'energy' {
  return def.energyCost > 0 ? 'energy' : 'gold';
}

export function canAfford(player: Player, amount: number, currency: 'gold' | 'energy'): boolean {
  return currency === 'gold' ? player.gold >= amount : player.energy >= amount;
}

export function spend(player: Player, amount: number, currency: 'gold' | 'energy'): void {
  if (currency === 'gold') player.gold = Math.max(0, player.gold - amount);
  else player.energy = Math.max(0, player.energy - amount);
}

export function refund(player: Player, amount: number, currency: 'gold' | 'energy'): void {
  if (amount <= 0) return;
  if (currency === 'gold') player.gold += amount;
  else player.energy += amount;
}

export function validatePlacement(
  ctx: MatchContext,
  player: Player,
  type: TowerId,
  cell: Cell,
): ActionResult {
  if (!player.alive) return { ok: false, reason: 'You are out of the match' };
  const def = TOWERS[type];
  if (!def) return { ok: false, reason: 'Unknown building' };

  const room = ctx.world.roomById(player.roomId);
  if (ctx.world.roomOf(cell.x, cell.y)?.id !== room.id) {
    return { ok: false, reason: 'You can only build inside your own room' };
  }
  if (!ctx.world.isRoomInterior(room, cell.x, cell.y)) {
    return { ok: false, reason: 'That tile is not buildable' };
  }
  if (cell.x === room.bed.x && cell.y === room.bed.y) {
    return { ok: false, reason: 'That tile is taken by your bed' };
  }
  if (player.buildings.some((b) => b.cell.x === cell.x && b.cell.y === cell.y)) {
    return { ok: false, reason: 'That tile is already occupied' };
  }
  // Never build on top of a survivor: furniture is solid, so placing it under a
  // body would embed that body inside geometry.
  const occupied = ctx.players.some(
    (other) =>
      other.alive &&
      ctx.world.roomById(other.roomId).id === room.id &&
      Math.hypot(other.x - (cell.x + 0.5), other.y - (cell.y + 0.5)) < 0.7,
  );
  if (occupied) return { ok: false, reason: 'Someone is standing there' };
  if (player.door.level < def.levelRequiresDoor) {
    return { ok: false, reason: `Needs door level ${def.levelRequiresDoor}` };
  }
  if (def.requiresBuilding && !player.hasBuilding(def.requiresBuilding)) {
    return { ok: false, reason: `Build ${TOWERS[def.requiresBuilding].name} first` };
  }
  if (type === 'repairBench' && player.countOf('repairBench') >= 2) {
    return { ok: false, reason: 'Repair benches are limited to two' };
  }
  if (type !== 'mimic' && type !== 'repairBench' && type !== 'radar' && type !== 'scripture' && type !== 'devilsBook' && type !== 'aegis' && type !== 'spiderNet') {
    // Turrets and energy wells are capped so a room cannot be filled entirely.
    if (player.countOf(type) >= (type === 'moon' ? 2 : 8)) {
      return { ok: false, reason: 'Limit reached for that building' };
    }
  }
  const cost = costOf(def);
  if (!canAfford(player, cost.amount, cost.currency)) {
    return { ok: false, reason: `Not enough ${cost.currency}` };
  }
  return { ok: true };
}

export function placeBuilding(
  ctx: MatchContext,
  player: Player,
  type: TowerId,
  cell: Cell,
  rng: () => number = Math.random,
): ActionResult {
  const check = validatePlacement(ctx, player, type, cell);
  if (!check.ok) return check;

  const def = TOWERS[type];
  const cost = costOf(def);
  spend(player, cost.amount, cost.currency);

  const building = new Building(nextBuildingId++, type, { x: cell.x, y: cell.y }, player.index);
  player.buildings.push(building);
  player.buildingsBuilt += 1;
  const anchor = ctx.world.roomById(player.roomId).doorAnchor;
  building.aim = Math.atan2(anchor.y - (cell.y + 0.5), anchor.x - (cell.x + 0.5));
  player.action = 'build';
  player.actionTimer = 0.9;
  ctx.effects.burst('build', cell.x + 0.5, cell.y + 0.5, 0.9, 0.5);

  if (type === 'mimic') revealMimic(ctx, player, building, rng);

  player.clampResources();
  return { ok: true, message: `${def.name} built` };
}

/** A Mimic turns into a random building the moment it is placed (spec §11.2). */
export function revealMimic(
  ctx: MatchContext,
  player: Player,
  mimic: Building,
  rng: () => number = Math.random,
): TowerId | null {
  const candidates = MIMIC_TABLE.filter((entry) => !player.hasBuilding(entry.id));
  const table = candidates.length > 0 ? candidates : MIMIC_TABLE;
  const total = table.reduce((sum, entry) => sum + entry.weight, 0);
  let roll = rng() * total;
  let picked = table[table.length - 1];
  for (const entry of table) {
    roll -= entry.weight;
    if (roll <= 0) {
      picked = entry;
      break;
    }
  }

  const index = player.buildings.indexOf(mimic);
  if (index >= 0) player.buildings.splice(index, 1);
  const revealed = new Building(nextBuildingId++, picked.id, mimic.cell, player.index);
  revealed.level = picked.level;
  revealed.revealed = true;
  revealed.flash = 0.6;
  player.buildings.push(revealed);

  ctx.effects.burst('levelup', mimic.cell.x + 0.5, mimic.cell.y + 0.5, 1.1, 0.7);
  ctx.notify(`The Mimic became ${revealed.name}!`, 'good');
  return picked.id;
}

export function findBuilding(player: Player, id: number): Building | null {
  return player.buildings.find((b) => b.id === id) ?? null;
}

export function upgradeBuilding(ctx: MatchContext, player: Player, buildingId: number): ActionResult {
  if (!player.alive) return { ok: false, reason: 'You are out of the match' };
  const building = findBuilding(player, buildingId);
  if (!building) return { ok: false, reason: 'That building is gone' };
  if (building.isMaxed) return { ok: false, reason: 'Already fully upgraded' };

  const currency = upgradeCurrency(building.def);
  const cost = building.upgradeCost;
  if (!canAfford(player, cost, currency)) return { ok: false, reason: `Not enough ${currency}` };

  spend(player, cost, currency);
  building.upgrade();
  player.action = 'upgrade';
  player.actionTimer = 0.9;
  ctx.effects.burst('build', building.cell.x + 0.5, building.cell.y + 0.5, 1, 0.5);
  player.clampResources();
  return { ok: true, message: `${building.name} ready` };
}

export function removeBuilding(ctx: MatchContext, player: Player, buildingId: number): ActionResult {
  if (!player.alive) return { ok: false, reason: 'You are out of the match' };
  const building = findBuilding(player, buildingId);
  if (!building) return { ok: false, reason: 'That building is gone' };

  const currency = upgradeCurrency(building.def);
  const amount = building.refund(currency);
  const index = player.buildings.findIndex((b) => b.id === buildingId);
  if (index >= 0) player.buildings.splice(index, 1);
  refund(player, amount, currency);
  ctx.effects.burst('build', building.cell.x + 0.5, building.cell.y + 0.5, 0.7, 0.4);
  return { ok: true, message: `Removed — refunded ${amount} ${currency}` };
}

export function upgradeBed(ctx: MatchContext, player: Player): ActionResult {
  const check = player.canUpgradeBed();
  if (!check.ok) return { ok: false, reason: check.reason };
  const cost = player.bed.upgradeCost;
  player.gold -= cost;
  player.bed.upgrade();
  player.action = 'upgrade';
  player.actionTimer = 0.9;
  const room = ctx.world.roomById(player.roomId);
  ctx.effects.burst('build', room.bed.x + 0.5, room.bed.y + 0.5, 1, 0.5);
  ctx.effects.text(room.bed.x + 0.5, room.bed.y - 0.4, `${player.bed.name}`, 1.6);
  player.clampResources();
  return { ok: true, message: `Bed upgraded to ${player.bed.name}` };
}

export function upgradeDoor(ctx: MatchContext, player: Player): ActionResult {
  const check = player.canUpgradeDoor();
  if (!check.ok) return { ok: false, reason: check.reason };
  player.gold -= player.door.upgradeCost;
  player.door.upgrade();
  player.action = 'upgrade';
  player.actionTimer = 0.9;
  const anchor = ctx.world.roomById(player.roomId).doorAnchor;
  ctx.effects.burst('build', anchor.x + 0.5, anchor.y + 0.5, 1, 0.5);
  player.clampResources();
  return { ok: true, message: `Door upgraded to ${player.door.name}` };
}

export function buyShopItem(
  ctx: MatchContext,
  player: Player,
  itemId: ShopItemId,
  rng: () => number = Math.random,
): ActionResult {
  if (!player.alive) return { ok: false, reason: 'You are out of the match' };
  if (player.hasShopItem(itemId)) return { ok: false, reason: 'Already owned' };
  const price = shopPrice(itemId);
  if (player.shards < price) return { ok: false, reason: 'Not enough dream shards' };
  void rng;

  player.shards -= price;
  player.shopItems.add(itemId);

  if (itemId === 'repairBench') {
    const free = freeTile(ctx, player);
    if (free) {
      const bench = new Building(nextBuildingId++, 'repairBench', free, player.index);
      player.buildings.push(bench);
      ctx.effects.burst('build', free.x + 0.5, free.y + 0.5, 1, 0.6);
    }
  }
  ctx.effects.burst('levelup', roomCentre(ctx, player).x, roomCentre(ctx, player).y, 1.2, 0.8);
  player.clampResources();
  return { ok: true, message: 'Purchased' };
}

function shopPrice(id: ShopItemId): number {
  const prices: Record<ShopItemId, number> = {
    exorcismBell: 20,
    vampireStatue: 50,
    refrigerator: 30,
    atm: 10,
    spiderNet: 50,
    aegis: 50,
    repairBench: 10,
  };
  return prices[id];
}

function roomCentre(ctx: MatchContext, player: Player): { x: number; y: number } {
  const room = ctx.world.roomById(player.roomId);
  return { x: room.spawn.x + 0.5, y: room.spawn.y + 0.5 };
}

/** First free buildable tile in a room, used for shop-granted buildings. */
export function freeTile(ctx: MatchContext, player: Player): Cell | null {
  const room = ctx.world.roomById(player.roomId);
  for (const cell of ctx.world.roomCells(room)) {
    if (cell.x === room.bed.x && cell.y === room.bed.y) continue;
    if (player.buildings.some((b) => b.cell.x === cell.x && b.cell.y === cell.y)) continue;
    return cell;
  }
  return null;
}

/** Is this room cell occupied by anything? Used by the renderer and UI. */
export function cellOccupied(player: Player, cell: Cell): boolean {
  const room = player.buildings.find((b) => b.cell.x === cell.x && b.cell.y === cell.y);
  return Boolean(room);
}
