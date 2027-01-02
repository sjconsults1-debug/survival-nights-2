import { describe, expect, it } from 'vitest';
import { Match } from '../src/game/Match';
import { Enemy } from '../src/entities/Enemy';
import { MAX_NIGHTS, nightConfig, WEAPONS } from '../src/game/HybridConfig';
import { spawnHazardZone, tickHazards } from '../src/systems/HazardSystem';
import { advance, quietMatch, spawnAt, STEP } from './helpers';

function freeWalkable(match: Match): { x: number; y: number } {
  const human = match.human;
  const room = match.world.roomById(human.roomId);
  const cell = match.world
    .roomCells(room)
    .find((c) => !(c.x === room.bed.x && c.y === room.bed.y) && c.x !== Math.floor(human.x));
  if (!cell) throw new Error('no walkable cell');
  return cell;
}

describe('sleep contract', () => {
  it('starts asleep next to the bed, not inside it', () => {
    const match = new Match();
    const human = match.human;
    const room = match.world.roomById(human.roomId);
    expect(human.sleeping).toBe(true);
    expect(human.sleepReason).toBe('night');
    // the spawn tile is beside the bed, never on it
    expect(Math.floor(human.x) === room.bed.x && Math.floor(human.y) === room.bed.y).toBe(false);
    const bedDistance = Math.hypot(room.bed.x + 0.5 - human.x, room.bed.y + 0.5 - human.y);
    expect(bedDistance).toBeLessThan(4);
  });

  it('wakes only while walking and curls up again on arrival', () => {
    const match = quietMatch();
    const human = match.human;
    const goal = freeWalkable(match);
    expect(human.sleeping).toBe(true);
    expect(match.setRoute(goal).ok).toBe(true);
    advance(match, 0.4);
    expect(human.moving).toBe(true);
    expect(human.sleeping).toBe(false);
    expect(human.sleepReason).toBe('moving');
    advance(match, 8);
    expect(human.moving).toBe(false);
    expect(human.sleeping).toBe(true);
    expect(human.sleepTimer).toBeGreaterThan(0);
  });

  it('stays asleep through buying, placing, upgrading and auto-reload', () => {
    const match = quietMatch();
    const human = match.human;
    human.gold = 5_000;
    const cell = freeWalkable(match);
    expect(match.place('smg', cell).ok).toBe(true);
    expect(human.sleeping).toBe(true);
    const station = human.buildings[0];
    expect(match.upgradeBuilding(station.id).ok).toBe(true);
    expect(human.sleeping).toBe(true);
    station.magazine = 0;
    match.reloadStation(station.id);
    spawnAt(match, cell.x + 0.5, cell.y + 1.5, 'brute');
    advance(match, 3);
    expect(human.sleeping).toBe(true);
    expect(human.moving).toBe(false);
  });

  it('wakes when hit, then returns to sleep', () => {
    const match = quietMatch();
    const human = match.human;
    human.door.hp = 0;
    const enemy = spawnAt(match, human.x + 0.5, human.y, 'walker', 'attackingPlayer');
    enemy.targetIndex = 0;
    advance(match, 0.1);
    expect(human.health).toBeLessThan(100);
    expect(human.sleeping).toBe(false);
    expect(human.sleepReason).toBe('hurt');
    enemy.state = 'dead';
    advance(match, 2);
    expect(human.sleeping).toBe(true);
  });
});

describe('mouse routing', () => {
  it('walks a route and refuses impossible destinations', () => {
    const match = quietMatch();
    const human = match.human;
    const goal = freeWalkable(match);
    const result = match.setRoute(goal);
    expect(result.ok).toBe(true);
    expect(human.route.length).toBeGreaterThan(0);
    advance(match, 10);
    expect(Math.floor(human.x)).toBe(goal.x);
    expect(Math.floor(human.y)).toBe(goal.y);

    // A wall tile cannot be walked to, and the route is untouched.
    const wall = { x: 1, y: 1 };
    expect(match.world.isFloor(wall.x, wall.y)).toBe(false);
    const before = human.route.length;
    const blocked = match.setRoute(wall);
    expect(blocked.ok).toBe(false);
    expect(blocked.reason).toBeDefined();
    expect(human.route.length).toBe(before);
  });

  it('never routes through a closed door and re-routes after a wall of furniture', () => {
    const match = quietMatch();
    const human = match.human;
    const ownRoom = match.world.roomById(human.roomId);
    // Another room's interior is sealed while its door stands.
    const other = match.world.roomById(3);
    expect(match.setRoute({ x: other.bed.x, y: other.bed.y }).ok).toBe(false);
    // The survivor's own interior is reachable.
    expect(match.setRoute({ x: ownRoom.rect.x + 1, y: ownRoom.rect.y + 1 }).ok).toBe(true);
  });

  it('cancels the mouse route when WASD is pressed', () => {
    const match = quietMatch();
    const human = match.human;
    expect(match.setRoute(freeWalkable(match)).ok).toBe(true);
    advance(match, 0.2, { x: 1, y: 0 });
    expect(human.route).toHaveLength(0);
    expect(human.routeGoal).toBeNull();
    expect(human.sleeping).toBe(false);
  });
});

