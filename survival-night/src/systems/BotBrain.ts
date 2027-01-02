/**
 * The five AI survivors.
 *
 * Each bot is an independent player running a real state machine against the
 * same information the human has, and acting through the same validated
 * commands (`placeBuilding`, `upgradeBed`, `upgradeDoor`, `startRepair`,
 * `activateShield`, `buyShopItem`). Nothing here writes gold, HP or geometry
 * directly: if a bot could not afford something it simply fails, exactly like
 * the human.
 *
 * States (see `game/botTypes.ts`):
 *
 *   COLLECT_GOLD   hold the income line by the bed, decide what to buy next
 *   UPGRADE_BED    walk to the bed and buy the next tier
 *   UPGRADE_DOOR   buy the next door level
 *   DEFEND_ROOM    hold the far side of the room while the hunter is inside
 *   REPAIR_DOOR    walk to the doorway and channel the Fix
 *   BUILD_DEFENSE  walk to a build site, place or upgrade a defence
 *   ESCAPE_DANGER  run to the corner furthest from the hunter
 *   RECOVER        unstick, replan, try again
 *
 * Everything is driven from the fixed simulation step, so bot actions cost the
 * same at 20 fps and at 240 fps.
 */

import { BOT, DIFFICULTIES, PLAYER, SHOP_ITEMS, TOWERS, type DifficultyDef, type TowerId } from '../game/GameConfig';
import type { BotAction, BotState } from '../game/botTypes';
import type { Player } from '../entities/Player';
import type { Enemy } from '../entities/Enemy';
import type { MatchContext } from '../game/types';
import type { Cell, RoomDef } from '../game/World';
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
import { activateShield, startRepair } from './CombatSystem';
import {
  BODY_RADIUS,
  cellOf,
  doorOpenAt,
  distanceToCell,
  doorstepCell,
  freeRoomCells,
  isAtCell,
  solidObjectAt,
  keepSurvivorInside,
  tryMoveActor,
  unstickActor,
} from './Collision';

/** Order in which a bot tries to buy technology once a Moon well exists. */
const TECH_ORDER: TowerId[] = ['radar', 'scripture', 'repairBench', 'devilsBook', 'spiderNet', 'aegis'];

/**
 * Weapon stations, cheapest first. Bots buy up this ladder as gold allows, so a
 * late-night bot room is not still defended by a single pistol nest.
 */
const STATION_LADDER: TowerId[] = ['pistol', 'smg', 'shotgun', 'rifle', 'flame', 'plasma'];

/** The best station this bot can currently afford, or null. */
function affordableStation(ctx: MatchContext, bot: Player): TowerId | null {
  void ctx;
  for (let i = STATION_LADDER.length - 1; i >= 0; i -= 1) {
    const type = STATION_LADDER[i];
    if (bot.countOf(type) > 0) continue;
    if (bot.gold >= TOWERS[type].goldCost) return type;
  }
  return null;
}

/** Drive every bot: motion runs every step, decisions on the difficulty's beat. */
export function tickBots(ctx: MatchContext, dt: number, rng: () => number = Math.random): void {
  const profile = DIFFICULTIES[ctx.difficulty];
  for (const bot of ctx.players) {
    if (!bot.isBot || !bot.alive) continue;
    moveBot(ctx, bot, dt);
    act(ctx, bot, rng);
    bot.botThinkTimer -= dt;
    if (bot.botThinkTimer > 0) continue;
    bot.botThinkTimer = profile.thinkInterval;
    think(ctx, bot, rng, profile);
  }
}

// --------------------------------------------------------------------- state

function setState(
  ctx: MatchContext,
  bot: Player,
  state: BotState,
  goal: Cell | null,
  pending: BotAction = null,
  extra: { tower?: TowerId; cell?: Cell; buildingId?: number } = {},
): void {
  const rt = bot.bot;
  if (rt.state !== state) rt.transitions += 1;
  rt.state = state;
  rt.stateTimer = 0;
  rt.pending = pending;
  rt.pendingTower = extra.tower ?? null;
  rt.pendingCell = extra.cell ?? null;
  rt.pendingBuildingId = extra.buildingId ?? null;
  rt.goal = goal;
  rt.path = [];
  rt.planFailures = 0;
  rt.arrived = !goal || isAtCell(bot, goal, BOT.arriveRadius);
  if (goal && !rt.arrived && !planRoute(ctx, bot, goal)) {
    // Picked a goal that cannot be walked to (its cell got built over between
    // decisions): drop it rather than jogging against a wall.
    rt.goal = null;
    rt.arrived = true;
    rt.planFailures = 0;
  }
}

