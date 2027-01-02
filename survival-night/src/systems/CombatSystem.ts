/**
 * Combat: automatic weapon stations, pooled projectiles, door/player damage and
 * the passive upkeep timers.
 *
 * Every station fires on its own cooldown from its own magazine, reloads
 * automatically, and needs line of fire (walls block, intact doors block). The
 * human never aims, fires or reloads: buying, placing and upgrading a station
 * only ever animates the station.
 */

import { MODIFIERS, REPAIR, SHIELD, SHOP_EFFECTS } from '../game/GameConfig';
import {
  WEAPONS,
  stationCooldown,
  stationDamageMul,
  stationRangeMul,
  type WeaponDef,
} from '../game/HybridConfig';
import type { Building } from '../entities/Building';
import type { Enemy } from '../entities/Enemy';
import type { Player } from '../entities/Player';
import type { MatchContext } from '../game/types';
import { lineOfSight } from './EnemyAI';

export type ProjectileKind = 'bullet' | 'pellet' | 'flame' | 'plasma' | 'spit' | 'bolt';

export interface Projectile {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Seconds of flight left; also the safety net against infinite bullets. */
  ttl: number;
  damage: number;
  radius: number;
  kind: ProjectileKind;
  colour: string;
  /** Player index that owns the station (for rewards/score). */
  ownerIndex: number;
  /** 'player' bullets hurt enemies, 'enemy' bullets hurt survivors/doors. */
  side: 'player' | 'enemy';
  /** Bodies already hit, so a piercing round never double-dips. */
  hits: number[];
  pierce: number;
  burn?: { dps: number; seconds: number };
  explode?: { radius: number; falloff: number };
  /** Enemy projectiles: which survivor/room they are aimed at. */
  targetPlayerIndex: number;
}

export const PROJECTILE_POOL = 320;

export function makeProjectilePool(size = PROJECTILE_POOL): Projectile[] {
  const pool: Projectile[] = [];
  for (let i = 0; i < size; i += 1) {
    pool.push({
      active: false,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      ttl: 0,
      damage: 0,
      radius: 0.12,
      kind: 'bullet',
      colour: '#ffe9a8',
      ownerIndex: 0,
      side: 'player',
      hits: [],
      pierce: 0,
      targetPlayerIndex: -1,
    });
  }
  return pool;
}

export function spawnProjectile(
  ctx: MatchContext,
  spec: Partial<Projectile> & { x: number; y: number; vx: number; vy: number; damage: number },
): Projectile | null {
  const projectile = ctx.projectiles.find((entry) => !entry.active);
  if (!projectile) return null;
  projectile.active = true;
  projectile.x = spec.x;
  projectile.y = spec.y;
  projectile.vx = spec.vx;
  projectile.vy = spec.vy;
  projectile.ttl = spec.ttl ?? 1.6;
  projectile.damage = spec.damage;
  projectile.radius = spec.radius ?? 0.12;
  projectile.kind = spec.kind ?? 'bullet';
  projectile.colour = spec.colour ?? '#ffe9a8';
  projectile.ownerIndex = spec.ownerIndex ?? 0;
  projectile.side = spec.side ?? 'player';
  projectile.hits = [];
  projectile.pierce = spec.pierce ?? 0;
  projectile.burn = spec.burn;
  projectile.explode = spec.explode;
  projectile.targetPlayerIndex = spec.targetPlayerIndex ?? -1;
  return projectile;
}

// ------------------------------------------------------------------- stations

/** Fire-rate multipliers from support buildings (scripture, Devil's Book). */
function stationFireRateBonus(ctx: MatchContext, player: Player, station: Building): number {
  let bonus = 1;
  if (player.hasBuilding('scripture')) bonus *= 1 + MODIFIERS.scriptureFireRateBonus;
  if (player.hasBuilding('devilsBook')) {
    const anchor = ctx.world.roomById(player.roomId).doorAnchor;
    const nearest = nearestEnemy(ctx, anchor.x + 0.5, anchor.y + 0.5, MODIFIERS.devilsBookFullBonusRange);
    if (nearest) {
      const distance = Math.hypot(nearest.x - (anchor.x + 0.5), nearest.y - (anchor.y + 0.5));
      const closeness = Math.max(0, 1 - distance / MODIFIERS.devilsBookFullBonusRange);
      bonus *= 1 + MODIFIERS.devilsBookMaxBonus * closeness;
    }
  }
  void station;
  return bonus;
}

