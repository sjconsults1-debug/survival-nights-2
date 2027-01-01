/**
 * Turret fire, door damage, player damage and every passive combat modifier.
 * Damage is applied on fixed-step timers, never per rendered frame (§19).
 */

import { DIFFICULTIES, MATCH, MODIFIERS, MONSTER, REPAIR, SHIELD, SHOP_EFFECTS } from '../game/GameConfig';
import type { Player } from '../entities/Player';
import type { MatchContext } from '../game/types';
import { upgradeCurrency, spend } from './BuildingSystem';

export interface CombatDeps {
  rng?: () => number;
}

export function tickTurrets(ctx: MatchContext, dt: number, deps: CombatDeps = {}): void {
  void deps;
  const monster = ctx.monster;
  if (!monster.alive || monster.state === 'waiting') return;

  for (const player of ctx.players) {
    if (!player.alive) continue;
    for (const turret of player.turrets) {
      turret.cooldown = Math.max(0, turret.cooldown - dt);
      turret.fireFlash = Math.max(0, turret.fireFlash - dt);

      const from = { x: turret.cell.x + 0.5, y: turret.cell.y + 0.5 };
      const range = turret.range * (player.hasBuilding('radar') ? 1 + MODIFIERS.radarRangeBonus : 1);
      const distance = Math.hypot(monster.x - from.x, monster.y - from.y);
      if (distance > range) continue;
      if (!lineOfFire(ctx, from, { x: monster.x, y: monster.y })) continue;
      // Track the target even while reloading so the barrels visibly follow it.
      turret.aim = Math.atan2(monster.y - from.y, monster.x - from.x);
      if (turret.cooldown > 0) continue;
      turret.fireFlash = 0.16;

      let fireRate = turret.fireRate;
      if (player.hasBuilding('scripture')) fireRate *= 1 + MODIFIERS.scriptureFireRateBonus;
      if (player.hasBuilding('devilsBook')) {
        const anchor = ctx.world.roomById(player.roomId).doorAnchor;
        const doorDistance = Math.hypot(anchor.x - monster.x, anchor.y - monster.y);
        const closeness = Math.max(0, 1 - doorDistance / MODIFIERS.devilsBookFullBonusRange);
        fireRate *= 1 + MODIFIERS.devilsBookMaxBonus * closeness;
      }
      turret.cooldown = 1 / Math.max(0.1, fireRate);

      ctx.effects.projectile(from.x, from.y, monster.x, monster.y);
      const dealt = monster.takeDamage(turret.damage);
      if (dealt > 0) ctx.effects.damage(monster.x, monster.y - 0.5, dealt);
      if (monster.hp <= 0) {
        killMonster(ctx, player);
        return;
      }
    }
  }
}

/** Line of fire: walls block, intact doors block, open/destroyed doors do not. */
export function lineOfFire(
  ctx: MatchContext,
  from: { x: number; y: number },
  to: { x: number; y: number },
): boolean {
  return ctx.world.hasLineOfSight(from, to, (cell) => {
    const room = ctx.world.roomByDoorCell(cell.x, cell.y);
    if (!room) return false;
    const owner = ctx.players.find((p) => p.roomId === room.id);
    return Boolean(owner && !owner.door.alive);
  });
}

export function killMonster(ctx: MatchContext, killer: Player): void {
  const monster = ctx.monster;
  monster.state = 'dead';
  monster.hp = 0;
  monster.path = [];
  monster.spawnTimer = MATCH.respawnDelay;
  monster.hitFlash = 0;
  ctx.effects.burst('death', monster.x, monster.y, 2, 1.1);
  ctx.notify(`${killer.name} felled the Dream Hunter (Lv.${monster.level})`, 'good');
  const reward = ctx.difficulty ? DIFFICULTIES[ctx.difficulty].hunterReward : 1;
  killer.gold += MONSTER.rewardGold * reward;
  ctx.awardShards(killer, Math.round(MONSTER.rewardShards * reward));
  ctx.monstersFelled += 1;
  killer.clampResources();
}

