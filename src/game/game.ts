/**
 * Survival Nights — game state and simulation.
 *
 * The Game owns every mutable number and exposes intent-level actions
 * (`spend`, `buildTurret`, `startWave`, …) that the UI calls. Rendering and
 * audio only ever read from it; they never mutate it.
 */

import {
  AWAKE_INCOME_FRACTION,
  BUILD_TIME_BASE,
  ENEMIES,
  MAX_LEVEL,
  SLEEP_MULTIPLIER,
  START_GOLD,
  TRAPS,
  TURRETS,
  bedIncome,
  bedUpgradeCost,
  buildDuration,
  doorMaxHp,
  doorUpgradeCost,
  enemyStats,
  isBossWave,
  pseudoRandom,
  repairCost,
  sleepRate,
  trapStats,
  trapUpgradeCost,
  trapSellValue,
  turretStats,
  turretUpgradeCost,
  turretSellValue,
  waveComposition,
  waveReward,
} from './economy';
import { FlowField, TILE, createMap, tileAt, tileCenter, worldToTile, type GameMap } from './map';
import type {
  Ally,
  Beam,
  Enemy,
  EnemyKind,
  Floater,
  GameEvent,
  Particle,
  Phase,
  Projectile,
  SfxName,
  SpawnEntry,
  Stats,
  Tile,
  Trap,
  TrapKind,
  Turret,
  TurretKind,
} from './types';

export interface GameSnapshot {
  phase: Phase;
  wave: number;
  gold: number;
  buildTimer: number;
  buildDuration: number;
  bedLevel: number;
  doorLevel: number;
  doorHp: number;
  doorMax: number;
  sleeping: boolean;
  incomeRate: number;
  alive: boolean;
}

const ALLY_NAMES = ['Mia', 'Theo', 'Nora', 'Bex'];
const ALLY_HUES = ['#ff7a8a', '#8ef06a', '#ffbe55', '#7ad4ff'];
const LANES = [-0.17, 0.17, -0.09, 0.09, 0];

export class Game {
  readonly map: GameMap;
  readonly flow: FlowField;
  readonly events: GameEvent[] = [];

  phase: Phase = 'build';
  time = 0;
  wave = 1;
  gold: number = START_GOLD;
  buildTimer = BUILD_TIME_BASE;
  buildDuration = BUILD_TIME_BASE;
  bedLevel = 1;
  doorLevel = 1;
  doorHp = doorMaxHp(1);
  sleeping = false;
  /** One free revival per run — the future rewarded-ad slot. */
  revivesLeft = 1;

  turrets: Turret[] = [];
  traps: Trap[] = [];
  enemies: Enemy[] = [];
  projectiles: Projectile[] = [];
  beams: Beam[] = [];
  floaters: Floater[] = [];
  particles: Particle[] = [];

  allies: Ally[] = ALLY_NAMES.map((name, i) => ({
    name,
    hp: 100,
    maxHp: 100,
    fallen: false,
    hue: ALLY_HUES[i],
  }));

  enemyPower = 1;
  stats: Stats = { kills: 0, goldEarned: 0, damageDealt: 0, wavesCleared: 0 };
  shake = 0;
  hurtFlash = 0;

  private nextId = 1;
  private spawnQueue: SpawnEntry[] = [];
  private spawnIndex = 0;
  private waveClock = 0;
  private doorSfxCooldown = 0;
  private coinFloatCooldown = 0;

  constructor(rows?: readonly string[]) {
    this.map = createMap(rows);
    this.flow = new FlowField(this.map);
  }

  /** Wipes the run, keeping the building layout and RNG-independent state. */
  reset(): void {
    this.phase = 'build';
    this.time = 0;
    this.wave = 1;
    this.gold = START_GOLD;
    this.buildTimer = BUILD_TIME_BASE;
    this.buildDuration = BUILD_TIME_BASE;
    this.bedLevel = 1;
    this.doorLevel = 1;
    this.doorHp = doorMaxHp(1);
    this.sleeping = false;
    this.revivesLeft = 1;
    this.turrets = [];
    this.traps = [];
    this.enemies = [];
    this.projectiles = [];
    this.beams = [];
    this.floaters = [];
    this.particles = [];
    this.allies = ALLY_NAMES.map((name, i) => ({
      name,
      hp: 100,
      maxHp: 100,
      fallen: false,
      hue: ALLY_HUES[i],
    }));
    this.enemyPower = 1;
    this.stats = { kills: 0, goldEarned: 0, damageDealt: 0, wavesCleared: 0 };
    this.shake = 0;
    this.hurtFlash = 0;
    this.spawnQueue = [];
    this.spawnIndex = 0;
    this.waveClock = 0;
    this.doorSfxCooldown = 0;
    this.coinFloatCooldown = 0;
    this.events.length = 0;
  }