export function tickStations(ctx: MatchContext, dt: number): void {
  for (const player of ctx.players) {
    if (!player.alive) continue;
    for (const station of player.buildings) {
      if (!station.isTurret) continue;
      station.fireFlash = Math.max(0, station.fireFlash - dt);
      if (station.reloadTimer > 0) {
        station.reloadTimer = Math.max(0, station.reloadTimer - dt);
        if (station.reloadTimer === 0) {
          station.magazine = station.magazineSize;
          station.reloads += 1;
        }
        continue;
      }
      station.cooldown = Math.max(0, station.cooldown - dt);
      const from = { x: station.cell.x + 0.5, y: station.cell.y + 0.5 };
      const range = station.range * (player.hasBuilding('radar') ? 1 + MODIFIERS.radarRangeBonus : 1);
      const target = nearestEnemy(ctx, from.x, from.y, range, (enemy) =>
        lineOfSight(ctx, from, { x: enemy.x, y: enemy.y }),
      );
      if (!target) continue;
      station.aim = Math.atan2(target.y - from.y, target.x - from.x);
      if (station.cooldown > 0) continue;
      if (station.magazine <= 0) {
        beginReload(station);
        continue;
      }
      const weapon = station.weapon;
      if (!weapon) continue;
      station.cooldown = stationCooldown(weapon, station.level) / stationFireRateBonus(ctx, player, station);
      station.magazine -= 1;
      station.shots += 1;
      fireStation(ctx, player, station, target, from);
      if (station.magazine <= 0) beginReload(station);
    }
  }
}

export function beginReload(station: Building): void {
  if (station.reloadTimer > 0) return;
  const weapon = station.weapon;
  if (!weapon) return;
  station.reloadTimer = weapon.reload;
}

function fireStation(
  ctx: MatchContext,
  player: Player,
  station: Building,
  target: Enemy,
  from: { x: number; y: number },
): void {
  const weapon = station.weapon;
  if (!weapon) return;
  const level = station.level;
  const damage = weapon.damage * stationDamageMul(level);
  const range = weapon.range * stationRangeMul(level);
  const angle = Math.atan2(target.y - from.y, target.x - from.x);
  const pellets = weapon.special.pellets ?? 1;
  const spread = weapon.special.spread ?? 0;
  const speed = weapon.projectileSpeed;
  station.fireFlash = 0.1;
  ctx.effects.muzzle(from.x + Math.cos(angle) * 0.35, from.y + Math.sin(angle) * 0.35, angle);

  for (let i = 0; i < pellets; i += 1) {
    const offset = pellets === 1 ? 0 : (i / (pellets - 1) - 0.5) * 2 * spread * pellets * 0.5;
    const a = angle + offset + (Math.random() - 0.5) * spread * 0.25;
    spawnProjectile(ctx, {
      x: from.x + Math.cos(a) * 0.3,
      y: from.y + Math.sin(a) * 0.3,
      vx: Math.cos(a) * speed,
      vy: Math.sin(a) * speed,
      ttl: Math.max(0.25, range / speed),
      damage: weapon.special.pellets ? damage : damage,
      radius: weapon.id === 'plasma' ? 0.26 : weapon.id === 'flame' ? 0.22 : 0.1,
      kind:
        weapon.id === 'plasma'
          ? 'plasma'
          : weapon.id === 'flame'
            ? 'flame'
            : weapon.special.pellets
              ? 'pellet'
              : 'bullet',
      colour: weapon.colour,
      ownerIndex: player.index,
      side: 'player',
      pierce: weapon.special.pierce ?? 0,
      burn: weapon.special.burn,
      explode: weapon.special.explode,
    });
  }
}

