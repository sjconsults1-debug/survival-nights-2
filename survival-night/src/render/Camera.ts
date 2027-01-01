import { CAMERA, TILE, VIEW } from '../game/GameConfig';
import type { World } from '../game/World';

/** Fixed top-down camera that follows the player without ever rotating. */
export class Camera {
  x = 0;
  y = 0;

  constructor(readonly world: World) {}

  get halfWidthTiles(): number {
    return VIEW.width / 2 / TILE;
  }

  get halfHeightTiles(): number {
    return VIEW.height / 2 / TILE;
  }

  clamp(): void {
    const halfW = this.halfWidthTiles;
    const halfH = this.halfHeightTiles;
    this.x = this.world.cols * 0.5 < halfW ? this.world.cols * 0.5 : Math.min(this.world.cols - halfW, Math.max(halfW, this.x));
    this.y = this.world.rows * 0.5 < halfH ? this.world.rows * 0.5 : Math.min(this.world.rows - halfH, Math.max(halfH, this.y));
  }

  snapTo(target: { x: number; y: number }): void {
    this.x = target.x;
    this.y = target.y + CAMERA.offsetY / TILE;
    this.clamp();
  }

  follow(target: { x: number; y: number }, dt: number): void {
    const k = 1 - Math.exp(-CAMERA.smoothing * Math.max(0, Math.min(0.25, dt)));
    this.x += (target.x - this.x) * k;
    this.y += (target.y + CAMERA.offsetY / TILE - this.y) * k;
    this.clamp();
  }

  worldToScreen(wx: number, wy: number): { x: number; y: number } {
    return {
      x: (wx - this.x) * TILE + VIEW.width / 2,
      y: (wy - this.y) * TILE + VIEW.height / 2,
    };
  }

  screenToWorld(sx: number, sy: number): { x: number; y: number } {
    return {
      x: (sx - VIEW.width / 2) / TILE + this.x,
      y: (sy - VIEW.height / 2) / TILE + this.y,
    };
  }

  visibleBounds(): { x0: number; y0: number; x1: number; y1: number } {
    const topLeft = this.screenToWorld(0, 0);
    const bottomRight = this.screenToWorld(VIEW.width, VIEW.height);
    return {
      x0: Math.max(0, Math.floor(topLeft.x) - 1),
      y0: Math.max(0, Math.floor(topLeft.y) - 1),
      x1: Math.min(this.world.cols - 1, Math.ceil(bottomRight.x) + 1),
      y1: Math.min(this.world.rows - 1, Math.ceil(bottomRight.y) + 1),
    };
  }
}
