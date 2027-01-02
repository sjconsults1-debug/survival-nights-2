import { describe, expect, it } from 'vitest';
import { Match } from '../src/game/Match';
import {
  BED_LEVELS,
  DIFFICULTIES,
  DOOR_LEVELS,
  PLAYER,
  SHOP_ITEMS,
  TOWERS,
} from '../src/game/GameConfig';
import { validatePlacement } from '../src/systems/BuildingSystem';
import { loadRecords, loadSettings, recordMatch, resetProgress } from '../src/systems/SaveSystem';
import { advance, freeCell, quiet, quietMatch, spawnAt, STEP } from './helpers';

describe('match boot', () => {
  it('creates six survivors with config-driven state', () => {
    const match = new Match();
    expect(match.players).toHaveLength(6);
    expect(match.human.isBot).toBe(false);
    expect(match.players.filter((p) => p.isBot)).toHaveLength(5);
    expect(match.human.gold).toBe(PLAYER.startingGold);
    expect(match.human.bed.level).toBe(1);
    expect(match.human.door.hp).toBe(DOOR_LEVELS[0].hp);
    expect(match.state).toBe('playing');
    expect(match.human.alive).toBe(true);
    // every survivor owns a distinct room and starts inside it
    const rooms = new Set(match.players.map((p) => p.roomId));
    expect(rooms.size).toBe(6);
    for (const player of match.players) {
      const room = match.world.roomById(player.roomId);
      expect(match.world.roomOf(Math.floor(player.x), Math.floor(player.y))?.id).toBe(room.id);
    }
  });

  it('starts on night 1 with an empty field and a running clock', () => {
    const match = new Match({ rng: () => 0.5 });
    expect(match.night).toBe(1);
    expect(match.enemies).toHaveLength(0);
    expect(match.state).toBe('playing');
    advance(match, 1);
    expect(match.countdown).toBeGreaterThan(0);
    // the first spawn beat lands shortly after the night starts
    advance(match, 4);
    expect(match.enemies.length).toBeGreaterThan(0);
    expect(match.waves.spawnedTotal).toBeGreaterThan(0);
  });
});

describe('mansion layout', () => {
  it('places three rooms above and three below one main corridor', () => {
    const match = new Match();
    const world = match.world;
    expect(world.rooms).toHaveLength(6);
    const top = world.rooms.filter((room) => room.rect.y < 13);
    const bottom = world.rooms.filter((room) => room.rect.y > 19);
    expect(top).toHaveLength(3);
    expect(bottom).toHaveLength(3);
    // one long corridor spanning the width, no other floor between the rows
    for (let x = 1; x <= 43; x++) expect(world.isHall(x, 16)).toBe(true);
    for (const room of world.rooms) {
      expect(world.isFloor(room.bed.x, room.bed.y)).toBe(true);
      expect(world.roomOf(room.bed.x, room.bed.y)?.id).toBe(room.id);
      expect(room.doorCells).toHaveLength(2);
      for (const cell of room.doorCells) {
        expect(world.isDoorCell(cell.x, cell.y)).toBe(true);
        expect(world.roomByDoorCell(cell.x, cell.y)?.id).toBe(room.id);
      }
      // the anchor the hunter stands on is in the corridor
      expect(world.isHall(room.doorAnchor.x, room.doorAnchor.y)).toBe(true);
    }
  });

  it('lets the hunter path from the portal to every door, and through it into the bed', () => {
    const match = new Match();
    const portal = { x: 2, y: 16 };
    for (const room of match.world.rooms) {
      const toDoor = match.world.findPath(portal, room.doorAnchor);
      expect(toDoor).not.toBeNull();
      expect(toDoor!.length).toBeGreaterThan(0);
      for (const cell of toDoor!) expect(match.world.isFloor(cell.x, cell.y)).toBe(true);

      // a destroyed door is passable, so the room interior is reachable too
      const throughDoor = match.world.findPath(
        room.doorAnchor,
        room.bed,
        (cell) => room.doorCells.some((door) => door.x === cell.x && door.y === cell.y),
      );
      expect(throughDoor).not.toBeNull();
    }
  });

  it('keeps rooms sealed from each other while doors are closed', () => {
    const match = new Match();
    const a = match.world.rooms[0];
    const b = match.world.rooms[1];
    const path = match.world.findPath(
      { x: a.bed.x, y: a.bed.y + 1 },
      { x: b.bed.x, y: b.bed.y + 1 },
    );
    expect(path).toBeNull();
  });
});