function nearestEnemy(
  ctx: MatchContext,
  x: number,
  y: number,
  range: number,
  filter?: (enemy: Enemy) => boolean,
): Enemy | null {
  let best: Enemy | null = null;
  let bestDistance = range;
  for (const enemy of ctx.enemies) {
    if (!enemy.alive) continue;
    const distance = Math.hypot(enemy.x - x, enemy.y - y) - enemy.radius;
    if (distance > bestDistance) continue;
    if (filter && !filter(enemy)) continue;
    best = enemy;
    bestDistance = distance;
  }
  return best;
}

// ---------------------------------------------------------------- projectiles

export function tickProjectiles(ctx: MatchContext, dt: number): void {
  for (const projectile of ctx.projectiles) {
    if (!projectile.active) continue;
    projectile.ttl -= dt;
    if (projectile.ttl <= 0) {
      projectile.active = false;
      continue;
    }
    const steps = Math.max(1, Math.ceil((Math.hypot(projectile.vx, projectile.vy) * dt) / 0.3));
    const stepDt = dt / steps;
    for (let s = 0; s < steps && projectile.active; s += 1) {
      projectile.x += projectile.vx * stepDt;
      projectile.y += projectile.vy * stepDt;
      if (projectile.side === 'player') {
        resolvePlayerProjectile(ctx, projectile);
      } else {
        resolveEnemyProjectile(ctx, projectile);
      }
    }
  }
}

function resolvePlayerProjectile(ctx: MatchContext, projectile: Projectile): void {
  const wall = ctx.world.wallBetween(projectile.x, projectile.y);
  if (wall) {
    impact(ctx, projectile, null);
    return;
  }
  for (const enemy of ctx.enemies) {
    if (!enemy.alive) continue;
    if (projectile.hits.includes(enemy.uid)) continue;
    if (Math.hypot(enemy.x - projectile.x, enemy.y - projectile.y) > enemy.radius + projectile.radius) continue;
    projectile.hits.push(enemy.uid);
    enemy.killerIndex = projectile.ownerIndex;
    const dealt = enemy.applyDamage(projectile.damage);
    if (dealt > 0) ctx.effects.damage(enemy.x, enemy.y - 0.5, dealt);
    if (projectile.burn) enemy.addBurn(projectile.burn.dps, projectile.burn.seconds, 'flame');
    if (projectile.explode) {
      splash(ctx, enemy.x, enemy.y, projectile.explode.radius, projectile.damage * 0.6, projectile.ownerIndex);
    }
    if (!enemy.alive) {
      ctx.killEnemy(enemy, ctx.players[projectile.ownerIndex] ?? null);
    }
    if (projectile.pierce > 0) {
      projectile.pierce -= 1;
      continue;
    }
    projectile.active = false;
    return;
  }
}

function impact(ctx: MatchContext, projectile: Projectile, enemy: Enemy | null): void {
  if (projectile.explode) {
    splash(ctx, projectile.x, projectile.y, projectile.explode.radius, projectile.damage * 0.6, projectile.ownerIndex);
  }
  ctx.effects.burst('hit', projectile.x, projectile.y, 0.25, 0.2);
  projectile.active = false;
  void enemy;
}

export function splash(
  ctx: MatchContext,
  x: number,
  y: number,
  radius: number,
  damage: number,
  ownerIndex: number,
): void {
  ctx.effects.burst('explode', x, y, radius * 1.6, 0.8);
  for (const enemy of ctx.enemies) {
    if (!enemy.alive) continue;
    const distance = Math.hypot(enemy.x - x, enemy.y - y);
    if (distance > radius + enemy.radius) continue;
    const falloff = Math.max(0.35, 1 - (distance / (radius + enemy.radius)) * 0.6);
    const dealt = enemy.applyDamage(damage * falloff);
    if (dealt > 0) ctx.effects.damage(enemy.x, enemy.y - 0.5, dealt);
    enemy.killerIndex = ownerIndex;
    if (!enemy.alive) ctx.killEnemy(enemy, ctx.players[ownerIndex] ?? null);
  }
}

