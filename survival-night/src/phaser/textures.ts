/**
 * Static texture bakery.
 *
 * Everything the game shows is painted at boot into canvases and registered as
 * Phaser textures: the mansion background, both spritesheets, beds, doors and
 * every building/level. Nothing is fetched, so the game is fully offline.
 */

import * as Phaser from 'phaser';
import { BED_LEVELS, TILE, TOWERS, type TowerId } from '../game/GameConfig';
import type { World } from '../game/World';
import { paintBedSprite, paintBuildingSprite, paintDoorSprite, paintMansion } from '../render/paint';
import { createSheetCanvas, hunterSheetSize, paintHunterSheet, paintSurvivorSheet, survivorSheetSize } from './sheets';
import { HUNTER_CELL, HUNTER_SHEET_KEY, SURVIVOR_CELL, survivorSheetKey } from './anim-map';
import type { Door } from '../entities/Door';
import type { Building } from '../entities/Building';
import type { Ctx2D } from '../render/draw';

export const MANSION_TEXTURE = 'mansion';

/** Recovers the canvas behind a recording 2D context. */
function canvasFrom(ctx: Ctx2D): HTMLCanvasElement {
  return (ctx as unknown as CanvasRenderingContext2D).canvas;
}

/** Draws `paint` into a transparent canvas and hands it to Phaser. */
function bake(
  scene: Phaser.Scene,
  key: string,
  width: number,
  height: number,
  paint: (ctx: Ctx2D) => void,
): void {
  if (scene.textures.exists(key)) scene.textures.remove(key);
  const { ctx } = createSheetCanvas(width, height);
  paint(ctx);
  scene.textures.addCanvas(key, canvasFrom(ctx));
}

export function bakeMansion(scene: Phaser.Scene, world: World, lowQuality: boolean): void {
  const width = world.cols * TILE;
  const height = world.rows * TILE;
  bake(scene, MANSION_TEXTURE, width, height, (ctx) => {
    paintMansion(ctx, world, 0.7, lowQuality);
  });
}

/**
 * Registers a sheet canvas with one numerically-named frame per grid cell, which
 * is exactly the indexing `anims.generateFrameNumbers({ start, end })` expects.
 */
function addSheetFrames(
  scene: Phaser.Scene,
  key: string,
  canvas: HTMLCanvasElement,
  cellWidth: number,
  cellHeight: number,
): void {
  if (scene.textures.exists(key)) scene.textures.remove(key);
  const texture = scene.textures.addCanvas(key, canvas);
  if (!texture) throw new Error(`Could not register texture ${key}`);
  const columns = Math.floor(canvas.width / cellWidth);
  const rows = Math.floor(canvas.height / cellHeight);
  let index = 0;
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      texture.add(index, 0, column * cellWidth, row * cellHeight, cellWidth, cellHeight);
      index += 1;
    }
  }
}

export function bakeActorSheets(scene: Phaser.Scene): void {
  const survivor = survivorSheetSize();
  for (let index = 0; index < 6; index++) {
    const key = survivorSheetKey(index);
    const { ctx } = createSheetCanvas(survivor.width, survivor.height);
    paintSurvivorSheet(ctx, index);
    addSheetFrames(scene, key, canvasFrom(ctx), SURVIVOR_CELL.width, SURVIVOR_CELL.height);
  }

  const hunter = hunterSheetSize();
  const hunterCanvas = createSheetCanvas(hunter.width, hunter.height);
  paintHunterSheet(hunterCanvas.ctx);
  addSheetFrames(scene, HUNTER_SHEET_KEY, canvasFrom(hunterCanvas.ctx), HUNTER_CELL.width, HUNTER_CELL.height);
}

const BED_TILE = 42;
const BED_TEXTURE_HEIGHT = 52;

export function bedTextureKey(level: number): string {
  return `bed-${level}`;
}

export function bakeBedTextures(scene: Phaser.Scene): void {
  BED_LEVELS.forEach((_, index) => {
    const level = index + 1;
    bake(scene, bedTextureKey(level), BED_TILE, BED_TEXTURE_HEIGHT, (ctx) => {
      paintBedSprite(ctx, level, 2, 10, BED_TILE - 4, BED_TILE);
    });
  });
}

