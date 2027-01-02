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
import { solidObjectAt, unstickActor } from './Collision';

const ATTACK_REACH = 1.35;
/** Seconds of zero progress before the hunter re-forms at the portal. */
const STUCK_LIMIT = 4.5;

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
  monster.targetTimer += dt;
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

  // Escaping ignores victims entirely: head for the portal and level up.
  if (monster.state === 'escaping') {
    const portal: Cell = { x: MONSTER.portal.x, y: MONSTER.portal.y };
    if (distanceToCell(monster, portal) < 0.6) {
      finishEscape(ctx);
      return;
    }
    if (monster.path.length === 0 && monster.pathCooldown === 0) planRoute(ctx, monster, portal);
    walk(ctx, monster, dt, null);
    return;
  }

  const picked = monster.targetIndex !== null ? ctx.players[monster.targetIndex] : null;
  let victim: Player | null = picked && picked.alive ? picked : null;
  if (!victim) {
    // The victim died or left: re-pick immediately instead of falling through
    // into `waiting` with a fresh target already chosen.
    pickTarget(ctx, monster, rng);
    const next = monster.targetIndex !== null ? ctx.players[monster.targetIndex] : null;
    victim = next && next.alive ? next : null;
    if (!victim) {
      monster.state = 'waiting';
      monster.spawnTimer = 0;
      monster.targetIndex = null;
      return;
    }
  }
  const current: Player = victim;

  // Prowl elsewhere when a victim's defences hold: keeps the pressure spread
  // across the mansion and guarantees the night keeps escalating.
  const prowling =
    monster.state === 'attackingDoor' &&
    Boolean(current) &&
    current!.door.alive &&
    current!.door.hpRatio > MONSTER.finishThreshold;
  if (prowling && monster.targetTimer >= MONSTER.targetRotate && !monster.casting) {
    pickTarget(ctx, monster, rng);
    monster.targetTimer = 0;
    monster.stuckTimer = 0;
    ctx.notify('The Dream Hunter prowls for another door.', 'info');
  }

  const speedMultiplier = slowFrom(ctx, monster, current);

  switch (monster.state) {
    case 'hunting': {
      const cellNow = { x: Math.floor(monster.x), y: Math.floor(monster.y) };
      const here = ctx.world.roomOf(cellNow.x, cellNow.y) ?? ctx.world.roomByDoorCell(cellNow.x, cellNow.y);
      const insideRoom = here?.id === current.roomId && !current.door.alive;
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
      // It gives up on a door after a while — unless that door is nearly down,
      // in which case it presses the attack instead of losing all its work.
      const nearlyOpen = current.door.hpRatio <= MONSTER.finishThreshold;
      const overstayed = monster.patrolTimer >= MONSTER.patrolSeconds * (nearlyOpen ? 2 : 1);
      if (monster.hpRatio < MONSTER.fleeThreshold || overstayed) {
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
      const reach = Math.hypot(monster.x - current.x, monster.y - current.y);
      // Never land a blow from across the room: if the survivor got away, chase
      // instead of hitting them through furniture.
      if (reach > ATTACK_REACH * 1.6) {
        monster.state = 'breaching';
        monster.path = [];
        monster.attackTimer = Math.max(monster.attackTimer, 0.4);
        break;
      }
      monster.attackTimer -= dt;
      if (monster.attackTimer <= 0 && reach <= ATTACK_REACH) {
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

  escapeClosingDoorway(ctx, monster);

  // Flee when badly hurt, wherever it is.
  if (shouldFlee(monster)) escape(ctx);

  updateStuckWatchdog(ctx, monster, dt);
}

/**
 * Anti-stuck watchdog (spec §13: "no stuck monsters").
 *
 * Pathing can legitimately fail — a repaired door can seal the hunter into a
 * room, and a survivor can stand on a tile the A* cannot reach. If the hunter
 * neither moves nor attacks for a few seconds it dissolves back into the dream
 * and reforms at the portal (its own spawn point, never inside a wall) and
 * picks a fresh target.
 */
/** True when this doorway is shut (an intact door blocks the hunter). */
function doorClosedAt(ctx: MatchContext, cell: Cell): boolean {
  const room = ctx.world.roomByDoorCell(cell.x, cell.y);
  if (!room) return false;
  const owner = ctx.players.find((player) => player.roomId === room.id);
  return Boolean(owner?.door.alive);
}

/**
 * A repair can shut a door on a hunter that was standing in the doorway. It
 * backs out to the corridor side (a legal floor tile) instead of being stuck
 * inside solid geometry.
 */
function escapeClosingDoorway(ctx: MatchContext, monster: DreamHunter): void {
  const cell = { x: Math.floor(monster.x), y: Math.floor(monster.y) };
  if (!ctx.world.isDoorCell(cell.x, cell.y) || !doorClosedAt(ctx, cell)) return;
  const room = ctx.world.roomByDoorCell(cell.x, cell.y);
  if (!room) return;
  const anchor = room.doorAnchor;
  monster.x = anchor.x + 0.5;
  monster.y = anchor.y + 0.5;
  monster.path = [];
  monster.pathCooldown = 0;
}

function updateStuckWatchdog(ctx: MatchContext, monster: DreamHunter, dt: number): void {
  const moved = Math.hypot(monster.x - monster.lastX, monster.y - monster.lastY);
  monster.lastX = monster.x;
  monster.lastY = monster.y;
  const active =
    monster.state === 'hunting' || monster.state === 'breaching' || monster.state === 'attackingDoor';
  if (!active || moved > 0.02 || monster.casting) {
    monster.stuckTimer = 0;
    return;
  }
  // Attacking a door is progress even without movement, so only count time
  // where the hunter is also failing to land blows.
  if (monster.state === 'attackingDoor' && monster.attackTimer > 0 && monster.attackTimer < attackInterval(ctx.players[monster.targetIndex ?? 0] ?? ctx.players[0], monster)) {
    monster.stuckTimer = 0;
    return;
  }
  monster.stuckTimer += dt;
  if (monster.stuckTimer < STUCK_LIMIT) return;

  monster.stuckTimer = 0;
  monster.x = MONSTER.portal.x + 0.5;
  monster.y = MONSTER.portal.y + 0.5;
  monster.path = [];
  monster.pathCooldown = 0;
  monster.state = 'hunting';
  monster.pathCooldown = 0;
  pickTarget(ctx, monster, () => 0.5);
  ctx.effects.burst('cast', monster.x, monster.y, 1.4, 0.8);
  ctx.notify('The Dream Hunter dissolves and reforms at the portal.', 'info');
}

function shouldFlee(monster: DreamHunter): boolean {
  if (!monster.alive) return false;
  if (monster.state === 'escaping' || monster.state === 'waiting') return false;
  // Once it is inside the room it commits to the kill instead of bolting the
  // moment a turret lands a hit — this is what makes a breach lethal.
  const inside = monster.state === 'breaching' || monster.state === 'attackingPlayer';
  const threshold = MONSTER.fleeThreshold * (inside ? 0.45 : 1);
  return monster.hpRatio < threshold;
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
  // Furniture is solid for the hunter too; it walks around a tower instead of
  // clipping through it (and the stuck watchdog covers a truly sealed room).
  const path = ctx.world.findPath(from, goal, passDoor, (cell) => solidObjectAt(ctx, cell));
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
  // The hunter only ever walks on floor. A stale route (a door rebuilt, geometry
  // changed) is dropped instead of letting it clip through masonry.
  if (!ctx.world.isFloor(next.x, next.y)) {
    monster.path = [];
    monster.pathCooldown = 0;
    return;
  }
  if (ctx.world.isDoorCell(next.x, next.y) && doorClosedAt(ctx, next)) {
    // The survivor repaired the door while the hunter was inside: drop the
    // route and let the hunting/breaching logic pick a new one.
    monster.path = [];
    monster.pathCooldown = 0;
    return;
  }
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
  // Furniture is solid for the hunter too: it may path past a turret but it is
  // never left standing inside one.
  const body = { x: monster.x, y: monster.y, roomId: ownerRoomId(ctx, monster) };
  if (unstickActor(ctx, body, 0.4)) {
    monster.x = body.x;
    monster.y = body.y;
    monster.path = [];
  }
  void target;
}

/** Room id used when the hunter has to be nudged out of furniture. */
function ownerRoomId(ctx: MatchContext, monster: DreamHunter): number {
  const cell = { x: Math.floor(monster.x), y: Math.floor(monster.y) };
  const room = ctx.world.roomOf(cell.x, cell.y);
  if (room) return room.id;
  const doorRoom = ctx.world.roomByDoorCell(cell.x, cell.y);
  if (doorRoom) return doorRoom.id;
  return ctx.players[monster.targetIndex ?? 0]?.roomId ?? 0;
}

export function pickTarget(ctx: MatchContext, monster: DreamHunter, rng: () => number = Math.random): void {
  const everyone = ctx.players.filter((p) => p.alive);
  // Give the human a grace period before the hunter comes for them personally.
  const graceOver = ctx.time >= MONSTER.humanGrace;
  const alive = graceOver ? everyone : everyone.filter((p) => p.isBot).length > 0 ? everyone.filter((p) => p.isBot) : everyone;
  if (alive.length === 0) {
    monster.state = 'waiting';
    monster.targetIndex = null;
    return;
  }

  // Spread the hunt: prefer whoever the hunter has ignored the longest, so no
  // survivor (including the human) can sit out an entire night untouched.
  const ignoredFor = (player: Player): number => {
    const last = monster.huntLog.lastIndexOf(player.index);
    return last === -1 ? Number.POSITIVE_INFINITY : monster.huntLog.length - last;
  };
  let chosen: Player;
  if (rng() < MONSTER.wanderChance) {
    chosen = alive[Math.floor(rng() * alive.length) % alive.length];
  } else {
    chosen = alive.reduce((best, player) => {
      const diff = ignoredFor(player) - ignoredFor(best);
      if (diff > 0) return player;
      // tie-break towards the human survivor: this is their story
      if (diff === 0 && !player.isBot && best.isBot) return player;
      return best;
    }, alive[0]);
  }

  monster.targetIndex = chosen.index;
  monster.targetTimer = 0;
  monster.state = 'hunting';
  monster.path = [];
  monster.pathCooldown = 0;
  monster.patrolTimer = 0;
  monster.attackTimer = 0;
  monster.huntLog.push(chosen.index);
  if (monster.huntLog.length > 12) monster.huntLog.shift();
}

export function escape(ctx: MatchContext): void {
  const monster = ctx.monster;
  if (monster.state === 'escaping' || monster.state === 'dead') return;
  monster.state = 'escaping';
  monster.path = [];
  monster.pathCooldown = 0;
  // No instant heal: it has to survive the run back to the portal, which is
  // what makes a wounded hunter worth chasing.
  ctx.notify('The Dream Hunter escaped towards the portal.', 'info');
}

function finishEscape(ctx: MatchContext): void {
  const monster = ctx.monster;
  monster.heal(monster.maxHp * MONSTER.escapeHealFraction);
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