function resolveEnemyProjectile(ctx: MatchContext, projectile: Projectile): void {
  const wall = ctx.world.wallBetween(projectile.x, projectile.y);
  if (wall) {
    projectile.active = false;
    return;
  }
  const player = ctx.players[projectile.targetPlayerIndex];
  if (player && player.alive) {
    if (Math.hypot(player.x - projectile.x, player.y - projectile.y) <= 0.42 + projectile.radius) {
      player.health -= projectile.damage;
      player.hitFlash = 0.35;
      ctx.effects.damage(player.x, player.y - 0.6, projectile.damage);
      player.clampResources();
      projectile.active = false;
      if (player.health <= 0) ctx.eliminate(player, 'hit by a ranged attack');
      return;
    }
  }
  const cell = { x: Math.floor(projectile.x), y: Math.floor(projectile.y) };
  const room = ctx.world.roomByDoorCell(cell.x, cell.y);
  if (room) {
    const owner = ctx.players.find((entry) => entry.roomId === room.id);
    if (owner && owner.door.alive) {
      damageDoor(ctx, owner, projectile.damage * 0.75, null);
      projectile.active = false;
    }
  }
}

/**
 * An enemy shot: spitters aim at the door while it stands, at the survivor once
 * the door is down.
 */
export function enemyShoot(
  ctx: MatchContext,
  enemy: Enemy,
  target: { x: number; y: number },
  _rng: () => number,
): void {
  const attack = enemy.def.projectile;
  if (!attack) return;
  const angle = Math.atan2(target.y - enemy.y, target.x - enemy.x);
  spawnProjectile(ctx, {
    x: enemy.x + Math.cos(angle) * 0.3,
    y: enemy.y + Math.sin(angle) * 0.3,
    vx: Math.cos(angle) * attack.speed,
    vy: Math.sin(angle) * attack.speed,
    ttl: attack.range / attack.speed + 0.4,
    damage: enemy.damage,
    radius: 0.16,
    kind: attack.kind,
    colour: enemy.def.colours.accent,
    side: 'enemy',
    ownerIndex: -1,
    targetPlayerIndex: enemy.targetIndex ?? -1,
  });
  ctx.effects.muzzle(enemy.x + Math.cos(angle) * 0.3, enemy.y + Math.sin(angle) * 0.3, angle);
}

/** Bloater/behemoth detonation: hurts the door, nearby survivors, not enemies. */
export function explodeEnemy(ctx: MatchContext, enemy: Enemy): void {
  const def = enemy.def.explode;
  enemy.state = 'dead';
  enemy.hp = 0;
  if (!def) return;
  ctx.effects.burst('explode', enemy.x, enemy.y, def.radius * 2, 1);
  for (const player of ctx.players) {
    if (!player.alive) continue;
    const distance = Math.hypot(player.x - enemy.x, player.y - enemy.y);
    if (distance <= def.radius) {
      player.health -= enemy.damage;
      player.hitFlash = 0.4;
      ctx.effects.damage(player.x, player.y - 0.6, enemy.damage);
      player.clampResources();
      if (player.health <= 0) ctx.eliminate(player, `caught in a ${enemy.def.name} blast`);
    }
    const anchor = ctx.world.roomById(player.roomId).doorAnchor;
    if (player.door.alive && Math.hypot(anchor.x + 0.5 - enemy.x, anchor.y + 0.5 - enemy.y) <= def.radius) {
      damageDoor(ctx, player, def.damage, null);
    }
  }
}

// ----------------------------------------------------------------- door/player

export function damageDoor(
  ctx: MatchContext,
  player: Player,
  amount: number,
  attacker: Enemy | null,
): number {
  if (!player.alive || !player.door.alive) return 0;
  let damage = amount;
  if (player.shielded) damage *= SHIELD.damageMultiplier;
  if (player.hasShopItem('aegis')) damage *= 1 - SHOP_EFFECTS.aegisDoorReduction;
  const dealt = player.door.damage(damage);
  const anchor = ctx.world.roomById(player.roomId).doorAnchor;
  ctx.effects.damage(anchor.x + 0.5, anchor.y + 0.2, dealt);
  ctx.effects.burst('hit', anchor.x + 0.5, anchor.y + 0.5, 0.35, 0.3);

  if (player.hasShopItem('atm')) {
    player.gold += SHOP_EFFECTS.atmGold;
    ctx.effects.gold(anchor.x + 0.5, anchor.y - 0.3, SHOP_EFFECTS.atmGold);
    player.clampResources();
  }
  if (player.hasShopItem('vampireStatue') && attacker) {
    const reflected = attacker.applyDamage(dealt * SHOP_EFFECTS.vampireReflect);
    if (reflected > 0) ctx.effects.damage(attacker.x, attacker.y - 0.5, reflected);
    if (!attacker.alive) ctx.killEnemy(attacker, player);
  }
  if (!player.door.alive) {
    ctx.notify(`${player.name}'s ${player.door.name} was smashed open!`, 'danger');
  }
  return dealt;
}