  // ------------------------------------------------------------- selectors

  get doorMax(): number {
    return doorMaxHp(this.doorLevel);
  }

  get incomeRate(): number {
    return this.sleeping ? sleepRate(this.bedLevel) : bedIncome(this.bedLevel) * AWAKE_INCOME_FRACTION;
  }

  get alive(): boolean {
    return this.phase !== 'gameover';
  }

  get fallenAllies(): number {
    return this.allies.filter((a) => a.fallen).length;
  }

  get pendingSpawns(): number {
    return Math.max(0, this.spawnQueue.length - this.spawnIndex);
  }

  snapshot(): GameSnapshot {
    return {
      phase: this.phase,
      wave: this.wave,
      gold: this.gold,
      buildTimer: this.buildTimer,
      buildDuration: this.buildDuration,
      bedLevel: this.bedLevel,
      doorLevel: this.doorLevel,
      doorHp: this.doorHp,
      doorMax: this.doorMax,
      sleeping: this.sleeping,
      incomeRate: this.incomeRate,
      alive: this.alive,
    };
  }

  drainEvents(): GameEvent[] {
    if (this.events.length === 0) return [];
    return this.events.splice(0, this.events.length);
  }

  private emit(event: GameEvent): void {
    this.events.push(event);
  }

  private sfx(name: SfxName, gain = 1): void {
    this.emit({ type: 'sfx', name, gain });
  }

  // --------------------------------------------------------------- economy

  canAfford(cost: number): boolean {
    return this.gold + 1e-6 >= cost;
  }

  spend(cost: number): boolean {
    if (!this.canAfford(cost)) {
      this.emit({ type: 'toast', text: 'Not enough gold', tone: 'bad' });
      this.sfx('click');
      return false;
    }
    this.gold = Math.max(0, this.gold - cost);
    return true;
  }

  private mine(dt: number): void {
    const rate = this.sleeping ? sleepRate(this.bedLevel) : bedIncome(this.bedLevel) * AWAKE_INCOME_FRACTION;
    this.gold += rate * dt;
    this.stats.goldEarned += rate * dt;

    if (this.sleeping) {
      this.coinFloatCooldown -= dt;
      if (this.coinFloatCooldown <= 0) {
        this.coinFloatCooldown = 0.85;
        const c = tileCenter(this.map.bed);
        this.addFloater(c.x + 12, c.y - 18, `+${Math.round(bedIncome(this.bedLevel) * 0.85)}`, '#ffd75e', 13);
        this.sfx('coin', 0.5);
      }
    }
  }

  setSleep(on: boolean): void {
    if (this.phase === 'gameover') return;
    this.sleeping = on;
    this.sfx('click');
    this.emit({
      type: 'toast',
      text: on ? 'Sleeping — gold flows, building paused' : 'Awake — you can build again',
      tone: on ? 'good' : 'neutral',
    });
  }

  toggleSleep(): void {
    this.setSleep(!this.sleeping);
  }

  upgradeBed(): boolean {
    if (this.phase === 'gameover') return false;
    if (this.sleeping) return this.wakeFirst();
    if (this.bedLevel >= MAX_LEVEL) {
      this.emit({ type: 'toast', text: 'Bed is fully upgraded', tone: 'neutral' });
      return false;
    }
    const cost = bedUpgradeCost(this.bedLevel);
    if (!this.spend(cost)) return false;
    this.bedLevel++;
    this.sfx('levelUp');
    const c = tileCenter(this.map.bed);
    this.addFloater(c.x, c.y - 22, 'BED LV ' + this.bedLevel, '#8ef06a', 14);
    this.burst(c.x, c.y, 16, '#ffd75e', 90);
    this.emit({ type: 'toast', text: `Bed upgraded — ${bedIncome(this.bedLevel).toFixed(1)}g/s`, tone: 'good' });
    return true;
  }

  upgradeDoor(): boolean {
    if (this.phase === 'gameover') return false;
    if (this.sleeping) return this.wakeFirst();
    if (this.doorLevel >= MAX_LEVEL) {
      this.emit({ type: 'toast', text: 'Door is fully upgraded', tone: 'neutral' });
      return false;
    }
    const cost = doorUpgradeCost(this.doorLevel);
    if (!this.spend(cost)) return false;
    const before = this.doorMax;
    this.doorLevel++;
    const gain = this.doorMax - before;
    this.doorHp = Math.min(this.doorMax, this.doorHp + gain);
    this.sfx('levelUp');
    for (const door of this.map.doors) {
      const c = tileCenter(door);
      this.addFloater(c.x, c.y - 26, 'DOOR LV ' + this.doorLevel, '#8ef06a', 14);
      this.burst(c.x, c.y, 14, '#ffd75e', 80);
    }
    this.emit({ type: 'toast', text: `Door reinforced — ${this.doorMax} HP`, tone: 'good' });
    return true;
  }

