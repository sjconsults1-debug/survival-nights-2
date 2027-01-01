import { DOOR_LEVELS, type DoorLevel } from '../game/GameConfig';

/** The room door: HP, damage states, repairs and upgrades. */
export class Door {
  level = 1;
  hp: number = DOOR_LEVELS[0].hp;

  get def(): DoorLevel {
    return DOOR_LEVELS[this.level - 1];
  }

  get name(): string {
    return this.def.name;
  }

  get maxHp(): number {
    return this.def.hp;
  }

  get alive(): boolean {
    return this.hp > 0;
  }

  get hpRatio(): number {
    return Math.max(0, Math.min(1, this.hp / this.maxHp));
  }

  get maxLevel(): boolean {
    return this.level >= DOOR_LEVELS.length;
  }

  get next(): DoorLevel | null {
    return this.maxLevel ? null : DOOR_LEVELS[this.level];
  }

  get upgradeCost(): number {
    return this.next ? this.next.upgradeCost : 0;
  }

  damage(amount: number): number {
    if (amount <= 0 || !this.alive) return 0;
    const before = this.hp;
    this.hp = Math.max(0, this.hp - amount);
    return before - this.hp;
  }

  repair(amount: number): number {
    if (amount <= 0) return 0;
    const before = this.hp;
    this.hp = Math.min(this.maxHp, this.hp + amount);
    return this.hp - before;
  }

  upgrade(): boolean {
    if (this.maxLevel) return false;
    this.level += 1;
    this.hp = this.maxHp;
    return true;
  }

  reset(): void {
    this.level = 1;
    this.hp = this.maxHp;
  }
}