/** A* through the mansion with the shared door policy. */
function planRoute(ctx: MatchContext, bot: Player, goal: Cell): boolean {
  const rt = bot.bot;
  const from = cellOf(bot);
  const path = ctx.world.findPath(
    from,
    goal,
    (cell) => doorOpenAt(ctx, cell),
    (cell) => solidObjectAt(ctx, cell),
  );
  if (path) {
    rt.path = path;
    rt.planFailures = 0;
    return true;
  }
  rt.path = [];
  rt.planFailures += 1;
  return false;
}

// -------------------------------------------------------------------- motion

function moveBot(ctx: MatchContext, bot: Player, dt: number): void {
  const rt = bot.bot;
  rt.stateTimer += dt;
  bot.moving = false;

  if (rt.goal) {
    const reached = isAtCell(bot, rt.goal, BOT.arriveRadius);
    rt.arrived = reached;
    if (reached) rt.path = [];
    else if (rt.path.length === 0) planRoute(ctx, bot, rt.goal);
  } else {
    rt.arrived = true;
  }

  const next = rt.path[0];
  if (next) {
    const targetX = next.x + 0.5;
    const targetY = next.y + 0.5;
    let dx = targetX - bot.x;
    let dy = targetY - bot.y;
    const distance = Math.hypot(dx, dy);
    if (distance < 0.08) {
      rt.path.shift();
    } else {
      dx /= distance;
      dy /= distance;
      const step = Math.min(distance, BOT.speed * dt);
      const moved = tryMoveActor(ctx, bot, dx * step, dy * step, BOT.radius);
      const travelled = Math.hypot(moved.movedX, moved.movedY);
      if (travelled > 0.0005) {
        bot.moving = true;
        bot.animTime += dt;
        if (Math.abs(dx) >= Math.abs(dy)) bot.facing = dx >= 0 ? 'right' : 'left';
        else bot.facing = dy >= 0 ? 'down' : 'up';
      }
      if (step >= distance - 0.001) rt.path.shift();
    }
  }

  // Idle animation still needs a clock, or every idle bot is frozen.
  bot.animTime += bot.moving ? 0 : dt;

  // Anti-stuck: measured in half-second samples, so a slow strafe along a wall
  // never trips it but a body pressed into geometry always does.
  rt.sampleTimer += dt;
  if (rt.sampleTimer >= 0.5) {
    const advanced = Math.hypot(bot.x - rt.lastX, bot.y - rt.lastY);
    const wantsToMove = rt.path.length > 0;
    if (wantsToMove && advanced < 0.05) rt.stuckTimer += rt.sampleTimer;
    else rt.stuckTimer = 0;
    rt.sampleTimer = 0;
    rt.lastX = bot.x;
    rt.lastY = bot.y;
  }
  if (rt.stuckTimer >= BOT.stuckLimit || rt.planFailures >= BOT.planFailures) {
    recover(ctx, bot, rt.path.length > 0 ? 'blocked' : 'unreachable');
  }
}

/** RECOVER: get out of geometry, drop the route and head somewhere safe. */
function recover(ctx: MatchContext, bot: Player, reason: string): void {
  const rt = bot.bot;
  const room = ctx.world.roomById(bot.roomId);
  const shoved = unstickActor(ctx, bot, BODY_RADIUS);
  keepSurvivorInside(ctx, bot);
  rt.stuckTimer = 0;
  rt.sampleTimer = 0;
  rt.lastX = bot.x;
  rt.lastY = bot.y;
  rt.planFailures = 0;
  rt.path = [];
  if (rt.state !== 'RECOVER') rt.transitions += 1;
  rt.state = 'RECOVER';
  rt.stateTimer = 0;
  rt.pending = null;
  rt.lastRecovery = shoved ? `${reason}:shoved` : reason;
  // Stand still for one beat instead of chasing another unreachable goal: the
  // next decision runs immediately and only picks reachable cells.
  rt.goal = null;
  rt.arrived = true;
  bot.botThinkTimer = 0;
  void room;
}

// ------------------------------------------------------------------- actions

