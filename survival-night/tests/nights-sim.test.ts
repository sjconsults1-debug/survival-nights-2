/**
 * SURVIVAL NIGHTS — simulation tests.
 *
 * These cover the acceptance list that can be proven without a renderer:
 * movement, collision, aiming, enemy movement, purchases, upgrades, all three
 * modes, night progression, pause/resume, restart, score saving and the touch
 * stick. Rendering and DOM screens have their own files.
 */

import { describe, expect, it } from 'vitest';
import { emptyInput, keysToVector, joystickVector, type InputState } from '../src/nights/core/input';
import { memoryStore, loadProgress, recordRun, defaultProgress, STORAGE_KEY } from '../src/nights/core/storage';
import { MODES, STRUCTURES, SUPPLIES_TO_WIN } from '../src/nights/data/modes';
import { WEAPONS, weaponStats, MAX_LEVEL } from '../src/nights/data/weapons';
import { ENEMIES } from '../src/nights/data/enemies';
import { WALK_SPEED, SPRINT_SPEED, createGame, updateGame, playerAnimation } from '../src/nights/sim/game';
import {
  applyDamage,
  buildStructure,
  buyAbility,
  buySupply,
  buyWeapon,
  damagePlayer,
  drainEvents,
  enemiesLeft,
  interact,
  nightProgress,
  reinforceBase,
  restartGame,
  scoreOf,
  spawnEnemy,
  spawnPickup,
  startNextNight,
  switchWeapon,
  togglePause,
  upgradeWeapon,
  cycleWeapon,
  type GameState,
} from '../src/nights/sim/game';
import { circleBlocked } from '../src/nights/sim/collide';
import { isSolid } from '../src/nights/sim/worldgen';

const STEP = 1 / 60;

/** Advances the simulation in fixed steps with a stable input object. */
function run(state: GameState, seconds: number, input: InputState = emptyInput(), onStep?: () => void): void {
  const steps = Math.round(seconds / STEP);
  for (let i = 0; i < steps; i++) {
    updateGame(state, STEP, input);
    onStep?.();
  }
}

/**
 * A run with no wave pressure: grace never expires and the board starts empty.
 * `openWorld` clears the collision mask so movement maths is measured on an open
 * field; collision tests ask for the real, generated map instead.
 */
function fresh(mode: 'lone' | 'zombie' | 'guard' = 'lone', seed = 1234, openWorld = true): GameState {
  const state = createGame(mode, { seed });
  state.spawnRemaining = 0;
  state.grace = 1e6;
  state.enemies.length = 0;
  if (openWorld) state.world.solid.fill(0);
  const p = state.player;
  p.x = Math.floor(state.world.w / 2) + 0.5;
  p.y = Math.floor(state.world.h / 2) + 0.5;
  return state;
}

/** First free neighbouring cell, so tests do not depend on map layout. */
function openCell(state: GameState, dx: number, dy: number): { x: number; y: number } {
  const p = state.player;
  return { x: Math.floor(p.x) + dx, y: Math.floor(p.y) + dy };
}