/** The monster swings at a door. Returns true if the door was destroyed. */
export function strikeDoor(ctx: MatchContext, player: Player, rng: () => number = Math.random): boolean {
  const monster = ctx.monster;
  if (!player.alive || !player.door.alive) return player.door.hp <= 0;

  // Flat level damage, but never less than a fraction of the door's own pool so
  // that upgraded doors cannot become unbreakable.
  let damage = Math.max(monster.stats.doorDamage, player.door.maxHp * MONSTER.doorDamageFraction);
  if (player.shielded) damage *= SHIELD.damageMultiplier;
  if (player.hasShopItem('aegis')) damage *= 1 - SHOP_EFFECTS.aegisDoorReduction;

  const dealt = player.door.damage(damage);
  const anchor = ctx.world.roomById(player.roomId).doorAnchor;
  ctx.effects.damage(anchor.x + 0.5, anchor.y + 0.2, dealt);
  ctx.effects.burst('hit', anchor.x + 0.5, anchor.y + 0.5, 0.35, 0.3);

  if (player.hasShopItem('atm')) {
    player.gold += SHOP_EFFECTS.atmGold;
    ctx.effects.gold(anchor.x + 0.5, anchor.y - 0.3, SHOP_EFFECTS.atmGold);
  }
  if (player.hasShopItem('vampireStatue')) {
    const reflected = monster.takeDamage(dealt * SHOP_EFFECTS.vampireReflect);
    if (reflected > 0) ctx.effects.damage(monster.x, monster.y - 0.5, reflected);
  }
  if (player.hasShopItem('exorcismBell') && rng() < SHOP_EFFECTS.exorcismBellChance) {
    monster.stunTimer = Math.max(monster.stunTimer, SHOP_EFFECTS.exorcismBellStun);
    ctx.effects.text(monster.x, monster.y - 0.8, 'Stunned!', 1.2);
  }

  player.clampResources();
  if (monster.hp <= 0) {
    killMonster(ctx, player);
    return false;
  }
  if (!player.door.alive) {
    ctx.notify(`${player.name}'s ${player.door.name} was smashed open!`, 'danger');
    return true;
  }
  return false;
}

/**
 * The Dream Hunter's curse (level 2+): a channelled blow that lands for extra
 * damage on the door it is attacking.
 */
export function castCurse(ctx: MatchContext, player: Player): number {
  const monster = ctx.monster;
  const anchor = ctx.world.roomById(player.roomId).doorAnchor;
  let damage = MONSTER.castBonusDamage;
  if (player.shielded) damage *= SHIELD.damageMultiplier;
  if (player.hasShopItem('aegis')) damage *= 1 - SHOP_EFFECTS.aegisDoorReduction;
  const dealt = player.door.damage(damage);
  ctx.effects.burst('cast', anchor.x + 0.5, anchor.y + 0.5, 1.6, 0.8);
  ctx.effects.damage(anchor.x + 0.5, anchor.y - 0.2, dealt);
  ctx.effects.burst('hit', anchor.x + 0.5, anchor.y + 0.5, 0.4, 0.35);
  if (!player.isBot) {
    ctx.notify(`The curse tears ${Math.round(dealt)} HP from your door!`, 'danger');
  }
  if (player.hasShopItem('vampireStatue')) {
    const reflected = monster.takeDamage(dealt * SHOP_EFFECTS.vampireReflect);
    if (reflected > 0) ctx.effects.damage(monster.x, monster.y - 0.5, reflected);
  }
  player.clampResources();
  if (player.door.alive && player.door.hpRatio < 0.25) {
    ctx.notify(`${player.name}'s door is about to give way!`, 'danger');
  }
  return dealt;
}

/** The monster swings at a survivor. */
export function strikePlayer(ctx: MatchContext, player: Player): boolean {
  const monster = ctx.monster;
  if (!player.alive) return true;
  let damage = monster.stats.playerDamage;
  if (player.shielded) damage *= SHIELD.damageMultiplier;
  player.health -= damage;
  player.hitFlash = 0.35;
  ctx.effects.damage(player.x, player.y - 0.6, damage);
  player.clampResources();
  return player.health <= 0;
}

