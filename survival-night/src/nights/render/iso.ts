/**
 * Isometric projection and the ground painters.
 *
 * 2.5D: the floor, walls and scenery are projected onto a single baked canvas
 * (one draw call, no per-tile sprites), while characters, loot and structures
 * live on top as depth-sorted sprites. That is what keeps a 44×44 map at 60 fps.
 */

import type { ModeId } from '../core/storage';
import type { Prop, TileKind, WorldMap } from '../sim/worldgen';

export const TILE_W = 64;
export const TILE_H = 32;
/** How tall an isometric block (wall, crate) is drawn. */
export const BLOCK_H = 30;

export interface IsoBounds {
  width: number;
  height: number;
  offsetX: number;
  offsetY: number;
}

export function isoBounds(world: { w: number; h: number }): IsoBounds {
  return {
    width: (world.w + world.h) * (TILE_W / 2),
    height: (world.w + world.h) * (TILE_H / 2) + BLOCK_H * 4,
    offsetX: (world.h * TILE_W) / 2,
    offsetY: BLOCK_H * 2,
  };
}

/** World tiles → pixel position of the tile's top vertex. */
export function isoToScreen(x: number, y: number, bounds: IsoBounds): { x: number; y: number } {
  return {
    x: (x - y) * (TILE_W / 2) + bounds.offsetX,
    y: (x + y) * (TILE_H / 2) + bounds.offsetY,
  };
}

/** Pixel → world tiles (inverse of `isoToScreen`). */
export function screenToIso(px: number, py: number, bounds: IsoBounds): { x: number; y: number } {
  const dx = px - bounds.offsetX;
  const dy = py - bounds.offsetY;
  return {
    x: dx / TILE_W + dy / TILE_H,
    y: dy / TILE_H - dx / TILE_W,
  };
}

/** Painter-friendly subset of Canvas2D (SvgCanvas satisfies it in tests). */
export type Ctx2D = CanvasRenderingContext2D;

/** Deterministic 0..1 noise from integer coordinates. */
export function hash2(x: number, y: number, seed = 0): number {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1274126177);
  h = (h ^ (h >>> 13)) * 1274126177;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function diamond(ctx: Ctx2D, sx: number, sy: number, w = TILE_W, h = TILE_H): void {
  ctx.beginPath();
  ctx.moveTo(sx, sy);
  ctx.lineTo(sx + w / 2, sy + h / 2);
  ctx.lineTo(sx, sy + h);
  ctx.lineTo(sx - w / 2, sy + h / 2);
  ctx.closePath();
}

const PALETTE: Record<TileKind, [string, string]> = {
  ground: ['#232a26', '#2b332d'],
  grass: ['#2a3a2b', '#33462f'],
  road: ['#24262c', '#2b2e36'],
  floor: ['#2f2b2a', '#3a3431'],
  rubble: ['#282524', '#332d2a'],
  water: ['#1b2a33', '#213540'],
};

/** Floor tile with a little grain so large areas are not flat colour. */
export function paintTile(
  ctx: Ctx2D,
  sx: number,
  sy: number,
  kind: TileKind,
  x: number,
  y: number,
  seed = 0,
): void {
  const [dark, light] = PALETTE[kind];
  const noise = hash2(x, y, seed);
  ctx.fillStyle = noise > 0.5 ? light : dark;
  diamond(ctx, sx, sy);
  ctx.fill();

  // Moonlit rim on the two "upper" edges.
  ctx.strokeStyle = 'rgba(150, 190, 210, 0.06)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(sx, sy);
  ctx.lineTo(sx - TILE_W / 2, sy + TILE_H / 2);
  ctx.stroke();

  if (kind === 'road') {
    ctx.fillStyle = 'rgba(220, 200, 130, 0.06)';
    if ((x + y) % 6 === 0) {
      ctx.fillRect(sx - 6, sy + TILE_H / 2 - 1, 12, 2);
    }
  } else if (kind === 'grass') {
    ctx.fillStyle = 'rgba(120, 170, 110, 0.10)';
    for (let i = 0; i < 3; i++) {
      const n = hash2(x * 3 + i, y * 5 + i, seed + 3);
      ctx.fillRect(sx - 8 + n * 16, sy + 6 + n * 8, 2, 3);
    }
  } else if (kind === 'rubble') {
    ctx.fillStyle = 'rgba(190, 180, 170, 0.07)';
    const n = hash2(x, y, seed + 7);
    ctx.fillRect(sx - 10 + n * 14, sy + 8 + n * 6, 5, 3);
  } else if (kind === 'floor') {
    ctx.strokeStyle = 'rgba(12, 10, 10, 0.35)';
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(sx + TILE_W / 2, sy + TILE_H / 2);
    ctx.stroke();
  }
}

