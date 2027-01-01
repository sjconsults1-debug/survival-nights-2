/**
 * The Dream Hunter's brain: pick a room, walk the corridors with A*, batter the
 * door, break in, hunt the survivor, and escape (and level up) when it has had
 * enough. All timers are fixed-step based.
 */

import { MATCH, MONSTER } from '../game/GameConfig';
import type { DreamHunter } from '../entities/DreamHunter';
import type { Player } from '../entities/Player';
import type { MatchContext } from '../game/types';
import type { Cell } from '../game/World';
import { castCurse, strikeDoor, strikePlayer } from './CombatSystem';

const ATTACK_REACH = 1.35;

export function tickMonster(ctx: MatchContext, dt: number, rng: () => number = Math.random): void {
  const monster = ctx.monster;
  if (monster.state === 'dead') {
    // A felled hunter is dragged back into the dream and returns stronger.
    monster.spawnTimer = Math.max(0, monster.spawnTimer - dt);
    if (monster.spawnTimer <= 0) resurrect(ctx, rng);
    return;
  }

  monster.hitFlash = Math.max(0, monster.hitFlash - dt);
  monster.levelFlash = Math.max(0, monster.levelFlash - dt);
  monster.pathCooldown = Math.max(0, monster.pathCooldown - dt);
  monster.castCooldown = Math.max(0, monster.castCooldown - dt);

  // Safety net: a hunter whose HP has been drained is dead even if the final
  // blow came from a reflection rather than a turret.
  if (monster.hp <= 0) {
    monster.state = 'dead';
    monster.spawnTimer = MATCH.respawnDelay;
    return;
  }

  if (monster.state === 'waiting') {
    monster.spawnTimer = Math.max(0, monster.spawnTimer - dt);
    if (monster.spawnTimer <= 0) {
      monster.spawn();
      pickTarget(ctx, monster, rng);
      ctx.notify('The Dream Hunter has entered the mansion', 'danger');
    }
    return;
  }

  if (monster.stunTimer > 0) {
    monster.stunTimer = Math.max(0, monster.stunTimer - dt);
    // A stun interrupts the curse.
    if (monster.casting) {
      monster.casting = false;
      monster.castTimer = 0;
      monster.castCooldown = 2;
      ctx.effects.text(monster.x, monster.y - 1, 'Curse broken', 1.2);
    }
    return;
  }

  const target = monster.targetIndex !== null ? ctx.players[monster.targetIndex] : null;
  if (!target || !target.alive) {
    if (monster.state !== 'escaping') {
      pickTarget(ctx, monster, rng);
    }
  }

  const current = target && target.alive ? target : null;

  if (monster.state === 'escaping') {
    const portal: Cell = { x: MONSTER.portal.x, y: MONSTER.portal.y };
    if (distanceToCell(monster, portal) < 0.6) {
      finishEscape(ctx);
      return;
    }
    if (monster.path.length === 0 && monster.pathCooldown === 0) planRoute(ctx, monster, portal);
    walk(ctx, monster, dt, current);
    return;
  }

  if (!current) {
    // Nobody left to hunt.
    monster.state = 'waiting';
    return;
  }

  const speedMultiplier = slowFrom(ctx, monster, current);

  switch (monster.state) {
    case 'hunting': {
      const insideRoom = ctx.world.roomOf(Math.floor(monster.x), Math.floor(monster.y))?.id === current.roomId;
      if (insideRoom) {
        monster.state = 'breaching';
        monster.path = [];
        break;
      }
      if (monster.path.length === 0) {
        if (arrivedAtDoor(ctx, monster, current)) {
          if (current.door.alive) {
            monster.state = 'attackingDoor';
            monster.attackTimer = attackInterval(current, monster);
            monster.patrolTimer = 0;
          } else {
            monster.state = 'breaching';
            monster.path = [];
          }
          break;
        }
        if (monster.pathCooldown === 0) {
          const goal = current.door.alive
            ? ctx.world.roomById(current.roomId).doorAnchor
            : { x: current.roomId >= 0 ? Math.floor(current.x) : 0, y: Math.floor(current.y) };
          planRoute(ctx, monster, goal);
          monster.pathCooldown = 0.5;
        }
      }
      walk(ctx, monster, dt, current, speedMultiplier);
      break;
    }

    case 'attackingDoor': {
      if (monster.casting) {
        monster.castTimer -= dt;
        if (monster.castTimer <= 0) {
          monster.casting = false;
          castCurse(ctx, current);
          monster.attackTimer = attackInterval(current, monster);
        }
        break;
      }
      if (!current.door.alive) {
        monster.state = 'breaching';
        monster.path = [];
        monster.attackTimer = 0;
        break;
      }
      if (monster.level >= MONSTER.castFromLevel && monster.castCooldown <= 0) {
        monster.casting = true;
        monster.castTimer = MONSTER.castDuration;
        monster.castCooldown = MONSTER.castEvery;
        ctx.effects.burst('cast', monster.x, monster.y, 1.2, 0.6);
        if (!current.isBot) ctx.notify('The Dream Hunter is channelling a curse!', 'danger');
        break;
      }
      monster.patrolTimer += dt;
      monster.attackTimer -= dt;
      if (monster.attackTimer <= 0) {
        monster.attackTimer = attackInterval(current, monster);
        strikeDoor(ctx, current, rng);
      }
      if (monster.hpRatio < MONSTER.fleeThreshold || monster.patrolTimer >= MONSTER.patrolSeconds) {
        escape(ctx);
      }
      break;
    }

    case 'breaching': {
      const room = ctx.world.roomById(current.roomId);
      if (monster.path.length === 0 && monster.pathCooldown === 0) {
        const goal = { x: Math.floor(current.x), y: Math.floor(current.y) };
        if (!planRoute(ctx, monster, goal, true)) {
          // Player is standing on a door or unreachable: walk to the bed instead.
          planRoute(ctx, monster, room.bed, true);
          monster.pathCooldown = 0.6;
        }
      }
      walk(ctx, monster, dt, current, speedMultiplier);
      if (Math.hypot(monster.x - current.x, monster.y - current.y) <= ATTACK_REACH) {
        monster.state = 'attackingPlayer';
        monster.attackTimer = attackInterval(current, monster);
      }
      break;
    }

    case 'attackingPlayer': {
      monster.attackTimer -= dt;
      if (monster.attackTimer <= 0) {
        monster.attackTimer = attackInterval(current, monster);
        const dead = strikePlayer(ctx, current);
        if (dead) {
          ctx.eliminate(current, 'The Dream Hunter broke into your room');
          pickTarget(ctx, monster, rng);
        }
      }
      if (Math.hypot(monster.x - current.x, monster.y - current.y) > ATTACK_REACH * 1.6) {
        monster.state = 'breaching';
        monster.path = [];
      }
      break;
    }

    default:
      break;
  }

  // Flee when badly hurt, wherever it is.
  if (shouldFlee(monster)) escape(ctx);
}

