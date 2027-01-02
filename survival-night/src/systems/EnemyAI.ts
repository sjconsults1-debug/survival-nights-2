/**
 * EnemyAI — one brain for the whole horde.
 *
 * Every enemy runs the same pipeline each fixed step:
 *   timers → burn → spawn/stun/death → target → archetype behaviour → walk.
 *
 * Behaviours differ only by the traits in `HybridConfig`:
 *   melee    walk to the door, break it, then hunt the survivor
 *   ranged   stop at range and lob projectiles at the door/player
 *   explode  prime a fuse on contact and detonate
 *   blink    teleport short hops towards its goal
 *   boss     melee/ranged + phase escalation from `Enemy.phases`
 *
 * Nothing here reads the renderer or the DOM, and every random decision takes
 * the injected `rng`, so a seeded run replays exactly.
 */

import { ENEMIES } from '../game/HybridConfig';
import type { Enemy } from '../entities/Enemy';
import type { Player } from '../entities/Player';
import type { MatchContext } from '../game/types';
import type { Cell } from '../game/World';
import { enemyShoot, explodeEnemy, strikeDoor, strikePlayer } from './CombatSystem';
import { canStandAt, solidObjectAt, unstickActor } from './Collision';

const REPATH_INTERVAL = 0.45;
/** Seconds without progress before an enemy is nudged back to a legal tile. */
const STUCK_LIMIT = 5;
const REACH_SLOP = 0.35;

export function tickEnemies(ctx: MatchContext, dt: number, rng: () => number = Math.random): void {
  // Iterate a copy: kills splice into `ctx.enemies` while we are walking it.
  const list = [...ctx.enemies];
  for (const enemy of list) {
    if (!ctx.enemies.includes(enemy)) continue;
    tickEnemy(ctx, enemy, dt, rng);
  }
  // Remove corpses that finished their death animation.
  for (let i = ctx.enemies.length - 1; i >= 0; i -= 1) {
    if (ctx.enemies[i].state === 'dead') ctx.enemies.splice(i, 1);
  }
  separateHorde(ctx, dt);
}