/**
 * Timers and passive repairs: shield duration, the Fix channel, and repair
 * benches. Runs on the fixed step so rates are time-based.
 */
export function tickUpkeep(ctx: MatchContext, dt: number, deps: CombatDeps = {}): void {
  void deps;
  for (const player of ctx.players) {
    if (!player.alive) continue;
    player.shieldTimer = Math.max(0, player.shieldTimer - dt);
    player.shieldCooldown = Math.max(0, player.shieldCooldown - dt);
    player.repairCooldown = Math.max(0, player.repairCooldown - dt);
    player.hitFlash = Math.max(0, player.hitFlash - dt);
    player.actionTimer = Math.max(0, player.actionTimer - dt);
    if (player.actionTimer === 0) player.action = null;
    player.botRepairCooldown = Math.max(0, player.botRepairCooldown - dt);

    if (player.repairRemaining > 0 && player.door.alive) {
      const perSecond = REPAIR.amount / REPAIR.duration;
      const amount = Math.min(player.repairRemaining, perSecond * dt);
      const healed = player.door.repair(amount);
      player.repairRemaining -= amount;
      if (healed > 0) {
        const anchor = ctx.world.roomById(player.roomId).doorAnchor;
        ctx.effects.burst('repair', anchor.x + 0.5, anchor.y + 0.5, 0.3, 0.25);
      }
      if (player.repairRemaining <= 0.01) player.repairRemaining = 0;
    }

    const benches = player.buildings.filter((b) => b.type === 'repairBench');
    if (benches.length > 0 && player.door.alive && player.door.hp < player.door.maxHp) {
      const rate = MODIFIERS.repairBenchHpPerSecond * benches.reduce((sum, b) => sum + b.level, 0);
      player.door.repair(rate * dt);
    }
    player.door.hp = Math.max(0, Math.min(player.door.maxHp, player.door.hp));
  }
}

/** Fix button: a timed repair channel with a cooldown (spec §7.5). */
export function startRepair(ctx: MatchContext, player: Player): { ok: boolean; reason?: string } {
  if (!player.alive) return { ok: false, reason: 'You are out of the match' };
  if (!player.door.alive) return { ok: false, reason: 'Your door is destroyed' };
  if (player.door.hp >= player.door.maxHp) return { ok: false, reason: 'Door is already at full health' };
  if (player.repairRemaining > 0) return { ok: false, reason: 'Already repairing' };
  if (player.repairCooldown > 0) return { ok: false, reason: `Fix ready in ${Math.ceil(player.repairCooldown)}s` };
  player.repairRemaining = Math.min(REPAIR.amount, player.door.maxHp - player.door.hp);
  player.repairCooldown = REPAIR.cooldown;
  const anchor = ctx.world.roomById(player.roomId).doorAnchor;
  ctx.effects.burst('repair', anchor.x + 0.5, anchor.y + 0.5, 1.2, 0.7);
  return { ok: true };
}

/** Shield button: temporary damage reduction with a cooldown (spec §13). */
export function activateShield(ctx: MatchContext, player: Player): { ok: boolean; reason?: string } {
  if (!player.alive) return { ok: false, reason: 'You are out of the match' };
  if (player.shieldTimer > 0) return { ok: false, reason: 'Shield already active' };
  if (player.shieldCooldown > 0) return { ok: false, reason: `Shield ready in ${Math.ceil(player.shieldCooldown)}s` };
  player.shieldTimer = player.shieldDuration;
  player.shieldCooldown = SHIELD.cooldown;
  const room = ctx.world.roomById(player.roomId);
  ctx.effects.burst('shield', room.doorAnchor.x + 0.5, room.doorAnchor.y + 0.5, 1.6, 0.9);
  return { ok: true };
}

/** Spend energy on a building upgrade (kept here so the UI has one entry point). */
export function payForUpgrade(player: Player, amount: number, currency: 'gold' | 'energy'): boolean {
  if (currency === 'gold' ? player.gold < amount : player.energy < amount) return false;
  spend(player, amount, currency);
  return true;
}

export { upgradeCurrency };