function shouldFlee(monster: DreamHunter): boolean {
  if (!monster.alive) return false;
  if (monster.state === 'escaping' || monster.state === 'waiting') return false;
  return monster.hpRatio < MONSTER.fleeThreshold;
}

function attackInterval(player: Player, monster: DreamHunter): number {
  const fridge = player.hasShopItem('refrigerator') ? 1.25 : 1;
  return Math.max(0.35, monster.stats.attackInterval * fridge);
}

function slowFrom(ctx: MatchContext, monster: DreamHunter, target: Player): number {
  const anchor = ctx.world.roomById(target.roomId).doorAnchor;
  const near =
    Math.hypot(monster.x - (anchor.x + 0.5), monster.y - (anchor.y + 0.5)) <= MONSTER.speed * 2.5;
  if (target.hasShopItem('spiderNet') && near) return 0.65;
  if (target.hasBuilding('spiderNet') && near) return 0.65;
  void ctx;
  return 1;
}

function distanceToCell(monster: DreamHunter, cell: Cell): number {
  return Math.hypot(monster.x - (cell.x + 0.5), monster.y - (cell.y + 0.5));
}

function arrivedAtDoor(ctx: MatchContext, monster: DreamHunter, player: Player): boolean {
  const anchor = ctx.world.roomById(player.roomId).doorAnchor;
  return distanceToCell(monster, anchor) <= 0.75;
}