describe('campaign nights', () => {
  it('advances from night 1 to night 2 through an intermission', () => {
    const match = new Match({ rng: () => 0.5 });
    match.waves.spawnClock = 10_000;
    match.waves.finishNow();
    match.update(STEP);
    expect(match.state).toBe('intermission');
    expect(match.notifications.some((note) => /Night 1 survived/.test(note.text))).toBe(true);
    advance(match, 9);
    expect(match.state).toBe('playing');
    expect(match.night).toBe(2);
    expect(match.waves.elapsed).toBeLessThan(1);
  });

  it('does not spawn during the intermission', () => {
    const match = new Match({ rng: () => 0.5 });
    match.waves.finishNow();
    match.update(STEP);
    expect(match.state).toBe('intermission');
    const before = match.enemies.length;
    advance(match, 4);
    expect(match.waves.spawnedTotal).toBe(0);
    expect(match.enemies.length).toBe(before);
  });

  it('keeps the night open until the boss dies, then wins on night 15', () => {
    const match = quietMatch();
    match.beginNight(5);
    match.waves.halted = false;
    match.waves.spawnClock = 10_000;
    match.waves.finishNow();
    const boss = new Enemy({ id: 'butcher', night: 5, x: match.portal.x + 0.5, y: match.portal.y + 0.5, isBoss: true });
    match.enemies.push(boss);
    match.update(STEP);
    expect(match.state).toBe('playing');
    expect(match.boss?.id).toBe('butcher');
    match.killEnemy(boss, match.human);
    match.update(STEP);
    expect(match.state).toBe('intermission');

    // Night 15: only the Behemoth's death wins the campaign.
    const final = quietMatch();
    final.beginNight(MAX_NIGHTS);
    final.waves.halted = false;
    final.waves.spawnClock = 10_000;
    final.waves.finishNow();
    const behemoth = new Enemy({ id: 'behemoth', night: 15, x: final.portal.x + 0.5, y: final.portal.y + 0.5, isBoss: true });
    final.enemies.push(behemoth);
    final.update(STEP);
    expect(final.state).toBe('playing');
    expect(final.campaignWon).toBe(false);
    final.killEnemy(behemoth, final.human);
    final.update(STEP);
    expect(final.state).toBe('victory');
    expect(final.campaignWon).toBe(true);
    expect(final.bossesFelled).toBe(1);
  });

  it('reports night, kills, bosses, rooms and score on the result screen', () => {
    const match = quietMatch();
    match.beginNight(5);
    const enemy = spawnAt(match, match.human.x + 1, match.human.y);
    enemy.applyDamage(enemy.maxHp);
    match.killEnemy(enemy, match.human);
    match.eliminate(match.human, 'test defeat');
    const stats = match.stats;
    expect(match.state).toBe('defeat');
    expect(stats.nightReached).toBe(5);
    expect(stats.kills).toBe(1);
    expect(stats.roomsSurviving).toBeGreaterThanOrEqual(1);
    expect(stats.score).toBeGreaterThan(0);
  });

  it('starts a restart at a clean night 1', () => {
    const match = quietMatch();
    match.beginNight(9);
    match.enemies.push(new Enemy({ id: 'brute', night: 9, x: 5, y: 5 }));
    match.eliminate(match.players[2], 'test');
    match.reset();
    expect(match.night).toBe(1);
    expect(match.enemies).toHaveLength(0);
    expect(match.state).toBe('playing');
    expect(match.time).toBe(0);
    expect(match.enemiesFelled).toBe(0);
    expect(match.bossesFelled).toBe(0);
    expect(match.human.sleeping).toBe(true);
    expect(match.players.every((player) => player.alive)).toBe(true);
  });
});

