/**
 * Phaser runtime contract.
 *
 * `main.ts` owns the match, the DOM HUD and the input handling; the Phaser
 * scenes only render and forward input. Keeping the interface tiny means the
 * simulation stays testable in Node without a browser or a canvas.
 */

import type { Match } from '../game/Match';

export interface GameRuntime {
  /** The live match the scene renders. */
  readonly match: Match;
  /** Advances the simulation by `dt` seconds (already respects pause). */
  tick(dt: number): void;
  /** True while the simulation is frozen (lobby, pause overlay, result). */
  isPaused(): boolean;
  /** Quality setting from the options panel; `low` skips glow effects. */
  isLowQuality(): boolean;
  /** A click/tap on the world at the given tile coordinates. */
  onTileClick(x: number, y: number, button: number): void;
  /** Pointer released: stops a click-drag route. */
  onTileRelease?(): void;
  /** Pointer moved while held: drag-steers the walk route. */
  onTileDrag?(x: number, y: number): void;
  /** Pointer moved over the world (tile coordinates), or null when it leaves. */
  onTileHover(x: number | null, y: number | null): void;
  /** Camera follow target changed (used by the minimap-free HUD, if any). */
  onCameraMove?(x: number, y: number): void;
  /** Fired once the scene is live so the DOM can hide the loading screen. */
  onReady?(): void;
}