  /** Spends up to `gold` repairing; returns HP restored. */
  repairDoor(budget = Number.POSITIVE_INFINITY): number {
    if (this.phase === 'gameover') return 0;
    if (this.sleeping) {
      this.wakeFirst();
      return 0;
    }
    const missing = this.doorMax - this.doorHp;
    if (missing <= 0.5) {
      this.emit({ type: 'toast', text: 'Door is at full strength', tone: 'neutral' });
      return 0;
    }
    const cost = Math.min(repairCost(missing), budget, Math.floor(this.gold));
    if (cost < 1) {
      this.emit({ type: 'toast', text: 'Not enough gold', tone: 'bad' });
      this.sfx('click');
      return 0;
    }
    this.gold -= cost;
    const healed = Math.min(missing, cost * 2.2);
    this.doorHp = Math.min(this.doorMax, this.doorHp + healed);
    this.sfx('build');
    for (const door of this.map.doors) {
      const c = tileCenter(door);
      this.addFloater(c.x, c.y - 24, `+${Math.round(healed)} HP`, '#8ef06a', 13);
    }
    this.emit({ type: 'toast', text: `Repaired ${Math.round(healed)} door HP for ${cost}g`, tone: 'good' });
    return healed;
  }

  private wakeFirst(): boolean {
    this.emit({ type: 'toast', text: 'Wake up first', tone: 'bad' });
    this.setSleep(false);
    return false;
  }

  // ---------------------------------------------------------------- building

  turretAt(tile: Tile): Turret | undefined {
    return this.turrets.find((t) => t.x === tile.x && t.y === tile.y);
  }

  trapAt(tile: Tile): Trap | undefined {
    return this.traps.find((t) => t.x === tile.x && t.y === tile.y);
  }

  isTurretUnlocked(kind: TurretKind): boolean {
    return this.wave >= TURRETS[kind].unlockWave;
  }

  isTrapUnlocked(kind: TrapKind): boolean {
    return this.wave >= TRAPS[kind].unlockWave;
  }

  buildTurret(tile: Tile, kind: TurretKind): boolean {
    if (this.phase === 'gameover') return false;
    if (this.sleeping) return this.wakeFirst();
    if (tileAt(this.map, tile.x, tile.y) !== 'slot') return false;
    if (this.turretAt(tile)) return false;
    if (!this.isTurretUnlocked(kind)) {
      this.emit({ type: 'toast', text: `${TURRETS[kind].name} unlocks at wave ${TURRETS[kind].unlockWave}`, tone: 'bad' });
      return false;
    }
    const def = TURRETS[kind];
    if (!this.spend(def.cost)) return false;
    this.turrets.push({
      id: this.nextId++,
      kind,
      x: tile.x,
      y: tile.y,
      level: 1,
      angle: -Math.PI / 2,
      cooldown: 0.2,
      flash: 0,
      shots: 0,
    });
    const c = tileCenter(tile);
    this.sfx('build');
    this.burst(c.x, c.y, 12, def.color, 70);
    this.addFloater(c.x, c.y - 20, def.name, def.color, 12);
    return true;
  }

  buildTrap(tile: Tile, kind: TrapKind): boolean {
    if (this.phase === 'gameover') return false;
    if (this.sleeping) return this.wakeFirst();
    if (tileAt(this.map, tile.x, tile.y) !== 'trapSlot') return false;
    if (this.trapAt(tile)) return false;
    if (!this.isTrapUnlocked(kind)) {
      this.emit({ type: 'toast', text: `${TRAPS[kind].name} unlocks at wave ${TRAPS[kind].unlockWave}`, tone: 'bad' });
      return false;
    }
    const def = TRAPS[kind];
    if (!this.spend(def.cost)) return false;
    this.traps.push({
      id: this.nextId++,
      kind,
      x: tile.x,
      y: tile.y,
      level: 1,
      cooldown: 0,
      flash: 0,
    });
    const c = tileCenter(tile);
    this.sfx('build');
    this.burst(c.x, c.y, 10, def.color, 60);
    this.addFloater(c.x, c.y - 18, def.name, def.color, 12);
    return true;
  }