function tickEnemy(ctx: MatchContext, enemy: Enemy, dt: number, rng: () => number): void {
  enemy.hitFlash = Math.max(0, enemy.hitFlash - dt);
  enemy.pathCooldown = Math.max(0, enemy.pathCooldown - dt);
  enemy.attackTimer = Math.max(0, enemy.attackTimer - dt);
  enemy.shootCooldown = Math.max(0, enemy.shootCooldown - dt);
  enemy.blinkCooldown = Math.max(0, enemy.blinkCooldown - dt);
  enemy.blinkTell = Math.max(0, enemy.blinkTell - dt);
  enemy.spawnTimer = Math.max(0, enemy.spawnTimer - dt);
  enemy.attackWindup = Math.max(0, enemy.attackWindup - dt);

  if (enemy.burn) {
    const tick = Math.min(dt, enemy.burn.remaining);
    enemy.burn.remaining -= dt;
    const dealt = enemy.applyDamage(enemy.burn.dps * tick);
    if (dealt > 0 && rng() < 0.35) ctx.effects.burst('burn', enemy.x, enemy.y, 0.3, 0.3);
    if (enemy.burn.remaining <= 0) enemy.burn = null;
    if (!enemy.alive) {
      onDeath(ctx, enemy, enemy.killerIndex);
      return;
    }
  }

  if (enemy.state === 'dying') {
    // Corpse fade; the match removes it once `deathTimer` has run out.
    if (enemy.fuse <= 0) enemy.fuse = 0.45;
    enemy.fuse -= dt;
    if (enemy.fuse <= 0) enemy.state = 'dead';
    return;
  }
  if (enemy.state === 'spawning') {
    if (enemy.spawnTimer <= 0) enemy.state = 'hunting';
    return;
  }
  if (enemy.stunTimer > 0) {
    enemy.stunTimer = Math.max(0, enemy.stunTimer - dt);
    return;
  }

  const player = resolveTarget(ctx, enemy, rng);
  if (!player) {
    enemy.state = 'hunting';
    return;
  }

  // Wounded enemies only try to slip away when there is a way out: an enemy
  // sealed inside a room fights to the end instead of idling in a corner.
  if (enemy.hpRatio < 0.18 && !enemy.isBoss && enemy.state !== 'breaching' && enemy.state !== 'fleeing' && canEscape(ctx, enemy)) {
    enemy.state = 'fleeing';
    enemy.path = [];
  }

  if (enemy.state === 'fleeing') {
    flee(ctx, enemy, dt);
    return;
  }

  enemy.facing = player.x >= enemy.x ? 1 : -1;
  const room = ctx.world.roomById(player.roomId);
  const doorOpen = !player.door.alive;
  const goal: Cell = doorOpen ? { x: Math.floor(player.x), y: Math.floor(player.y) } : room.doorAnchor;

  if (enemy.traits.includes('ranged') && enemy.def.projectile) {
    if (tryShoot(ctx, enemy, player, rng)) return;
  }

  const distanceToPlayer = Math.hypot(player.x - enemy.x, player.y - enemy.y);

  // Bloater/behemoth: prime the fuse once it is on top of its victim.
  if (enemy.traits.includes('explode') && enemy.def.explode) {
    const contact = doorOpen ? distanceToPlayer <= enemy.def.explode.radius * 0.7 : atDoor(ctx, enemy, player);
    if (contact && enemy.fuse <= 0) {
      enemy.state = 'attackingDoor';
      enemy.fuse = enemy.def.explode.fuse;
      ctx.effects.text(enemy.x, enemy.y - 0.9, '!', 0.8);
    }
  }
  if (enemy.fuse > 0) {
    enemy.fuse -= dt;
    if (enemy.fuse <= 0) {
      explodeEnemy(ctx, enemy);
      return;
    }
    return;
  }

  // In the room, or the door is gone: hunt the survivor directly.
  if (doorOpen && distanceToPlayer <= enemy.reach + enemy.radius + REACH_SLOP) {
    enemy.state = 'attackingPlayer';
    enemy.path = [];
    if (enemy.attackTimer <= 0) {
      const down = strikePlayer(ctx, player, enemy);
      enemy.attackTimer = enemy.def.attackInterval;
      ctx.effects.burst('enemyHit', player.x, player.y, 0.4, 0.35);
      if (down) ctx.eliminate(player, `slain by ${enemy.def.name}`);
    }
    return;
  }

  if (!doorOpen && atDoor(ctx, enemy, player)) {
    enemy.state = 'attackingDoor';
    enemy.path = [];
    if (enemy.attackTimer <= 0) {
      const broke = strikeDoor(ctx, player, enemy, rng);
      enemy.attackTimer = enemy.def.attackInterval;
      if (broke) {
        enemy.state = 'breaching';
        enemy.path = [];
      }
    }
    return;
  }

  if (enemy.path.length === 0) {
    if (enemy.pathCooldown > 0) return;
    const from: Cell = { x: Math.floor(enemy.x), y: Math.floor(enemy.y) };
    const willOpen = (cell: Cell): boolean => {
      const r = ctx.world.roomByDoorCell(cell.x, cell.y);
      if (!r) return false;
      const owner = ctx.players.find((p) => p.roomId === r.id);
      return Boolean(owner && !owner.door.alive);
    };
    const found = ctx.world.findPath(from, goal, willOpen, (cell) => solidObjectAt(ctx, cell));
    if (!found) {
      // No route (a door was repaired shut around this enemy): walk at the
      // doorway and chew through it instead of idling until dawn.
      enemy.pathCooldown = REPATH_INTERVAL;
      enemy.state = 'attackingDoor';
      const doorCell = room.doorCells[0];
      if (atDoor(ctx, enemy, player)) {
        if (enemy.attackTimer <= 0) {
          const broke = strikeDoor(ctx, player, enemy, rng);
          enemy.attackTimer = enemy.def.attackInterval;
          if (broke) enemy.state = 'breaching';
        }
        return;
      }
      stepToward(ctx, enemy, doorCell.x + 0.5, doorCell.y + 0.5, dt);
      return;
    }
    enemy.path = found;
    enemy.pathCooldown = REPATH_INTERVAL;
  }

  if (enemy.state !== 'breaching') enemy.state = doorOpen ? 'breaching' : 'hunting';
  if (enemy.traits.includes('blink') && enemy.def.blink && enemy.blinkCooldown <= 0) {
    blink(ctx, enemy);
    return;
  }
  walk(ctx, enemy, dt);
  watchdog(ctx, enemy, dt, player, goal);
}

