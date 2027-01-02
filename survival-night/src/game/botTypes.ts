/**
 * Bot runtime types. Kept dependency-free so both the entities and the AI can
 * import them without a cycle.
 */

import type { Cell } from './World';

/** The seven spec states plus UPGRADE_DOOR, which the reference UI also needs. */
export type BotState =
  | 'COLLECT_GOLD'
  | 'UPGRADE_BED'
  | 'UPGRADE_DOOR'
  | 'DEFEND_ROOM'
  | 'REPAIR_DOOR'
  | 'BUILD_DEFENSE'
  | 'ESCAPE_DANGER'
  | 'RECOVER';

export const BOT_STATE_ORDER: BotState[] = [
  'COLLECT_GOLD',
  'UPGRADE_BED',
  'UPGRADE_DOOR',
  'DEFEND_ROOM',
  'REPAIR_DOOR',
  'BUILD_DEFENSE',
  'ESCAPE_DANGER',
  'RECOVER',
];

/** What a bot does once it has walked to its goal. */
export type BotAction =
  | 'repair'
  | 'shield'
  | 'upgradeBed'
  | 'upgradeDoor'
  | 'build'
  | 'upgradeBuilding'
  | 'shop'
  | null;

/** Per-bot state machine + pathing state. Owned by `Player`, driven by `BotBrain`. */
export interface BotRuntime {
  state: BotState;
  /** Cell the bot wants to stand on for its current state. */
  goal: Cell | null;
  /** Remaining A* route (excluding the cell it is standing on). */
  path: Cell[];
  /** Seconds spent in the current state. */
  stateTimer: number;
  /** Seconds without making progress towards the goal. */
  stuckTimer: number;
  /** Sampling window for the stuck detector. */
  sampleTimer: number;
  lastX: number;
  lastY: number;
  /** True when the bot has reached its goal (or has none). */
  arrived: boolean;
  /** Consecutive failed route plans. */
  planFailures: number;
  /** Action to run when the goal is reached. */
  pending: BotAction;
  pendingTower: string | null;
  pendingCell: Cell | null;
  pendingBuildingId: number | null;
  /** How many times this bot has changed state (test/diagnostic hook). */
  transitions: number;
  /** Last reason it entered RECOVER, for diagnostics. */
  lastRecovery: string | null;
}

export function createBotRuntime(x: number, y: number): BotRuntime {
  return {
    state: 'COLLECT_GOLD',
    goal: null,
    path: [],
    stateTimer: 0,
    stuckTimer: 0,
    sampleTimer: 0,
    lastX: x,
    lastY: y,
    arrived: true,
    planFailures: 0,
    pending: null,
    pendingTower: null,
    pendingCell: null,
    pendingBuildingId: null,
    transitions: 0,
    lastRecovery: null,
  };
}