  upgradeTurret(id: number): boolean {
    if (this.phase === 'gameover') return false;
    if (this.sleeping) return this.wakeFirst();
    const t = this.turrets.find((x) => x.id === id);
    if (!t || t.level >= MAX_LEVEL) return false;
    if (!this.spend(turretUpgradeCost(t.kind, t.level))) return false;
    t.level++;
    t.flash = 0.2;
    const c = tileCenter(t);
    this.sfx('levelUp');
    this.addFloater(c.x, c.y - 24, 'LEVEL UP', '#8ef06a', 13);
    this.burst(c.x, c.y, 12, TURRETS[t.kind].color, 80);
    return true;
  }

  sellTurret(id: number): boolean {
    const i = this.turrets.findIndex((x) => x.id === id);
    if (i < 0) return false;
    const t = this.turrets[i];
    const value = turretSellValue(t.kind, t.level);
    this.turrets.splice(i, 1);
    this.gold += value;
    const c = tileCenter(t);
    this.sfx('coin');
    this.addFloater(c.x, c.y - 18, `+${value}`, '#ffd75e', 13);
    return true;
  }

  upgradeTrap(id: number): boolean {
    if (this.phase === 'gameover') return false;
    if (this.sleeping) return this.wakeFirst();
    const t = this.traps.find((x) => x.id === id);
    if (!t || t.level >= MAX_LEVEL) return false;
    if (!this.spend(trapUpgradeCost(t.kind, t.level))) return false;
    t.level++;
    t.flash = 0.2;
    const c = tileCenter(t);
    this.sfx('levelUp');
    this.addFloater(c.x, c.y - 20, 'LEVEL UP', '#8ef06a', 13);
    return true;
  }

  sellTrap(id: number): boolean {
    const i = this.traps.findIndex((x) => x.id === id);
    if (i < 0) return false;
    const t = this.traps[i];
    const value = trapSellValue(t.kind, t.level);
    this.traps.splice(i, 1);
    this.gold += value;
    const c = tileCenter(t);
    this.sfx('coin');
    this.addFloater(c.x, c.y - 16, `+${value}`, '#ffd75e', 12);
    return true;
  }

  // ------------------------------------------------------------------ allies

  reinforceAlly(index: number): boolean {
    if (this.phase === 'gameover') return false;
    if (this.sleeping) return this.wakeFirst();
    const ally = this.allies[index];
    if (!ally) return false;
    if (ally.fallen) {
      const cost = 200;
      if (!this.spend(cost)) return false;
      ally.fallen = false;
      ally.hp = 55;
      this.enemyPower = 1 + 0.12 * this.fallenAllies;
      this.sfx('levelUp');
      this.emit({ type: 'toast', text: `${ally.name} is back in their room`, tone: 'good' });
      return true;
    }
    if (ally.hp >= ally.maxHp) {
      this.emit({ type: 'toast', text: `${ally.name} is holding on`, tone: 'neutral' });
      return false;
    }
    const cost = 55;
    if (!this.spend(cost)) return false;
    ally.hp = Math.min(ally.maxHp, ally.hp + 40);
    this.sfx('build');
    this.emit({ type: 'toast', text: `${ally.name} reinforced (+40 HP)`, tone: 'good' });
    return true;
  }

  /**
   * Pulls the run back from the brink: clears the board, restores 40 % door
   * integrity and gives a short build phase at the same wave.
   */
  revive(): boolean {
    if (this.phase !== 'gameover' || this.revivesLeft <= 0) return false;
    this.revivesLeft--;
    this.phase = 'build';
    this.enemies = [];
    this.projectiles = [];
    this.spawnQueue = [];
    this.spawnIndex = 0;
    this.waveClock = 0;
    this.doorHp = Math.max(1, Math.round(this.doorMax * 0.4));
    this.buildDuration = Math.max(12, buildDuration(this.wave) * 0.6);
    this.buildTimer = this.buildDuration;
    this.shake = 0;
    this.hurtFlash = 0;
    this.sleeping = false;
    for (const door of this.map.doors) {
      const c = tileCenter(door);
      this.burst(c.x, c.y, 22, '#8ef06a', 110);
    }
    this.sfx('levelUp');
    this.emit({
      type: 'banner',
      text: 'SECOND WIND',
      sub: `DOOR AT ${Math.round(this.doorHp)} HP`,
      tone: 'good',
      duration: 2,
    });
    return true;
  }

  // ------------------------------------------------------------------- waves

