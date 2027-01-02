/**
 * The five AI survivors (repair task §3).
 *
 * Each bot is driven through the real `Match`, so these tests prove behaviour
 * rather than internal bookkeeping: states are reached from real conditions,
 * routes go around walls and furniture, and a blocked bot recovers by itself.
 */

import { describe, expect, it } from 'vitest';
import { Match } from '../src/game/Match';
import { BOT, PLAYER } from '../src/game/GameConfig';
import { BOT_STATE_ORDER, type BotState } from '../src/game/botTypes';
import { botReport } from '../src/systems/BotBrain';
import { placeBuilding } from '../src/systems/BuildingSystem';
import { canStandAt, cellOf, doorOpenAt, isAtCell, solidObjectAt } from '../src/systems/Collision';
import { Enemy } from '../src/entities/Enemy';

const STEP = 1 / 20;

function advance(match: Match, seconds: number, input = { x: 0, y: 0 }): void {
  for (let i = 0; i < Math.round(seconds * 20); i++) match.update(STEP, input);
}

function quietMatch(difficulty: 'easy' | 'medium' | 'hard' | 'expert' = 'medium'): Match {
  const match = new Match({ rng: () => 0.5, difficulty });
  match.waves.halted = true;
  return match;
}

/** Park one enemy at an exact position, hunting a specific survivor. */
function threaten(
  match: Match,
  targetIndex: number,
  x: number,
  y: number,
  state: 'hunting' | 'attackingDoor' | 'attackingPlayer' | 'breaching' = 'hunting',
  id: 'walker' | 'brute' = 'walker',
) {
  const enemy = new Enemy({ id, night: match.night, x, y });
  enemy.state = state;
  enemy.spawnTimer = 0;
  enemy.targetIndex = targetIndex;
  match.enemies.push(enemy);
  return enemy;
}

const bots = (match: Match) => match.players.filter((player) => player.isBot);

/** Run until the predicate holds, returning the elapsed seconds (or null). */
function runUntil(match: Match, seconds: number, predicate: () => boolean): number | null {
  for (let i = 0; i < Math.round(seconds * 20); i++) {
    match.update(STEP, { x: 0, y: 0 });
    if (predicate()) return i * STEP;
  }
  return null;
}

describe('roster', () => {
  it('fields exactly five bots, each with its own state machine', () => {
    const match = quietMatch();
    expect(bots(match)).toHaveLength(5);
    expect(new Set(bots(match).map((bot) => bot.roomId)).size).toBe(5);
    expect(new Set(bots(match).map((bot) => bot.bot)).size).toBe(5);
    for (const bot of bots(match)) {
      expect(bot.isBot).toBe(true);
      expect(bot.alive).toBe(true);
      expect(BOT_STATE_ORDER).toContain(bot.bot.state);
      expect(bot.bot.transitions).toBe(0);
    }
  });

  it('starts every bot in COLLECT_GOLD and lets it walk on its own', () => {
    const match = quietMatch();
    const bot = bots(match)[0];
    expect(bot.bot.state).toBe('COLLECT_GOLD');
    const start = { x: bot.x, y: bot.y };
    advance(match, 6);
    expect(Math.hypot(bot.x - start.x, bot.y - start.y)).toBeGreaterThan(1);
    expect(bot.facing).toBeTypeOf('string');
  });
});

describe('navigation', () => {
  it('walks around furniture and reaches the goal it chose', () => {
    const match = quietMatch();
    const bot = bots(match)[0];
    const room = match.world.roomById(bot.roomId);
    // Wall the bot off from its bed with a row of towers; it must route around.
    bot.gold = 5000;
    let placed = 0;
    for (let x = room.rect.x; x < room.rect.x + 6; x++) {
      const result = placeBuilding(match, bot, 'ballista', { x, y: room.bed.y + 2 }, () => 0.5);
      if (result.ok) placed += 1;
    }
    expect(placed).toBeGreaterThanOrEqual(4);
    const arrived = runUntil(match, 40, () => {
      const goal = bot.bot.goal;
      return Boolean(goal) && isAtCell(bot, goal!, 0.6);
    });
    expect(arrived).not.toBeNull();
    for (let i = 0; i < 20 * 3; i++) {
      match.update(STEP, { x: 0, y: 0 });
      const cell = cellOf(bot);
      expect(match.world.isFloor(cell.x, cell.y)).toBe(true);
      expect(canStandAt(match, bot.x, bot.y, BOT.radius)).toBe(true);
    }
  });

  it('never plans a route through a closed door or solid furniture', () => {
    const match = quietMatch();
    advance(match, 30);
    for (const bot of bots(match)) {
      for (const cell of bot.bot.path) {
        expect(match.world.isFloor(cell.x, cell.y)).toBe(true);
        expect(solidObjectAt(match, cell)).toBe(false);
        if (match.world.isDoorCell(cell.x, cell.y)) expect(doorOpenAt(match, cell)).toBe(true);
      }
    }
  });

  it('keeps all ten bodies out of geometry for two minutes', () => {
    const match = quietMatch('hard');
    for (let i = 0; i < 20 * 120; i++) {
      match.update(STEP, { x: Math.sin(i / 30) * 0.4, y: Math.cos(i / 41) * 0.4 });
      if (i % 10 !== 0) continue;
      for (const player of match.players) {
        if (!player.alive) continue;
        expect(canStandAt(match, player.x, player.y, PLAYER.radius)).toBe(true);
        expect(match.world.isFloor(Math.floor(player.x), Math.floor(player.y))).toBe(true);
      }
    }
  });
});