function act(ctx: MatchContext, bot: Player, rng: () => number): void {
  const rt = bot.bot;
  if (!rt.pending) return;
  const ready = rt.arrived || rt.stateTimer >= BOT.patience;
  if (!ready) return;

  const pending = rt.pending;
  rt.pending = null;
  const room = ctx.world.roomById(bot.roomId);

  switch (pending) {
    case 'repair': {
      const result = startRepair(ctx, bot);
      if (result.ok) {
        bot.action = 'repair';
        bot.actionTimer = 1;
        bot.facing = bot.facing;
      }
      break;
    }
    case 'shield':
      activateShield(ctx, bot);
      break;
    case 'upgradeBed':
      upgradeBed(ctx, bot);
      break;
    case 'upgradeDoor':
      upgradeDoor(ctx, bot);
      break;
    case 'build': {
      const cell = rt.pendingCell;
      const tower = rt.pendingTower as TowerId | null;
      if (cell && tower) {
        const result = placeBuilding(ctx, bot, tower, cell, rng);
        if (!result.ok) rt.lastRecovery = `build failed: ${result.reason ?? 'unknown'}`;
        // The new furniture is solid: step off it if we somehow overlap.
        unstickActor(ctx, bot, BODY_RADIUS);
      }
      break;
    }
    case 'upgradeBuilding': {
      if (rt.pendingBuildingId !== null) upgradeBuilding(ctx, bot, rt.pendingBuildingId);
      break;
    }
    case 'shop': {
      const item = SHOP_ITEMS.filter((entry) => !bot.hasShopItem(entry.id)).sort((a, b) => a.price - b.price)[0];
      if (item && bot.shards >= item.price) buyShopItem(ctx, bot, item.id, rng);
      break;
    }
    default:
      break;
  }
  void room;
  rt.stateTimer = 0;
}

// ------------------------------------------------------------------ decision

function think(ctx: MatchContext, bot: Player, rng: () => number, profile: DifficultyDef): void {
  const room = ctx.world.roomById(bot.roomId);
  // RECOVER is a real beat, not a label: the bot stands for a moment after
  // being unblocked, which also keeps it from thrashing between states.
  if (bot.bot.state === 'RECOVER' && bot.bot.stateTimer < BOT.recoverHold) return;

  // ---- threat detection -------------------------------------------------
  // Every bot judges the horde against *its own* door, never a global monster:
  // a brute on the far side of the mansion is not this bot's problem.
  const live = ctx.enemies.filter((enemy) => enemy.alive);
  const anchor = room.doorAnchor;
  const doorCell = { x: anchor.x, y: anchor.y };
  const threat = nearestThreat(live, doorCell);
  const threatDistance = threat ? distanceToCell(threat, doorCell) : Infinity;
  const threatened = Boolean(threat) && (threatDistance < 6.5 || !bot.door.alive);
  const hunterInside = !bot.door.alive && live.some((enemy) => withinRoom(ctx, enemy, bot.roomId));

  // ---- 1. survival ------------------------------------------------------
  if (hunterInside) {
    const weak = bot.health <= PLAYER.hp * BOT.escapeHealth;
    const defenceless = bot.countOf('ballista') === 0 && bot.countOf('pistol') === 0 && bot.buildings.length === 0;
    const closest = nearestThreat(live, { x: Math.floor(bot.x), y: Math.floor(bot.y) }) ?? threat;
    if (weak || defenceless) {
      if (profile.usesShield && bot.shieldCooldown <= 0 && bot.shieldTimer <= 0) activateShield(ctx, bot);
      setState(ctx, bot, 'ESCAPE_DANGER', cornerAwayFrom(ctx, room, closest ?? bot));
      return;
    }
    setState(ctx, bot, 'DEFEND_ROOM', defensiveCell(ctx, room));
    return;
  }

  // ---- 2. the door ------------------------------------------------------
  const repairAt = threatened ? profile.repairAt : Math.min(profile.repairAt, 0.45);
  const doorHurt = bot.door.alive && bot.door.hpRatio < repairAt;
  if (doorHurt && bot.repairCooldown <= 0 && bot.repairRemaining <= 0) {
    const goal = doorstepCell(ctx, room);
    if (goal) {
      setState(ctx, bot, 'REPAIR_DOOR', goal, 'repair');
      return;
    }
  }
  if (profile.usesShield && threatened && bot.door.alive && bot.door.hpRatio < 0.3 && bot.shieldCooldown <= 0) {
    activateShield(ctx, bot);
  }

  // ---- 3. the economy ---------------------------------------------------
  const reserve = goldReserve(bot, profile);

  // The minimum defence always comes first: a room with no turret dies.
  if (bot.countOf('pistol') < profile.minTurrets) {
    if (tryBuild(ctx, bot, 'pistol', rng)) return;
  }

  // Door levels unlock better beds and better technology.
  if (bot.door.level < profile.doorTarget && bot.gold >= bot.door.upgradeCost + 30) {
    setState(ctx, bot, 'UPGRADE_DOOR', null, 'upgradeDoor');
    return;
  }

  // Grow the economy.
  if (bot.canUpgradeBed().ok && bot.gold >= bot.bed.upgradeCost + 20) {
    const goal = bedsideCell(ctx, room);
    setState(ctx, bot, 'UPGRADE_BED', goal, 'upgradeBed');
    return;
  }

  // Moon Energy pays for every technology after it.
  if (bot.countOf('moon') < 1 && bot.door.level >= 2 && bot.gold >= TOWERS.moon.goldCost + 30) {
    if (tryBuild(ctx, bot, 'moon', rng)) return;
  }

  if (bot.countOf('moon') > 0 && rng() < profile.techEagerness) {
    for (const type of TECH_ORDER) {
      if (bot.hasBuilding(type)) continue;
      const cost = costOf(TOWERS[type]);
      if (!canAfford(bot, cost.amount, cost.currency)) continue;
      if (tryBuild(ctx, bot, type, rng)) return;
    }
  }

  const station = affordableStation(ctx, bot);
  if (station && bot.countOf('pistol') + bot.turrets.length < profile.maxTurrets && bot.gold >= TOWERS[station].goldCost + reserve) {
    if (tryBuild(ctx, bot, station, rng)) return;
  }

  const turret = bot.turrets.find((t) => !t.isMaxed && canAfford(bot, t.upgradeCost, 'gold'));
  if (turret && bot.gold >= turret.upgradeCost + reserve) {
    setState(ctx, bot, 'BUILD_DEFENSE', { x: turret.cell.x, y: turret.cell.y }, 'upgradeBuilding', {
      buildingId: turret.id,
    });
    return;
  }

  if (bot.countOf('cannon') < 1 && bot.countOf('moon') > 0 && bot.gold >= TOWERS.cannon.goldCost + reserve) {
    if (tryBuild(ctx, bot, 'cannon', rng)) return;
  }

  // Dream shards are only spendable here, so never leave them rotting.
  if (bot.shards > 0 && rng() < profile.shopEagerness) {
    setState(ctx, bot, 'COLLECT_GOLD', null, 'shop');
    return;
  }

  // ---- 4. default: hold the income line --------------------------------
  setState(ctx, bot, 'COLLECT_GOLD', bedsideCell(ctx, room));
}