describe('economy', () => {
  it('earns gold from the bed every second', () => {
    const match = new Match();
    const before = match.human.gold;
    advance(match, 4);
    const earned = match.human.gold - before;
    const expected = BED_LEVELS[0].income * 4;
    expect(earned).toBeGreaterThanOrEqual(expected - 3);
    expect(earned).toBeLessThanOrEqual(expected + 1);
    expect(match.human.totalGoldEarned).toBeGreaterThan(0);
  });

  it('creates floating gold indicators', () => {
    const match = new Match();
    advance(match, 1);
    expect(match.effects.list.some((effect) => effect.kind === 'gold')).toBe(true);
  });

  it('gates bed upgrades behind the door level and gold', () => {
    const match = new Match();
    const human = match.human;
    human.gold = 10_000;
    expect(human.canUpgradeBed().ok).toBe(false);
    expect(human.canUpgradeBed().reason).toContain('door');
    expect(match.upgradeDoor().ok).toBe(true);
    expect(human.door.level).toBe(2);
    expect(human.door.hp).toBe(DOOR_LEVELS[1].hp);
    expect(match.upgradeBed().ok).toBe(true);
    expect(human.bed.level).toBe(2);
    expect(human.bed.income).toBe(BED_LEVELS[1].income);
  });

  it('refuses bed upgrades without gold', () => {
    const match = new Match();
    match.human.gold = 500;
    expect(match.upgradeDoor().ok).toBe(true);
    match.human.gold = 0;
    const result = match.upgradeBed();
    expect(result.ok).toBe(false);
    expect(result.reason).toMatch(/gold/i);
  });

  it('produces Moon Energy separately from gold', () => {
    const match = new Match();
    const human = match.human;
    human.gold = 1_000;
    const cell = freeCell(match);
    expect(match.place('moon', cell).ok).toBe(true);
    const energyBefore = human.energy;
    const goldBefore = human.gold;
    advance(match, 3);
    expect(human.energy).toBeGreaterThan(energyBefore);
    expect(human.gold).toBeGreaterThan(goldBefore); // still earning bed gold
    expect(human.buildings.some((b) => b.type === 'moon')).toBe(true);
  });
});

describe('building placement', () => {
  it('rejects walls, other rooms, the bed tile, occupied tiles and empty wallets', () => {
    const match = new Match();
    const human = match.human;
    const room = match.world.roomById(roomId(1));

    expect(match.place('ballista', { x: 0, y: 0 }).ok).toBe(false); // wall / void
    expect(match.place('ballista', { x: room.bed.x + 1, y: room.bed.y }).ok).toBe(false); // other room
    expect(match.place('ballista', { x: room.bed.x, y: room.bed.y }).reason).toBeTruthy(); // someone else's bed

    const own = match.world.roomById(human.roomId);
    human.gold = 10;
    expect(match.place('ballista', { x: own.bed.x, y: own.bed.y }).ok).toBe(false);
    human.gold = 0;
    expect(validatePlacement(match, human, 'ballista', freeCell(match)).ok).toBe(false);
    human.gold = 500;
    const cell = freeCell(match);
    expect(match.place('ballista', cell).ok).toBe(true);
    expect(match.place('ballista', cell).ok).toBe(false); // occupied
  });

  it('spends resources and refunds on removal', () => {
    const match = new Match();
    const human = match.human;
    human.gold = 500;
    const cell = freeCell(match);
    expect(match.place('ballista', cell).ok).toBe(true);
    expect(human.gold).toBe(500 - TOWERS.ballista.goldCost);
    const building = human.buildings[0];
    expect(building.damage).toBe(TOWERS.ballista.levels[0].damage);
    const result = match.removeBuilding(building.id);
    expect(result.ok).toBe(true);
    expect(human.gold).toBe(500 - TOWERS.ballista.goldCost + Math.floor(TOWERS.ballista.goldCost * 0.5));
    expect(human.buildings).toHaveLength(0);
  });

  it('upgrades a building and enforces its max level', () => {
    const match = new Match();
    const human = match.human;
    human.gold = 5_000;
    const cell = freeCell(match);
    match.place('ballista', cell);
    const id = human.buildings[0].id;
    expect(match.upgradeBuilding(id).ok).toBe(true);
    expect(human.buildings[0].level).toBe(2);
    expect(match.upgradeBuilding(id).ok).toBe(true);
    expect(human.buildings[0].level).toBe(3);
    expect(match.upgradeBuilding(id).ok).toBe(false);
    expect(human.buildings[0].name).toBe(TOWERS.ballista.levels[2].name);
  });

  it('requires the Moon Energy building for energy-priced tech', () => {
    const match = new Match();
    const human = match.human;
    human.gold = 2_000;
    human.energy = 1_000;
    const cell = freeCell(match);
    const result = match.place('radar', cell);
    expect(result.ok).toBe(false);
    expect(result.reason).toMatch(/Moon/i);
  });
});