  startWave(manual = false): void {
    if (this.phase !== 'build') return;
    this.phase = 'wave';
    this.waveClock = 0;
    this.spawnIndex = 0;
    this.sleeping = false;
    this.hurtFlash = 0;
    const comp = waveComposition(this.wave);
    let at = 0.35;
    this.spawnQueue = comp.map((kind, i) => {
      const gap =
        kind === 'boss'
          ? 2.4
          : Math.max(0.32, 0.92 - this.wave * 0.028) * (0.8 + pseudoRandom(this.wave * 41 + i * 7) * 0.5);
      const entry: SpawnEntry = { kind, at };
      at += gap;
      return entry;
    });
    this.sfx('waveStart');
    const boss = isBossWave(this.wave);
    this.emit({
      type: 'banner',
      text: boss ? 'DESTROY THE MONSTER' : this.wave === 1 ? 'SURVIVAL STARTS NOW' : 'MONSTER INCOMING',
      sub: boss ? `WAVE ${this.wave} — BOSS` : `WAVE ${this.wave}`,
      tone: 'bad',
      duration: 1.9,
    });
    if (manual && this.buildTimer > 0) {
      const bonus = Math.round(this.buildTimer * 1.5);
      if (bonus > 0) {
        this.gold += bonus;
        this.stats.goldEarned += bonus;
        this.addFloater(tileCenter(this.map.bed).x, tileCenter(this.map.bed).y - 30, `+${bonus} EARLY`, '#ffd75e', 12);
      }
    }
  }

  readyUp(): void {
    if (this.phase !== 'build') return;
    this.startWave(true);
  }

  private completeWave(): void {
    this.phase = 'build';
    this.stats.wavesCleared++;
    const reward = waveReward(this.wave);
    this.gold += reward;
    this.stats.goldEarned += reward;
    this.sfx('waveClear');
    this.emit({ type: 'waveclear', wave: this.wave, reward });

    // Teammates in the other rooms take a beating while you hold your door.
    const fallen: string[] = [];
    if (this.wave >= 2) {
      for (let i = 0; i < this.allies.length; i++) {
        const ally = this.allies[i];
        if (ally.fallen) continue;
        const dmg = 9 + Math.round(this.wave * 2.4 * (0.6 + pseudoRandom(this.wave * 17 + i * 5) * 0.9));
        ally.hp = Math.max(0, ally.hp - dmg);
        if (ally.hp <= 0) {
          ally.fallen = true;
          fallen.push(ally.name);
        }
      }
      this.enemyPower = 1 + 0.12 * this.fallenAllies;
    }
    if (fallen.length > 0) {
      this.emit({
        type: 'toast',
        text: `${fallen.join(' & ')} fell! Monsters grow stronger (+${Math.round((this.enemyPower - 1) * 100)}%)`,
        tone: 'bad',
      });
      this.sfx('alarm');
    } else {
      this.emit({ type: 'toast', text: `Wave ${this.wave} cleared — +${reward} gold`, tone: 'good' });
    }

    this.wave++;
    this.buildDuration = buildDuration(this.wave);
    this.buildTimer = this.buildDuration;
    this.doorHp = Math.min(this.doorMax, this.doorHp + this.doorMax * 0.04);
    this.emit({
      type: 'banner',
      text: this.fallenAllies >= 3 ? 'BE LAST TO SURVIVE' : 'BUILD. UPGRADE. PROSPER.',
      sub: `WAVE ${this.wave} IN ${Math.ceil(this.buildDuration)}S`,
      tone: 'good',
      duration: 1.8,
    });
  }

  // ------------------------------------------------------------------ combat

  private spawnDue(): void {
    while (this.spawnIndex < this.spawnQueue.length && this.spawnQueue[this.spawnIndex].at <= this.waveClock) {
      const entry = this.spawnQueue[this.spawnIndex];
      const spawns = this.map.spawns;
      const pick = spawns[Math.floor(pseudoRandom(this.spawnIndex * 3.7 + this.wave * 11) * spawns.length) % spawns.length];
      this.spawnEnemy(entry.kind, pick);
      this.spawnIndex++;
    }
  }

  private spawnEnemy(kind: EnemyKind, tile: Tile): void {
    const stats = enemyStats(kind, this.wave);
    const center = tileCenter(tile);
    const lane = LANES[this.nextId % LANES.length];
    const hp = Math.round(stats.hp * this.enemyPower);
    this.enemies.push({
      id: this.nextId++,
      kind,
      x: center.x + lane * TILE,
      y: center.y,
      hp,
      maxHp: hp,
      speed: stats.speed,
      dps: stats.dps,
      radius: stats.radius,
      gold: stats.gold,
      level: this.wave,
      flying: stats.flying,
      attacking: false,
      slowFactor: 0,
      slowUntil: 0,
      hurt: 0,
      bob: pseudoRandom(this.wave + this.spawnIndex) * Math.PI * 2,
      lane,
      dead: false,
      tx: tile.x,
      ty: tile.y,
    });
    const c = center;
    this.burst(c.x, c.y, 8, '#7d2b3a', 60);
  }

