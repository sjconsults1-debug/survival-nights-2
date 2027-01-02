/**
 * The mansion's painters.
 *
 * Everything the game shows is drawn with Canvas 2D primitives, and every
 * painter in this file is renderer-agnostic: the Phaser scenes bake these into
 * textures, and the headless preview tool (`tools/preview.ts`) draws them into
 * an SVG recorder. One source of art, two consumers — the sheets and the game
 * cannot drift apart.
 */

import { PALETTE, TILE } from '../game/GameConfig';
import type { World, RoomDef } from '../game/World';
import type { Building } from '../entities/Building';
import type { Door } from '../entities/Door';
import { bar, OUTLINE, glow, label, roundedRect, type Ctx2D } from './draw';

/** Stable per-tile noise so floor stains never flicker between frames. */
function hash(x: number, y: number): number {
  const h = (x * 73856093) ^ (y * 19349663);
  return ((h >>> 0) % 1000) / 1000;
}

/** One map tile: floor, wall or the void outside the mansion. */
export function paintTile(ctx: Ctx2D, world: World, x: number, y: number, sx: number, sy: number): void {
  const tile = world.tileAt(x, y);
  if (!tile) return;
  if (tile === 'void') {
    const shade = hash(x, y);
    ctx.fillStyle = shade > 0.72 ? '#0e1014' : '#0a0c10';
    ctx.fillRect(sx, sy, TILE + 0.5, TILE + 0.5);
    ctx.strokeStyle = 'rgba(0,0,0,0.85)';
    ctx.lineWidth = 1;
    ctx.strokeRect(sx + 0.5, sy + 0.5, TILE, TILE);
    return;
  }
  const room = world.roomOf(x, y);
  const inHall = world.isHall(x, y);
  const variation = hash(x, y);

  if (tile === 'wall') {
    ctx.fillStyle = variation > 0.5 ? PALETTE.wall : PALETTE.wallTop;
    ctx.fillRect(sx, sy, TILE + 0.5, TILE + 0.5);
    ctx.fillStyle = 'rgba(255,255,255,0.045)';
    ctx.fillRect(sx + 1, sy + 1, TILE - 2, 3);
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fillRect(sx + 1, sy + TILE - 4, TILE - 2, 3);
    ctx.strokeStyle = 'rgba(0,0,0,0.55)';
    ctx.lineWidth = 1;
    ctx.strokeRect(sx + 0.5, sy + 0.5, TILE, TILE);
    return;
  }

  let colour: string = PALETTE.corridor;
  if (room) colour = (x + y) % 2 === 0 ? PALETTE.roomFloor : PALETTE.roomFloorAlt;
  else if (inHall) colour = (x + y) % 2 === 0 ? PALETTE.corridor : PALETTE.corridorAlt;
  ctx.fillStyle = colour;
  ctx.fillRect(sx, sy, TILE + 0.5, TILE + 0.5);
  ctx.strokeStyle = 'rgba(0,0,0,0.28)';
  ctx.lineWidth = 1;
  ctx.strokeRect(sx + 0.5, sy + 0.5, TILE, TILE);
  // the occasional stained tile keeps the floor from reading as a flat grid
  if (variation > 0.86) {
    ctx.fillStyle = 'rgba(0,0,0,0.16)';
    ctx.fillRect(sx + 6, sy + 8, TILE - 14, TILE - 16);
  }
}

/** Dark stone border around a room plus its soft interior light. */
export function paintRoomTrim(ctx: Ctx2D, room: RoomDef, sx: number, sy: number): void {
  const w = room.rect.w * TILE;
  const h = room.rect.h * TILE;
  ctx.save();
  ctx.strokeStyle = 'rgba(6, 8, 10, 0.85)';
  ctx.lineWidth = 3;
  ctx.strokeRect(sx, sy, w, h);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.05)';
  ctx.lineWidth = 1;
  ctx.strokeRect(sx + 2.5, sy + 2.5, w - 5, h - 5);
  glow(ctx, sx + w / 2, sy + h / 2, Math.max(w, h) * 0.55, 'rgba(150, 210, 170, 0.14)', 0.45);
  ctx.restore();
}

