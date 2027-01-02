/**
 * Shared test helpers for the hybrid horde game.
 *
 * The wave director is silenced with `quiet(match)` whenever a test wants a
 * controlled board, and enemies are placed exactly with `spawnAt` instead of
 * relying on the portal RNG.
 */

import { Match } from '../src/game/Match';
import { Enemy } from '../src/entities/Enemy';
import type { EnemyId } from '../src/game/HybridConfig';

export const STEP = 1 / 20;

export function advance(match: Match, seconds: number, input = { x: 0, y: 0 }): void {
  const steps = Math.round(seconds / STEP);
  for (let i = 0; i < steps; i += 1) match.update(STEP, input);
}

/** Freeze spawning, hazards and the night clock for a controlled test board. */
export function quiet(match: Match): void {
  match.waves.halted = true;
  match.hazardZones.length = 0;
}

/** Deterministic match with no wave pressure. */
export function quietMatch(options: { rng?: () => number } = {}): Match {
  const match = new Match({ rng: options.rng ?? (() => 0.5) });
  quiet(match);
  return match;
}

/** Drop an enemy at an exact tile-unit position. */
export function spawnAt(
  match: Match,
  x: number,
  y: number,
  id: EnemyId = 'walker',
  state: 'hunting' | 'attackingDoor' | 'attackingPlayer' | 'breaching' = 'hunting',
): Enemy {
  const enemy = new Enemy({ id, night: match.night, x, y });
  enemy.state = state;
  enemy.spawnTimer = 0;
  match.enemies.push(enemy);
  return enemy;
}

/** A free interior tile of the human's room. */
export function freeCell(match: Match): { x: number; y: number } {
  const room = match.world.roomById(match.human.roomId);
  const cell = match.world
    .roomCells(room)
    .find(
      (c) =>
        !(c.x === room.bed.x && c.y === room.bed.y) &&
        !match.human.buildings.some((b) => b.cell.x === c.x && b.cell.y === c.y),
    );
  if (!cell) throw new Error('no free cell');
  return { x: cell.x, y: cell.y };
}