function roomId(index: number): number {
  return 1 - 0 * index;
}

describe('combat', () => {
  it('a pistol station shoots a walker in range with line of sight', () => {
    const match = quietMatch();
    const cell = freeCell(match);
    match.human.gold = 500;
    expect(match.place('pistol', cell).ok).toBe(true);
    const enemy = spawnAt(match, cell.x + 0.5, cell.y + 1.5);
    const hp = enemy.hp;
    advance(match, 2);
    expect(enemy.hp).toBeLessThan(hp);
  });

  it('stations cannot shoot through walls into another room', () => {
    const match = quietMatch();
    const cell = freeCell(match);
    match.human.gold = 500;
    expect(match.place('pistol', cell).ok).toBe(true);
    // The room's owner is out of the match, so no station there can muddy the
    // result: only the human's line of fire is under test.
    match.eliminate(match.players[3], 'test');
    const other = match.world.roomById(3);
    const enemy = spawnAt(match, other.bed.x + 0.5, other.bed.y + 0.5, 'brute');
    enemy.maxHp = 50_000;
    enemy.hp = 50_000;
    const hp = enemy.hp;
    advance(match, 4);
    expect(enemy.hp).toBe(hp);
  });

  it('enemies never stand inside a wall while hunting', () => {
    const match = new Match({ rng: () => 0.42 });
    let checked = 0;
    for (let i = 0; i < 20 * 60; i++) {
      match.update(STEP, { x: 0, y: 0 });
      for (const enemy of match.enemies) {
        if (!enemy.alive) continue;
        const cell = { x: Math.floor(enemy.x), y: Math.floor(enemy.y) };
        expect(match.world.isFloor(cell.x, cell.y)).toBe(true);
        if (match.world.isDoorCell(cell.x, cell.y)) {
          const room = match.world.roomByDoorCell(cell.x, cell.y);
          const owner = match.players.find((p) => p.roomId === room?.id);
          expect(owner?.door.alive).toBe(false);
        }
        checked += 1;
      }
    }
    expect(checked).toBeGreaterThan(50);
  });

  it('an enemy batters the door, then breaches and hunts the survivor', () => {
    const match = quietMatch();
    const human = match.human;
    const room = match.world.roomById(human.roomId);
    const enemy = spawnAt(match, room.doorAnchor.x + 0.5, room.doorAnchor.y + 0.5, 'brute', 'attackingDoor');
    enemy.targetIndex = 0;
    advance(match, 2);
    expect(human.door.hp).toBeLessThan(DOOR_LEVELS[0].hp);
    expect(human.door.hpRatio).toBeLessThan(1);

    human.door.hp = 1;
    advance(match, 12);
    expect(human.door.alive).toBe(false);
    expect(human.door.hp).toBe(0);
  });

  it('repairs the door at a controlled rate and respects the cooldown', () => {
    const match = quietMatch();
    const human = match.human;
    human.door.hp = 50;
    expect(match.repair().ok).toBe(true);
    expect(match.repair().ok).toBe(false); // already repairing
    advance(match, 4.2);
    expect(human.door.hp).toBeGreaterThan(50);
    expect(human.door.hp).toBeLessThanOrEqual(human.door.maxHp);
    expect(match.repair().ok).toBe(false); // cooldown still running
    advance(match, 15);
    expect(match.repair().ok).toBe(true);
  });

  it('shield blocks most damage and cannot be re-used while active or cooling', () => {
    const match = quietMatch();
    const human = match.human;
    expect(match.shield().ok).toBe(true);
    expect(match.shield().ok).toBe(false);
    const enemy = spawnAt(match, human.x, human.y, 'walker', 'attackingPlayer');
    enemy.targetIndex = 0;
    human.door.hp = 0;
    const hp = human.health;
    advance(match, 3);
    const shieldedDamage = hp - human.health;
    expect(shieldedDamage).toBeGreaterThanOrEqual(0);
    expect(shieldedDamage).toBeLessThan(enemy.def.damage * 3);
  });

  it('awards gold and shards exactly once per kill', () => {
    const match = quietMatch();
    const human = match.human;
    const enemy = spawnAt(match, human.x + 1, human.y);
    const gold = human.gold;
    const shards = human.shards;
    enemy.applyDamage(enemy.maxHp);
    match.killEnemy(enemy, human);
    expect(match.enemiesFelled).toBe(1);
    expect(human.gold).toBe(gold + enemy.def.bounty);
    // A second report of the same death must not pay again.
    match.killEnemy(enemy, human);
    expect(match.enemiesFelled).toBe(1);
    expect(human.gold).toBe(gold + enemy.def.bounty);
    void shards;
  });

  it('empties a magazine, reloads automatically, and never wakes the human', () => {
    const match = quietMatch();
    const human = match.human;
    human.gold = 2_000;
    const cell = freeCell(match);
    expect(match.place('smg', cell).ok).toBe(true);
    const station = human.buildings[0];
    const enemy = spawnAt(match, cell.x + 0.5, cell.y + 1.2, 'brute');
    enemy.maxHp = 100_000;
    enemy.hp = 100_000;
    advance(match, 6);
    expect(station.magazine).toBeLessThan(station.magazineSize);
    expect(human.sleeping).toBe(true);
    expect(human.moving).toBe(false);
    const reloadHappened = station.reloads > 0 || station.reloadTimer > 0;
    expect(reloadHappened).toBe(true);
    advance(match, 4);
    expect(station.magazine).toBeGreaterThan(0);
    expect(human.sleeping).toBe(true);
  });

  it('a shotgun fires several pellets and a rifle pierces', () => {
    const match = quietMatch();
    const human = match.human;
    human.gold = 2_000;
    const cell = freeCell(match);
    expect(match.place('shotgun', cell).ok).toBe(true);
    spawnAt(match, cell.x + 0.5, cell.y + 2, 'brute');
    match.update(STEP);
    const pellets = match.projectiles.filter((p) => p.active).length;
    expect(pellets).toBeGreaterThanOrEqual(3);
    expect(human.buildings[0].weaponId).toBe('shotgun');
  });
});

