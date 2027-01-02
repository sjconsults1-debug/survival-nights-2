import * as Phaser from 'phaser';
import {
  bakeActorSheets,
  bakeBedTextures,
  bakeBuildingTextures,
  bakeDoorTextures,
  bakeGlowTexture,
  bakeMansion,
  bakePelletTexture,
  bakeTorchTexture,
} from './textures';
import { animKey, animPlan, frameRange } from './anim-map';
import type { GameRuntime } from './runtime';

/**
 * Boot: paint every texture and register every animation, then hand over to
 * the play scene. All assets are generated here, so nothing is downloaded.
 */
export class BootScene extends Phaser.Scene {
  constructor(private readonly runtime: GameRuntime) {
    super('BootScene');
  }

  create(): void {
    const match = this.runtime.match;
    bakeMansion(this, match.world, this.runtime.isLowQuality());
    bakeActorSheets(this);
    bakeBedTextures(this);
    bakeDoorTextures(this);
    bakeBuildingTextures(this);
    bakeGlowTexture(this);
    bakeTorchTexture(this);
    bakePelletTexture(this);

    // one Phaser animation per sheet row: frame indices come from the layout
    for (const { sheetKey, row, rowIndex } of animPlan()) {
      const key = animKey(sheetKey, row.name);
      if (this.anims.exists(key)) continue;
      const range = frameRange(rowIndex, row);
      this.anims.create({
        key,
        frames: this.anims.generateFrameNumbers(sheetKey, { start: range.start, end: range.end }),
        frameRate: row.fps,
        repeat: row.loop ? -1 : 0,
      });
    }

    this.scene.start('PlayScene');
  }
}