  private updateEnemies(dt: number): void {
    for (const e of this.enemies) {
      if (e.dead) continue;
      e.hurt = Math.max(0, e.hurt - dt);
      const slow = this.time < e.slowUntil ? 1 - e.slowFactor : 1;
      const speed = e.speed * slow;
      e.bob += dt * 6;

      if (e.attacking) {
        this.damageDoor(e.dps * dt);
        if (!this.alive) return;
        continue;
      }

      const tile = worldToTile(e.x, e.y);
      e.tx = tile.x;
      e.ty = tile.y;
      if (this.flow.isDoor(tile)) {
        this.beginAttack(e);
        continue;
      }

      const next = this.flow.nextTile(tile);
      const target = next ? tileCenter(next) : tileCenter(this.flow.closestDoor(e.x, e.y));
      // Lateral lane offset keeps the horde from stacking into one blob.
      if (next) {
        const dx = Math.sign(next.x - tile.x);
        const dy = Math.sign(next.y - tile.y);
        target.x += -dy * e.lane * TILE;
        target.y += dx * e.lane * TILE;
      }
      const vx = target.x - e.x;
      const vy = target.y - e.y;
      const dist = Math.hypot(vx, vy);
      const step = speed * dt;
      if (dist <= step || dist < 1) {
        e.x = target.x;
        e.y = target.y;
      } else {
        e.x += (vx / dist) * step;
        e.y += (vy / dist) * step;
      }

      // Reaching a door's own tile means it is now hammering that door.
      const doorTile = this.flow.closestDoor(e.x, e.y);
      const door = tileCenter(doorTile);
      if (Math.hypot(e.x - door.x, e.y - door.y) < TILE * 0.45) {
        this.beginAttack(e);
      }
    }
  }

  /** Park attackers around the door instead of stacking them on one pixel. */
  private beginAttack(e: Enemy): void {
    if (e.attacking) return;
    e.attacking = true;
    const angle = pseudoRandom(e.id * 7.3) * Math.PI * 2;
    e.x += Math.cos(angle) * 11;
    e.y += Math.sin(angle) * 9;
  }

  damageDoor(amount: number): void {
    if (this.phase === 'gameover' || amount <= 0) return;
    this.doorHp -= amount;
    this.shake = Math.min(1, this.shake + amount * 0.012);
    this.hurtFlash = Math.min(1, this.hurtFlash + amount * 0.01);
    this.doorSfxCooldown -= amount;
    if (this.doorSfxCooldown <= 0) {
      this.doorSfxCooldown = 14;
      this.sfx('doorHit', 0.9);
    }
    if (this.doorHp <= 0) {
      this.doorHp = 0;
      this.gameOver();
    }
  }

  private gameOver(): void {
    if (this.phase === 'gameover') return;
    this.phase = 'gameover';
    this.sleeping = false;
    this.shake = 1;
    this.sfx('lose');
    for (const door of this.map.doors) {
      const c = tileCenter(door);
      this.burst(c.x, c.y, 40, '#ff4d4d', 140);
    }
    this.emit({
      type: 'banner',
      text: 'THE DOOR GAVE WAY',
      sub: `WAVE ${this.wave}`,
      tone: 'bad',
      duration: 3,
    });
    this.emit({
      type: 'gameover',
      wave: this.wave,
      kills: this.stats.kills,
      gold: Math.round(this.stats.goldEarned),
    });
  }

  private findTarget(turret: Turret, range: number): Enemy | null {
    const tx = (turret.x + 0.5) * TILE;
    const ty = (turret.y + 0.5) * TILE;
    let best: Enemy | null = null;
    let bestScore = Number.POSITIVE_INFINITY;
    const maxDist = range * TILE;
    for (const e of this.enemies) {
      if (e.dead) continue;
      const d = Math.hypot(e.x - tx, e.y - ty);
      if (d > maxDist + e.radius) continue;
      // Prefer the monster that is closest to breaking the door.
      const score = this.flow.distanceFromDoor(worldToTile(e.x, e.y)) * 100 + d;
      if (score < bestScore) {
        bestScore = score;
        best = e;
      }
    }
    return best;
  }

  private updateTurrets(dt: number): void {
    for (const t of this.turrets) {
      t.flash = Math.max(0, t.flash - dt);
      const stats = turretStats(t.kind, t.level);
      const target = this.findTarget(t, stats.range);
      if (target) {
        const tx = (t.x + 0.5) * TILE;
        const ty = (t.y + 0.5) * TILE;
        t.angle = Math.atan2(target.y - ty, target.x - tx);
      }
      t.cooldown -= dt;
      if (!target || t.cooldown > 0) continue;
      t.cooldown = stats.interval;
      t.flash = 0.08;
      t.shots++;
      this.fireTurret(t, target, stats);
    }
  }