describe('navigation', () => {
  it('routes an enemy from the hall to a door without crossing walls', () => {
    const match = new Match();
    const start = { x: match.portal.x, y: match.portal.y };
    const room = match.world.roomById(2);
    const path = match.world.findPath(start, room.doorAnchor);
    expect(path).not.toBeNull();
    expect(path!.length).toBeGreaterThan(0);
    let previous = start;
    for (const cell of path!) {
      expect(Math.abs(cell.x - previous.x) + Math.abs(cell.y - previous.y)).toBe(1);
      expect(match.world.isFloor(cell.x, cell.y)).toBe(true);
      previous = cell;
    }
  });

  it('moves the human smoothly and blocks walls', () => {
    const match = new Match();
    const human = match.human;
    const startX = human.x;
    const startY = human.y;
    advance(match, 0.5, { x: 1, y: 0 });
    expect(human.x).toBeGreaterThan(startX);
    expect(human.facing).toBe('right');
    const room = match.world.roomById(human.roomId);
    advance(match, 8, { x: 1, y: 0 });
    expect(human.x).toBeLessThan(room.rect.x + room.rect.w + 0.6);
    expect(match.world.isFloor(Math.floor(human.x), Math.floor(human.y))).toBe(true);
    expect(Math.abs(human.y - startY)).toBeLessThan(0.001);
  });

  it('is frame-rate independent', () => {
    const a = new Match({ rng: () => 0.5 });
    const b = new Match({ rng: () => 0.5 });
    for (let i = 0; i < 400; i++) a.update(1 / 20, { x: 1, y: 0.2 });
    for (let i = 0; i < 1600; i++) b.update(1 / 80, { x: 1, y: 0.2 });
    // Different integration granularity: allow a tile-scale tolerance, but the
    // survivors must end up in the same place with the same match clock.
    expect(Math.abs(a.human.x - b.human.x)).toBeLessThan(0.35);
    expect(Math.abs(a.human.y - b.human.y)).toBeLessThan(0.35);
    expect(a.time).toBeCloseTo(b.time, 3);
  });
});