describe('movement', () => {
  it('accelerates to walking speed and stops without sliding', () => {
    const state = fresh();
    const input = emptyInput();
    input.moveX = 1;
    run(state, 1.2, input);
    expect(state.player.speed).toBeGreaterThan(WALK_SPEED * 0.95);
    expect(state.player.speed).toBeLessThanOrEqual(WALK_SPEED + 0.01);

    // Releasing the stick/keys damps the velocity to a full stop.
    input.moveX = 0;
    run(state, 0.6, input);
    expect(state.player.speed).toBeCloseTo(0, 5);
  });

  it('is frame-rate independent', () => {
    const slow = fresh('lone', 77);
    const fast = fresh('lone', 77);
    const input = emptyInput();
    input.moveX = 1;
    input.moveY = -1;
    // 1 second at 30 fps vs 100 fps must land in the same place.
    for (let i = 0; i < 30; i++) updateGame(slow, 1 / 30, input);
    for (let i = 0; i < 100; i++) updateGame(fast, 1 / 100, input);
    expect(Math.hypot(slow.player.x - fast.player.x, slow.player.y - fast.player.y)).toBeLessThan(0.06);
  });

  it('sprints faster than walking and drains stamina', () => {
    const state = fresh();
    const input = emptyInput();
    input.moveX = 1;
    input.sprint = true;
    run(state, 1.0, input);
    expect(state.player.speed).toBeGreaterThan(WALK_SPEED + 0.5);
    expect(state.player.speed).toBeLessThanOrEqual(SPRINT_SPEED + 0.01);
    expect(state.player.stamina).toBeLessThan(state.player.maxStamina);

    // A drained survivor is exhausted and falls back to walking speed...
    state.player.stamina = 0;
    updateGame(state, STEP, input);
    expect(state.player.exhausted).toBe(true);
    expect(state.player.sprinting).toBe(false);
    input.sprint = false;
    run(state, 0.4, input);
    expect(state.player.speed).toBeLessThan(WALK_SPEED + 0.05);

    // ...and cannot sprint again until a quarter of the bar has recovered.
    input.sprint = true;
    state.player.stamina = state.player.maxStamina * 0.2;
    updateGame(state, STEP, input);
    expect(state.player.sprinting).toBe(false);
    state.player.stamina = state.player.maxStamina * 0.6;
    updateGame(state, STEP, input);
    expect(state.player.sprinting).toBe(true);
  });

  it('never clips through a solid tile', () => {
    const state = fresh('lone', 1234, false);
    const p = state.player;
    // Walk straight into the nearest wall in each direction for two seconds.
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const) {
      p.x = state.world.w / 2 + 0.5;
      p.y = state.world.h / 2 + 0.5;
      // Find a wall along that axis and stand next to it.
      let cell = { x: Math.floor(p.x), y: Math.floor(p.y) };
      for (let i = 0; i < 40; i++) {
        const next = { x: cell.x + dx, y: cell.y + dy };
        if (isSolid(state.world, next.x, next.y)) break;
        cell = next;
      }
      p.x = cell.x + 0.5;
      p.y = cell.y + 0.5;
      p.vx = 0;
      p.vy = 0;
      const input = emptyInput();
      input.moveX = dx;
      input.moveY = dy;
      run(state, 1.5, input);
      expect(circleBlocked(state.world, p.x, p.y, p.radius)).toBe(false);
    }
  });
});

describe('aiming and animation state', () => {
  it('faces the cursor and stays idle when still', () => {
    const state = fresh();
    const input = emptyInput();
    input.aiming = true;
    input.aimX = state.player.x;
    input.aimY = state.player.y + 3;
    run(state, 0.2, input);
    expect(state.player.dir).toBe('s');
    expect(playerAnimation(state.player)).toBe('idle');

    input.aimX = state.player.x - 3;
    input.aimY = state.player.y;
    run(state, 0.2, input);
    expect(state.player.dir).toBe('w');
  });

  it('switches to walk, run, reload, attack and death clips', () => {
    const state = fresh();
    const input = emptyInput();
    input.moveX = 1;
    run(state, 0.4, input);
    expect(playerAnimation(state.player)).toBe('walk');

    input.sprint = true;
    run(state, 0.8, input);
    expect(playerAnimation(state.player)).toBe('run');

    input.moveX = 0;
    input.sprint = false;
    run(state, 0.6, input);
    state.player.mag = 3; // something to load
    input.reloadPressed = true;
    updateGame(state, STEP, input);
    input.reloadPressed = false;
    expect(playerAnimation(state.player)).toBe('reload');

    state.player.reloading = 0;
    input.firing = true;
    updateGame(state, STEP, input);
    expect(state.player.attackTimer).toBeGreaterThan(0);
    expect(playerAnimation(state.player)).toBe('attack');

    state.player.alive = false;
    expect(playerAnimation(state.player)).toBe('death');
  });
});

