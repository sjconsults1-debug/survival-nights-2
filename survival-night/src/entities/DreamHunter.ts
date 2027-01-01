import { MONSTER, monsterStats } from '../game/GameConfig';
import type { Cell } from '../game/World';

export type MonsterState =
  | 'waiting'
  | 'hunting'
  | 'attackingDoor'
  | 'breaching'
  | 'attackingPlayer'
  | 'escaping'
  | 'dead';

/** The Dream Hunter: one monster hunting all six survivors. */
export class DreamHunter {
  level = 1;
  hp = monsterStats(1).maxHp;
  state: MonsterState = 'waiting';
  x = MONSTER.portal.x + 0.5;
  y = MONSTER.portal.y + 0.5;
  facing: 'down' | 'up' | 'left' | 'right' = 'down';

  /** Player index whose room is currently being hunted. */
  targetIndex: number | null = null;
  /** Waypoints still to walk. */
  path: Cell[] = [];
  /** Entity id of the door owner being hit (same as targetIndex, kept explicit). */
  attackTimer = 0;
  patrolTimer = 0;
  stunTimer = 0;
  spawnTimer = 0;
  hitFlash = 0;
  pathCooldown = 0;

  get stats() {
    return monsterStats(this.level);
  }

  get maxHp(): number {
    return this.stats.maxHp;
  }

  get hpRatio(): number {
    return Math.max(0, Math.min(1, this.hp / this.maxHp));
  }

  get alive(): boolean {
    return this.state !== 'dead' && this.hp > 0;
  }

  get isAttacking(): boolean {
    return this.state === 'attackingDoor' || this.state === 'attackingPlayer';
  }

  spawn(): void {
    this.state = 'hunting';
    this.targetIndex = null;
    this.path = [];
    this.attackTimer = 0;
    this.patrolTimer = 0;
    this.stunTimer = 0;
  }

  levelUp(): void {
    this.level += 1;
    this.hp = this.maxHp;
  }

  takeDamage(amount: number): number {
    if (amount <= 0 || !this.alive) return 0;
    const before = this.hp;
    this.hp = Math.max(0, this.hp - amount);
    this.hitFlash = 0.25;
    return before - this.hp;
  }

  heal(amount: number): void {
    this.hp = Math.min(this.maxHp, this.hp + Math.max(0, amount));
  }

  reset(): void {
    this.level = 1;
    this.hp = this.maxHp;
    this.state = 'waiting';
    this.x = MONSTER.portal.x + 0.5;
    this.y = MONSTER.portal.y + 0.5;
    this.targetIndex = null;
    this.path = [];
    this.attackTimer = 0;
    this.patrolTimer = 0;
    this.stunTimer = 0;
    this.spawnTimer = 0;
    this.hitFlash = 0;
    this.facing = 'down';
  }
}
