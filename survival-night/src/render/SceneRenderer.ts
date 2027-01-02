/**
 * The whole game world is drawn here with Canvas 2D primitives: tiles, walls,
 * beds, doors, turrets, survivors, the Dream Hunter and the effects layer.
 * No image assets — every pixel is generated, so the art ships as code.
 */

import { PALETTE, PLAYER, TILE, VIEW, type TowerId } from '../game/GameConfig';
import { Animator, actorPose, type ActorState, type Facing } from './anim';
import { drawSurvivor, type SurvivorLook } from './actors';
import type { Cell } from '../game/World';
import type { Match } from '../game/Match';
import type { Enemy } from '../entities/Enemy';
import { Building } from '../entities/Building';
import type { Player } from '../entities/Player';
import type { Camera } from './Camera';
import { bar, glow, label, roundedRect, type Ctx2D } from './draw';
import {
  paintBedSprite,
  paintBuildingSprite,
  paintDoorSprite,
  paintRoomDecor,
  paintRoomTrim,
  paintTile,
} from './paint';
export { paintBedSprite } from './paint';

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

export class SceneRenderer {
  private readonly playerAnims = new Map<number, Animator>();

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
    for (const enemy of match.enemies) {
      if (!enemy.alive && enemy.state !== 'dying') continue;
      if (!this.inView(camera, enemy.x, enemy.y)) continue;
      actors.push({ y: enemy.y, draw: () => this.drawEnemy(ctx, enemy, camera, clock, low) });
    }
    this.drawProjectiles(ctx, match, camera);
    actors.sort((a, b) => a.y - b.y).forEach((actor) => actor.draw());