describe('combat', () => {
  it('aimed fire kills a stationary walker', () => {
    const state = fresh();
    const p = state.player;
    p.mag = 12;
    const target = spawnEnemy(state, 'walker', openCell(state, 2, 0))!;
    target.x = Math.floor(p.x) + 2.5;
    target.y = p.y;
    target.state = 'chase';
    target.spawnTimer = 0;
    const input = emptyInput();
    input.aiming = true;
    input.aimX = target.x;
    input.aimY = target.y;
    input.firing = true;
    run(state, 6, input, () => {
      input.aimX = target.x;
      input.aimY = target.y;
      // Keep the target pinned so the test measures accuracy, not AI.
      target.x = Math.floor(p.x) + 2.5;
      target.y = p.y;
    });
    expect(target.alive).toBe(false);
    expect(state.kills).toBeGreaterThan(0);
  });

  it('point-blank shots connect', () => {
    const state = fresh();
    const p = state.player;
    const target = spawnEnemy(state, 'walker')!;
    target.x = p.x + 0.5;
    target.y = p.y;
    target.state = 'chase';
    target.spawnTimer = 0;
    const input = emptyInput();
    input.aiming = true;
    input.aimX = target.x;
    input.aimY = target.y;
    input.firing = true;
    updateGame(state, STEP, input);
    expect(target.hp).toBeLessThan(target.maxHp);
  });

  it('enemies path towards the player and hit them', () => {
    const state = fresh();
    const p = state.player;
    const enemy = spawnEnemy(state, 'runner')!;
    enemy.x = p.x + 4;
    enemy.y = p.y + 4;
    enemy.state = 'chase';
    enemy.spawnTimer = 0;
    const before = Math.hypot(enemy.x - p.x, enemy.y - p.y);
    run(state, 1.2);
    const after = Math.hypot(enemy.x - p.x, enemy.y - p.y);
    expect(after).toBeLessThan(before);
    expect(circleBlocked(state.world, enemy.x, enemy.y, enemy.radius)).toBe(false);

    // Stand still long enough and the runner lands a hit.
    const hp = p.hp;
    run(state, 6);
    expect(p.hp).toBeLessThan(hp);
  });

  it('keeps enemies from overlapping each other', () => {
    const state = fresh();
    const p = state.player;
    for (let i = 0; i < 6; i++) {
      const enemy = spawnEnemy(state, 'walker')!;
      enemy.x = p.x + 1.2 + i * 0.02;
      enemy.y = p.y + 0.6;
      enemy.state = 'chase';
      enemy.spawnTimer = 0;
    }
    run(state, 1.5);
    for (let i = 0; i < state.enemies.length; i++) {
      for (let j = i + 1; j < state.enemies.length; j++) {
        const a = state.enemies[i];
        const b = state.enemies[j];
        const distance = Math.hypot(a.x - b.x, a.y - b.y);
        expect(distance).toBeGreaterThan((a.radius + b.radius) * 0.55);
      }
    }
  });

  it('damages and kills enemies with distinct health pools', () => {
    const state = fresh();
    const brute = spawnEnemy(state, 'brute')!;
    expect(brute.maxHp).toBeGreaterThan(ENEMIES.walker.hp);
    applyDamage(state, brute, 10);
    expect(brute.hp).toBeCloseTo(brute.maxHp - 10, 5);
    applyDamage(state, brute, brute.maxHp);
    expect(brute.alive).toBe(false);
    expect(state.kills).toBe(1);
    expect(state.coins).toBeGreaterThan(0);
  });

  it('weapon upgrades raise damage and shorten reloads', () => {
    const base = weaponStats('pistol', 1, 0);
    const upgraded = weaponStats('pistol', 3, 0);
    expect(upgraded.damage).toBeGreaterThan(base.damage);
    expect(upgraded.range).toBeGreaterThan(base.range);
    expect(upgraded.reloadTime).toBeLessThan(base.reloadTime);
  });
});