/**
 * Sconce positions for one room, in tile units.
 *
 * Shared by the mansion painter (which bakes the brackets and light pools) and
 * the Phaser scene (which animates a flame on each one), so the animated flames
 * always sit exactly on their painted brackets.
 */
export function roomSconces(room: { rect: { x: number; y: number; w: number } }): { x: number; y: number }[] {
  return [2, Math.floor(room.rect.w / 2), room.rect.w - 3].map((offset) => ({
    x: room.rect.x + offset,
    y: room.rect.y - 0.35,
  }));
}

/** Rug, wall sconces and cobwebs: the mansion should feel lived in. */
export function paintRoomDecor(
  ctx: Ctx2D,
  room: RoomDef,
  sx: number,
  sy: number,
  clock: number,
  low = false,
): void {
  const r = room.rect;
  const carpet = { x: r.x + 3, y: r.y + 3, w: Math.min(9, r.w - 6), h: Math.min(5, r.h - 6) };
  const carpetScreen = { x: sx + (carpet.x - r.x) * TILE, y: sy + (carpet.y - r.y) * TILE };
  ctx.save();
  ctx.fillStyle = 'rgba(64, 32, 34, 0.55)';
  roundedRect(ctx, carpetScreen.x, carpetScreen.y, carpet.w * TILE, carpet.h * TILE, 5);
  ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.5)';
  ctx.lineWidth = 1.6;
  ctx.stroke();
  ctx.strokeStyle = 'rgba(196, 154, 96, 0.22)';
  ctx.lineWidth = 1;
  roundedRect(ctx, carpetScreen.x + 5, carpetScreen.y + 5, carpet.w * TILE - 10, carpet.h * TILE - 10, 3);
  ctx.stroke();

  // wall sconces along the top wall, each with a warm pool of light
  for (const sconce of roomSconces(room)) {
    const offset = sconce.x - room.rect.x;
    const screen = { x: sx + offset * TILE, y: sy - 0.35 * TILE };
    if (!low) glow(ctx, screen.x, screen.y + 6, 44, 'rgba(255, 176, 96, 0.32)', 0.5);
    ctx.fillStyle = '#241c14';
    ctx.fillRect(screen.x - 2.5, screen.y + 2, 5, 9);
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 1;
    ctx.strokeRect(screen.x - 2.5, screen.y + 2, 5, 9);
    const flicker = 0.75 + Math.sin(clock * 7 + offset) * 0.25;
    ctx.fillStyle = `rgba(255, 196, 110, ${0.75 + flicker * 0.2})`;
    ctx.beginPath();
    ctx.arc(screen.x, screen.y + 1, 2.6, 0, Math.PI * 2);
    ctx.fill();
  }

  if (!low) {
    // cobwebs in the top-left corner
    ctx.strokeStyle = 'rgba(220, 224, 226, 0.16)';
    ctx.lineWidth = 1;
    for (let i = 1; i <= 3; i++) {
      ctx.beginPath();
      ctx.arc(sx, sy, i * 7, 0, Math.PI / 2);
      ctx.stroke();
    }
  }
  ctx.restore();
}

/**
 * Bed progression art. Each level gets a distinct silhouette so the player can
 * read the upgrade without opening the panel (spec §7).
 */