  private fireTurret(
    t: Turret,
    target: Enemy,
    stats: ReturnType<typeof turretStats>,
  ): void {
    const muzzleX = (t.x + 0.5) * TILE + Math.cos(t.angle) * 16;
    const muzzleY = (t.y + 0.5) * TILE + Math.sin(t.angle) * 16;
    const def = TURRETS[t.kind];

    if (t.kind === 'nailgun') {
      this.addBeam([muzzleX, muzzleY, target.x, target.y], def.color, 2.2, 0.07);
      this.hitEnemy(target, stats.dmg);
      this.burst(target.x, target.y, 3, '#ffe9a3', 90);
      this.burst(muzzleX, muzzleY, 2, def.color, 60);
      this.sfx('shoot', 0.35);
      return;
    }

    if (t.kind === 'coil') {
      const chained: Enemy[] = [target];
      let from = target;
      for (let i = 1; i < stats.chain; i++) {
        let nearest: Enemy | null = null;
        let nd = 2.1 * TILE;
        for (const e of this.enemies) {
          if (e.dead || chained.includes(e)) continue;
          const d = Math.hypot(e.x - from.x, e.y - from.y);
          if (d < nd) {
            nd = d;
            nearest = e;
          }
        }
        if (!nearest) break;
        chained.push(nearest);
        from = nearest;
      }
      const pts: number[] = [muzzleX, muzzleY];
      let dmg = stats.dmg;
      for (const e of chained) {
        pts.push(e.x, e.y);
        this.hitEnemy(e, dmg);
        dmg *= 0.7;
        this.burst(e.x, e.y, 5, '#d9a6ff', 110);
      }
      this.addBeam(pts, def.color, 2.6, 0.16);
      this.sfx('zap', 0.5);
      return;
    }

    // Projectile turrets.
    const speed = t.kind === 'cannon' ? 320 : 380;
    const dist = Math.hypot(target.x - muzzleX, target.y - muzzleY) || 1;
    this.projectiles.push({
      id: this.nextId++,
      kind: t.kind === 'cannon' ? 'cannon' : 'cryo',
      x: muzzleX,
      y: muzzleY,
      vx: ((target.x - muzzleX) / dist) * speed,
      vy: ((target.y - muzzleY) / dist) * speed,
      dmg: stats.dmg,
      splash: stats.splash,
      slowFactor: stats.slowFactor,
      slowTime: stats.slowTime,
      life: 2.2,
      targetId: target.id,
    });
    this.burst(muzzleX, muzzleY, 4, def.color, 70);
    this.sfx(t.kind === 'cannon' ? 'cannon' : 'cryo', 0.4);
  }

  private updateProjectiles(dt: number): void {
    for (const p of this.projectiles) {
      p.life -= dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      let hit: Enemy | null = null;
      for (const e of this.enemies) {
        if (e.dead) continue;
        if (Math.hypot(e.x - p.x, e.y - p.y) <= e.radius + 7) {
          hit = e;
          break;
        }
      }
      if (!hit && p.life > 0) continue;

      if (p.kind === 'cannon') {
        const radius = (p.splash || 0.9) * TILE;
        for (const e of this.enemies) {
          if (e.dead) continue;
          const d = Math.hypot(e.x - p.x, e.y - p.y);
          if (d <= radius) this.hitEnemy(e, p.dmg * (1 - 0.4 * (d / radius)));
        }
        this.burst(p.x, p.y, 18, '#ffb35c', 180);
        this.burst(p.x, p.y, 8, '#ff6a2b', 120);
        this.shake = Math.min(1, this.shake + 0.12);
      } else if (hit) {
        this.hitEnemy(hit, p.dmg);
        hit.slowFactor = Math.max(hit.slowFactor, p.slowFactor);
        hit.slowUntil = this.time + p.slowTime;
        this.burst(p.x, p.y, 8, '#9fe8ff', 120);
      }
      p.life = 0;
    }
    this.projectiles = this.projectiles.filter((p) => p.life > 0);
  }