describe('shop and upgrades', () => {
  it('buys, equips and upgrades a weapon', () => {
    const state = fresh();
    state.coins = 2000;
    expect(state.player.owned.smg).toBe(false);

    expect(buyWeapon(state, 'smg').ok).toBe(true);
    expect(state.player.owned.smg).toBe(true);
    expect(state.player.weapon).toBe('smg');
    expect(state.coins).toBe(2000 - WEAPONS.smg.price);

    const coins = state.coins;
    expect(upgradeWeapon(state, 'smg').ok).toBe(true);
    expect(state.player.levels.smg).toBe(2);
    expect(state.coins).toBeLessThan(coins);
    expect(state.player.levels.smg).toBeLessThanOrEqual(MAX_LEVEL);

    state.coins = 0;
    expect(upgradeWeapon(state, 'smg').ok).toBe(false);
    expect(buyWeapon(state, 'rifle').ok).toBe(false);
  });

  it('rejects unaffordable purchases without spending coins', () => {
    const state = fresh();
    state.coins = 10;
    const result = buyWeapon(state, 'flamer');
    expect(result.ok).toBe(false);
    expect(result.reason).toBeTruthy();
    expect(state.coins).toBe(10);
    expect(state.player.owned.flamer).toBe(false);
  });

  it('upgrades abilities that change the player stats', () => {
    const state = fresh();
    state.coins = 5000;
    const hpBefore = state.player.maxHp;
    const staminaBefore = state.player.maxStamina;
    expect(buyAbility(state, 'vitality').ok).toBe(true);
    expect(buyAbility(state, 'endurance').ok).toBe(true);
    expect(state.player.maxHp).toBeGreaterThan(hpBefore);
    expect(state.player.maxStamina).toBeGreaterThan(staminaBefore);
    expect(state.abilities.vitality).toBe(1);
  });

  it('sells supplies and honours full health', () => {
    const state = fresh();
    state.coins = 500;
    state.player.hp = 10;
    expect(buySupply(state, 'medkit').ok).toBe(true);
    expect(state.player.hp).toBe(50); // medkits heal 40
    state.player.hp = state.player.maxHp;
    expect(buySupply(state, 'medkit').ok).toBe(false);
    const reserve = state.player.reserve;
    expect(buySupply(state, 'ammo').ok).toBe(true);
    expect(state.player.reserve).toBeGreaterThan(reserve);
  });

  it('reinforces the base only in Night Guard', () => {
    const guard = fresh('guard');
    guard.coins = 5000;
    const maxBefore = guard.base!.maxHp;
    expect(reinforceBase(guard).ok).toBe(true);
    expect(guard.base!.maxHp).toBeGreaterThan(maxBefore);
    expect(guard.base!.upgrades).toBe(1);

    const lone = fresh('lone');
    lone.coins = 5000;
    expect(reinforceBase(lone).ok).toBe(false);
  });

  it('places structures on open ground for their price', () => {
    const state = fresh('guard');
    state.coins = 1000;
    let placed = null;
    for (let dy = -3; dy <= 3 && !placed; dy++) {
      for (let dx = -3; dx <= 3 && !placed; dx++) {
        const x = Math.floor(state.player.x) + dx;
        const y = Math.floor(state.player.y) + dy;
        if (isSolid(state.world, x, y)) continue;
        if (Math.abs(dx) < 1 && Math.abs(dy) < 1) continue;
        const result = buildStructure(state, 'turret', x + 0.5, y + 0.5);
        if (result.ok) placed = { x, y };
      }
    }
    expect(placed).not.toBeNull();
    expect(state.structures.length).toBe(1);
    expect(state.coins).toBe(1000 - STRUCTURES.turret.price);
    // A second structure cannot share the cell.
    expect(buildStructure(state, 'barricade', placed!.x + 0.5, placed!.y + 0.5).ok).toBe(false);
  });

  it('does not move the player while a purchase happens', () => {
    const state = fresh();
    state.coins = 2000;
    state.phase = 'paused';
    const x = state.player.x;
    const y = state.player.y;
    const input = emptyInput();
    input.moveX = 1;
    input.moveY = 1;
    for (let i = 0; i < 10; i++) {
      buyWeapon(state, 'smg');
      buyAbility(state, 'marksman');
      upgradeWeapon(state, 'smg');
      updateGame(state, STEP, input);
    }
    expect(state.player.x).toBe(x);
    expect(state.player.y).toBe(y);
    expect(state.player.speed).toBe(0);
  });
});

