import type { DreamHunter } from '../entities/DreamHunter';
import type { Player } from '../entities/Player';
import type { Effects } from '../systems/Effects';
import type { World } from './World';
import type { Difficulty } from './GameConfig';

export type NotificationKind = 'info' | 'danger' | 'good' | 'level';

export interface MatchContext {
  readonly world: World;
  readonly players: Player[];
  readonly monster: DreamHunter;
  readonly effects: Effects;
  /** Seconds since the match started. */
  readonly time: number;
  /** How many Dream Hunters have been felled this match. */
  monstersFelled: number;
  /** Skill level the five bots are playing at. */
  readonly difficulty: Difficulty;
  notify(text: string, kind?: NotificationKind): void;
  awardShards(player: Player, amount: number): void;
  eliminate(player: Player, cause: string): void;
}

export interface ActionResult {
  ok: boolean;
  reason?: string;
  message?: string;
}