// ------------------------------------------------------------------ movement

function walk(ctx: MatchContext, enemy: Enemy, dt: number): void {
  if (enemy.path.length === 0) return;
  const next = enemy.path[0];
  if (!ctx.world.isFloor(next.x, next.y)) {
    enemy.path = [];
    enemy.pathCooldown = 0;
    return;
  }
  if (ctx.world.isDoorCell(next.x, next.y) && doorClosedAt(ctx, next)) {
    enemy.path = [];
    enemy.pathCooldown = 0;
    return;
  }
  const tx = next.x + 0.5;
  const ty = next.y + 0.5;
  let dx = tx - enemy.x;
  let dy = ty - enemy.y;
  const distance = Math.hypot(dx, dy);
  if (distance < 0.02) {
    enemy.path.shift();
    return;
  }
  const step = Math.min(distance, enemy.speed * dt);
  dx /= distance;
  dy /= distance;
  const nx = enemy.x + dx * step;
  const ny = enemy.y + dy * step;
  // Axis-separated slide so a crowd flowing around a corner does not lock up.
  if (canStandAt(ctx, nx, enemy.y, enemy.radius)) enemy.x = nx;
  if (canStandAt(ctx, enemy.x, ny, enemy.radius)) enemy.y = ny;
  enemy.walked += step;
  if (step >= distance - 0.001) enemy.path.shift();
  const body = { x: enemy.x, y: enemy.y, roomId: roomIdAt(ctx, enemy) };
  if (unstickActor(ctx, body, Math.max(0.28, enemy.radius - 0.02))) {
    enemy.x = body.x;
    enemy.y = body.y;
    enemy.path = [];
  }
  // A repaired door can trap an enemy inside the doorway tile.
  const cell = { x: Math.floor(enemy.x), y: Math.floor(enemy.y) };
  if (ctx.world.isDoorCell(cell.x, cell.y) && doorClosedAt(ctx, cell)) {
    const anchor = ctx.world.roomByDoorCell(cell.x, cell.y)?.doorAnchor;
    if (anchor) {
      enemy.x = anchor.x + 0.5;
      enemy.y = anchor.y + 0.5;
    }
    enemy.path = [];
  }
}

function blink(ctx: MatchContext, enemy: Enemy): void {
  if (!enemy.def.blink || enemy.path.length === 0) return;
  const target = enemy.path[Math.min(1, enemy.path.length - 1)];
  const dx = target.x + 0.5 - enemy.x;
  const dy = target.y + 0.5 - enemy.y;
  const length = Math.hypot(dx, dy);
  if (length < 0.4) {
    enemy.blinkCooldown = 0.25;
    return;
  }
  const hop = Math.min(enemy.def.blink.distance, length);
  const nx = enemy.x + (dx / length) * hop;
  const ny = enemy.y + (dy / length) * hop;
  if (canStandAt(ctx, nx, ny, enemy.radius)) {
    ctx.effects.burst('blink', enemy.x, enemy.y, 0.6, 0.5);
    enemy.x = nx;
    enemy.y = ny;
    ctx.effects.burst('blink', nx, ny, 0.9, 0.7);
    enemy.path = [];
  }
  enemy.blinkCooldown = enemy.def.blink.cooldown;
}

function tryShoot(ctx: MatchContext, enemy: Enemy, player: Player, rng: () => number): boolean {
  const projectile = enemy.def.projectile;
  if (!projectile || enemy.shootCooldown > 0) return false;
  const room = ctx.world.roomById(player.roomId);
  const doorClosed = player.door.alive;
  const target = doorClosed ? { x: room.doorAnchor.x + 0.5, y: room.doorAnchor.y + 0.5 } : player;
  const distance = Math.hypot(target.x - enemy.x, target.y - enemy.y);
  if (distance > projectile.range || distance < 1.2) return false;
  if (!lineOfSight(ctx, enemy, target)) return false;
  enemy.shootCooldown = projectile.cooldown;
  enemy.state = doorClosed ? 'attackingDoor' : 'attackingPlayer';
  enemyShoot(ctx, enemy, target, rng);
  return true;
}