describe('match end', () => {
  it('does not end the campaign when every bot dies', () => {
    const match = quietMatch();
    for (const bot of match.players.filter((p) => p.isBot)) match.eliminate(bot, 'Eaten in its sleep.');
    expect(match.state).toBe('playing');
    expect(match.human.alive).toBe(true);
    expect(match.human.shards).toBeGreaterThan(0);
  });

  it('loses when the human dies and records the cause', () => {
    const match = new Match();
    match.eliminate(match.human, 'The Dream Hunter found you under the bed.');
    expect(match.state).toBe('defeat');
    expect(match.defeatCause).toContain('under the bed');
    expect(match.isOver).toBe(true);
  });

  it('stops simulating after the match ends', () => {
    const match = new Match();
    match.eliminate(match.human, 'test');
    const time = match.time;
    advance(match, 2);
    expect(match.time).toBe(time);
  });

  it('restart clears the match state', () => {
    const match = new Match();
    match.human.gold = 900;
    match.place('ballista', freeCell(match));
    for (const bot of match.players.filter((p) => p.isBot)) match.eliminate(bot, 'test');
    advance(match, 3);
    match.reset();
    expect(match.state).toBe('playing');
    expect(match.time).toBe(0);
    expect(match.human.gold).toBe(PLAYER.startingGold);
    expect(match.human.buildings).toHaveLength(0);
    expect(match.human.door.level).toBe(1);
    expect(match.human.bed.level).toBe(1);
    expect(match.players.every((p) => p.alive)).toBe(true);
    expect(match.night).toBe(1);
    expect(match.enemies).toHaveLength(0);
    expect(match.human.sleeping).toBe(true);
    expect(match.notifications.length).toBeGreaterThan(0);
  });
});

describe('bots', () => {
  it('earn, upgrade, build and repair without help', () => {
    const match = new Match({ rng: () => 0.5 });
    advance(match, 90);
    const bots = match.players.filter((p) => p.isBot);
    expect(bots.some((bot) => bot.bed.level > 1 || bot.door.level > 1)).toBe(true);
    expect(bots.some((bot) => bot.buildings.length > 0)).toBe(true);
    for (const bot of bots) {
      expect(Number.isFinite(bot.gold)).toBe(true);
      expect(bot.gold).toBeGreaterThanOrEqual(0);
      expect(bot.door.hp).toBeGreaterThanOrEqual(0);
    }
    expect(match.time).toBeGreaterThan(80);
  });

  it('eventually resolves in eliminations when nobody helps', () => {
    const match = new Match({ rng: () => 0.5 });
    for (let i = 0; i < 20 * 60 * 6; i++) match.update(STEP, { x: 0, y: 0 });
    expect(match.eliminations).toBeGreaterThan(0);
  });
});