/**
 * Gold strategy: keep enough back to reach the next door level, but never hoard
 * so much that the room has no defence. Shared by every difficulty, scaled by
 * `reserveFactor`.
 */
export function goldReserve(bot: Player, profile: DifficultyDef): number {
  if (bot.door.level >= profile.doorTarget) return 90;
  const raw = (bot.door.upgradeCost + 30) * profile.reserveFactor;
  return Math.min(300, Math.round(raw));
}

/** Choose a legal build site, walk to a cell beside it, then place. */
function tryBuild(ctx: MatchContext, bot: Player, type: TowerId, rng: () => number): boolean {
  void rng;
  const site = buildSite(ctx, bot);
  if (!site) return false;
  setState(ctx, bot, 'BUILD_DEFENSE', site.stand, 'build', { tower: type, cell: site.build });
  return true;
}

/**
 * A build cell the bot can reach and then stand beside: interior, free, at
 * least `BOT.buildClearance` away from its own body (so it can never wall
 * itself in) and with at least one free neighbouring cell to stand on.
 */
export function buildSite(ctx: MatchContext, bot: Player): { build: Cell; stand: Cell } | null {
  const room = ctx.world.roomById(bot.roomId);
  const free = freeRoomCells(ctx, room).filter(
    (cell) =>
      !(cell.x === room.bed.x && cell.y === room.bed.y) &&
      Math.hypot(cell.x + 0.5 - bot.x, cell.y + 0.5 - bot.y) >= BOT.buildClearance,
  );
  const freeSet = new Set(free.map((cell) => `${cell.x},${cell.y}`));
  const anchor = room.doorAnchor;
  const bedSide = bedsideCell(ctx, room);
  const doorSide = doorstepCell(ctx, room);

  /**
   * A build may never seal the bot out of its own bed or doorway. Every site is
   * verified against the routes it will still need after the furniture exists.
   */
  const keepsRoomConnected = (stand: Cell, candidate: Cell): boolean => {
    const blocked = (cell: Cell) =>
      solidObjectAt(ctx, cell) || (cell.x === candidate.x && cell.y === candidate.y);
    const passDoor = (cell: Cell) => doorOpenAt(ctx, cell);
    // The bot has to reach the stand cell, and keep reaching its bed and its
    // doorway once the furniture is in place.
    if (!ctx.world.findPath(cellOf(bot), stand, passDoor, blocked)) return false;
    if (bedSide && bedSide !== candidate && !ctx.world.findPath(stand, bedSide, passDoor, blocked)) return false;
    if (doorSide && doorSide !== candidate && !ctx.world.findPath(stand, doorSide, passDoor, blocked)) return false;
    return true;
  };

  const options: { build: Cell; stand: Cell; score: number }[] = [];
  for (const build of free) {
    const stands: Cell[] = [];
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const) {
      const stand = { x: build.x + dx, y: build.y + dy };
      if (!freeSet.has(`${stand.x},${stand.y}`)) continue;
      if (stand.x === build.x && stand.y === build.y) continue;
      stands.push(stand);
    }
    if (stands.length === 0) continue;
    stands.sort((a, b) => distanceToCell(bot, a) - distanceToCell(bot, b));
    // Keep the first stand cell that still leaves the room walkable.
    const usable = stands.find((stand) => keepsRoomConnected(stand, build));
    if (!usable) continue;
    options.push({
      build,
      stand: usable,
      // Prefer sites that face the door (turrets nearer the threat shoot
      // sooner) but stay cheap to reach from where the bot is standing.
      score: distanceToCell(anchor, build) * 0.6 + distanceToCell(bot, build),
    });
  }
  if (options.length === 0) {
    const fallback = freeTile(ctx, bot);
    return fallback ? { build: fallback, stand: fallback } : null;
  }
  options.sort((a, b) => a.score - b.score);
  const best = options[0];
  return { build: best.build, stand: best.stand };
}