export function lineOfSight(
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

// ------------------------------------------------------------------- helpers

export function doorClosedAt(ctx: MatchContext, cell: Cell): boolean {
  const room = ctx.world.roomByDoorCell(cell.x, cell.y);
  if (!room) return false;
  const owner = ctx.players.find((player) => player.roomId === room.id);
  return Boolean(owner?.door.alive);
}

/**
 * Door reach is measured from the doorway tile itself, not the corridor anchor:
 * an enemy sealed *inside* a repaired room must be able to chew its way out.
 */
function atDoor(ctx: MatchContext, enemy: Enemy, player: Player): boolean {
  const room = ctx.world.roomById(player.roomId);
  const cells = room.doorCells;
  let best = Infinity;
  for (const cell of cells) {
    best = Math.min(best, Math.hypot(cell.x + 0.5 - enemy.x, cell.y + 0.5 - enemy.y));
  }
  return best <= 1.15 + enemy.radius;
}

/** True when this enemy is not locked inside an intact room. */
function canEscape(ctx: MatchContext, enemy: Enemy): boolean {
  const cell = { x: Math.floor(enemy.x), y: Math.floor(enemy.y) };
  const room = ctx.world.roomOf(cell.x, cell.y) ?? ctx.world.roomByDoorCell(cell.x, cell.y);
  if (!room) return true;
  const owner = ctx.players.find((player) => player.roomId === room.id);
  return !owner || !owner.door.alive;
}

/** Walk straight at a point, used when the A* has no route (sealed room). */
function stepToward(ctx: MatchContext, enemy: Enemy, tx: number, ty: number, dt: number): void {
  const dx = tx - enemy.x;
  const dy = ty - enemy.y;
  const distance = Math.hypot(dx, dy);
  if (distance < 0.02) return;
  const step = Math.min(distance, enemy.speed * dt);
  const nx = enemy.x + (dx / distance) * step;
  const ny = enemy.y + (dy / distance) * step;
  if (canStandAt(ctx, nx, enemy.y, enemy.radius)) enemy.x = nx;
  if (canStandAt(ctx, enemy.x, ny, enemy.radius)) enemy.y = ny;
}

function roomIdAt(ctx: MatchContext, enemy: Enemy): number {
  const cell = { x: Math.floor(enemy.x), y: Math.floor(enemy.y) };
  const room = ctx.world.roomOf(cell.x, cell.y) ?? ctx.world.roomByDoorCell(cell.x, cell.y);
  return room?.id ?? enemy.targetIndex ?? 0;
}

function resolveTarget(ctx: MatchContext, enemy: Enemy, rng: () => number): Player | null {
  if (enemy.targetIndex !== null) {
    const current = ctx.players[enemy.targetIndex];
    if (current && current.alive) return current;
  }
  const alive = ctx.players.filter((player) => player.alive);
  if (alive.length === 0) return null;
  // Weight by distance and give the human a little grace at the very start of
  // night 1 so the first minutes are spent building, not fleeing.
  const scored = alive.map((player) => {
    const distance = Math.hypot(player.x - enemy.x, player.y - enemy.y);
    let weight = 1 / (1 + distance * 0.15);
    if (player.isBot) weight *= 1.15;
    if (ctx.time < 45 && !player.isBot) weight *= 0.35;
    return { player, weight: weight * (0.7 + rng() * 0.6) };
  });
  scored.sort((a, b) => b.weight - a.weight);
  enemy.targetIndex = scored[0].player.index;
  enemy.path = [];
  enemy.pathCooldown = 0;
  enemy.state = 'hunting';
  return scored[0].player;
}

function flee(ctx: MatchContext, enemy: Enemy, dt: number): void {
  // Leaving the field is the escape: the enemy is removed without a reward.
  const portal = ctx.portal;
  if (Math.hypot(portal.x + 0.5 - enemy.x, portal.y + 0.5 - enemy.y) < 0.9) {
    enemy.state = 'dead';
    enemy.hp = 0;
    return;
  }
  if (enemy.path.length === 0 && enemy.pathCooldown <= 0) {
    const found = ctx.world.findPath(
      { x: Math.floor(enemy.x), y: Math.floor(enemy.y) },
      portal,
      () => false,
      (cell) => solidObjectAt(ctx, cell),
    );
    if (found) enemy.path = found;
    enemy.pathCooldown = REPATH_INTERVAL;
    if (!found) {
      // Sealed in: an escape is impossible, so turn back and fight instead of
      // idling against a wall until dawn.
      enemy.state = 'hunting';
      enemy.stuckTimer = 0;
      return;
    }
  }
  walk(ctx, enemy, dt);
  // A flee that never makes progress falls back to the fight.
  enemy.stuckTimer += dt;
  if (enemy.stuckTimer > STUCK_LIMIT) {
    enemy.state = 'hunting';
    enemy.stuckTimer = 0;
    enemy.path = [];
    enemy.pathCooldown = 0;
  }
}

function watchdog(
  ctx: MatchContext,
  enemy: Enemy,
  dt: number,
  player: Player,
  goal: Cell,
): void {
  if (enemy.state === 'attackingDoor' || enemy.state === 'attackingPlayer') {
    enemy.stuckTimer = 0;
    return;
  }
  enemy.stuckTimer += dt;
  if (enemy.stuckTimer < STUCK_LIMIT) return;
  enemy.stuckTimer = 0;
  if (!canStandAt(ctx, enemy.x, enemy.y, enemy.radius)) {
    const anchor = ctx.world.roomById(player.roomId).doorAnchor;
    enemy.x = anchor.x + 0.5;
    enemy.y = anchor.y + 0.5;
  }
  enemy.path = [];
  enemy.pathCooldown = 0;
  enemy.targetIndex = null;
  void goal;
  ctx.effects.burst('cast', enemy.x, enemy.y, 0.6, 0.5);
}

/** Soft separation keeps a horde from stacking into one sprite. */
function separateHorde(ctx: MatchContext, dt: number): void {
  const list = ctx.enemies;
  for (let i = 0; i < list.length; i += 1) {
    const a = list[i];
    if (!a.alive) continue;
    for (let j = i + 1; j < list.length; j += 1) {
      const b = list[j];
      if (!b.alive) continue;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const min = (a.radius + b.radius) * 0.9;
      const distance = Math.hypot(dx, dy);
      if (distance >= min || distance < 0.0001) continue;
      const push = ((min - distance) / min) * 2.4 * dt;
      const nx = dx / distance;
      const ny = dy / distance;
      const aMass = Math.max(0.4, a.def.mass);
      const bMass = Math.max(0.4, b.def.mass);
      const total = aMass + bMass;
      const ax = a.x - nx * push * (bMass / total);
      const ay = a.y - ny * push * (bMass / total);
      const bx = b.x + nx * push * (aMass / total);
      const by = b.y + ny * push * (aMass / total);
      if (canStandAt(ctx, ax, ay, a.radius)) {
        a.x = ax;
        a.y = ay;
      }
      if (canStandAt(ctx, bx, by, b.radius)) {
        b.x = bx;
        b.y = by;
      }
    }
  }
}

/** Death hook shared with `Match` so rewards are paid exactly once. */
export function onDeath(ctx: MatchContext, enemy: Enemy, killerIndex: number | null): void {
  if (enemy.rewarded) return;
  enemy.rewarded = true;
  enemy.state = 'dead';
  enemy.hp = 0;
  const killer = killerIndex !== null ? ctx.players[killerIndex] ?? null : null;
  ctx.killEnemy(enemy, killer);
}

/** Codex helper used by the HUD: how many of each enemy the night can roll. */
export function rosterForNight(night: number): string[] {
  return Object.values(ENEMIES)
    .filter((def) => def.unlockNight <= night && !def.traits.includes('boss'))
    .map((def) => def.name);
}