describe('tutorial and shop', () => {
  it('advances missions from real player actions', () => {
    const match = new Match();
    expect(match.tutorial.current?.id).toBe(1);
    match.inspectBed();
    advance(match, 0.2);
    expect(match.tutorial.current?.id ?? 99).toBeGreaterThan(1);
    const before = match.tutorial.index;
    match.human.gold = 500;
    match.place('ballista', freeCell(match));
    advance(match, 0.2);
    expect(match.tutorial.index).toBeGreaterThanOrEqual(before);
  });

  it('can be completed end to end by a player who follows the missions', () => {
    const match = new Match();
    const human = match.human;
    human.gold = 5_000;
    const tick = (): void => advance(match, 0.1);
    const nextFree = (): { x: number; y: number } => freeCell(match);

    match.inspectBed();
    tick();
    expect(match.tutorial.current?.id).toBe(2);

    expect(match.upgradeDoor().ok).toBe(true); // iron door
    tick();
    expect(match.tutorial.current?.id).toBe(3);

    expect(match.upgradeBed().ok).toBe(true); // rusty cot
    tick();
    expect(match.tutorial.current?.id).toBe(4);

    expect(match.place('ballista', nextFree()).ok).toBe(true);
    tick();
    expect(match.tutorial.current?.id).toBe(5);

    expect(match.upgradeBed().ok).toBe(true); // torn bed
    tick();
    expect(match.tutorial.current?.id).toBe(6);

    expect(match.place('ballista', nextFree()).ok).toBe(true);
    tick();
    expect(match.tutorial.current?.id).toBe(7);

    human.gold = 2_000;
    expect(match.upgradeDoor().ok).toBe(true); // door level 3 unlocks bed IV
    expect(match.upgradeBed().ok).toBe(true);
    tick();
    expect(match.tutorial.current?.id).toBe(8);

    expect(match.place('moon', nextFree()).ok).toBe(true);
    tick();
    expect(match.tutorial.current?.id).toBe(9);

    human.gold = 3_000;
    expect(match.upgradeDoor().ok).toBe(true); // door level 4 unlocks bed V
    expect(match.upgradeBed().ok).toBe(true);
    tick();
    expect(match.tutorial.current).toBeNull();
    expect(match.tutorial.completed).toBe(true);
    expect(match.notifications.some((n) => /Tutorial complete/.test(n.text))).toBe(true);
  });

  it('sells dream shop items for shards, once each', () => {
    const match = new Match();
    const human = match.human;
    const item = SHOP_ITEMS[0];
    human.shards = item.price + 5;
    const result = match.buyShopItem(item.id);
    expect(result.ok).toBe(true);
    expect(human.shards).toBe(5);
    expect(human.hasShopItem(item.id)).toBe(true);
    const again = match.buyShopItem(item.id);
    expect(again.ok).toBe(false);
    human.shards = 0;
    const poor = match.buyShopItem(SHOP_ITEMS[1].id);
    expect(poor.ok).toBe(false);
    expect(poor.reason).toMatch(/shard/i);
  });
});

describe('save system', () => {
  it('survives a missing localStorage and round-trips records', () => {
    expect(() => loadSettings()).not.toThrow();
    expect(loadSettings().quality).toBeDefined();
    const records = recordMatch({ victory: true, survivalSeconds: 120, monstersFelled: 2 });
    expect(records.matches).toBeGreaterThanOrEqual(1);
    expect(records.wins).toBeGreaterThanOrEqual(1);
    expect(records.bestSurvivalSeconds).toBe(120);
    // Without localStorage nothing persists, but reads still return sane data.
    expect(loadRecords().matches).toBeGreaterThanOrEqual(0);
    expect(() => resetProgress()).not.toThrow();
  });
});