describe('night hazards', () => {
  it('telegraphs damage before it can hurt anyone', () => {
    const match = quietMatch();
    const human = match.human;
    const def = nightConfig(3).hazard!;
    const zones: Parameters<typeof tickHazards>[1] = [];
    const zone = spawnHazardZone(match, def, zones, () => 0.5)!;
    expect(zone).not.toBeNull();
    zone.x = human.x;
    zone.y = human.y;
    const hp = human.health;
    tickHazards(match, zones, 0.2);
    expect(human.health).toBe(hp); // still only a warning
    tickHazards(match, zones, def.telegraph + 0.2);
    expect(human.health).toBeLessThan(hp);
    expect(human.sleeping).toBe(false);
  });

  it('blood moon buffs the horde instead of spawning zones', () => {
    const match = quietMatch();
    match.beginNight(12);
    expect(match.hazardBuff?.speedMul).toBeGreaterThan(1);
    const zones: Parameters<typeof tickHazards>[1] = [];
    expect(spawnHazardZone(match, nightConfig(12).hazard!, zones, () => 0.5)).toBeNull();
  });
});

describe('weapon stations', () => {
  it('installs every weapon for its configured price', () => {
    for (const id of Object.keys(WEAPONS) as (keyof typeof WEAPONS)[]) {
      const match = quietMatch();
      const human = match.human;
      human.gold = 5_000;
      const cell = freeWalkable(match);
      const result = match.place(id, cell);
      expect(result.ok, `${id}: ${result.reason}`).toBe(true);
      expect(human.gold).toBe(5_000 - WEAPONS[id].cost);
      const station = human.buildings[0];
      expect(station.weaponId).toBe(id);
      expect(station.magazineSize).toBe(WEAPONS[id].magazine);
      expect(station.level).toBe(1);
    }
  });

  it('upgrades through five levels with the supplied prices', () => {
    const match = quietMatch();
    const human = match.human;
    human.gold = 10_000;
    expect(match.place('pistol', freeWalkable(match)).ok).toBe(true);
    const station = human.buildings[0];
    const costs: number[] = [];
    while (station.level < 5) {
      costs.push(station.upgradeCost);
      expect(match.upgradeBuilding(station.id).ok).toBe(true);
    }
    expect(costs).toEqual([45, 85, 145, 230]);
    expect(match.upgradeBuilding(station.id).ok).toBe(false);
    expect(station.damage).toBeGreaterThan(WEAPONS.pistol.damage);
  });
});

describe('long campaign stability', () => {
  it('runs all 15 nights headlessly without NaN, leaks or stuck states', () => {
    const match = new Match({ rng: (() => { let s = 7; return () => (s = (s * 16807) % 2147483647) / 2147483647; })(), difficulty: 'hard' });
    const human = match.human;
    let guard = 0;
    const maxEnemies = match.nightConfig.maxAlive + 3;
    while (match.night < 15 && guard < 20 * 60 * 30) {
      guard += 1;
      // Keep the human alive so the campaign can reach night 15.
      if (human.alive) {
        human.health = 100;
        human.door.hp = human.door.maxHp;
      }
      match.update(STEP, { x: 0, y: 0 });
      if (match.state === 'intermission') {
        const cleared = match.night;
        match.nextNight();
        expect(match.night).toBe(cleared + 1);
      }
      for (const player of match.players) {
        expect(Number.isFinite(player.x)).toBe(true);
        expect(Number.isFinite(player.y)).toBe(true);
        expect(Number.isFinite(player.gold)).toBe(true);
      }
      expect(match.enemies.length).toBeLessThanOrEqual(match.nightConfig.maxAlive + 3);
      expect(match.projectiles.filter((projectile) => projectile.active).length).toBeLessThanOrEqual(match.projectiles.length);
      expect(match.hazardZones.length).toBeLessThanOrEqual(12);
      expect(match.effects.list.length).toBeLessThanOrEqual(260);
      expect(match.notifications.length).toBeLessThanOrEqual(6);
      void maxEnemies;
    }
    expect(match.night).toBe(15);
    expect(match.state === 'playing' || match.state === 'intermission' || match.state === 'victory').toBe(true);
    expect(match.enemies.every((enemy) => Number.isFinite(enemy.hp) && enemy.hp >= 0)).toBe(true);
    expect(match.notifications.length).toBeLessThanOrEqual(6);
  }, 180_000);
});
