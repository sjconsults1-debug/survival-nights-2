import { BED_LEVELS, type BedLevel } from '../game/GameConfig';

/** A bed: the player's gold engine. Level 1 is the Damp Cot from the spec. */
export class Bed {
  level = 1;
  /** Fractional gold carried between simulation steps. */
  private pending = 0;
  /** Ready to show a floating income number again. */
  indicatorTimer = 0;

  get def(): BedLevel {
    return BED_LEVELS[this.level - 1];
  }

  get name(): string {
    return this.def.name;
  }

  get income(): number {
    return this.def.income;
  }

  get maxLevel(): number {
    return BED_LEVELS.length;
  }

  get isMaxed(): boolean {
    return this.level >= this.maxLevel;
  }

  get next(): BedLevel | null {
    return this.isMaxed ? null : BED_LEVELS[this.level];
  }

  get upgradeCost(): number {
    return this.next ? this.next.upgradeCost : 0;
  }

  get requiresDoorLevel(): number {
    return this.next ? this.next.requiresDoorLevel : 0;
  }

  /**
   * Accrues income for `dt` seconds. Returns whole gold to credit plus the
   * amount to show as a floating indicator (0 when not time yet).
   */
  tick(dt: number): { gold: number; indicator: number } {
    if (dt <= 0) return { gold: 0, indicator: 0 };
    this.pending += this.income * dt;
    const gold = Math.floor(this.pending);
    this.pending -= gold;
    this.indicatorTimer += dt;
    let indicator = 0;
    if (this.indicatorTimer >= 0.5) {
      this.indicatorTimer = 0;
      indicator = Math.max(1, Math.round(this.income * 0.5));
    }
    return { gold, indicator };
  }

  upgrade(): boolean {
    if (this.isMaxed) return false;
    this.level += 1;
    return true;
  }
}