export function planRoute(
  ctx: MatchContext,
  monster: DreamHunter,
  goal: Cell,
  allowOwnDoor = false,
): boolean {
  const from: Cell = { x: Math.floor(monster.x), y: Math.floor(monster.y) };
  const passDoor = (cell: Cell): boolean => {
    const room = ctx.world.roomByDoorCell(cell.x, cell.y);
    if (!room) return false;
    const owner = ctx.players.find((p) => p.roomId === room.id);
    if (!owner) return false;
    if (!owner.door.alive) return true;
    return allowOwnDoor && monster.targetIndex === owner.index;
  };
  const path = ctx.world.findPath(from, goal, passDoor);
  if (!path) return false;
  monster.path = path;
  return true;
}

function walk(
  ctx: MatchContext,
  monster: DreamHunter,
  dt: number,
  target: Player | null,
  speedMultiplier = 1,
): void {
  if (monster.path.length === 0) return;
  const next = monster.path[0];
  const tx = next.x + 0.5;
  const ty = next.y + 0.5;
  let dx = tx - monster.x;
  let dy = ty - monster.y;
  const distance = Math.hypot(dx, dy);
  if (distance < 0.02) {
    monster.path.shift();
    return;
  }
  const speed = monster.stats.speed * speedMultiplier;
  const step = Math.min(distance, speed * dt);
  dx /= distance;
  dy /= distance;
  monster.x += dx * step;
  monster.y += dy * step;
  if (Math.abs(dx) > Math.abs(dy)) monster.facing = dx > 0 ? 'right' : 'left';
  else monster.facing = dy > 0 ? 'down' : 'up';
  if (step >= distance - 0.001) monster.path.shift();
  void target;
  void ctx;
}

export function pickTarget(ctx: MatchContext, monster: DreamHunter, rng: () => number = Math.random): void {
  const alive = ctx.players.filter((p) => p.alive);
  if (alive.length === 0) {
    monster.state = 'waiting';
    monster.targetIndex = null;
    return;
  }
  // The human survivor is a little more interesting to hunt, but never only them.
  const human = alive.find((p) => !p.isBot);
  const roll = rng();
  let chosen: Player;
  if (human && alive.length > 1 && roll < 0.35) {
    chosen = human;
  } else {
    const pool = alive.length > 1 && human ? alive.filter((p) => p !== human) : alive;
    chosen = pool[Math.floor(rng() * pool.length) % pool.length];
  }
  monster.targetIndex = chosen.index;
  monster.state = 'hunting';
  monster.path = [];
  monster.pathCooldown = 0;
  monster.patrolTimer = 0;
  monster.attackTimer = 0;
}

export function escape(ctx: MatchContext): void {
  const monster = ctx.monster;
  if (monster.state === 'escaping' || monster.state === 'dead') return;
  monster.state = 'escaping';
  monster.path = [];
  monster.pathCooldown = 0;
  monster.heal(monster.maxHp * MONSTER.escapeHealFraction);
  ctx.notify('The Dream Hunter escaped.', 'info');
}

function finishEscape(ctx: MatchContext): void {
  const monster = ctx.monster;
  monster.levelUp();
  monster.state = 'waiting';
  monster.spawnTimer = MATCH.respawnDelay;
  monster.path = [];
  monster.targetIndex = null;
  monster.x = MONSTER.portal.x + 0.5;
  monster.y = MONSTER.portal.y + 0.5;
  ctx.notify(`The Dream Hunter's level has been upgraded to LV.${monster.level}.`, 'level');
}

/** The hunter returns after being felled: one level stronger, at the portal. */
function resurrect(ctx: MatchContext, rng: () => number): void {
  const monster = ctx.monster;
  monster.levelUp();
  monster.spawn();
  monster.x = MONSTER.portal.x + 0.5;
  monster.y = MONSTER.portal.y + 0.5;
  monster.path = [];
  monster.spawnTimer = 0;
  pickTarget(ctx, monster, rng);
  ctx.notify(`The Dream Hunter returns at LV.${monster.level}.`, 'level');
}