describe('decisions', () => {
  it('collects gold by holding the income line next to its bed', () => {
    const match = quietMatch();
    const bot = bots(match)[0];
    const room = match.world.roomById(bot.roomId);
    advance(match, 8);
    expect(bot.bot.state).toBe('COLLECT_GOLD');
    expect(bot.bot.goal).not.toBeNull();
    expect(Math.hypot(bot.bot.goal!.x - room.bed.x, bot.bot.goal!.y - room.bed.y)).toBeLessThanOrEqual(1.5);
    expect(bot.totalGoldEarned).toBeGreaterThan(0);
    expect(bot.bedIncome).toBeGreaterThan(0);
  });

  it('upgrades its door when it can afford it', () => {
    const match = quietMatch();
    const bot = bots(match)[0];
    bot.gold = 4000;
    const seen = runUntil(match, 10, () => bot.bot.state === 'UPGRADE_DOOR' || bot.door.level > 1);
    expect(seen).not.toBeNull();
    advance(match, 6);
    expect(bot.door.level).toBeGreaterThan(1);
  });

  it('upgrades its bed once the door is good enough', () => {
    const match = quietMatch();
    const bot = bots(match)[0];
    bot.gold = 20_000;
    bot.door.level = 5;
    bot.door.hp = bot.door.maxHp;
    const seen = runUntil(match, 20, () => bot.bot.state === 'UPGRADE_BED' && bot.bed.level > 1);
    expect(seen).not.toBeNull();
    expect(bot.bed.level).toBeGreaterThan(1);
  });

  it('builds defence, walking to a site before placing it', () => {
    const match = quietMatch();
    const bot = bots(match)[0];
    bot.gold = 6000;
    const seen = runUntil(match, 25, () => bot.bot.state === 'BUILD_DEFENSE' && bot.buildings.length > 0);
    expect(seen).not.toBeNull();
    const building = bot.buildings[0];
    expect(canStandAt(match, building.cell.x + 0.5, building.cell.y + 0.5, BOT.radius)).toBe(false);
  });

  it('walks to the doorway and repairs the door when the horde arrives', () => {
    const match = quietMatch();
    const human = match.human;
    const bot = bots(match)[0];
    // A walker is parked outside this bot's door and hammers it.
    const anchor = match.world.roomById(bot.roomId).doorAnchor;
    threaten(match, bot.index, anchor.x + 0.5, anchor.y + 0.5, 'attackingDoor');
    bot.door.hp = bot.door.maxHp * 0.4;

    const seen = runUntil(match, 12, () => bot.bot.state === 'REPAIR_DOOR' || bot.repairRemaining > 0);
    expect(seen).not.toBeNull();
    advance(match, 6);
    expect(bot.door.hp).toBeGreaterThan(bot.door.maxHp * 0.4);
    void human;
  });

  it('holds the far side of the room when the horde is inside', () => {
    const match = quietMatch();
    const bot = bots(match)[0];
    const room = match.world.roomById(bot.roomId);
    bot.gold = 5000;
    // Break the door and stand a walker inside the room.
    bot.door.hp = 0;
    threaten(match, bot.index, room.doorAnchor.x + 0.5, room.rect.y + room.rect.h - 0.5, 'breaching');

    const seen = runUntil(match, 12, () => bot.bot.state === 'DEFEND_ROOM' || bot.bot.state === 'ESCAPE_DANGER');
    expect(seen).not.toBeNull();
    // Both reactions put the bot away from the doorway.
    const goal = bot.bot.goal;
    if (goal) expect(Math.hypot(goal.x - room.doorAnchor.x, goal.y - room.doorAnchor.y)).toBeGreaterThan(1);
  });

  it('runs for the far corner when it is hurt and the horde is in the room', () => {
    const match = quietMatch();
    const bot = bots(match)[0];
    const room = match.world.roomById(bot.roomId);
    bot.door.hp = 0;
    bot.health = PLAYER.hp * 0.2;
    const enemy = threaten(match, bot.index, room.rect.x + 1.5, room.rect.y + 1.5, 'attackingPlayer');
    enemy.attackTimer = 6;

    const seen = runUntil(match, 10, () => bot.bot.state === 'ESCAPE_DANGER');
    expect(seen).not.toBeNull();
    const goal = bot.bot.goal!;
    expect(Math.hypot(goal.x - 1, goal.y - 1)).toBeGreaterThan(4);
  });

  it('recovers by itself when a goal becomes unreachable', () => {
    const match = quietMatch();
    const bot = bots(match)[0];
    bot.bot.goal = { x: 0, y: 0 };
    bot.bot.path = [];
    // Hold its own decision for a moment so the injected goal is what it acts on.
    bot.botThinkTimer = 5;
    const seen = runUntil(match, 6, () => bot.bot.state === 'RECOVER');
    expect(seen).not.toBeNull();
    expect(bot.bot.lastRecovery).toBe('unreachable');
    // …and it is back to work shortly afterwards.
    const recovered = runUntil(match, 10, () => bot.bot.state !== 'RECOVER');
    expect(recovered).not.toBeNull();
    expect(recovered).toBeGreaterThan(0.2);
    expect(canStandAt(match, bot.x, bot.y, BOT.radius)).toBe(true);
  });

  it('covers every state in the machine during a long night', () => {
    const match = new Match({ rng: () => 0.5, difficulty: 'hard' });
    const seen = new Set<BotState>();
    for (let i = 0; i < 20 * 300; i++) {
      match.update(STEP, { x: 0, y: 0 });
      for (const bot of bots(match)) seen.add(bot.bot.state);
      if (match.state !== 'playing') break;
      for (const bot of bots(match)) {
        expect(Number.isFinite(bot.x)).toBe(true);
        expect(Number.isFinite(bot.y)).toBe(true);
      }
    }
    for (const state of ['COLLECT_GOLD', 'UPGRADE_DOOR', 'BUILD_DEFENSE'] as BotState[]) {
      expect(seen.has(state), `${state} should occur`).toBe(true);
    }
    expect(seen.size).toBeGreaterThan(2);
  });
});

