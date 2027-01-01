/**
 * The whole game world is drawn here with Canvas 2D primitives: tiles, walls,
 * beds, doors, turrets, survivors, the Dream Hunter and the effects layer.
 * No image assets — every pixel is generated, so the art ships as code.
 */

import { PALETTE, PLAYER, TILE, VIEW, type TowerId } from '../game/GameConfig';
import {
  Animator,
  MONSTER_ANIMS,
  MonsterAnimator,
  actorPose,
  type ActorState,
  type Facing,
  type MonsterState,
} from './anim';
import { drawHunter, drawSurvivor, type SurvivorLook } from './actors';
import type { Cell } from '../game/World';
import type { Match } from '../game/Match';
import { Building } from '../entities/Building';
import type { Player } from '../entities/Player';
import type { DreamHunter } from '../entities/DreamHunter';
import type { Camera } from './Camera';
import { bar, glow, label, OUTLINE, roundedRect, type Ctx2D } from './draw';

export interface RenderOptions {
  selected?: Cell | null;
  hover?: Cell | null;
  /** Seconds, used for pulsing UI elements. */
  clock: number;
  /** Seconds since the previous frame; drives the frame animations. */
  dt?: number;
  /** Low-quality mode drops glows, cobwebs and most particles. */
  lowQuality?: boolean;
}

const hash = (x: number, y: number): number => {
  const h = (x * 73856093) ^ (y * 19349663);
  return ((h >>> 0) % 1000) / 1000;
};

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

export class SceneRenderer {
  private readonly playerAnims = new Map<number, Animator>();
  private readonly monsterAnim = new MonsterAnimator();

  draw(ctx: Ctx2D, match: Match, camera: Camera, options: RenderOptions): void {
    const clock = options.clock;
    const dt = Math.max(0, Math.min(0.1, options.dt ?? 1 / 60));
    const low = options.lowQuality === true;
    this.advanceAnimations(match, dt);
    ctx.fillStyle = PALETTE.background;
    ctx.fillRect(0, 0, VIEW.width, VIEW.height);

    const bounds = camera.visibleBounds();
    const human = match.human;
    const humanRoom = match.world.roomById(human.roomId);

    this.drawTiles(ctx, match, camera, bounds);
    this.drawRoomTrim(ctx, match, camera, bounds);
    this.drawRoomDecor(ctx, match, camera, bounds, clock, low);
    this.drawBuildHints(ctx, match, camera, humanRoom, options);
    this.drawBeds(ctx, match, camera, bounds);
    this.drawDoors(ctx, match, camera, bounds, clock);
    this.drawBuildings(ctx, match, camera, bounds, clock);

    // Entities are sorted so things lower on screen overlap things above them.
    const actors: { y: number; draw: () => void }[] = [];
    for (const player of match.players) {
      if (!this.inView(camera, player.x, player.y)) continue;
      actors.push({ y: player.y, draw: () => this.drawPlayer(ctx, player, camera, clock, low) });
    }
    const monster = match.monster;
    const spawning = monster.state === 'waiting' && match.countdown > 0 && match.countdown <= 2;
    const dying = monster.state === 'dead' && this.monsterAnim.state === 'defeat' && !this.monsterAnim.finished;
    if ((monster.alive && monster.state !== 'waiting') || spawning || dying) {
      if (this.inView(camera, monster.x, monster.y)) {
        actors.push({ y: monster.y, draw: () => this.drawMonster(ctx, monster, camera, clock, low) });
      }
    }
    actors.sort((a, b) => a.y - b.y).forEach((actor) => actor.draw());

    this.drawEffects(ctx, match, camera, low);
    this.drawMonsterBar(ctx, match, camera);
    if (!low) this.drawVignette(ctx, match, camera, clock);
  }