describe('modes and night progression', () => {
  it.each(['lone', 'zombie', 'guard'] as const)('%s starts, spawns and can be played', (mode) => {
    const state = createGame(mode, { seed: 99 });
    const def = MODES[mode];
    expect(state.world.w).toBe(def.width);
    expect(state.world.h).toBe(def.height);
    expect(state.base !== null).toBe(def.hasBase);
    // Zombie Survival opens at dawn; skip to dusk so the horde wakes up.
    if (state.nightPhase === 'day') state.cycleTimer = 0.2;
    run(state, 8);
    expect(state.time).toBeGreaterThan(7);
    expect(state.enemies.length + state.kills).toBeGreaterThan(0);
    expect(state.player.alive).toBe(state.phase !== 'defeat');
    expect(state.phase).toBe('playing');
  });

  it('clears a night and offers the next one', () => {
    const state = createGame('lone', { seed: 7 });
    state.grace = 1e6;
    state.player.hp = 40;
    state.spawnRemaining = 0;
    state.enemies.length = 0;
    run(state, 0.2);
    expect(state.phase).toBe('playing');
    state.grace = 0;
    run(state, 0.2);
    expect(state.phase).toBe('intermission');
    expect(state.night).toBe(2);
    expect(state.coins).toBeGreaterThan(0);
    // The patch-up between nights restores a quarter of max health.
    expect(state.player.hp).toBeGreaterThan(40);

    const night = state.night;
    startNextNight(state);
    expect(state.phase).toBe('playing');
    expect(state.wave).toBe(2);
    expect(state.spawnRemaining).toBeGreaterThan(0);
    expect(state.night).toBe(night);
  });

  it('spawns a boss on boss nights', () => {
    const state = createGame('lone', { seed: 21 });
    state.night = MODES.lone.bossEvery;
    state.spawnRemaining = 1;
    state.grace = 0;
    state.enemies.length = 0;
    run(state, 1.5);
    expect(state.enemies.some((enemy) => enemy.kind === 'boss')).toBe(true);
  });

  it('counts down an enemy budget and reports night progress', () => {
    const state = createGame('guard', { seed: 5 });
    expect(enemiesLeft(state)).toBeGreaterThan(0);
    expect(nightProgress(state)).toBeLessThan(0.2);
    state.spawnRemaining = 0;
    state.enemies.length = 0;
    expect(enemiesLeft(state)).toBe(0);
    expect(nightProgress(state)).toBe(1);
  });

  it('runs the day/night cycle in Zombie Survival', () => {
    const state = createGame('zombie', { seed: 3 });
    expect(state.nightPhase).toBe('day');
    state.cycleTimer = 0.1;
    run(state, 0.3);
    expect(state.nightPhase).toBe('night');
    expect(state.spawnRemaining).toBeGreaterThan(0);
  });

  it('wins Zombie Survival by collecting supplies', () => {
    const state = createGame('zombie', { seed: 11 });
    state.spawnRemaining = 0;
    state.enemies.length = 0;
    state.night = MODES.zombie.nights;
    state.nightPhase = 'night';
    state.supplies = SUPPLIES_TO_WIN - 1;

    // Walk onto a real supply crate in the generated district.
    const spot = state.world.supplySpots[0];
    const prop = state.world.props.find((item) => item.kind === 'supply' && item.x === spot.x && item.y === spot.y);
    expect(prop).toBeTruthy();
    state.player.x = prop!.x + 0.5;
    state.player.y = prop!.y + 0.5;
    run(state, 0.1);

    expect(state.supplies).toBeGreaterThanOrEqual(SUPPLIES_TO_WIN);
    expect(state.phase).toBe('victory');
  });

  it('wins by surviving the final night in Lone Survivor', () => {
    const state = createGame('lone', { seed: 13 });
    state.night = MODES.lone.nights;
    state.spawnRemaining = 0;
    state.enemies.length = 0;
    state.grace = 0;
    run(state, 0.2);
    expect(state.phase).toBe('victory');
    expect(scoreOf(state)).toBeGreaterThan(0);
  });

  it('loses when the base is destroyed in Night Guard', () => {
    const state = createGame('guard', { seed: 17 });
    state.grace = 1e6;
    state.base!.hp = 0;
    run(state, STEP);
    expect(state.phase).toBe('defeat');
    expect(state.phaseReason).toMatch(/base/i);
  });

  it('loses when the survivor is killed', () => {
    const state = fresh();
    damagePlayer(state, 999);
    run(state, STEP);
    expect(state.player.alive).toBe(false);
    expect(state.phase).toBe('defeat');
  });
});

