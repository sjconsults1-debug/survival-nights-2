/**
 * Headless balance harness. A greedy bot plays the real simulation — sleeping
 * for gold during the build phase, then buying the best affordable defence —
 * so tuning changes can be measured instead of guessed at.
 */

import { describe, expect, it } from 'vitest';
import { Game } from './game';
import {
  TRAPS,
  TURRETS,
  TURRET_ORDER,
  bedUpgradeCost,
  doorUpgradeCost,
  repairCost,
  turretUpgradeCost,
} from './economy';
import type { Tile } from './types';

const DT = 1 / 60;

function affordableTurret(game: Game): TURRET_ORDER_T | null {
  let best: (typeof TURRET_ORDER)[number] | null = null;
  for (const kind of TURRET_ORDER) {
    if (!game.isTurretUnlocked(kind)) continue;
    if (!game.canAfford(TURRETS[kind].cost)) continue;
    if (!best || TURRETS[kind].cost > TURRETS[best].cost) best = kind;
  }
  return best as TURRET_ORDER_T | null;
}

type TURRET_ORDER_T = (typeof TURRET_ORDER)[number];

/** Build order that alternates between the north and south front. */
function spreadSlots(game: Game): Tile[] {
  const north = game.map.slots.filter((t) => t.y < 7);
  const south = game.map.slots.filter((t) => t.y >= 7);
  const order: Tile[] = [];
  for (let i = 0; i < Math.max(north.length, south.length); i++) {
    if (north[i]) order.push(north[i]);
    if (south[i]) order.push(south[i]);
  }
  return order;
}

function botBuild(game: Game): void {
  for (let guard = 0; guard < 80; guard++) {
    // 1. Fill the room with turrets, alternating between the two door fronts.
    const emptySlot = spreadSlots(game).find((t: Tile) => !game.turretAt(t));
    const kind = affordableTurret(game);
    if (emptySlot && kind) {
      game.buildTurret(emptySlot, kind);
      continue;
    }
    // 2. Bed upgrades pay for everything else.
    if (game.bedLevel < 4 && game.canAfford(bedUpgradeCost(game.bedLevel))) {
      game.upgradeBed();
      continue;
    }
    // 3. Keep the door ahead of the wave curve.
    if (game.doorLevel < game.wave + 2 && game.canAfford(doorUpgradeCost(game.doorLevel))) {
      game.upgradeDoor();
      continue;
    }
    // 4. Traps on the approach.
    const emptyTrap = game.map.trapSlots.find((t: Tile) => !game.trapAt(t));
    if (emptyTrap && game.traps.length < 4) {
      const trapKind = game.isTrapUnlocked('shock') && game.canAfford(TRAPS.shock.cost) ? 'shock' : 'spikes';
      if (game.canAfford(TRAPS[trapKind].cost)) {
        game.buildTrap(emptyTrap, trapKind);
        continue;
      }
    }
    // 5. Repair, then upgrade what is already built.
    if (game.doorHp < game.doorMax * 0.7) {
      const cost = repairCost(game.doorMax - game.doorHp);
      if (game.canAfford(cost)) {
        game.repairDoor();
        continue;
      }
    }
    const upgrade = game.turrets
      .filter((t) => game.canAfford(turretUpgradeCost(t.kind, t.level)))
      .sort((a, b) => turretUpgradeCost(a.kind, a.level) - turretUpgradeCost(b.kind, b.level))[0];
    if (upgrade) {
      game.upgradeTurret(upgrade.id);
      continue;
    }
    if (game.canAfford(bedUpgradeCost(game.bedLevel)) && game.bedLevel < 10) {
      game.upgradeBed();
      continue;
    }
    break;
  }
}

interface RunResult {
  wave: number;
  kills: number;
  gold: number;
  doorHp: number;
  log: string[];
}

function playRun(maxWaves = 40, sleepTarget = 260): RunResult {
  const game = new Game();
  const log: string[] = [];
  for (let w = 0; w < maxWaves; w++) {
    // Farm gold while the build timer runs, then spend it.
    game.setSleep(true);
    let elapsed = 0;
    while (game.phase === 'build' && game.buildTimer > 3 && game.gold < sleepTarget && elapsed < game.buildDuration) {
      game.update(DT);
      elapsed += DT;
      if (game.phase !== 'build') break;
    }
    game.setSleep(false);
    botBuild(game);
    if (!game.alive) break;
    log.push(
      `w${game.wave} hp=${Math.round(game.doorHp)}/${game.doorMax} gold=${Math.round(game.gold)} turrets=${game.turrets.length} traps=${game.traps.length} bed=${game.bedLevel} doorLv=${game.doorLevel}`,
    );
    game.readyUp();
    let guard = 0;
    while (game.phase === 'wave' && guard < 60 * 240) {
      game.update(DT);
      guard++;
    }
    if (game.phase === 'gameover') break;
  }
  return {
    wave: game.wave,
    kills: game.stats.kills,
    gold: Math.round(game.stats.goldEarned),
    doorHp: Math.round(game.doorHp),
    log,
  };
}

describe('balance simulation', () => {
  it('a greedy player survives a reasonable number of waves', () => {
    const result = playRun();
    // Diagnostics for tuning: `npm test -- --reporter=verbose`
    console.log(`reached wave ${result.wave} · ${result.kills} kills · ${result.gold} gold`);
    console.log(result.log.join('\n'));
    expect(result.wave).toBeGreaterThanOrEqual(5);
    expect(result.wave).toBeLessThanOrEqual(40);
    expect(result.kills).toBeGreaterThan(10);
  });

  it('a sleeping-only player eventually loses', () => {
    const game = new Game();
    game.setSleep(true);
    let guard = 0;
    while (game.phase !== 'gameover' && guard < 60 * 400) {
      game.update(DT);
      guard++;
    }
    expect(game.phase).toBe('gameover');
    expect(game.wave).toBeLessThanOrEqual(4);
  });
});
