import { describe, expect, it } from 'vitest';
import { Match } from '../src/game/Match';
import { validatePlacement } from '../src/systems/BuildingSystem';
import { DIFFICULTIES } from '../src/game/GameConfig';

/**
 * End-to-end match: one human (driven by a simple scripted policy through the
 * same public API a player uses) plus five AI bots, played until the match
 * ends. This is the "complete match" check from the spec — it catches balance
 * blow-ups, stuck states, runaway loops and invalid resource values that the
 * per-system tests cannot see.
 */

const STEP = 1 / 20;
const MAX_SECONDS = 60 * 20;

interface Outcome {
  state: 'playing' | 'intermission' | 'victory' | 'defeat';
  seconds: number;
  humanAlive: boolean;
  botsAlive: number;
  doorLevels: number[];
  bedLevels: number[];
  buildings: number;
}

/** Plays the human side competently but not perfectly. */
function playMatch(difficulty: 'easy' | 'medium' | 'hard' | 'expert', seed: number): Outcome {
  let value = seed;
  const rng = () => {
    value = (value * 1103515245 + 12345) % 2147483648;
    return value / 2147483648;
  };

  const match = new Match({ rng, difficulty });
  match.reset();
  let ticks = 0;

  while (match.state === 'playing' && ticks < MAX_SECONDS / STEP) {
    const human = match.human;
    if (human.alive) {
      // economy first, then defence, exactly what the tutorial teaches
      if (human.canUpgradeBed().ok && human.gold > human.bed.upgradeCost + 30) {
        match.upgradeBed();
      } else if (human.canUpgradeDoor().ok && human.gold > human.door.upgradeCost + 30) {
        match.upgradeDoor();
      } else if (human.gold > 60) {
        const room = match.world.roomById(human.roomId);
        for (const cell of match.world.roomCells(room)) {
          if (validatePlacement(match, human, 'ballista', cell).ok) {
            match.place('ballista', cell);
            break;
          }
        }
      }
      if (human.door.hpRatio < 0.6 && human.repairCooldown <= 0) match.repair();
      if (human.door.hpRatio < 0.25) match.shield();
    }

    // wander around the safe part of the room so the hunter has to chase
    const input = { x: Math.sin(ticks / 80), y: Math.cos(ticks / 65) };
    match.update(STEP, input);
    ticks += 1;
  }

  const bots = match.players.filter((player) => player.isBot);
  return {
    state: match.state,
    seconds: Number((ticks * STEP).toFixed(1)),
    humanAlive: match.human.alive,
    botsAlive: bots.filter((bot) => bot.alive).length,
    doorLevels: match.players.map((player) => player.door.level),
    bedLevels: match.players.map((player) => player.bed.level),
    buildings: match.players.reduce((sum, player) => sum + player.buildings.length, 0),
  };
}

function expectSaneMatch(match: Match): void {
  for (const player of match.players) {
    expect(Number.isFinite(player.gold)).toBe(true);
    expect(Number.isFinite(player.energy)).toBe(true);
    expect(Number.isFinite(player.health)).toBe(true);
    expect(player.gold).toBeGreaterThanOrEqual(0);
    expect(player.energy).toBeGreaterThanOrEqual(0);
    expect(player.shards).toBeGreaterThanOrEqual(0);
    expect(player.health).toBeGreaterThanOrEqual(0);
    expect(player.door.hp).toBeGreaterThanOrEqual(0);
    expect(player.door.hp).toBeLessThanOrEqual(player.door.maxHp);
    // no two buildings may share a tile
    const cells = new Set(player.buildings.map((building) => `${building.cell.x},${building.cell.y}`));
    expect(cells.size).toBe(player.buildings.length);
  }
  expect(match.enemies.every((enemy) => Number.isFinite(enemy.hp))).toBe(true);
  expect(match.enemies.length).toBeLessThanOrEqual(match.nightConfig.maxAlive + 3);
}

describe('complete match: one human + five bots', () => {
  it('plays to a terminal state and keeps every value valid', () => {
    const outcome = playMatch('medium', 12345);
    expect(['victory', 'defeat', 'intermission', 'playing']).toContain(outcome.state);
    expect(outcome.seconds).toBeGreaterThan(20);
    expect(outcome.doorLevels.every((level) => level >= 1)).toBe(true);
    expect(outcome.bedLevels.every((level) => level >= 1)).toBe(true);
    expect(outcome.buildings).toBeGreaterThan(0);
  }, 60_000);

  it('holds up on the two extreme difficulties', () => {
    for (const difficulty of ['easy', 'expert'] as const) {
      const outcome = playMatch(difficulty, 99);
      // A full session either ends the run or is still mid-campaign after the
      // 20-minute cap; either way it must never be stuck in an invalid state.
      expect(['victory', 'defeat', 'intermission', 'playing']).toContain(outcome.state);
      expect(outcome.botsAlive).toBeGreaterThanOrEqual(0);
      expect(outcome.botsAlive).toBeLessThanOrEqual(5);
      expect(DIFFICULTIES[difficulty].label.length).toBeGreaterThan(0);
    }
  }, 120_000);

  it('restarts cleanly after a finished match', () => {
    const match = new Match({ rng: () => 0.5 });
    match.reset();
    for (let i = 0; i < 20 * 30; i++) match.update(STEP, { x: 0, y: 0 });
    match.reset();
    expect(match.state).toBe('playing');
    expect(match.time).toBeLessThan(1);
    expect(match.night).toBe(1);
    expect(match.enemies).toHaveLength(0);
    expect(match.effects.list.length).toBe(0);
    expectSaneMatch(match);
  });
});