    this.drawEffects(ctx, match, camera, low);
    this.drawBossBar(ctx, match, camera);
    if (!low) this.drawVignette(ctx, match, camera, clock);
  }

  /**
   * Draws one building sprite at an arbitrary screen position. Used by the
   * sprite-sheet exporter so the sheets are generated from the same painters
   * the game uses (no second art pipeline that can drift).
   */
  /** Draws one building sprite at an arbitrary position (sprite-sheet export). */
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
    paintBuildingSprite(ctx, sprite, x, y, clock);
  }

  // ------------------------------------------------------------------ tiles

  private drawTiles(
    ctx: Ctx2D,
    match: Match,
    camera: Camera,
    bounds: { x0: number; y0: number; x1: number; y1: number },
  ): void {
    for (let y = bounds.y0; y <= bounds.y1; y++) {
      for (let x = bounds.x0; x <= bounds.x1; x++) {
        const screen = camera.worldToScreen(x, y);
        paintTile(ctx, match.world, x, y, screen.x, screen.y);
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
      const screen = camera.worldToScreen(r.x, r.y);
      paintRoomTrim(ctx, room, screen.x, screen.y);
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
      const screen = camera.worldToScreen(r.x, r.y);
      paintRoomDecor(ctx, room, screen.x, screen.y, clock, low);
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
      const first = camera.worldToScreen(room.doorCells[0].x, room.doorCells[0].y);
      paintDoorSprite(ctx, player.door, {
        x: first.x,
        y: first.y,
        cells: room.doorCells.length,
        clock,
        shielded: player.shielded,
        canUpgrade: player.canUpgradeDoor().ok,
      });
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
    paintBuildingSprite(ctx, building, x, y, clock);
  }

  private playerState(player: Player, match: Match): ActorState {
    if (!player.alive) return 'eliminated';
    if (match.state === 'victory' && !player.isBot) return 'victory';
    if (player.hitFlash > 0) return 'hurt';
    if (player.repairRemaining > 0) return 'repair';
    if (player.actionTimer > 0) return 'build';
    if (player.moving) return 'walk';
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
    if (player.sleeping && player.alive) {
      // Curled up: a slight lean plus a gentle breath scale. The pose is
      // unmistakable at a glance, which is the whole point of the sleep rule.
      ctx.rotate(-0.16);
      const breath = 1 + Math.sin(clock * 2.2 + player.index) * 0.03;
      ctx.scale(1, breath);
    }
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
      if (player.sleeping) {
        // Breath and a floating Z: readable even in low-quality mode.
        const t = (clock * 0.7) % 1;
        ctx.save();
        ctx.globalAlpha = 0.9 - t * 0.6;
        label(ctx, 'z', screen.x + 9 + t * 6, screen.y - 20 - t * 10, '#9fc6ff', 9 + t * 3);
        ctx.restore();
        if (!low) {
          ctx.strokeStyle = 'rgba(159, 198, 255, 0.75)';
          ctx.lineWidth = 1.1;
          ctx.beginPath();
          ctx.moveTo(screen.x - 4, screen.y - 15);
          ctx.lineTo(screen.x - 1, screen.y - 15);
          ctx.stroke();
        }
      }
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

  /**
   * One horde member. Silhouettes are built from the archetype colours so nine
   * enemy kinds read differently without nine sprite sheets, and the boss has a
   * distinct crown/aura.
   */
  private drawEnemy(ctx: Ctx2D, enemy: Enemy, camera: Camera, clock: number, low: boolean): void {
    const screen = camera.worldToScreen(enemy.x, enemy.y);
    const def = enemy.def;
    const scale = 1.45 * def.scale;
    const bob = enemy.state === 'spawning' ? 0 : Math.sin(clock * 6 + enemy.uid) * 0.8;
    const alpha = enemy.state === 'dying' ? Math.max(0, 1 - (0.45 - enemy.fuse) / 0.45) : 1;

    ctx.save();
    ctx.globalAlpha = enemy.alive ? alpha : Math.max(0, alpha);
    if (enemy.alive) {
      ctx.fillStyle = 'rgba(0,0,0,0.45)';
      ctx.beginPath();
      ctx.arc(screen.x, screen.y + 14, 10 * def.scale, 0, Math.PI * 2);
      ctx.fill();
      if (!low) glow(ctx, screen.x, screen.y, 36 * def.scale, enemy.isBoss ? 'rgba(224,70,75,0.6)' : 'rgba(80,120,90,0.28)', 0.5);
    }

    ctx.translate(screen.x, screen.y + bob);
    ctx.scale(scale, scale);
    // torso (arc + scale keeps this inside the narrow Ctx2D surface)
    ctx.save();
    ctx.translate(0, -10);
    ctx.scale(1, 1.47);
    ctx.fillStyle = def.colours.cloth;
    ctx.beginPath();
    ctx.arc(0, 0, 8.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    // head
    ctx.fillStyle = def.colours.body;
    ctx.beginPath();
    ctx.arc(0, -24, 7.4, 0, Math.PI * 2);
    ctx.fill();
    // eyes: closed for the sleeping, glowing for the awake
    ctx.fillStyle = def.colours.accent;
    ctx.beginPath();
    ctx.arc(-2.6, -25, 1.5, 0, Math.PI * 2);
    ctx.arc(2.6, -25, 1.5, 0, Math.PI * 2);
    ctx.fill();
    if (enemy.isBoss) {
      ctx.fillStyle = '#ffcf6a';
      ctx.beginPath();
      ctx.moveTo(-8, -31);
      ctx.lineTo(-4, -36);
      ctx.lineTo(0, -31);
      ctx.lineTo(4, -36);
      ctx.lineTo(8, -31);
      ctx.closePath();
      ctx.fill();
    }
    // arms
    ctx.strokeStyle = def.colours.body;
    ctx.lineWidth = 3.4;
    ctx.lineCap = 'round';
    const swing = enemy.state === 'attackingDoor' || enemy.state === 'attackingPlayer' ? Math.sin(clock * 14) * 5 : 1.5;
    ctx.beginPath();
    ctx.moveTo(-7, -16);
    ctx.lineTo(-11, -8 + swing);
    ctx.moveTo(7, -16);
    ctx.lineTo(11, -8 - swing);
    ctx.stroke();
    ctx.restore();

    if (enemy.hitFlash > 0) {
      ctx.save();
      ctx.globalAlpha = 0.5;
      ctx.fillStyle = '#ffd7d7';
      ctx.beginPath();
      ctx.arc(screen.x, screen.y - 14, 13 * def.scale, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    if (enemy.burn) {
      ctx.save();
      ctx.globalAlpha = 0.55 + Math.sin(clock * 12) * 0.2;
      ctx.fillStyle = '#ff9a3c';
      ctx.beginPath();
      ctx.arc(screen.x + Math.sin(clock * 9) * 3, screen.y - 18, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    if (!low && enemy.alive && enemy.hp < enemy.maxHp) {
      bar(ctx, screen.x - 14, screen.y - 40 * def.scale, 28, 3.5, enemy.hpRatio, enemy.isBoss ? '#e0464b' : '#c9d16a');
    }
    if (enemy.fuse > 0) label(ctx, '!', screen.x, screen.y - 46, '#ffb45c', 12);
  }

  /** Bullets in flight, drawn straight from the simulation pool. */
  private drawProjectiles(ctx: Ctx2D, match: Match, camera: Camera): void {
    for (const projectile of match.projectiles) {
      if (!projectile.active) continue;
      const screen = camera.worldToScreen(projectile.x, projectile.y);
      ctx.save();
      ctx.fillStyle = projectile.colour;
      ctx.globalAlpha = projectile.kind === 'flame' ? 0.6 : 0.95;
      ctx.beginPath();
      ctx.arc(screen.x, screen.y, projectile.kind === 'plasma' ? 5 : projectile.kind === 'pellet' ? 2 : 2.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  private drawBossBar(ctx: Ctx2D, match: Match, camera: Camera): void {
    const boss = match.boss;
    if (!boss) return;
    const screen = camera.worldToScreen(boss.x, boss.y);
    const width = 96;
    const x = screen.x - width / 2;
    const top = screen.y - 66;
    ctx.save();
    ctx.fillStyle = 'rgba(6, 7, 10, 0.85)';
    roundedRect(ctx, x - 5, top, width + 10, 24, 5);
    ctx.fill();
    ctx.strokeStyle = 'rgba(224, 70, 75, 0.55)';
    ctx.lineWidth = 1;
    ctx.stroke();
    label(ctx, boss.def.name, screen.x, top + 8.5, '#ff8f92', 8.5);
    bar(ctx, x, top + 15, width, 5.5, boss.hpRatio, '#c9303a');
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
