/**
 * The five bots are real players: they earn gold, upgrade doors and beds, build
 * turrets and workshops, repair damage and spend dream shards — all through the
 * same validated commands the human uses. A bot can therefore lose, just like
 * the player.
 */

import { MATCH, SHOP_ITEMS, TOWERS } from '../game/GameConfig';
import type { Player } from '../entities/Player';
import type { MatchContext } from '../game/types';
import type { Cell } from '../game/World';
import {
  buyShopItem,
  canAfford,
  costOf,
  freeTile,
  placeBuilding,
  upgradeBed,
  upgradeBuilding,
  upgradeDoor,
} from './BuildingSystem';
import { startRepair } from './CombatSystem';

export function tickBots(ctx: MatchContext, dt: number, rng: () => number = Math.random): void {
  for (const bot of ctx.players) {
    if (!bot.isBot || !bot.alive) continue;
    bot.botThinkTimer -= dt;
    if (bot.botThinkTimer > 0) continue;
    bot.botThinkTimer = MATCH.botThinkInterval;
    think(ctx, bot, rng);
  }
}

function think(ctx: MatchContext, bot: Player, rng: () => number): void {
  const monsterNear = ctx.monster.targetIndex === bot.index && ctx.monster.alive;
  // Gold the bot refuses to spend so it can always reach the next upgrade.
  const reserve = bot.door.level < 4 ? bot.door.upgradeCost + 30 : 80;

  // 1. Patch the door with the same Fix channel the human uses.
  if (monsterNear && bot.door.hpRatio < 0.75 && bot.repairCooldown <= 0) {
    startRepair(ctx, bot);
    return;
  }

  // 2. Keep the door ahead of the hunter: levels gate better beds too.
  if (bot.door.level < 4 && bot.gold >= bot.door.upgradeCost + 30) {
    upgradeDoor(ctx, bot);
    return;
  }

  // 3. Grow the economy once the room is safe.
  if (bot.canUpgradeBed().ok && bot.gold >= bot.bed.upgradeCost + 20) {
    upgradeBed(ctx, bot);
    return;
  }

  // 4. Always keep one turret alive and shooting.
  if (bot.countOf('ballista') < 1 && canAfford(bot, TOWERS.ballista.goldCost, 'gold')) {
    const cell = buildSpot(ctx, bot);
    if (cell && placeBuilding(ctx, bot, 'ballista', cell, rng).ok) return;
  }

  // 5. Moon Energy unlocks every other technology.
  if (bot.countOf('moon') < 1 && bot.door.level >= 2 && bot.gold >= TOWERS.moon.goldCost + 30) {
    const cell = buildSpot(ctx, bot);
    if (cell && placeBuilding(ctx, bot, 'moon', cell, rng).ok) return;
  }

  // 6. Tech paid for with stored energy.
  if (bot.countOf('moon') > 0) {
    for (const type of ['radar', 'scripture', 'repairBench', 'devilsBook', 'spiderNet', 'aegis'] as const) {
      if (bot.hasBuilding(type)) continue;
      const cost = costOf(TOWERS[type]);
      if (!canAfford(bot, cost.amount, cost.currency)) continue;
      const cell = buildSpot(ctx, bot);
      if (cell && placeBuilding(ctx, bot, type, cell, rng).ok) return;
    }
  }

  // 7. More turrets, then turret upgrades — only with gold above the reserve.
  if (bot.countOf('ballista') < 4 && bot.gold >= TOWERS.ballista.goldCost + reserve) {
    const cell = buildSpot(ctx, bot);
    if (cell && placeBuilding(ctx, bot, 'ballista', cell, rng).ok) return;
  }

  const turret = bot.turrets.find((t) => !t.isMaxed && canAfford(bot, t.upgradeCost, 'gold'));
  if (turret && bot.gold >= turret.upgradeCost + reserve) {
    upgradeBuilding(ctx, bot, turret.id);
    return;
  }

  // 8. Cannon once the room can afford to be defended hard.
  if (bot.countOf('cannon') < 1 && bot.countOf('moon') > 0 && bot.gold >= TOWERS.cannon.goldCost + reserve) {
    const cell = buildSpot(ctx, bot);
    if (cell && placeBuilding(ctx, bot, 'cannon', cell, rng).ok) return;
  }

  // 9. Spend shards on dream shop upgrades.
  if (bot.shards > 0) {
    const item = SHOP_ITEMS.filter((entry) => !bot.hasShopItem(entry.id)).sort((a, b) => a.price - b.price)[0];
    if (item && bot.shards >= item.price && rng() < 0.5) {
      buyShopItem(ctx, bot, item.id);
    }
  }
}

/** A free tile in the bot's room, preferring ones facing the door. */
function buildSpot(ctx: MatchContext, bot: Player): Cell | null {
  const room = ctx.world.roomById(bot.roomId);
  const anchor = room.doorAnchor;
  const candidates: Cell[] = [];
  for (const cell of ctx.world.roomCells(room)) {
    if (cell.x === room.bed.x && cell.y === room.bed.y) continue;
    if (bot.buildings.some((b) => b.cell.x === cell.x && b.cell.y === cell.y)) continue;
    candidates.push(cell);
  }
  if (candidates.length === 0) return freeTile(ctx, bot);
  candidates.sort(
    (a, b) =>
      Math.hypot(a.x - anchor.x, a.y - anchor.y) - Math.hypot(b.x - anchor.x, b.y - anchor.y),
  );
  return candidates[0];
}
