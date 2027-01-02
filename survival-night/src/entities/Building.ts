import { STATION_IDS, TOWERS, type TowerDef, type TowerId, type TowerLevelDef } from '../game/GameConfig';
import { WEAPONS, type WeaponId } from '../game/HybridConfig';
import type { Cell } from '../game/World';

const isWeaponId = (id: TowerId): id is WeaponId => (STATION_IDS as readonly TowerId[]).includes(id);

/**
 * Every placeable object (turret, energy well, workshop bench, tech) is a
 * Building. Combat stats come from the config table; passive behaviour is
 * dispatched by type in the systems that own it.
 */
export class Building {
  level = 1;
  cooldown = 0;
  /** Set when a Mimic has already transformed. */
  revealed = false;
  /** Visual pulse timer for placement/upgrade effects. */
  flash = 0;
  /** Barrels/bows track whatever the turret is shooting at (radians). */
  aim = 0;
  /** Seconds of muzzle-flash left after a shot. */
  fireFlash = 0;
  /** Stable 0-1 offset so identical buildings do not pulse in lockstep. */
  readonly seed: number;
  /** Set when this building is one of the six automatic weapon stations. */
  readonly weaponId: WeaponId | null;
  /** Rounds left in the magazine (stations only). */
  magazine: number;
  readonly magazineSize: number;
  /** Seconds of reload left; 0 means the station is ready. */
  reloadTimer = 0;
  /** Lifetime counters, surfaced by the station panel. */
  shots = 0;
  reloads = 0;

  constructor(
    readonly id: number,
    readonly type: TowerId,
    readonly cell: Cell,
    readonly ownerIndex: number,
  ) {
    this.seed = ((cell.x * 7 + cell.y * 13) % 10) / 10;
    this.weaponId = isWeaponId(type) ? type : null;
    this.magazineSize = this.weaponId ? WEAPONS[this.weaponId].magazine : 0;
    this.magazine = this.magazineSize;
  }

  /** The weapon this station fires (stations only). */
  get weapon() {
    return this.weaponId ? WEAPONS[this.weaponId] : null;
  }

  /** Reload progress 0-1 for the HUD/indicator. */
  get reloadProgress(): number {
    const weapon = this.weapon;
    if (!weapon || this.reloadTimer <= 0) return 1;
    return Math.max(0, Math.min(1, 1 - this.reloadTimer / weapon.reload));
  }

  get isStation(): boolean {
    return this.weaponId !== null;
  }

  get def(): TowerDef {
    return TOWERS[this.type];
  }

  get stats(): TowerLevelDef {
    return this.def.levels[this.level - 1];
  }

  get name(): string {
    return this.stats.name;
  }

  get maxLevel(): number {
    return this.def.levels.length;
  }

  get isMaxed(): boolean {
    return this.level >= this.maxLevel;
  }

  get upgradeCost(): number {
    return this.isMaxed ? 0 : this.def.levels[this.level - 1].upgradeCost;
  }

  get damage(): number {
    return this.stats.damage;
  }

  get range(): number {
    return this.stats.range;
  }

  get fireRate(): number {
    return this.stats.fireRate;
  }

  get isTurret(): boolean {
    return this.damage > 0 && this.range > 0;
  }

  upgradeStation(): boolean {
    if (!this.isStation || this.level >= 5) return false;
    this.level += 1;
    this.flash = 0.6;
    // A fresh magazine rewards the upgrade without skipping the reload rule.
    this.magazine = this.magazineSize;
    this.reloadTimer = 0;
    return true;
  }

  upgrade(): boolean {
    if (this.isMaxed) return false;
    this.level += 1;
    this.flash = 0.6;
    return true;
  }

  /** 50% of everything invested, rounded down (spec §8.4). */
  refund(kind: 'gold' | 'energy'): number {
    const def = this.def;
    let spent = kind === 'gold' ? def.goldCost : def.energyCost;
    for (let i = 0; i < this.level - 1; i++) {
      const cost = def.levels[i].upgradeCost;
      // Upgrades are paid in the same currency the building was bought with.
      spent += cost;
    }
    return Math.floor(spent * 0.5);
  }
}
