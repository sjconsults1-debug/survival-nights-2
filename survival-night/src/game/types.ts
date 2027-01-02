import type { Enemy } from '../entities/Enemy';
import type { Player } from '../entities/Player';
import type { Effects } from '../systems/Effects';
import type { Projectile } from '../systems/CombatSystem';
import type { WaveDirector } from '../systems/WaveDirector';
import type { World, Cell } from './World';
import type { Difficulty } from './GameConfig';

export type NotificationKind = 'info' | 'danger' | 'good' | 'level';

/**
 * Everything a simulation system is allowed to touch. Note there is no single
 * `monster`: the horde is `enemies`, and production systems iterate it.
 */
export interface MatchContext {
  readonly world: World;
  readonly players: Player[];
  readonly enemies: Enemy[];
  readonly waves: WaveDirector;
  readonly projectiles: Projectile[];
  readonly effects: Effects;
  /** Seconds since the campaign started. */
  readonly time: number;
  /** Current campaign night (1-15). */
  readonly night: number;
  /** Where enemies enter and flee to. */
  readonly portal: Cell;
  readonly difficulty: Difficulty;
  notify(text: string, kind?: NotificationKind): void;
  awardShards(player: Player, amount: number): void;
  eliminate(player: Player, cause: string): void;
  /** Pay out a kill exactly once (reward, counters, boss bookkeeping). */
  killEnemy(enemy: Enemy, killer: Player | null): void;
}

export interface ActionResult {
  ok: boolean;
  reason?: string;
  message?: string;
}