/** Extruded isometric block: used for walls, crates and barrels. */
function block(ctx: Ctx2D, sx: number, sy: number, height: number, top: string, left: string, right: string): void {
  const w = TILE_W;
  const h = TILE_H;
  // top face
  ctx.fillStyle = top;
  diamond(ctx, sx, sy - height);
  ctx.fill();
  // left face
  ctx.fillStyle = left;
  ctx.beginPath();
  ctx.moveTo(sx - w / 2, sy - height + h / 2);
  ctx.lineTo(sx, sy - height + h);
  ctx.lineTo(sx, sy + h);
  ctx.lineTo(sx - w / 2, sy + h / 2);
  ctx.closePath();
  ctx.fill();
  // right face
  ctx.fillStyle = right;
  ctx.beginPath();
  ctx.moveTo(sx + w / 2, sy - height + h / 2);
  ctx.lineTo(sx, sy - height + h);
  ctx.lineTo(sx, sy + h);
  ctx.lineTo(sx + w / 2, sy + h / 2);
  ctx.closePath();
  ctx.fill();
}

/** Contact shadow under a prop (ellipse on the tile plane). */
export function paintShadow(ctx: Ctx2D, sx: number, sy: number, radius: number, alpha = 0.35): void {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = '#000';
  ctx.beginPath();
  ctx.ellipse(sx, sy + TILE_H / 2, radius, radius * 0.5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/** Scenery. Everything here is painted once into the ground bake. */
export function paintProp(ctx: Ctx2D, sx: number, sy: number, prop: Prop, seed = 0): void {
  const baseY = sy + TILE_H / 2;
  switch (prop.kind) {
    case 'wall': {
      // Ruined concrete: lit top, cool moonlit left face, dark right face.
      block(ctx, sx, sy, BLOCK_H * 1.9, '#4a4c55', '#30323a', '#22232a');
      ctx.fillStyle = 'rgba(150, 190, 200, 0.10)';
      ctx.fillRect(sx - 10, sy - BLOCK_H * 1.9 + 6, 20, 2);
      // Cracks and missing chunks along the base.
      ctx.strokeStyle = 'rgba(10, 12, 16, 0.5)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(sx - 18, sy + 2);
      ctx.lineTo(sx - 12, sy + 10);
      ctx.lineTo(sx - 2, sy + 14);
      ctx.stroke();
      break;
    }
    case 'tree':
    case 'pine': {
      paintShadow(ctx, sx, sy, 16 * prop.scale);
      ctx.fillStyle = '#3b2f24';
      ctx.fillRect(sx - 3, baseY - 26, 6, 26);
      const layers = prop.kind === 'pine' ? 3 : 2;
      for (let i = 0; i < layers; i++) {
        const size = (34 - i * 8) * prop.scale;
        ctx.fillStyle = i % 2 === 0 ? '#1f3a2a' : '#264734';
        ctx.beginPath();
        if (prop.kind === 'pine') {
          ctx.moveTo(sx, baseY - 40 - i * 16);
          ctx.lineTo(sx + size / 2, baseY - 14 - i * 16);
          ctx.lineTo(sx - size / 2, baseY - 14 - i * 16);
        } else {
          ctx.ellipse(sx, baseY - 34 - i * 12, size / 2, size / 3, 0, 0, Math.PI * 2);
        }
        ctx.closePath();
        ctx.fill();
      }
      ctx.fillStyle = 'rgba(160, 210, 200, 0.10)';
      ctx.beginPath();
      ctx.ellipse(sx - 6, baseY - 44, 10, 6, 0, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'rock': {
      paintShadow(ctx, sx, sy, 18 * prop.scale);
      ctx.fillStyle = '#3a3a3d';
      ctx.beginPath();
      ctx.moveTo(sx - 19, baseY - 2);
      ctx.lineTo(sx - 11, baseY - 27);
      ctx.lineTo(sx + 8, baseY - 30);
      ctx.lineTo(sx + 19, baseY - 8);
      ctx.lineTo(sx + 11, baseY);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = 'rgba(190, 200, 210, 0.12)';
      ctx.beginPath();
      ctx.moveTo(sx - 6, baseY - 17);
      ctx.lineTo(sx + 4, baseY - 19);
      ctx.lineTo(sx + 2, baseY - 12);
      ctx.closePath();
      ctx.fill();
      break;
    }
    case 'car': {
      paintShadow(ctx, sx, sy, 26);
      block(ctx, sx, sy, 20, '#553a3b', '#372526', '#291d1d');
      // cabin
      ctx.fillStyle = '#6a4546';
      diamond(ctx, sx, sy - 34, TILE_W * 0.62, TILE_H * 0.62);
      ctx.fill();
      ctx.fillStyle = 'rgba(150, 195, 215, 0.20)';
      diamond(ctx, sx, sy - 40, TILE_W * 0.42, TILE_H * 0.42);
      ctx.fill();
      break;
    }
    case 'crate': {
      paintShadow(ctx, sx, sy, 15);
      block(ctx, sx, sy, 24, '#6b5338', '#4a3a26', '#3a2d1e');
      ctx.strokeStyle = 'rgba(0,0,0,0.35)';
      ctx.beginPath();
      ctx.moveTo(sx - 12, sy - 10);
      ctx.lineTo(sx + 12, sy - 2);
      ctx.stroke();
      break;
    }
    case 'barrel': {
      paintShadow(ctx, sx, sy, 14);
      ctx.fillStyle = '#2f4049';
      ctx.fillRect(sx - 12, baseY - 32, 24, 32);
      ctx.fillStyle = '#54707c';
      ctx.beginPath();
      ctx.ellipse(sx, baseY - 32, 12, 5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(0,0,0,0.32)';
      ctx.fillRect(sx - 12, baseY - 23, 24, 4);
      ctx.fillRect(sx - 12, baseY - 12, 24, 4);
      // A little moonlit rim so barrels read as cylinders.
      ctx.fillStyle = 'rgba(170, 210, 225, 0.14)';
      ctx.fillRect(sx - 12, baseY - 32, 4, 32);
      break;
    }
    case 'lamp': {
      paintShadow(ctx, sx, sy, 8, 0.25);
      ctx.fillStyle = '#2b2f36';
      ctx.fillRect(sx - 2, baseY - 44, 4, 44);
      ctx.fillStyle = 'rgba(255, 214, 140, 0.20)';
      ctx.beginPath();
      ctx.ellipse(sx, baseY - 46, 16, 8, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffd68c';
      ctx.beginPath();
      ctx.ellipse(sx, baseY - 46, 4, 3, 0, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'fence': {
      paintShadow(ctx, sx, sy, 16, 0.2);
      ctx.strokeStyle = '#443a35';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(sx - 16, baseY - 10);
      ctx.lineTo(sx + 16, baseY - 22);
      ctx.moveTo(sx - 16, baseY - 18);
      ctx.lineTo(sx + 16, baseY - 30);
      ctx.stroke();
      break;
    }
    case 'supply': {
      paintShadow(ctx, sx, sy, 16, 0.3);
      block(ctx, sx, sy, 26, '#7a5f36', '#523f23', '#41301a');
      ctx.fillStyle = '#d8b45a';
      ctx.fillRect(sx - 6, sy - 16, 12, 3);
      ctx.fillStyle = 'rgba(255, 236, 160, 0.55)';
      ctx.beginPath();
      ctx.arc(sx, sy - 26, 3, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    default:
      break;
  }
  void seed;
}

export interface GroundOptions {
  quality?: 'high' | 'low';
}

/**
 * Paints the whole map into one canvas: floors, walls, scenery and static
 * shadows. Called once per run, so the per-frame cost is a single image.
 */
export function paintGround(ctx: Ctx2D, world: WorldMap, bounds: IsoBounds, options: GroundOptions = {}): void {
  const quality = options.quality ?? 'high';
  // Ambient base so the void outside the map is not pure black.
  ctx.fillStyle = '#0a0c10';
  ctx.fillRect(0, 0, bounds.width, bounds.height);

  // Painter's algorithm: far rows first so props occlude correctly.
  for (let sum = 0; sum <= world.w + world.h; sum++) {
    for (let x = 0; x < world.w; x++) {
      const y = sum - x;
      if (y < 0 || y >= world.h) continue;
      const tile = world.tiles[y * world.w + x] as TileKind;
      const { x: sx, y: sy } = isoToScreen(x, y, bounds);
      paintTile(ctx, sx, sy, tile, x, y, world.seed);
    }
  }

  const props = world.props.slice().sort((a, b) => a.x + a.y - (b.x + b.y));
  for (const prop of props) {
    const { x: sx, y: sy } = isoToScreen(prop.x, prop.y, bounds);
    if (quality === 'low' && (prop.kind === 'lamp' || prop.kind === 'fence')) continue;
    paintProp(ctx, sx, sy, prop, world.seed);
  }
}

/** Colour of the ambient light for a mode (used by the scene overlay). */
export function ambientTint(mode: ModeId): number {
  return mode === 'zombie' ? 0x1a2430 : mode === 'guard' ? 0x201c2c : 0x161d29;
}