  private updateTraps(dt: number): void {
    for (const trap of this.traps) {
      trap.flash = Math.max(0, trap.flash - dt);
      trap.cooldown -= dt;
      if (trap.cooldown > 0) continue;
      const stats = trapStats(trap.kind, trap.level);
      const victims = this.enemies.filter(
        (e) => !e.dead && !e.flying && worldToTile(e.x, e.y).x === trap.x && worldToTile(e.x, e.y).y === trap.y,
      );
      if (victims.length === 0) continue;
      trap.cooldown = stats.interval;
      trap.flash = 0.16;
      for (const e of victims) {
        this.hitEnemy(e, stats.dmg);
        if (stats.slowFactor > 0) {
          e.slowFactor = Math.max(e.slowFactor, stats.slowFactor);
          e.slowUntil = this.time + stats.slowTime;
        }
        this.burst(e.x, e.y, 4, TRAPS[trap.kind].color, 90);
      }
      this.sfx(trap.kind === 'shock' ? 'zap' : 'hit', 0.35);
    }
  }

  hitEnemy(enemy: Enemy, dmg: number): void {
    if (enemy.dead) return;
    enemy.hp -= dmg;
    enemy.hurt = 0.12;
    this.stats.damageDealt += dmg;
    if (enemy.hp <= 0) {
      enemy.hp = 0;
      enemy.dead = true;
      this.stats.kills++;
      this.gold += enemy.gold;
      this.stats.goldEarned += enemy.gold;
      this.addFloater(enemy.x, enemy.y - enemy.radius - 4, `+${enemy.gold}`, '#ffd75e', 11);
      this.burst(enemy.x, enemy.y, enemy.kind === 'boss' ? 34 : 10, '#b8303f', 140);
      this.sfx(enemy.kind === 'boss' ? 'levelUp' : 'hit', 0.3);
      if (enemy.kind === 'boss') {
        this.shake = Math.min(1, this.shake + 0.35);
        this.emit({ type: 'toast', text: 'BOSS DOWN!', tone: 'good' });
      }
    }
  }

  // -------------------------------------------------------------- fx helpers

  addBeam(points: number[], color: string, width: number, ttl: number): void {
    if (this.beams.length > 90) this.beams.shift();
    this.beams.push({ points, color, width, ttl, maxTtl: ttl });
  }

  addFloater(x: number, y: number, text: string, color: string, size = 12): void {
    if (this.floaters.length > 70) this.floaters.shift();
    this.floaters.push({ x, y, vy: -26, text, color, size, ttl: 1.1, maxTtl: 1.1 });
  }

  burst(x: number, y: number, count: number, color: string, speed: number): void {
    for (let i = 0; i < count; i++) {
      if (this.particles.length > 420) break;
      const a = Math.random() * Math.PI * 2;
      const s = speed * (0.3 + Math.random() * 0.9);
      this.particles.push({
        x,
        y,
        vx: Math.cos(a) * s,
        vy: Math.sin(a) * s,
        life: 0.25 + Math.random() * 0.4,
        maxLife: 0.65,
        size: 1.5 + Math.random() * 2.6,
        color,
        gravity: 120,
        drag: 2.5,
      });
    }
  }

  private updateFx(dt: number): void {
    for (const p of this.particles) {
      p.life -= dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += p.gravity * dt;
      p.vx -= p.vx * p.drag * dt;
      p.vy -= p.vy * p.drag * 0.25 * dt;
    }
    this.particles = this.particles.filter((p) => p.life > 0);

    for (const f of this.floaters) {
      f.ttl -= dt;
      f.y += f.vy * dt;
      f.vy += 10 * dt;
    }
    this.floaters = this.floaters.filter((f) => f.ttl > 0);

    for (const b of this.beams) b.ttl -= dt;
    this.beams = this.beams.filter((b) => b.ttl > 0);

    for (const e of this.enemies) {
      e.hurt = Math.max(0, e.hurt - dt);
    }
    this.enemies = this.enemies.filter((e) => !e.dead);
  }

  // --------------------------------------------------------------------- tick

  update(rawDt: number): void {
    const dt = Math.max(0, Math.min(0.05, rawDt));
    this.time += dt;
    this.shake = Math.max(0, this.shake - dt * 2.4);
    this.hurtFlash = Math.max(0, this.hurtFlash - dt * 1.8);
    this.updateFx(dt);
    if (this.phase === 'gameover') return;

    this.mine(dt);

    if (this.phase === 'build') {
      this.buildTimer -= dt;
      if (this.buildTimer <= 0) this.startWave();
      return;
    }

    this.waveClock += dt;
    this.spawnDue();
    this.updateEnemies(dt);
    if (!this.alive) return;
    this.updateTurrets(dt);
    this.updateTraps(dt);
    this.updateProjectiles(dt);

    if (this.spawnIndex >= this.spawnQueue.length && this.enemies.length === 0) {
      this.completeWave();
    }
  }
}

export const ENEMY_DEFS = ENEMIES;
export const SLEEP_MULT = SLEEP_MULTIPLIER;