/** The monster swings at a door. Returns true when the door fell. */
export function strikeDoor(
  ctx: MatchContext,
  player: Player,
  enemy: Enemy,
  rng: () => number = Math.random,
): boolean {
  if (!player.alive || !player.door.alive) return player.door.hp <= 0;
  damageDoor(ctx, player, enemy.doorDamage, enemy);
  if (player.hasShopItem('exorcismBell') && rng() < SHOP_EFFECTS.exorcismBellChance) {
    enemy.stunTimer = Math.max(enemy.stunTimer, SHOP_EFFECTS.exorcismBellStun);
    ctx.effects.text(enemy.x, enemy.y - 0.8, 'Stunned!', 1.2);
  }
  return !player.door.alive;
}

/** An enemy hits a survivor. Returns true when the survivor went down. */
export function strikePlayer(ctx: MatchContext, player: Player, enemy: Enemy): boolean {
  if (!player.alive) return true;
  let damage = enemy.damage;
  if (player.shielded) damage *= SHIELD.damageMultiplier;
  player.health -= damage;
  player.hitFlash = 0.35;
  player.sleeping = false;
  player.wakeTimer = 0.6;
  player.sleepReason = 'hurt';
  ctx.effects.damage(player.x, player.y - 0.6, damage);
  ctx.effects.burst('hit', player.x, player.y, 0.4, 0.3);
  player.clampResources();
  return player.health <= 0;
}

// --------------------------------------------------------------------- upkeep

export function tickUpkeep(ctx: MatchContext, dt: number): void {
  for (const player of ctx.players) {
    if (!player.alive) continue;
    player.shieldTimer = Math.max(0, player.shieldTimer - dt);
    player.shieldCooldown = Math.max(0, player.shieldCooldown - dt);
    player.repairCooldown = Math.max(0, player.repairCooldown - dt);
    player.hitFlash = Math.max(0, player.hitFlash - dt);
    player.actionTimer = Math.max(0, player.actionTimer - dt);
    if (player.actionTimer === 0) player.action = null;
    player.botRepairCooldown = Math.max(0, player.botRepairCooldown - dt);
    player.wakeTimer = Math.max(0, player.wakeTimer - dt);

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

export function activateShield(ctx: MatchContext, player: Player): { ok: boolean; reason?: string } {
  if (!player.alive) return { ok: false, reason: 'You are out of the match' };
  if (player.shieldTimer > 0) return { ok: false, reason: 'Shield already active' };
  if (player.shieldCooldown > 0) return { ok: false, reason: `Shield ready in ${Math.ceil(player.shieldCooldown)}s` };
  player.shieldTimer = player.shieldDuration;
  player.shieldCooldown = player.shieldDuration + SHIELD.cooldown;
  ctx.effects.burst('shield', player.x, player.y, 1.4, 0.8);
  return { ok: true };
}

/** Automatic reload of every station owned by `player` (ammo crate effect). */
export function reloadAll(player: Player): number {
  let rounds = 0;
  for (const station of player.buildings) {
    if (!station.isTurret) continue;
    station.reloadTimer = 0;
    station.magazine = station.magazineSize;
    rounds += 1;
  }
  return rounds;
}

/** True when this weapon station is out of rounds and reloading. */
export function isReloading(station: Building): boolean {
  return station.reloadTimer > 0;
}

export function weaponOf(station: Building): WeaponDef {
  return WEAPONS[station.weaponId ?? 'pistol'];
}