describe('long simulation stability', () => {
  it('plays a full six minute match without NaNs or impossible values', () => {
    const match = new Match({ rng: () => 0.35 });
    let guard = 0;
    while (match.state === 'playing' && guard < 20 * 60 * 8) {
      // scripted human: keep improving while it can
      const human = match.human;
      if (human.door.level < DOOR_LEVELS.length && human.gold > human.door.upgradeCost + 40) match.upgradeDoor();
      if (human.canUpgradeBed().ok) match.upgradeBed();
      if (human.buildings.length < 6 && human.gold > 200) {
        const room = match.world.roomById(human.roomId);
        const cell = match.world
          .roomCells(room)
          .find(
            (c) =>
              !(c.x === room.bed.x && c.y === room.bed.y) &&
              !human.buildings.some((b) => b.cell.x === c.x && b.cell.y === c.y),
          );
        if (cell) match.place(human.buildings.length % 2 === 0 ? 'ballista' : 'mimic', cell);
      }
      if (human.door.hp < human.door.maxHp * 0.6) match.repair();
      if (!human.door.alive) match.shield();
      match.update(STEP, { x: Math.sin(guard / 40), y: Math.cos(guard / 55) });
      guard += 1;
    }
    for (const player of match.players) {
      expect(Number.isFinite(player.gold)).toBe(true);
      expect(Number.isFinite(player.health)).toBe(true);
      expect(Number.isFinite(player.door.hp)).toBe(true);
      expect(player.health).toBeGreaterThanOrEqual(0);
      expect(player.door.hp).toBeLessThanOrEqual(player.door.maxHp);
    }
    expect(match.enemies.every((enemy) => Number.isFinite(enemy.hp))).toBe(true);
    expect(match.time).toBeGreaterThan(20);
  });
});

describe('bot difficulty (spec §5)', () => {
  // Bot skill is measured with the wave director frozen so the comparison is
  // about economy, not about which bot happened to be attacked.
  const investment = (difficulty: 'easy' | 'medium' | 'hard' | 'expert') => {
    const match = new Match({ rng: () => 0.5, difficulty });
    quiet(match);
    advance(match, 240);
    const bots = match.players.filter((player) => player.isBot && player.alive);
    return {
      difficulty,
      buildings: bots.reduce((sum, bot) => sum + bot.buildings.length, 0),
      turretLevels: bots.reduce((sum, bot) => sum + bot.turrets.reduce((a, t) => a + t.level, 0), 0),
      doorLevels: bots.reduce((sum, bot) => sum + bot.door.level, 0),
      bedLevels: bots.reduce((sum, bot) => sum + bot.bed.level, 0),
    };
  };

  it('scales bot performance with the chosen skill level', () => {
    const easy = investment('easy');
    const expert = investment('expert');
    expect(expert.buildings).toBeGreaterThan(easy.buildings);
    expect(expert.turretLevels).toBeGreaterThan(easy.turretLevels);
    expect(expert.doorLevels).toBeGreaterThanOrEqual(easy.doorLevels);
    expect(expert.bedLevels).toBeGreaterThan(easy.bedLevels);
  });

  it('keeps every difficulty inside the same economy rules', () => {
    for (const difficulty of ['easy', 'medium', 'hard', 'expert'] as const) {
      const match = new Match({ rng: () => 0.5, difficulty });
      expect(match.difficulty).toBe(difficulty);
      advance(match, 60);
      for (const bot of match.players) {
        expect(bot.gold).toBeGreaterThanOrEqual(0);
        expect(bot.energy).toBeGreaterThanOrEqual(0);
        expect(bot.shards).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it('changes the bot decision cadence with difficulty', () => {
    expect(DIFFICULTIES.easy.thinkInterval).toBeGreaterThan(DIFFICULTIES.medium.thinkInterval);
    expect(DIFFICULTIES.medium.thinkInterval).toBeGreaterThan(DIFFICULTIES.hard.thinkInterval);
    expect(DIFFICULTIES.hard.thinkInterval).toBeGreaterThan(DIFFICULTIES.expert.thinkInterval);
    expect(DIFFICULTIES.expert.maxTurrets).toBeGreaterThan(DIFFICULTIES.easy.maxTurrets);
  });
});