  /**
   * Draws one building sprite at an arbitrary screen position. Used by the
   * sprite-sheet exporter so the sheets are generated from the same painters
   * the game uses (no second art pipeline that can drift).
   */
  paintBuildingSprite(
    ctx: Ctx2D,
    type: TowerId,
    level: number,
    x: number,
    y: number,
    clock: number,
    aim = 0,
    fireFlash = 0,
  ): void {
    const sprite = new Building(-1, type, { x: 0, y: 0 }, 0);
    sprite.level = level;
    sprite.aim = aim;
    sprite.fireFlash = fireFlash;
    this.drawBuilding(ctx, sprite, x, y, clock);
  }

  // ------------------------------------------------------------------ tiles

  private drawTiles(
    ctx: Ctx2D,
    match: Match,
    camera: Camera,
    bounds: { x0: number; y0: number; x1: number; y1: number },
  ): void {
    const world = match.world;
    for (let y = bounds.y0; y <= bounds.y1; y++) {
      for (let x = bounds.x0; x <= bounds.x1; x++) {
        const tile = world.tileAt(x, y);
        if (!tile) continue;
        if (tile === 'void') {
          const screen = camera.worldToScreen(x, y);
          const shade = hash(x, y);
          ctx.fillStyle = shade > 0.72 ? '#0e1014' : '#0a0c10';
          ctx.fillRect(screen.x, screen.y, TILE + 0.5, TILE + 0.5);
          ctx.strokeStyle = 'rgba(0,0,0,0.85)';
          ctx.lineWidth = 1;
          ctx.strokeRect(screen.x + 0.5, screen.y + 0.5, TILE, TILE);
          continue;
        }
        const screen = camera.worldToScreen(x, y);
        const room = world.roomOf(x, y);
        const inHall = world.isHall(x, y);
        const variation = hash(x, y);

        if (tile === 'wall') {
          ctx.fillStyle = variation > 0.5 ? PALETTE.wall : PALETTE.wallTop;
          ctx.fillRect(screen.x, screen.y, TILE + 0.5, TILE + 0.5);
          ctx.fillStyle = 'rgba(255,255,255,0.045)';
          ctx.fillRect(screen.x + 1, screen.y + 1, TILE - 2, 3);
          ctx.fillStyle = 'rgba(0,0,0,0.35)';
          ctx.fillRect(screen.x + 1, screen.y + TILE - 4, TILE - 2, 3);
          ctx.strokeStyle = 'rgba(0,0,0,0.55)';
          ctx.lineWidth = 1;
          ctx.strokeRect(screen.x + 0.5, screen.y + 0.5, TILE, TILE);
          continue;
        }

        // floor
        let colour: string = PALETTE.corridor;
        if (room) colour = (x + y) % 2 === 0 ? PALETTE.roomFloor : PALETTE.roomFloorAlt;
        else if (inHall) colour = (x + y) % 2 === 0 ? PALETTE.corridor : PALETTE.corridorAlt;
        ctx.fillStyle = colour;
        ctx.fillRect(screen.x, screen.y, TILE + 0.5, TILE + 0.5);
        ctx.strokeStyle = 'rgba(0,0,0,0.28)';
        ctx.lineWidth = 1;
        ctx.strokeRect(screen.x + 0.5, screen.y + 0.5, TILE, TILE);
        if (variation > 0.86) {
          ctx.fillStyle = 'rgba(0,0,0,0.16)';
          ctx.fillRect(screen.x + 6, screen.y + 8, TILE - 14, TILE - 16);
        }
      }
    }
  }