const DOOR_TILE_HEIGHT = TILE + 8;

export function doorTextureKey(level: number, state: 'intact' | 'damaged' | 'broken'): string {
  return `door-${level}-${state}`;
}

export function bakeDoorTextures(scene: Phaser.Scene): void {
  for (let level = 1; level <= 5; level++) {
    for (const state of ['intact', 'damaged', 'broken'] as const) {
      const width = TILE * 2 + 6;
      bake(scene, doorTextureKey(level, state), width, DOOR_TILE_HEIGHT, (ctx) => {
        // The door painter only reads these fields, so a literal stands in for
        // a real Door while the texture is baked.
        const door = {
          alive: state !== 'broken',
          hpRatio: state === 'damaged' ? 0.32 : 1,
          hp: state === 'damaged' ? 160 : 500,
          maxHp: 500,
          level,
        } as unknown as Door;
        paintDoorSprite(ctx, door, {
          x: 3,
          y: 4,
          cells: 2,
          clock: 0,
          shielded: false,
          canUpgrade: false,
        });
      });
    }
  }
}

const BUILDING_TILE = 46;

export function buildingTextureKey(type: TowerId, level: number): string {
  return `building-${type}-${level}`;
}

export function bakeBuildingTextures(scene: Phaser.Scene): void {
  for (const type of Object.keys(TOWERS) as TowerId[]) {
    for (let level = 1; level <= 3; level++) {
      bake(scene, buildingTextureKey(type, level), BUILDING_TILE, BUILDING_TILE, (ctx) => {
        const stub = {
          type,
          level,
          aim: 0,
          fireFlash: 0,
          flash: 0,
          seed: 0,
          def: TOWERS[type],
          isTurret: TOWERS[type].levels[0].damage > 0 && TOWERS[type].levels[0].range > 0,
        } as unknown as Building;
        paintBuildingSprite(ctx, stub, 8, 12, 0);
      });
    }
  }
}

/** A soft radial light used for sconces, the Moon well and the hunter's aura. */
/** Small flame used by the animated wall sconces. */
export const TORCH_TEXTURE = 'torch';
/** Soft pellet used by turret projectiles. */
export const PELLET_TEXTURE = 'pellet';

export function bakeTorchTexture(scene: Phaser.Scene): void {
  bake(scene, TORCH_TEXTURE, 12, 16, (ctx) => {
    const gradient = ctx.createRadialGradient(6, 8, 1, 6, 8, 7);
    gradient.addColorStop(0, 'rgba(255, 246, 214, 0.95)');
    gradient.addColorStop(0.45, 'rgba(255, 190, 96, 0.85)');
    gradient.addColorStop(1, 'rgba(224, 96, 42, 0)');
    ctx.fillStyle = gradient;
    ctx.beginPath();
    ctx.moveTo(6, 0);
    ctx.quadraticCurveTo(12, 8, 6, 15);
    ctx.quadraticCurveTo(0, 8, 6, 0);
    ctx.fill();
  });
}

export function bakePelletTexture(scene: Phaser.Scene): void {
  bake(scene, PELLET_TEXTURE, 8, 8, (ctx) => {
    const gradient = ctx.createRadialGradient(4, 4, 0.5, 4, 4, 4);
    gradient.addColorStop(0, 'rgba(255, 250, 226, 1)');
    gradient.addColorStop(0.6, 'rgba(255, 214, 138, 0.9)');
    gradient.addColorStop(1, 'rgba(255, 180, 90, 0)');
    ctx.fillStyle = gradient;
    ctx.beginPath();
    ctx.arc(4, 4, 4, 0, Math.PI * 2);
    ctx.fill();
  });
}

export function bakeGlowTexture(scene: Phaser.Scene): void {
  const size = 128;
  bake(scene, 'glow', size, size, (ctx) => {
    const gradient = ctx.createRadialGradient(size / 2, size / 2, 2, size / 2, size / 2, size / 2);
    gradient.addColorStop(0, 'rgba(255, 220, 160, 0.55)');
    gradient.addColorStop(0.55, 'rgba(255, 190, 120, 0.18)');
    gradient.addColorStop(1, 'rgba(255, 170, 90, 0)');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, size, size);
  });
}
