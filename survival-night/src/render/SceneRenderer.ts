/**
 * The whole game world is drawn here with Canvas 2D primitives: tiles, walls,
 * beds, doors, turrets, survivors, the Dream Hunter and the effects layer.
 * No image assets — every pixel is generated, so the art ships as code.
 */

import { PALETTE, PLAYER, TILE, VIEW } from '../game/GameConfig';
import type { Cell } from '../game/World';
import type { Match } from '../game/Match';
import type { Building } from '../entities/Building';
import type { Player } from '../entities/Player';
import type { DreamHunter } from '../entities/DreamHunter';
import type { Camera } from './Camera';
import { bar, glow, label, OUTLINE, roundedRect, type Ctx2D } from './draw';

export interface RenderOptions {
  selected?: Cell | null;
  hover?: Cell | null;
  /** Seconds, used for pulsing UI elements. */
  clock: number;
}

const hash = (x: number, y: number): number => {
  const h = (x * 73856093) ^ (y * 19349663);
  return ((h >>> 0) % 1000) / 1000;
};

export class SceneRenderer {
  draw(ctx: Ctx2D, match: Match, camera: Camera, options: RenderOptions): void {
    const clock = options.clock;
    ctx.fillStyle = PALETTE.background;
    ctx.fillRect(0, 0, VIEW.width, VIEW.height);

    const bounds = camera.visibleBounds();
    const human = match.human;
    const humanRoom = match.world.roomById(human.roomId);

    this.drawTiles(ctx, match, camera, bounds);
    this.drawRoomTrim(ctx, match, camera, bounds);
    this.drawRoomDecor(ctx, match, camera, bounds, clock);
    this.drawBuildHints(ctx, match, camera, humanRoom, options);
    this.drawBeds(ctx, match, camera, bounds);
    this.drawDoors(ctx, match, camera, bounds, clock);
    this.drawBuildings(ctx, match, camera, bounds, clock);

    // Entities are sorted so things lower on screen overlap things above them.
    const actors: { y: number; draw: () => void }[] = [];
    for (const player of match.players) {
      if (!player.alive) continue;
      if (!this.inView(camera, player.x, player.y)) continue;
      actors.push({ y: player.y, draw: () => this.drawPlayer(ctx, player, camera, clock) });
    }
    const monster = match.monster;
    if (monster.alive && monster.state !== 'waiting' && this.inView(camera, monster.x, monster.y)) {
      actors.push({ y: monster.y, draw: () => this.drawMonster(ctx, monster, camera, clock) });
    }
    actors.sort((a, b) => a.y - b.y).forEach((actor) => actor.draw());

    this.drawEffects(ctx, match, camera);
    this.drawMonsterBar(ctx, match, camera);
    this.drawVignette(ctx, match, camera, clock);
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
        glow(ctx, screen.x, screen.y + 6, 44, 'rgba(255, 176, 96, 0.32)', 0.5);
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
      const blankets = ['#6d3f45', '#7f4a3a', '#8c3f4a', '#3f5d7a', '#5a3f7a', '#7a5a20'];
      const frames = ['#4a3324', '#5a3a26', '#6b4326', '#3f3a44', '#4a3a5a', '#5a4a20'];
      const blanket = blankets[Math.min(level - 1, blankets.length - 1)];
      const frame = frames[Math.min(level - 1, frames.length - 1)];
      const span = TILE * 1.35;
      const x = screen.x + TILE / 2 - span / 2;
      const y = screen.y + TILE / 2 - span / 2 - 1;
      const w = span;
      const h = span * 1.05;

      ctx.fillStyle = frame;
      roundedRect(ctx, x, y, w, h, 3);
      ctx.fill();
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 1.6;
      ctx.stroke();

      ctx.fillStyle = '#d9d2c2';
      roundedRect(ctx, x + 2, y + 2, w - 4, h * 0.34, 2);
      ctx.fill();

      ctx.fillStyle = blanket;
      roundedRect(ctx, x + 2, y + h * 0.32, w - 4, h * 0.62, 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.35)';
      ctx.lineWidth = 1;
      ctx.stroke();

      for (let i = 0; i < Math.min(level, 5); i++) {
        ctx.fillStyle = '#e8c87a';
        const px = x + w - 5 - i * 4;
        ctx.beginPath();
        ctx.moveTo(px, y + h - 4);
        ctx.lineTo(px + 2, y + h - 6);
        ctx.lineTo(px + 4, y + h - 4);
        ctx.closePath();
        ctx.fill();
      }

      label(ctx, `${level}`, x + w - 4, y + 6, '#f1e5c8', 8, 'right');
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
        ctx.fillStyle = '#8a5f38';
        roundedRect(ctx, cx - 9, cy - 1, 18, 10, 2.5);
        ctx.fill();
        outline(1.4);
        // post
        ctx.fillStyle = '#6b4a2e';
        ctx.fillRect(cx - 2.5, cy - 12, 5, 14);
        outline(1.2);
        // bow limbs + string
        ctx.strokeStyle = '#e8c27a';
        ctx.lineWidth = 3.4;
        ctx.beginPath();
        ctx.moveTo(cx - 11, cy - 9);
        ctx.quadraticCurveTo(cx, cy - 17, cx + 11, cy - 9);
        ctx.stroke();
        ctx.strokeStyle = 'rgba(232,226,210,0.85)';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(cx - 11, cy - 9);
        ctx.lineTo(cx + 11, cy - 9);
        ctx.stroke();
        // bolt
        ctx.fillStyle = '#e8e2d2';
        ctx.fillRect(cx - 1, cy - 15, 2, 9);
        ctx.beginPath();
        ctx.moveTo(cx - 3, cy - 15);
        ctx.lineTo(cx, cy - 19);
        ctx.lineTo(cx + 3, cy - 15);
        ctx.closePath();
        ctx.fill();
        this.levelPips(ctx, building, cx, y + TILE - 6);
        break;
      }
      case 'cannon': {
        ctx.fillStyle = '#3c424e';
        roundedRect(ctx, cx - 9, cy - 2, 18, 11, 3);
        ctx.fill();
        outline();
        ctx.fillStyle = '#5c6472';
        roundedRect(ctx, cx - 4, cy - 11, 8, 11, 3);
        ctx.fill();
        outline();
        ctx.fillStyle = '#11141a';
        ctx.beginPath();
        ctx.arc(cx, cy - 10, 3.2, 0, Math.PI * 2);
        ctx.fill();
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
        // hammer
        ctx.strokeStyle = '#b98b3c';
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.moveTo(cx - 5, cy + 2);
        ctx.lineTo(cx + 5, cy - 10);
        ctx.stroke();
        ctx.fillStyle = '#9aa3ad';
        roundedRect(ctx, cx + 2, cy - 14, 9, 5, 1.5);
        ctx.fill();
        outline(1.2);
        this.levelPips(ctx, building, cx, y + TILE - 6);
        break;
      }
      case 'radar': {
        ctx.strokeStyle = '#9fd2f0';
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.arc(cx, cy + 3, 11, Math.PI, Math.PI * 2);
        ctx.stroke();
        ctx.strokeStyle = '#d8f0ff';
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        ctx.moveTo(cx, cy + 3);
        ctx.lineTo(cx + 8, cy - 6);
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
        break;
      }
      case 'devilsBook': {
        ctx.fillStyle = '#241018';
        roundedRect(ctx, cx - 9, cy - 8, 18, 15, 2);
        ctx.fill();
        outline();
        ctx.fillStyle = '#e0464b';
        ctx.beginPath();
        ctx.arc(cx, cy - 1, 3.6, 0, Math.PI * 2);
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
        ctx.fillStyle = '#2a1a10';
        roundedRect(ctx, cx - 9, cy - 8, 18, 5, 2);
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
        break;
      }
      case 'spiderNet': {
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

  private drawPlayer(ctx: Ctx2D, player: Player, camera: Camera, clock: number): void {
    const screen = camera.worldToScreen(player.x, player.y);
    const bob = player.moving ? Math.sin(player.animTime * 12) * 1.8 : Math.sin(clock * 2 + player.index) * 0.6;
    const scale = 1.45;

    ctx.save();
    // ground shadow stays in world scale
    ctx.fillStyle = 'rgba(0,0,0,0.42)';
    ctx.beginPath();
    ctx.arc(screen.x, screen.y + 13, 9.5, 0, Math.PI * 2);
    ctx.fill();

    if (player.shielded) {
      ctx.strokeStyle = `rgba(79, 157, 232, ${0.6 + Math.sin(clock * 8) * 0.25})`;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(screen.x, screen.y - 2, 19, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.translate(screen.x, screen.y + bob);
    ctx.scale(scale, scale);

    // legs
    ctx.fillStyle = '#20242c';
    ctx.fillRect(-5, 6, 4, 7);
    ctx.fillRect(1, 6, 4, 7);
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 1.2;
    ctx.strokeRect(-5, 6, 4, 7);
    ctx.strokeRect(1, 6, 4, 7);

    // body
    ctx.fillStyle = player.hitFlash > 0 ? '#ffd0d2' : player.colours.cloth;
    roundedRect(ctx, -7.5, -4, 15, 12, 3.5);
    ctx.fill();
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 1.8;
    ctx.stroke();

    // scarf / apron trim
    ctx.fillStyle = player.colours.trim;
    ctx.fillRect(-7.5, 2.4, 15, 2.6);
    ctx.strokeStyle = 'rgba(0,0,0,0.5)';
    ctx.lineWidth = 0.8;
    ctx.strokeRect(-7.5, 2.4, 15, 2.6);

    // arms
    ctx.fillStyle = player.colours.cloth;
    ctx.fillRect(-10, -2, 3, 8);
    ctx.fillRect(7, -2, 3, 8);
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 1.2;
    ctx.strokeRect(-10, -2, 3, 8);
    ctx.strokeRect(7, -2, 3, 8);

    // head
    ctx.fillStyle = player.colours.skin;
    ctx.beginPath();
    ctx.arc(0, -8, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 1.8;
    ctx.stroke();

    // hair
    ctx.fillStyle = player.colours.hair;
    ctx.beginPath();
    ctx.arc(0, -9.4, 7, Math.PI * 1.02, Math.PI * 1.98);
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.45)';
    ctx.lineWidth = 1;
    ctx.stroke();

    // eyes follow facing
    if (player.facing !== 'up') {
      const eyeX = player.facing === 'left' ? -1.8 : player.facing === 'right' ? 1.8 : 0;
      const eyeY = player.facing === 'down' ? -7.2 : -8.2;
      ctx.fillStyle = '#12141a';
      ctx.beginPath();
      ctx.arc(-2.4 + eyeX, eyeY, 1.15, 0, Math.PI * 2);
      ctx.arc(2.4 + eyeX, eyeY, 1.15, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillStyle = player.colours.hair;
      ctx.beginPath();
      ctx.arc(0, -6.4, 5.4, 0, Math.PI);
      ctx.fill();
    }

    ctx.restore();

    // HUD-ish bits stay unscaled so the text is crisp
    const healthRatio = player.health / PLAYER.hp;
    if (healthRatio < 1) {
      bar(ctx, screen.x - 13, screen.y - 25, 26, 4.5, healthRatio, healthRatio > 0.4 ? '#7fd39b' : '#e0464b');
    }
    label(ctx, player.isBot ? player.name : 'You', screen.x, screen.y + 21, player.isBot ? PALETTE.textDim : PALETTE.green, 8.5);
  }

  private drawMonster(ctx: Ctx2D, monster: DreamHunter, camera: Camera, clock: number): void {
    const screen = camera.worldToScreen(monster.x, monster.y);
    const flash = monster.hitFlash > 0;

    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.beginPath();
    ctx.arc(screen.x, screen.y + 15, 12, 0, Math.PI * 2);
    ctx.fill();

    glow(ctx, screen.x, screen.y, 42, 'rgba(141, 32, 39, 0.55)', 0.5);

    ctx.translate(screen.x, screen.y + Math.sin(clock * 3) * 1.4);
    ctx.scale(1.6, 1.6);

    // cloak
    ctx.fillStyle = flash ? '#ffd7d7' : '#3a0f14';
    ctx.beginPath();
    ctx.moveTo(-13, 14);
    ctx.quadraticCurveTo(-16, -6, -7, -14);
    ctx.quadraticCurveTo(0, -18, 7, -14);
    ctx.quadraticCurveTo(16, -6, 13, 14);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 2;
    ctx.stroke();

    // cloak folds
    ctx.strokeStyle = 'rgba(0,0,0,0.55)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(-6, -2);
    ctx.lineTo(-8, 12);
    ctx.moveTo(6, -2);
    ctx.lineTo(8, 12);
    ctx.stroke();

    // horns
    ctx.fillStyle = '#1a1013';
    ctx.beginPath();
    ctx.moveTo(-7, -13);
    ctx.lineTo(-12, -22);
    ctx.lineTo(-3, -15);
    ctx.closePath();
    ctx.moveTo(7, -13);
    ctx.lineTo(12, -22);
    ctx.lineTo(3, -15);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 1.4;
    ctx.stroke();

    // face
    ctx.fillStyle = flash ? '#fff2f2' : '#8d2027';
    ctx.beginPath();
    ctx.arc(0, -6, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 1.8;
    ctx.stroke();

    // eyes
    ctx.fillStyle = '#ffe08a';
    ctx.beginPath();
    ctx.arc(-3, -7, 2, 0, Math.PI * 2);
    ctx.arc(3, -7, 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#3a0508';
    ctx.beginPath();
    ctx.arc(-3, -7, 0.85, 0, Math.PI * 2);
    ctx.arc(3, -7, 0.85, 0, Math.PI * 2);
    ctx.fill();

    // claws
    ctx.strokeStyle = '#d9c3b0';
    ctx.lineWidth = 1.6;
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(side * 11, 2);
      ctx.lineTo(side * 16, 8);
      ctx.moveTo(side * 9, 5);
      ctx.lineTo(side * 14, 12);
      ctx.stroke();
    }

    ctx.restore();

    if (monster.stunTimer > 0) {
      label(ctx, 'stunned', screen.x, screen.y - 34, '#ffe08a', 8.5);
    }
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

  private drawEffects(ctx: Ctx2D, match: Match, camera: Camera): void {
    for (const effect of match.effects.list) {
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