describe('pause, restart and score', () => {
  it('pauses and resumes without advancing time', () => {
    const state = createGame('lone', { seed: 31 });
    const time = state.time;
    togglePause(state);
    expect(state.phase).toBe('paused');
    run(state, 1);
    expect(state.time).toBe(time);
    togglePause(state);
    expect(state.phase).toBe('playing');
    run(state, 0.5);
    expect(state.time).toBeGreaterThan(time);
  });

  it('restarts into a fresh run with the same upgrades', () => {
    const state = createGame('lone', { seed: 41 });
    state.coins = 4000;
    buyAbility(state, 'vitality');
    state.player.hp = 5;
    state.kills = 7;
    const next = restartGame(state);
    expect(next.generation).toBe(state.generation + 1);
    expect(next.player.hp).toBe(next.player.maxHp);
    expect(next.kills).toBe(0);
    expect(next.night).toBe(1);
    expect(next.phase).toBe('playing');
    expect(next.abilities.vitality).toBe(1);
  });

  it('records a high score and keeps the best run', () => {
    const store = memoryStore();
    let progress = defaultProgress();
    const first = recordRun(store, progress, { mode: 'lone', score: 900, night: 4, kills: 30, victory: false });
    expect(first.newHighScore).toBe(true);
    progress = first.progress;
    const second = recordRun(store, progress, { mode: 'lone', score: 500, night: 2, kills: 10, victory: false });
    expect(second.newHighScore).toBe(false);
    expect(second.progress.highScores.lone).toBe(900);
    const third = recordRun(store, second.progress, { mode: 'lone', score: 1200, night: 6, kills: 55, victory: true });
    expect(third.newHighScore).toBe(true);
    expect(third.newBestNight).toBe(true);

    // Persisted through the store contract and reloadable.
    expect(store.get(STORAGE_KEY)).toBeTruthy();
    const loaded = loadProgress(store);
    expect(loaded.highScores.lone).toBe(1200);
    expect(loaded.bestNight.lone).toBe(6);
    expect(loaded.runs).toBe(3);
    expect(loaded.kills).toBe(95);
  });
});

describe('input models', () => {
  it('normalises keyboard axes', () => {
    const straight = keysToVector({ up: false, down: false, left: false, right: true });
    expect(straight.x).toBe(1);
    expect(straight.y).toBe(0);
    const diagonal = keysToVector({ up: true, down: false, left: false, right: true });
    expect(Math.hypot(diagonal.x, diagonal.y)).toBeCloseTo(1, 6);
    const none = keysToVector({ up: false, down: false, left: false, right: false });
    expect(none).toEqual({ x: 0, y: 0 });
    const opposite = keysToVector({ up: true, down: true, left: true, right: true });
    expect(opposite).toEqual({ x: 0, y: 0 });
  });

  it('turns a virtual stick into movement in the right direction', () => {
    const right = joystickVector(52, 0, 52);
    expect(right.x).toBeCloseTo(1, 5);
    const dead = joystickVector(4, 3, 52);
    expect(dead).toEqual({ x: 0, y: 0 });
    const down = joystickVector(0, 52, 52);
    expect(down.y).toBeCloseTo(1, 5);
  });

  it('consumes edge-triggered actions exactly once', () => {
    const input = emptyInput();
    input.reloadPressed = true;
    input.switchTo = 2;
    const frame = consumeEdgesOnce(input);
    expect(frame.reloadPressed).toBe(true);
    expect(frame.switchTo).toBe(2);
    expect(input.reloadPressed).toBe(false);
    expect(input.switchTo).toBe(-1);
  });

  it('switches weapons only to owned ones', () => {
    const state = fresh();
    state.coins = 5000;
    buyWeapon(state, 'shotgun');
    const before = state.player.weapon;
    cycleWeapon(state);
    expect(state.player.weapon).not.toBe(before);
    expect(switchWeapon(state, 'rifle')).toBe(false);
    expect(state.player.weapon).toBe('pistol');
    // Equipping the weapon already in hand is a no-op.
    expect(switchWeapon(state, 'pistol')).toBe(false);
    expect(switchWeapon(state, 'shotgun')).toBe(true);
    expect(state.player.weapon).toBe('shotgun');
  });
});

describe('pickups and interaction', () => {
  it('collects loot that is stepped on', () => {
    const state = fresh();
    const p = state.player;
    const coins = state.coins;
    spawnPickup(state, p.x, p.y, 'coin', 25);
    run(state, STEP * 2);
    expect(state.coins).toBe(coins + 25);
    expect(state.pickups.length).toBe(0);
  });

  it('picks up nearby loot with the interact key', () => {
    const state = fresh();
    const p = state.player;
    const coins = state.coins;
    spawnPickup(state, p.x + 1.1, p.y, 'coin', 40);
    const result = interact(state);
    expect(result.ok).toBe(true);
    expect(state.coins).toBe(coins + 40);
  });

  it('emits events the presentation layer can consume exactly once', () => {
    const state = fresh();
    const enemy = spawnEnemy(state, 'walker')!;
    applyDamage(state, enemy, 999);
    const events = drainEvents(state);
    expect(events.some((event) => event.type === 'enemyDeath')).toBe(true);
    expect(drainEvents(state)).toHaveLength(0);
  });
});

// Local copy of the input helper so the test reads like the game loop.
import { consumeEdges as consumeEdgesOnce } from '../src/nights/core/input';