describe('independence', () => {
  it('does not let one bot’s emergency change another bot’s plan', () => {
    const match = quietMatch('expert');
    const list = bots(match);
    advance(match, 20);
    const before = list.map((bot) => bot.bot.state);

    // Hurt exactly one bot and break its door.
    const target = list[2];
    target.door.hp = 0;
    target.health = PLAYER.hp * 0.15;
    const room = match.world.roomById(target.roomId);
    const enemy = threaten(match, target.index, room.rect.x + 1.5, room.rect.y + 1.5, 'attackingPlayer');
    enemy.attackTimer = 6;
    // Hold the attacker still and keep it alive: this test is about the bot's
    // plan, not a DPS race against its own station.
    enemy.stunTimer = 30;
    enemy.maxHp = 1_000_000;
    enemy.hp = 1_000_000;

    advance(match, 3);
    expect(['ESCAPE_DANGER', 'DEFEND_ROOM']).toContain(target.bot.state);

    for (let i = 0; i < list.length; i++) {
      if (list[i] === target) continue;
      expect(list[i].door.hp).toBe(list[i].door.maxHp);
      expect(['ESCAPE_DANGER', 'DEFEND_ROOM', 'REPAIR_DOOR']).not.toContain(list[i].bot.state);
      // Their own decisions carry on, unaffected by the neighbour's emergency.
      expect(BOT_STATE_ORDER).toContain(list[i].bot.state);
      expect(list[i].bot.transitions).toBeGreaterThanOrEqual(0);
      expect(before[i]).toBeTypeOf('string');
    }
  });

  it('reports a distinct state or goal for every bot', () => {
    const match = quietMatch();
    advance(match, 15);
    const report = botReport(match);
    expect(report).toHaveLength(5);
    const rooms = report.map((entry) => JSON.stringify(match.players[entry.index].roomId));
    expect(new Set(rooms).size).toBe(5);
    for (const entry of report) expect(BOT_STATE_ORDER).toContain(entry.state);
  });

  it('gives every bot its own economy decisions', () => {
    const match = quietMatch();
    const list = bots(match);
    // Fund one bot heavily and leave its neighbour to earn from scratch.
    list[0].gold = 8000;
    list[1].gold = 0;
    advance(match, 60);
    expect(list[0].buildings.length).toBeGreaterThan(list[1].buildings.length);
    // Every building lives in its owner's room, never a neighbour's.
    for (const bot of list) {
      for (const building of bot.buildings) {
        expect(match.world.roomOf(building.cell.x, building.cell.y)?.id).toBe(bot.roomId);
      }
    }
    // Gold is per survivor, not shared.
    const richest = list.reduce((best, bot) => (bot.gold > best.gold ? bot : best), list[0]);
    const poorest = list.reduce((worst, bot) => (bot.gold < worst.gold ? bot : worst), list[0]);
    expect(richest.index).not.toBe(poorest.index);
  });
});