/** A free cell next to the bed: the bot's "collect gold" spot. */
export function bedsideCell(ctx: MatchContext, room: RoomDef): Cell | null {
  const candidates: Cell[] = [];
  for (const [dx, dy] of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ] as const) {
    const cell = { x: room.bed.x + dx, y: room.bed.y + dy };
    if (ctx.world.roomOf(cell.x, cell.y)?.id !== room.id) continue;
    if (!ctx.world.isFloor(cell.x, cell.y)) continue;
    if (ctx.world.isDoorCell(cell.x, cell.y)) continue;
    const room2 = ctx.world.roomById(room.id);
    void room2;
    candidates.push(cell);
  }
  const free = freeRoomCells(ctx, room);
  const freeSet = new Set(free.map((c) => `${c.x},${c.y}`));
  const open = candidates.filter((cell) => freeSet.has(`${cell.x},${cell.y}`));
  return open[0] ?? free[0] ?? null;
}

/** The far side of the room: furthest free cell from the doorway. */
function defensiveCell(ctx: MatchContext, room: RoomDef): Cell | null {
  const free = freeRoomCells(ctx, room);
  if (free.length === 0) return null;
  const anchor = room.doorAnchor;
  return free.reduce((best, cell) => (distanceToCell(anchor, cell) > distanceToCell(anchor, best) ? cell : best), free[0]);
}

/** Closest live enemy to a point, or null when the field is clear. */
function nearestThreat(enemies: Enemy[], at: { x: number; y: number }): Enemy | null {
  let best: Enemy | null = null;
  let bestDistance = Infinity;
  for (const enemy of enemies) {
    if (!enemy.alive) continue;
    const distance = Math.hypot(enemy.x - at.x, enemy.y - at.y);
    if (distance < bestDistance) {
      best = enemy;
      bestDistance = distance;
    }
  }
  return best;
}

/** True when this enemy is standing inside the given room (or its doorway). */
function withinRoom(ctx: MatchContext, enemy: Enemy, roomId: number): boolean {
  const cell = cellOf(enemy);
  const room = ctx.world.roomOf(cell.x, cell.y) ?? ctx.world.roomByDoorCell(cell.x, cell.y);
  return room?.id === roomId;
}

/** The corner furthest from the hunter — used when running away. */
function cornerAwayFrom(ctx: MatchContext, room: RoomDef, from: { x: number; y: number }): Cell | null {
  const free = freeRoomCells(ctx, room);
  if (free.length === 0) return null;
  return free.reduce((best, cell) => (distanceToCell(from, cell) > distanceToCell(from, best) ? cell : best), free[0]);
}

/** Diagnostics for the HUD/tests: what each bot is doing right now. */
export function botReport(ctx: MatchContext): { index: number; state: BotState; goal: Cell | null; stuck: boolean }[] {
  return ctx.players
    .filter((player) => player.isBot)
    .map((bot) => ({
      index: bot.index,
      state: bot.bot.state,
      goal: bot.bot.goal,
      stuck: bot.bot.stuckTimer > 0,
    }));
}