  /** Dark stone border around each room and a soft interior light. */
  private drawRoomTrim(
    ctx: Ctx2D,
    match: Match,
    camera: Camera,
    bounds: { x0: number; y0: number; x1: number; y1: number },
  ): void {
    for (const room of match.world.rooms) {
      const r = room.rect;
      if (r.x > bounds.x1 || r.x + r.w < bounds.x0 || r.y > bounds.y1 || r.y + r.h < bounds.y0) continue;
      const topLeft = camera.worldToScreen(r.x, r.y);
      const w = r.w * TILE;
      const h = r.h * TILE;
      ctx.save();
      ctx.strokeStyle = 'rgba(6, 8, 10, 0.85)';
      ctx.lineWidth = 3;
      ctx.strokeRect(topLeft.x, topLeft.y, w, h);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.05)';
      ctx.lineWidth = 1;
      ctx.strokeRect(topLeft.x + 2.5, topLeft.y + 2.5, w - 5, h - 5);
      const centreX = topLeft.x + w / 2;
      const centreY = topLeft.y + h / 2;
      glow(ctx, centreX, centreY, Math.max(w, h) * 0.55, 'rgba(150, 210, 170, 0.14)', 0.45);
      ctx.restore();
    }
  }

  /** Rugs, wall sconces and cobwebs: the mansion should feel lived in. */
  private drawRoomDecor(
    ctx: Ctx2D,
    match: Match,
    camera: Camera,
    bounds: { x0: number; y0: number; x1: number; y1: number },
    clock: number,
    low: boolean,
  ): void {
    for (const room of match.world.rooms) {
      const r = room.rect;
      if (r.x > bounds.x1 + 2 || r.x + r.w < bounds.x0 - 2 || r.y > bounds.y1 + 2 || r.y + r.h < bounds.y0 - 2) {
        continue;
      }
      const carpet = { x: r.x + 3, y: r.y + 3, w: Math.min(9, r.w - 6), h: Math.min(5, r.h - 6) };
      const carpetScreen = camera.worldToScreen(carpet.x, carpet.y);
      ctx.save();
      ctx.fillStyle = 'rgba(64, 32, 34, 0.55)';
      roundedRect(ctx, carpetScreen.x, carpetScreen.y, carpet.w * TILE, carpet.h * TILE, 5);
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.5)';
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.strokeStyle = 'rgba(196, 154, 96, 0.22)';
      ctx.lineWidth = 1;
      roundedRect(
        ctx,
        carpetScreen.x + 5,
        carpetScreen.y + 5,
        carpet.w * TILE - 10,
        carpet.h * TILE - 10,
        3,
      );
      ctx.stroke();

      // wall sconces along the top wall, with a warm pool of light
      for (const offset of [2, Math.floor(r.w / 2), r.w - 3]) {
        const screen = camera.worldToScreen(r.x + offset, r.y - 0.35);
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

      // cobwebs in the top-left corner
      if (low) continue;
      const corner = camera.worldToScreen(r.x, r.y);
      ctx.strokeStyle = 'rgba(220, 224, 226, 0.16)';
      ctx.lineWidth = 1;
      for (let i = 1; i <= 3; i++) {
        ctx.beginPath();
        ctx.arc(corner.x, corner.y, i * 7, 0, Math.PI / 2);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  private drawBuildHints(
    ctx: Ctx2D,
    match: Match,
    camera: Camera,
    room: ReturnType<Match['world']['roomById']>,
    options: RenderOptions,
  ): void {
    const human = match.human;
    if (!human.alive) return;
    ctx.save();
    for (const cell of match.world.roomCells(room)) {
      const occupied =
        human.buildings.some((b) => b.cell.x === cell.x && b.cell.y === cell.y) ||
        (cell.x === room.bed.x && cell.y === room.bed.y);
      if (occupied) continue;
      const screen = camera.worldToScreen(cell.x, cell.y);
      const isSelected = options.selected && options.selected.x === cell.x && options.selected.y === cell.y;
      if (isSelected) {
        ctx.fillStyle = 'rgba(111, 224, 139, 0.16)';
        ctx.fillRect(screen.x, screen.y, TILE, TILE);
        ctx.strokeStyle = PALETTE.selected;
        ctx.lineWidth = 2;
        ctx.strokeRect(screen.x + 1, screen.y + 1, TILE - 2, TILE - 2);
      }
      ctx.globalAlpha = isSelected ? 1 : 0.14;
      ctx.strokeStyle = PALETTE.selected;
      ctx.lineWidth = 1.5;
      const cx = screen.x + TILE / 2;
      const cy = screen.y + TILE / 2;
      ctx.beginPath();
      ctx.moveTo(cx - 3.5, cy);
      ctx.lineTo(cx + 3.5, cy);
      ctx.moveTo(cx, cy - 3.5);
      ctx.lineTo(cx, cy + 3.5);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    ctx.restore();
  }

  // ------------------------------------------------------------------ props

  private drawBeds(
    ctx: Ctx2D,
    match: Match,
    camera: Camera,
    bounds: { x0: number; y0: number; x1: number; y1: number },
  ): void {
    for (const player of match.players) {
      const room = match.world.roomById(player.roomId);
      if (room.bed.x < bounds.x0 || room.bed.x > bounds.x1 || room.bed.y < bounds.y0 || room.bed.y > bounds.y1) {
        continue;
      }
      const screen = camera.worldToScreen(room.bed.x, room.bed.y);
      const level = player.bed.level;
      const span = TILE * 1.35;
      const x = screen.x + TILE / 2 - span / 2;
      const y = screen.y + TILE / 2 - span / 2 - 1;
      paintBedSprite(ctx, level, x, y, span, span * 1.05);
      label(ctx, `${level}`, x + span - 4, y + 8, '#f1e5c8', 8, 'right');
    }
  }

  private drawDoors(
    ctx: Ctx2D,
    match: Match,
    camera: Camera,
    bounds: { x0: number; y0: number; x1: number; y1: number },
    clock: number,
  ): void {
    for (const player of match.players) {
      const room = match.world.roomById(player.roomId);
      const anchor = room.doorAnchor;
      if (anchor.x < bounds.x0 - 2 || anchor.x > bounds.x1 + 2 || anchor.y < bounds.y0 || anchor.y > bounds.y1) {
        continue;
      }
      const cells = room.doorCells;
      const first = camera.worldToScreen(cells[0].x, cells[0].y);
      const w = TILE * cells.length;
      const broke = !player.door.alive;
      const iron = player.door.level >= 2;

      ctx.save();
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

        if (player.door.hpRatio < 0.4) {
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

        if (player.shielded) {
          ctx.strokeStyle = `rgba(79, 157, 232, ${0.55 + Math.sin(clock * 6) * 0.2})`;
          ctx.lineWidth = 2.4;
          roundedRect(ctx, first.x - 2, first.y - 2, w + 4, TILE + 4, 5);
          ctx.stroke();
        }

        if (player.door.hp < player.door.maxHp) {
          bar(ctx, first.x + 2, first.y - 5, w - 4, 4, player.door.hpRatio, player.door.hpRatio > 0.4 ? '#7fd39b' : '#e0464b');
        }
        if (player.canUpgradeDoor().ok) {
          label(ctx, '^', first.x + w / 2, first.y + 9, PALETTE.green, 11);
        }
      }
      ctx.restore();
    }
  }

  private drawBuildings(
    ctx: Ctx2D,
    match: Match,
    camera: Camera,
    bounds: { x0: number; y0: number; x1: number; y1: number },
    clock: number,
  ): void {
    for (const player of match.players) {
      for (const building of player.buildings) {
        if (
          building.cell.x < bounds.x0 ||
          building.cell.x > bounds.x1 ||
          building.cell.y < bounds.y0 ||
          building.cell.y > bounds.y1
        ) {
          continue;
        }
        const screen = camera.worldToScreen(building.cell.x, building.cell.y);
        this.drawBuilding(ctx, building, screen.x, screen.y, clock);
      }
    }
  }

  private drawBuilding(ctx: Ctx2D, building: Building, x: number, y: number, clock: number): void {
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
        this.levelPips(ctx, building, cx, y + TILE - 6);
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
        this.levelPips(ctx, building, cx, y + TILE - 6);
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
        this.levelPips(ctx, building, cx, y + TILE - 6);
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
        this.levelPips(ctx, building, cx, y + TILE - 6);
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

  private levelPips(ctx: Ctx2D, building: Building, cx: number, y: number): void {
    if (!building.isTurret) return;
    for (let i = 0; i < building.level; i++) {
      ctx.fillStyle = '#6fe08b';
      ctx.fillRect(cx - 5 + i * 4, y, 2.6, 2.6);
    }
  }

  // ----------------------------------------------------------------- actors

  /** Maps simulation state onto the character animation state. */
  private playerState(player: Player, match: Match): ActorState {
    if (!player.alive) return 'eliminated';
    if (match.state === 'victory' && !player.isBot) return 'victory';
    if (player.hitFlash > 0) return 'hurt';
    if (player.repairRemaining > 0) return 'repair';
    if (player.actionTimer > 0) return 'build';
    if (player.moving) return 'walk';
    return 'idle';
  }

  private monsterState(match: Match): MonsterState {
    const monster = match.monster;
    if (monster.state === 'dead') return 'defeat';
    if (monster.levelFlash > 0) return 'levelUp';
    if (monster.state === 'waiting') return 'spawn';
    if (monster.casting) return 'cast';
    if (monster.stunTimer > 0 || monster.hitFlash > 0) return 'hurt';
    if (monster.state === 'escaping') return 'retreat';
    if (monster.state === 'attackingDoor' || monster.state === 'attackingPlayer') return 'doorAttack';
    if (monster.path.length > 0) return 'walk';
    return 'idle';
  }

  /** Advances every actor's frame clock (view-only state, not simulation). */
  private advanceAnimations(match: Match, dt: number): void {
    for (const player of match.players) {
      let anim = this.playerAnims.get(player.index);
      if (!anim) {
        anim = new Animator();
        this.playerAnims.set(player.index, anim);
      }
      anim.play(this.playerState(player, match), player.facing as Facing);
      anim.update(dt);
    }
    this.monsterAnim.play(this.monsterState(match), match.monster.facing as Facing);
    this.monsterAnim.update(dt);
  }

  private drawPlayer(ctx: Ctx2D, player: Player, camera: Camera, clock: number, low: boolean): void {
    const screen = camera.worldToScreen(player.x, player.y);
    const anim = this.playerAnims.get(player.index);
    const pose = anim ? anim.pose : actorPose('idle', 0);
    const facing = (anim?.facing ?? player.facing) as Facing;

    ctx.save();
    ctx.fillStyle = player.alive ? 'rgba(0,0,0,0.42)' : 'rgba(0,0,0,0.3)';
    ctx.beginPath();
    ctx.arc(screen.x, screen.y + 13, player.alive ? 9.5 : 11, 0, Math.PI * 2);
    ctx.fill();

    if (player.shielded && player.alive && !low) {
      ctx.strokeStyle = `rgba(79, 157, 232, ${0.6 + Math.sin(clock * 8) * 0.25})`;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(screen.x, screen.y - 2, 20, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.translate(screen.x, screen.y);
    ctx.scale(1.5, 1.5);
    const look: SurvivorLook = {
      skin: player.colours.skin,
      hair: player.colours.hair,
      cloth: player.colours.cloth,
      trim: player.colours.trim,
      hairStyle: player.hairStyle,
      outfit: player.outfit,
    };
    drawSurvivor(ctx, look, pose, facing, { flash: player.hitFlash > 0 });
    ctx.restore();

    // crisp screen-space UI bits
    if (player.alive) {
      const healthRatio = player.health / PLAYER.hp;
      if (healthRatio < 1) {
        bar(ctx, screen.x - 13, screen.y - 27, 26, 4.5, healthRatio, healthRatio > 0.4 ? '#7fd39b' : '#e0464b');
      }
      label(ctx, player.isBot ? player.name : 'You', screen.x, screen.y + 22, player.isBot ? PALETTE.textDim : PALETTE.green, 8.5);
    } else {
      // a red cross marks the eliminated survivor's room for the rest of the match
      ctx.strokeStyle = '#e0464b';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(screen.x - 5, screen.y - 24);
      ctx.lineTo(screen.x + 5, screen.y - 14);
      ctx.moveTo(screen.x + 5, screen.y - 24);
      ctx.lineTo(screen.x - 5, screen.y - 14);
      ctx.stroke();
      label(ctx, player.isBot ? player.name : 'You', screen.x, screen.y + 18, '#8c5158', 8);
    }
  }

  private drawMonster(ctx: Ctx2D, monster: DreamHunter, camera: Camera, clock: number, low: boolean): void {
    const screen = camera.worldToScreen(monster.x, monster.y);
    const anim = this.monsterAnim;

    ctx.save();
    if (monster.alive) {
      ctx.fillStyle = 'rgba(0,0,0,0.45)';
      ctx.beginPath();
      ctx.arc(screen.x, screen.y + 15, 12, 0, Math.PI * 2);
      ctx.fill();
      if (!low) {
        const glowColour = monster.casting ? 'rgba(150, 90, 220, 0.65)' : 'rgba(141, 32, 39, 0.55)';
        glow(ctx, screen.x, screen.y, monster.casting ? 58 : 42, glowColour, 0.5);
      }
    }

    ctx.translate(screen.x, screen.y);
    ctx.scale(1.5, 1.5);
    drawHunter(
      ctx,
      { state: anim.state, frame: anim.frame, frames: MONSTER_ANIMS[anim.state].frames },
      anim.facing,
      { flash: monster.hitFlash > 0 },
    );
    ctx.restore();

    if (monster.stunTimer > 0 && monster.alive) {
      label(ctx, 'stunned', screen.x, screen.y - 34, '#ffe08a', 8.5);
    }
    void clock;
  }

  private drawMonsterBar(ctx: Ctx2D, match: Match, camera: Camera): void {
    const monster = match.monster;
    if (!monster.alive || monster.state === 'waiting') return;
    if (!this.inView(camera, monster.x, monster.y)) return;
    const screen = camera.worldToScreen(monster.x, monster.y);
    const width = 78;
    const x = screen.x - width / 2;
    const top = screen.y - 66;
    ctx.save();
    ctx.fillStyle = 'rgba(6, 7, 10, 0.85)';
    roundedRect(ctx, x - 5, top, width + 10, 24, 5);
    ctx.fill();
    ctx.strokeStyle = 'rgba(224, 70, 75, 0.55)';
    ctx.lineWidth = 1;
    ctx.stroke();
    label(ctx, `Dream Hunter · Lv.${monster.level}`, screen.x, top + 8.5, '#ff8f92', 8.5);
    bar(ctx, x, top + 15, width, 5.5, monster.hpRatio, '#c9303a');
    ctx.restore();
  }

  // ---------------------------------------------------------------- effects

  private drawEffects(ctx: Ctx2D, match: Match, camera: Camera, low = false): void {
    let drawn = 0;
    for (const effect of match.effects.list) {
      if (low) {
        if (effect.kind === 'hit' || effect.kind === 'repair') continue;
        if (drawn >= 60) break;
      }
      drawn += 1;
      const t = effect.age / effect.life;
      const screen = camera.worldToScreen(effect.x, effect.y);
      ctx.save();
      switch (effect.kind) {
        case 'gold':
        case 'energy':
        case 'damage':
        case 'text': {
          ctx.globalAlpha = Math.max(0, 1 - t);
          const rise = t * 18;
          const colour =
            effect.kind === 'gold'
              ? PALETTE.gold
              : effect.kind === 'energy'
                ? PALETTE.energy
                : effect.kind === 'damage'
                  ? '#ff8f92'
                  : PALETTE.text;
          label(ctx, effect.text ?? '', screen.x, screen.y - rise, colour, 10);
          break;
        }
        case 'projectile': {
          const tx = camera.worldToScreen(effect.tx ?? effect.x, effect.ty ?? effect.y);
          ctx.globalAlpha = 1 - t;
          ctx.strokeStyle = '#ffe8b0';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(screen.x, screen.y);
          ctx.lineTo(tx.x, tx.y);
          ctx.stroke();
          break;
        }
        case 'shield': {
          ctx.globalAlpha = (1 - t) * 0.8;
          ctx.strokeStyle = PALETTE.shield;
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.arc(screen.x, screen.y, 8 + t * 26, 0, Math.PI * 2);
          ctx.stroke();
          break;
        }
        case 'repair': {
          ctx.globalAlpha = 1 - t;
          ctx.fillStyle = '#9df0b0';
          for (let i = 0; i < 4; i++) {
            const angle = (i / 4) * Math.PI * 2 + t * 3;
            ctx.fillRect(screen.x + Math.cos(angle) * (6 + t * 10), screen.y + Math.sin(angle) * (6 + t * 10), 2, 2);
          }
          break;
        }
        case 'cast': {
          ctx.globalAlpha = (1 - t) * 0.9;
          ctx.strokeStyle = '#b98bf0';
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.arc(screen.x, screen.y, 6 + t * 26 * (effect.radius ?? 1), 0, Math.PI * 2);
          ctx.stroke();
          for (let i = 0; i < 6; i++) {
            const angle = (i / 6) * Math.PI * 2 + t * 4;
            const r = 4 + t * 22;
            ctx.fillStyle = '#d9b6ff';
            ctx.beginPath();
            ctx.arc(screen.x + Math.cos(angle) * r, screen.y + Math.sin(angle) * r, 1.8, 0, Math.PI * 2);
            ctx.fill();
          }
          break;
        }
        case 'levelup':
        case 'build': {
          ctx.globalAlpha = (1 - t) * 0.9;
          ctx.strokeStyle = effect.kind === 'levelup' ? PALETTE.shard : PALETTE.green;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(screen.x, screen.y, 6 + t * (effect.radius ?? 1) * 26, 0, Math.PI * 2);
          ctx.stroke();
          break;
        }
        case 'death': {
          ctx.globalAlpha = 1 - t;
          ctx.fillStyle = '#e0464b';
          for (let i = 0; i < 8; i++) {
            const angle = (i / 8) * Math.PI * 2;
            const r = 4 + t * 30;
            ctx.fillRect(screen.x + Math.cos(angle) * r, screen.y + Math.sin(angle) * r, 2.5, 2.5);
          }
          break;
        }
        case 'hit': {
          ctx.globalAlpha = (1 - t) * 0.8;
          ctx.fillStyle = '#ffd2d4';
          ctx.beginPath();
          ctx.arc(screen.x, screen.y, 4 + t * 12, 0, Math.PI * 2);
          ctx.fill();
          break;
        }
        default:
          break;
      }
      ctx.restore();
    }
  }

  private drawVignette(ctx: Ctx2D, match: Match, camera: Camera, clock: number): void {
    const human = match.human;
    if (!human.alive) return;
    const screen = camera.worldToScreen(human.x, human.y);
    glow(ctx, screen.x, screen.y, TILE * 4.2, 'rgba(255, 196, 120, 0.16)', 0.55);
    ctx.save();
    ctx.strokeStyle = 'rgba(0,0,0,0.55)';
    ctx.lineWidth = 40;
    ctx.strokeRect(-20, -20, VIEW.width + 40, VIEW.height + 40);
    void clock;
    ctx.restore();
  }

  private inView(camera: Camera, x: number, y: number): boolean {
    const screen = camera.worldToScreen(x, y);
    return screen.x > -40 && screen.x < VIEW.width + 40 && screen.y > -40 && screen.y < VIEW.height + 40;
  }
}