export function paintBedSprite(ctx: Ctx2D, level: number, x: number, y: number, w: number, h: number): void {
  const outline = (width = 1.6): void => {
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = width;
    ctx.stroke();
  };
  const clamped = Math.max(1, Math.min(6, Math.round(level)));

  // legs / posts behind the mattress
  if (clamped === 1) {
    ctx.fillStyle = '#3a2a1c';
    roundedRect(ctx, x + 1, y + h * 0.2, w - 2, h * 0.8, 4);
    ctx.fill();
    outline(1.4);
  } else {
    ctx.fillStyle = clamped === 2 ? '#4b4a44' : clamped >= 5 ? '#5a4326' : '#4a3324';
    roundedRect(ctx, x + 1, y + 2, w - 2, h - 4, 3);
    ctx.fill();
    outline(1.6);
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.fillRect(x + 3, y + h - 4, 2.5, 3);
    ctx.fillRect(x + w - 5.5, y + h - 4, 2.5, 3);
  }

  // mattress
  const mattressTop = clamped === 1 ? y + h * 0.28 : y + 4;
  ctx.fillStyle = clamped === 1 ? '#8d8676' : clamped === 2 ? '#b9b4a6' : '#d9d2c2';
  roundedRect(ctx, x + 3, mattressTop, w - 6, h * 0.3, 3);
  ctx.fill();

  // quilt / blanket
  const quilt: Record<number, string> = {
    1: '#5c4a3c',
    2: '#6d6f6a',
    3: '#7a4340',
    4: '#3f5d7a',
    5: '#5a3f7a',
    6: '#7a5a20',
  };
  ctx.fillStyle = quilt[clamped];
  roundedRect(ctx, x + 3, mattressTop + h * 0.2, w - 6, h - (mattressTop - y) - h * 0.22 - 3, 3);
  ctx.fill();
  outline(1.2);

  // quilting stitches
  if (clamped >= 3) {
    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 1; i < 4; i++) {
      const qx = x + 3 + ((w - 6) / 4) * i;
      ctx.moveTo(qx, mattressTop + h * 0.22);
      ctx.lineTo(qx, y + h - 4);
    }
    ctx.stroke();
  }
  if (clamped === 3) {
    // torn corner
    ctx.fillStyle = '#241a14';
    ctx.beginPath();
    ctx.moveTo(x + w - 12, y + h - 5);
    ctx.lineTo(x + w - 4, y + h - 5);
    ctx.lineTo(x + w - 6, y + h - 14);
    ctx.closePath();
    ctx.fill();
  }
  if (clamped === 1) {
    // damp stains
    ctx.fillStyle = 'rgba(38, 44, 30, 0.5)';
    for (const [sx, sy, rx, ry] of [
      [0.4, 0.7, 0.2, 0.12],
      [0.7, 0.55, 0.12, 0.08],
    ]) {
      ctx.save();
      ctx.translate(x + w * sx, y + h * sy);
      ctx.scale(rx * w, ry * h);
      ctx.beginPath();
      ctx.arc(0, 0, 1, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  // pillows
  const pillows = clamped >= 4 ? 2 : clamped >= 2 ? 1 : 0;
  for (let i = 0; i < pillows; i++) {
    const pw = (w - 10) / 2 - (pillows === 2 ? 1 : 0);
    const px = x + 5 + i * (pw + 2);
    ctx.fillStyle = clamped >= 5 ? '#f2e6c8' : '#e6dfcf';
    roundedRect(ctx, px, y + 3, pillows === 2 ? pw : w - 10, h * 0.24, 3);
    ctx.fill();
    outline(1.1);
  }

  // headboard
  if (clamped >= 4) {
    ctx.fillStyle = clamped >= 5 ? '#7a5a2a' : '#5a3f2a';
    roundedRect(ctx, x + 1, y - 3, w - 2, 5, 2);
    ctx.fill();
    outline(1.2);
  }

  // canopy for the best beds
  if (clamped >= 5) {
    ctx.strokeStyle = clamped >= 6 ? '#e8c87a' : '#8a6a3a';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(x + 2, y - 3);
    ctx.lineTo(x + 2, y - 12);
    ctx.moveTo(x + w - 2, y - 3);
    ctx.lineTo(x + w - 2, y - 12);
    ctx.moveTo(x + 2, y - 12);
    ctx.lineTo(x + w - 2, y - 12);
    ctx.stroke();
    ctx.fillStyle = clamped >= 6 ? 'rgba(122, 90, 32, 0.72)' : 'rgba(90, 63, 122, 0.62)';
    ctx.beginPath();
    ctx.moveTo(x + 2, y - 12);
    ctx.quadraticCurveTo(x + w / 2, y - 4, x + w - 2, y - 12);
    ctx.closePath();
    ctx.fill();
  }

  // gold trim / crown on the top tiers
  if (clamped >= 5) {
    ctx.fillStyle = '#e8c87a';
    for (let i = 0; i < 3; i++) {
      const cx = x + w / 2 + (i - 1) * 5;
      ctx.beginPath();
      ctx.moveTo(cx - 2, y + h - 6);
      ctx.lineTo(cx, y + h - 10);
      ctx.lineTo(cx + 2, y + h - 6);
      ctx.closePath();
      ctx.fill();
    }
  }
}

/**
 * One room's door: intact, splintered, broken, shielded, with its HP bar.
 * `x`/`y` are the canvas position of the first door cell.
 */
export function paintDoorSprite(
  ctx: Ctx2D,
  door: Door,
  opts: { x: number; y: number; cells: number; clock: number; shielded: boolean; canUpgrade: boolean },
): void {
  const { x, y, w, clock, shielded, canUpgrade } = {
    x: opts.x,
    y: opts.y,
    w: TILE * opts.cells,
    clock: opts.clock,
    shielded: opts.shielded,
    canUpgrade: opts.canUpgrade,
  };
  ctx.save();
      
      const first = { x, y };
      
      const broke = !door.alive;
      const iron = door.level >= 2;

            if (broke) {
        ctx.globalAlpha = 0.55;
        ctx.fillStyle = '#2a1913';
        ctx.fillRect(first.x, first.y + 4, w, TILE - 8);
        ctx.strokeStyle = '#0c0807';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(first.x + 3, first.y + 6);
        ctx.lineTo(first.x + w - 4, first.y + TILE - 8);
        ctx.moveTo(first.x + w - 5, first.y + 7);
        ctx.lineTo(first.x + 4, first.y + TILE - 7);
        ctx.stroke();
      } else {
        ctx.fillStyle = iron ? '#4a5560' : '#5a3d24';
        roundedRect(ctx, first.x + 1, first.y + 2, w - 2, TILE - 4, 3);
        ctx.fill();
        ctx.strokeStyle = OUTLINE;
        ctx.lineWidth = 2;
        ctx.stroke();

        ctx.fillStyle = iron ? '#6b7885' : '#754f2f';
        for (let i = 1; i < 3; i++) {
          ctx.fillRect(first.x + (w / 3) * i, first.y + 3, 1.5, TILE - 6);
        }
        ctx.fillStyle = iron ? '#cfd8e2' : '#c9a35c';
        ctx.beginPath();
        ctx.arc(first.x + w - 7, first.y + TILE / 2, 2.2, 0, Math.PI * 2);
        ctx.fill();

        if (door.hpRatio < 0.4) {
          // splintered planks
          ctx.strokeStyle = 'rgba(0,0,0,0.75)';
          ctx.lineWidth = 1.3;
          ctx.beginPath();
          ctx.moveTo(first.x + 3, first.y + 4);
          ctx.lineTo(first.x + 9, first.y + TILE - 8);
          ctx.moveTo(first.x + w - 4, first.y + 5);
          ctx.lineTo(first.x + w - 10, first.y + TILE - 9);
          ctx.moveTo(first.x + w * 0.5, first.y + 6);
          ctx.lineTo(first.x + w * 0.42, first.y + TILE - 7);
          ctx.stroke();
        }

        if (shielded) {
          ctx.strokeStyle = `rgba(79, 157, 232, ${0.55 + Math.sin(clock * 6) * 0.2})`;
          ctx.lineWidth = 2.4;
          roundedRect(ctx, first.x - 2, first.y - 2, w + 4, TILE + 4, 5);
          ctx.stroke();
        }

        if (door.hp < door.maxHp) {
          bar(ctx, first.x + 2, first.y - 5, w - 4, 4, door.hpRatio, door.hpRatio > 0.4 ? '#7fd39b' : '#e0464b');
        }
        if (canUpgrade) {
          label(ctx, '^', first.x + w / 2, first.y + 9, PALETTE.green, 11);
        }
      }
  ctx.restore();
}

/** A single building sprite (turret, well, bench, tech) at canvas x/y. */
export function paintBuildingSprite(ctx: Ctx2D, building: Building, x: number, y: number, clock: number): void {
    const cx = x + TILE / 2;
    const cy = y + TILE / 2;
    const outline = (width = 1.8): void => {
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = width;
      ctx.stroke();
    };

    ctx.save();
    // shadow + stone plinth shared by every building
    ctx.fillStyle = 'rgba(0,0,0,0.38)';
    ctx.beginPath();
    ctx.arc(cx, y + TILE - 3, TILE * 0.36, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#34302a';
    roundedRect(ctx, x + 2, y + 6, TILE - 4, TILE - 10, 4);
    ctx.fill();
    outline(1.6);
    ctx.fillStyle = 'rgba(255,255,255,0.09)';
    ctx.fillRect(x + 4, y + 7.5, TILE - 8, 2);
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.fillRect(x + 4, y + TILE - 7, TILE - 8, 2);

    // sprites sit slightly larger than the plinth so they read at a glance
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(1.22, 1.22);
    ctx.translate(-cx, -cy);
    switch (building.type) {
      case 'ballista': {
        const recoil = building.fireFlash > 0 ? 3.4 : 0;
        // stone base + upright post stay put; the bow tracks its target
        ctx.fillStyle = '#8a5f38';
        roundedRect(ctx, cx - 9, cy - 1, 18, 10, 2.5);
        ctx.fill();
        outline(1.4);
        ctx.fillStyle = '#6b4a2e';
        ctx.fillRect(cx - 2.5, cy - 12, 5, 14);
        outline(1.2);

        ctx.save();
        ctx.translate(cx, cy - 11);
        ctx.rotate(building.aim + Math.PI / 2);
        ctx.translate(-recoil, 0);
        // bow limbs + string, drawn pointing "up" in local space
        ctx.strokeStyle = '#e8c27a';
        ctx.lineWidth = 3.4;
        ctx.beginPath();
        ctx.moveTo(-11, 2);
        ctx.quadraticCurveTo(0, -6, 11, 2);
        ctx.stroke();
        ctx.strokeStyle = 'rgba(232,226,210,0.85)';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(-11, 2);
        ctx.lineTo(11, 2);
        ctx.stroke();
        // bolt
        ctx.fillStyle = '#e8e2d2';
        ctx.fillRect(-1, -8, 2, 11);
        ctx.beginPath();
        ctx.moveTo(-3, -8);
        ctx.lineTo(0, -12);
        ctx.lineTo(3, -8);
        ctx.closePath();
        ctx.fill();
        if (building.fireFlash > 0) {
          ctx.globalAlpha = Math.min(1, building.fireFlash / 0.16);
          glow(ctx, 0, -14, 12, 'rgba(255, 226, 150, 0.85)', 0.6);
          ctx.globalAlpha = 1;
        }
        ctx.restore();
        levelPips(ctx, building, cx, y + TILE - 6);
        break;
      }
      case 'cannon': {
        ctx.fillStyle = '#3c424e';
        roundedRect(ctx, cx - 9, cy - 2, 18, 11, 3);
        ctx.fill();
        outline();
        // barrel rotates toward its target
        ctx.save();
        ctx.translate(cx, cy + 2);
        ctx.rotate(building.aim + Math.PI / 2);
        ctx.fillStyle = '#5c6472';
        roundedRect(ctx, -4, -13, 8, 14, 3);
        ctx.fill();
        outline();
        ctx.fillStyle = '#11141a';
        ctx.beginPath();
        ctx.arc(0, -11.5, 3.2, 0, Math.PI * 2);
        ctx.fill();
        if (building.fireFlash > 0) {
          ctx.globalAlpha = Math.min(1, building.fireFlash / 0.16);
          glow(ctx, 0, -15, 15, 'rgba(255, 190, 110, 0.9)', 0.7);
          ctx.globalAlpha = 1;
        }
        ctx.restore();
        ctx.fillStyle = '#171a20';
        ctx.beginPath();
        ctx.arc(cx - 6, cy + 9, 3, 0, Math.PI * 2);
        ctx.arc(cx + 6, cy + 9, 3, 0, Math.PI * 2);
        ctx.fill();
        levelPips(ctx, building, cx, y + TILE - 6);
        break;
      }
      case 'moon': {
        const pulse = 0.75 + Math.sin(clock * 2.4) * 0.2;
        glow(ctx, cx, cy - 2, TILE * 0.95, 'rgba(89, 184, 255, 0.55)', 0.55 * pulse);
        ctx.fillStyle = '#22384d';
        ctx.beginPath();
        ctx.arc(cx, cy - 2, 11, 0, Math.PI * 2);
        ctx.fill();
        outline(1.6);
        ctx.fillStyle = '#9fdcff';
        ctx.beginPath();
        ctx.moveTo(cx, cy - 12);
        ctx.lineTo(cx + 6.5, cy - 2);
        ctx.lineTo(cx, cy + 7);
        ctx.lineTo(cx - 6.5, cy - 2);
        ctx.closePath();
        ctx.fill();
        outline(1.4);
        levelPips(ctx, building, cx, y + TILE - 6);
        break;
      }
      case 'repairBench': {
        ctx.fillStyle = '#3c3a36';
        roundedRect(ctx, cx - 10, cy, 20, 8, 2);
        ctx.fill();
        outline(1.4);
        ctx.fillStyle = '#5c5346';
        ctx.fillRect(cx - 10, cy - 2, 20, 3);
        outline(1.2);
        // hammer, swung by an invisible hand
        const swing = Math.sin(clock * 3.2 + building.seed * 6.28) * 0.5;
        ctx.save();
        ctx.translate(cx - 5, cy + 3);
        ctx.rotate(-0.5 + swing);
        ctx.strokeStyle = '#b98b3c';
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(0, -13);
        ctx.stroke();
        ctx.fillStyle = '#9aa3ad';
        roundedRect(ctx, -4.5, -18, 9, 5, 1.5);
        ctx.fill();
        outline(1.2);
        ctx.restore();
        levelPips(ctx, building, cx, y + TILE - 6);
        break;
      }
      case 'radar': {
        ctx.strokeStyle = '#9fd2f0';
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.arc(cx, cy + 3, 11, Math.PI, Math.PI * 2);
        ctx.stroke();
        const sweep = clock * 1.8 + building.seed * Math.PI;
        ctx.strokeStyle = 'rgba(216, 240, 255, 0.45)';
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.moveTo(cx, cy + 3);
        ctx.lineTo(cx + Math.cos(sweep) * 12, cy + 3 + Math.sin(sweep) * 12);
        ctx.stroke();
        ctx.strokeStyle = '#d8f0ff';
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        ctx.moveTo(cx, cy + 3);
        ctx.lineTo(cx + Math.cos(sweep) * 12, cy + 3 + Math.sin(sweep) * 12);
        ctx.stroke();
        ctx.fillStyle = '#465a6b';
        roundedRect(ctx, cx - 2.5, cy + 2, 5, 10, 1.5);
        ctx.fill();
        outline(1.2);
        glow(ctx, cx, cy + 2, 16, 'rgba(120, 200, 255, 0.45)', 0.5);
        break;
      }
      case 'scripture': {
        ctx.fillStyle = '#6d5a3a';
        roundedRect(ctx, cx - 9, cy - 9, 18, 16, 2);
        ctx.fill();
        outline();
        ctx.fillStyle = '#efe4cd';
        ctx.fillRect(cx - 6, cy - 5, 12, 1.6);
        ctx.fillRect(cx - 6, cy - 1.5, 12, 1.6);
        ctx.fillRect(cx - 6, cy + 2, 9, 1.6);
        ctx.strokeStyle = '#c9a35c';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(cx, cy - 11);
        ctx.lineTo(cx, cy - 9);
        ctx.stroke();
        const flutter = (clock * 0.6 + building.seed) % 1;
        ctx.globalAlpha = 1 - flutter;
        ctx.fillStyle = '#efe4cd';
        ctx.fillRect(cx - 3 + Math.sin(flutter * 8) * 4, cy - 14 - flutter * 10, 6, 4);
        ctx.globalAlpha = 1;
        break;
      }
      case 'devilsBook': {
        ctx.fillStyle = '#241018';
        roundedRect(ctx, cx - 9, cy - 8, 18, 15, 2);
        ctx.fill();
        outline();
        ctx.fillStyle = '#e0464b';
        ctx.beginPath();
        ctx.arc(cx, cy - 1, 3.2 + Math.sin(clock * 4 + building.seed * 6.28) * 0.9, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#120508';
        ctx.beginPath();
        ctx.arc(cx, cy - 1, 1.3, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#8d2027';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(cx - 9, cy + 2);
        ctx.lineTo(cx + 9, cy + 2);
        ctx.stroke();
        break;
      }
      case 'mimic': {
        ctx.fillStyle = '#5a3d24';
        roundedRect(ctx, cx - 9, cy - 6, 18, 13, 2);
        ctx.fill();
        outline();
        const open = Math.max(0, Math.sin(clock * 1.4 + building.seed * 6.28)) * 3.5;
        ctx.fillStyle = '#2a1a10';
        roundedRect(ctx, cx - 9, cy - 8 - open, 18, 5, 2);
        ctx.fill();
        outline(1.2);
        for (let i = 0; i < 4; i++) {
          ctx.fillStyle = '#e8e2d2';
          ctx.beginPath();
          ctx.moveTo(cx - 7 + i * 4, cy - 2);
          ctx.lineTo(cx - 5.5 + i * 4, cy + 2);
          ctx.lineTo(cx - 4 + i * 4, cy - 2);
          ctx.closePath();
          ctx.fill();
        }
        ctx.fillStyle = '#c9a35c';
        ctx.fillRect(cx - 2, cy + 1, 4, 3);
        break;
      }
      case 'aegis': {
        ctx.fillStyle = '#2f5a80';
        ctx.beginPath();
        ctx.moveTo(cx, cy - 11);
        ctx.lineTo(cx + 9, cy - 5);
        ctx.lineTo(cx + 9, cy + 3);
        ctx.lineTo(cx, cy + 11);
        ctx.lineTo(cx - 9, cy + 3);
        ctx.lineTo(cx - 9, cy - 5);
        ctx.closePath();
        ctx.fill();
        outline();
        ctx.strokeStyle = '#9fd2f0';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(cx, cy - 6);
        ctx.lineTo(cx, cy + 6);
        ctx.stroke();
        ctx.globalAlpha = 0.5 + Math.sin(clock * 3 + building.seed * 6.28) * 0.35;
        glow(ctx, cx, cy, 17, 'rgba(120, 200, 255, 0.5)', 0.5);
        ctx.globalAlpha = 1;
        break;
      }
      case 'spiderNet': {
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(Math.sin(clock * 1.1 + building.seed * 6.28) * 0.22);
        ctx.translate(-cx, -cy);
        ctx.strokeStyle = 'rgba(226, 226, 236, 0.8)';
        ctx.lineWidth = 1.1;
        for (let i = 0; i < 3; i++) {
          ctx.beginPath();
          ctx.arc(cx, cy, 4 + i * 3.6, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.beginPath();
        for (let i = 0; i < 6; i++) {
          const angle = (i / 6) * Math.PI * 2;
          ctx.moveTo(cx, cy);
          ctx.lineTo(cx + Math.cos(angle) * 11.5, cy + Math.sin(angle) * 11.5);
        }
        ctx.stroke();
        ctx.restore();
        break;
      }
      default:
        break;
    }
    ctx.restore();

    if (building.flash > 0) {
      ctx.globalAlpha = Math.min(0.45, building.flash);
      ctx.fillStyle = '#ffffff';
      roundedRect(ctx, x + 2, y + 4, TILE - 4, TILE - 6, 4);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
    ctx.restore();
}

/** Level pips under a turret. */
function levelPips(ctx: Ctx2D, building: Building, cx: number, y: number): void {
  if (!building.isTurret) return;
  for (let i = 0; i < building.level; i++) {
    ctx.fillStyle = '#7fd39b';
    ctx.beginPath();
    ctx.arc(cx - (building.level - 1) * 2.5 + i * 5, y, 1.7, 0, Math.PI * 2);
    ctx.fill();
  }
}

/**
 * Bakes the whole static mansion (tiles, room trim, decor) into the current
 * canvas at 1:1 world scale. The Phaser scenes use this as one background
 * texture instead of thousands of live objects.
 */
export function paintMansion(ctx: Ctx2D, world: World, clock = 0, low = false): void {
  for (let y = 0; y < world.rows; y++) {
    for (let x = 0; x < world.cols; x++) {
      paintTile(ctx, world, x, y, x * TILE, y * TILE);
    }
  }
  for (const room of world.rooms) {
    paintRoomTrim(ctx, room, room.rect.x * TILE, room.rect.y * TILE);
    paintRoomDecor(ctx, room, room.rect.x * TILE, room.rect.y * TILE, clock, low);
  }
}
