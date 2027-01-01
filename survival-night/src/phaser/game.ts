import * as Phaser from 'phaser';
import { BootScene } from './BootScene';
import { PlayScene } from './PlayScene';
import type { GameRuntime } from './runtime';
import { VIEW } from '../game/GameConfig';

/**
 * Creates the Phaser 3 game.
 *
 * - `Phaser.AUTO` picks WebGL when the machine supports it and falls back to
 *   the canvas renderer on old hardware (spec: i5-2400 / Intel HD, 60 FPS).
 * - The logical size matches the CSS stage (420×760), so a tile is 30 px and the
 *   camera shows the same 14×25-tile window the simulation was tuned for.
 * - `Scale.FIT` keeps the portrait viewport intact on any window size and is
 *   the hook a mobile build would use for full-screen/orientation handling.
 */
export function createGame(parent: HTMLElement, runtime: GameRuntime): Phaser.Game {
  const config: Phaser.Types.Core.GameConfig = {
    type: Phaser.AUTO,
    parent,
    width: VIEW.width,
    height: VIEW.height,
    backgroundColor: '#06070a',
    transparent: false,
    antialias: true,
    roundPixels: true,
    disableContextMenu: true,
    scale: {
      mode: Phaser.Scale.FIT,
      autoCenter: Phaser.Scale.CENTER_BOTH,
      width: VIEW.width,
      height: VIEW.height,
    },
    render: {
      powerPreference: 'high-performance',
      antialias: true,
      pixelArt: false,
    },
    fps: {
      target: 60,
      forceSetTimeOut: false,
    },
    input: {
      activePointers: 2,
    },
    scene: [new BootScene(runtime), new PlayScene(runtime)],
  };

  return new Phaser.Game(config);
}
