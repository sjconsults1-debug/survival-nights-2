import { TOWERS, type TowerDef, type TowerId, type TowerLevelDef } from '../game/GameConfig';
import type { Cell } from '../game/World';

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

  constructor(
    readonly id: number,
    readonly type: TowerId,
    readonly cell: Cell,
    readonly ownerIndex: number,
  ) {
    this.seed = ((cell.x * 7 + cell.y * 13) % 10) / 10;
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
