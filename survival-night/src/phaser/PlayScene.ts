import * as Phaser from 'phaser';
import { PLAYER, TILE } from '../game/GameConfig';
import type { Match } from '../game/Match';
import type { Player } from '../entities/Player';
import type { Effect } from '../systems/Effects';
import { facingFromVector, type Facing } from '../render/anim';
import { roomSconces } from '../render/paint';
import { animKey, HUNTER_SHEET_KEY, rowForActorState, rowForHunterState, survivorSheetKey } from './anim-map';
import {
  shouldSnap,
  smoothTo,
  locomotionTimeScale,
  survivorAnimState,
} from './anim-state';
import {
  bakeMansion,
  bedTextureKey,
  buildingTextureKey,
  doorTextureKey,
  MANSION_TEXTURE,
  PELLET_TEXTURE,
  TORCH_TEXTURE,
} from './textures';
import type { GameRuntime } from './runtime';

/** Depth layers: the world is y-sorted, these sit above/below it. */
const DEPTH_GROUND = 0;
const DEPTH_DECOR = 5;
const DEPTH_OBJECT_BASE = 100;
const DEPTH_OVERLAY = 9000;

/** Distance used by the legacy danger probe; kept for the survivor run pose. */
export const DANGER_TILES = 3.5;
/** Reference speeds the locomotion animations were drawn for (tiles/second). */
const WALK_REFERENCE = 4.2;
const HUNTER_WALK_REFERENCE = 2.6;

interface TextFx {
  text: Phaser.GameObjects.Text;
  effect: Effect;
  rise: number;
}

interface PelletFx {
  image: Phaser.GameObjects.Image;
  effect: Effect;
}

interface PuffFx {
  image: Phaser.GameObjects.Image;
  effect: Effect;
  drift: number;
}

/**
 * The gameplay scene.
 *
 * Rendering strategy: the mansion is one pre-baked image (thousands of tiles
 * cost nothing at runtime), dynamic objects are plain sprites whose textures
 * are swapped when their level/state changes, and characters are Phaser
 * sprites driven by real spritesheet animations. Which animation an actor
 * plays is decided by `anim-state.ts`, never here.
 *
 * Everything transient (floating numbers, pellets, puffs) comes from a pool, so
 * a busy fight does not allocate or destroy game objects.
 */
export class PlayScene extends Phaser.Scene {
  private map?: Phaser.GameObjects.Image;
  private readonly bedSprites = new Map<number, Phaser.GameObjects.Image>();
  private readonly bedGlows = new Map<number, Phaser.GameObjects.Image>();
  private readonly doorSprites = new Map<number, Phaser.GameObjects.Image>();
  private readonly doorBars = new Map<number, Phaser.GameObjects.Rectangle>();
  private readonly doorShields = new Map<number, Phaser.GameObjects.Ellipse>();
  private readonly doorHp = new Map<number, number>();
  private readonly doorBroken = new Map<number, boolean>();
  private readonly doorRatio = new Map<number, number>();
  private readonly buildingSprites = new Map<number, Phaser.GameObjects.Image>();
  private readonly actorSprites = new Map<number, Phaser.GameObjects.Sprite>();
  private readonly actorAnims = new Map<number, string>();
  /** Smoothed render position per actor (the sim runs at a fixed 20 Hz). */
  private readonly renderPos = new Map<number, { x: number; y: number }>();
  private dragging = false;
  private enemySprites = new Map<number, Phaser.GameObjects.Sprite>();
  private enemyPos = new Map<number, { x: number; y: number }>();
  private readonly nameLabels = new Map<number, Phaser.GameObjects.Text>();
  private readonly torches: { image: Phaser.GameObjects.Image; phase: number }[] = [];
  private enemyAnims = new Map<number, string>();
  private sleepMarks = new Map<number, Phaser.GameObjects.Text>();
  private projectileGfx?: Phaser.GameObjects.Graphics;
  private hoverRect?: Phaser.GameObjects.Rectangle;
  private selectRect?: Phaser.GameObjects.Rectangle;

  private readonly textFx: TextFx[] = [];
  private readonly pelletFx: PelletFx[] = [];
  private readonly puffFx: PuffFx[] = [];
  private readonly textPool: Phaser.GameObjects.Text[] = [];
  private readonly pelletPool: Phaser.GameObjects.Image[] = [];
  private readonly puffPool: Phaser.GameObjects.Image[] = [];
  private lastQuality = true;

  /** Pool bookkeeping: proves transient views are recycled, not re-allocated. */
  private readonly fxStats = { spawned: 0, created: 0, released: 0 };

  constructor(private readonly runtime: GameRuntime) {
    super('PlayScene');
  }

  private get match(): Match {
    return this.runtime.match;
  }

  create(): void {
    const world = this.match.world;
    const width = world.cols * TILE;
    const height = world.rows * TILE;

    this.map = this.add.image(0, 0, MANSION_TEXTURE).setOrigin(0, 0).setDepth(DEPTH_GROUND);
    this.map.setTint(this.runtime.isLowQuality() ? 0xffffff : 0xfdf6ea);

    this.createTorches();

    this.hoverRect = this.add
      .rectangle(0, 0, TILE, TILE, 0x6fe08b, 0.12)
      .setStrokeStyle(1.5, 0x6fe08b, 0.85)
      .setVisible(false)
      .setDepth(DEPTH_OVERLAY - 1);
    this.selectRect = this.add
      .rectangle(0, 0, TILE, TILE, 0xf1e5c8, 0.1)
      .setStrokeStyle(2, 0xf1e5c8, 0.9)
      .setVisible(false)
      .setDepth(DEPTH_OVERLAY - 1);

    this.createActors();
    this.createDoorsAndBeds();

    this.cameras.main.setBounds(0, 0, width, height);
    this.cameras.main.setBackgroundColor('#06070a');
    this.cameras.main.roundPixels = true;
    const human = this.actorSprites.get(this.match.human.index);
    if (human) {
      this.cameras.main.startFollow(human, true, 0.18, 0.18, 0, -20);
    }

    this.input.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
      const tile = this.tileAt(pointer.worldX, pointer.worldY);
      this.dragging = !pointer.rightButtonDown();
      this.runtime.onTileClick(tile.x, tile.y, pointer.rightButtonDown() ? 2 : 0);
    });
    this.input.on('pointermove', (pointer: Phaser.Input.Pointer) => {
      const tile = this.tileAt(pointer.worldX, pointer.worldY);
      this.runtime.onTileHover(tile.x, tile.y);
      this.moveRect(this.hoverRect, tile.x, tile.y, true);
      // Drag steering: the runtime throttles route requests to ~10/s.
      if (this.dragging && pointer.isDown) this.runtime.onTileDrag?.(tile.x, tile.y);
    });
    this.input.on('pointerup', () => {
      this.dragging = false;
      this.runtime.onTileRelease?.();
    });
    this.input.on('pointerout', () => {
      this.runtime.onTileHover(null, null);
      this.hoverRect?.setVisible(false);
    });

    // Pressing the right button should not open the browser context menu.
    this.input.mouse?.disableContextMenu();

    this.runtime.onReady?.();
    this.sync(0);
  }

  // ------------------------------------------------------------------ setup

  /** Wall sconces: painted brackets, animated flames on top. */
  private createTorches(): void {
    for (const room of this.match.world.rooms) {
      for (const sconce of roomSconces(room)) {
        const image = this.add
          .image(sconce.x * TILE + TILE / 2, sconce.y * TILE + 6, TORCH_TEXTURE)
          .setOrigin(0.5, 0.9)
          .setDepth(DEPTH_DECOR);
        this.torches.push({ image, phase: Math.random() * Math.PI * 2 });
      }
    }
    if (this.runtime.isLowQuality()) {
      for (const torch of this.torches) torch.image.setVisible(false);
    }
  }

  private createActors(): void {
    for (const player of this.match.players) {
      const key = survivorSheetKey(player.index);
      const sprite = this.add
        .sprite(player.x * TILE, player.y * TILE, key, 0)
        .setOrigin(0.5, 0.82)
        .setDepth(DEPTH_OBJECT_BASE + player.y * TILE);
      sprite.play(animKey(key, 'idle'));
      this.actorSprites.set(player.index, sprite);
      this.actorAnims.set(player.index, animKey(key, 'idle'));

      const label = this.add
        .text(player.x * TILE, player.y * TILE + 6, player.isBot ? player.name : 'You', {
          fontFamily: '"Inter", "Segoe UI", system-ui, sans-serif',
          fontSize: '9px',
          color: player.isBot ? '#9aa0aa' : '#7fd39b',
        })
        .setOrigin(0.5, 0)
        .setDepth(DEPTH_OVERLAY - 2);
      this.nameLabels.set(player.index, label);

      const zzz = this.add
        .text(player.x * TILE + 10, player.y * TILE - 26, 'z', {
          fontFamily: '"Inter", "Segoe UI", system-ui, sans-serif',
          fontSize: '12px',
          color: '#9fc6ff',
        })
        .setOrigin(0.5, 1)
        .setDepth(DEPTH_OVERLAY)
        .setVisible(false);
      this.sleepMarks.set(player.index, zzz);
    }

    this.projectileGfx = this.add.graphics().setDepth(DEPTH_OVERLAY - 3);
  }

  private createDoorsAndBeds(): void {
    for (const player of this.match.players) {
      const room = this.match.world.roomById(player.roomId);

      const glow = this.add
        .image((room.bed.x + 0.5) * TILE, (room.bed.y + 0.5) * TILE, 'glow')
        .setAlpha(0)
        .setScale(0.5)
        .setDepth(DEPTH_OBJECT_BASE + room.bed.y * TILE - 1);
      this.bedGlows.set(player.index, glow);

      const bed = this.add
        .image((room.bed.x + 0.5) * TILE, (room.bed.y + 0.5) * TILE, bedTextureKey(player.bed.level))
        .setDepth(DEPTH_OBJECT_BASE + room.bed.y * TILE);
      this.bedSprites.set(player.index, bed);

      const first = room.doorCells[0];
      const door = this.add
        .image(first.x * TILE, first.y * TILE, doorTextureKey(player.door.level, 'intact'))
        .setOrigin(0, 0)
        .setDepth(DEPTH_OBJECT_BASE + first.y * TILE + TILE);
      this.doorSprites.set(player.index, door);
      this.doorHp.set(player.index, player.door.hp);
      this.doorBroken.set(player.index, !player.door.alive);
      this.doorRatio.set(player.index, player.door.hpRatio);

      const bar = this.add
        .rectangle(first.x * TILE + TILE, first.y * TILE - 5, TILE * 1.6, 4, 0xe0464b, 0.9)
        .setOrigin(0.5, 0.5)
        .setDepth(DEPTH_OVERLAY - 3);
      this.doorBars.set(player.index, bar);

      const shield = this.add
        .ellipse(
          first.x * TILE + TILE,
          first.y * TILE + TILE / 2,
          TILE * 2 + 8,
          TILE + 6,
          0x4f9de8,
          0,
        )
        .setStrokeStyle(2.5, 0x4f9de8, 0.9)
        .setVisible(false)
        .setDepth(DEPTH_OBJECT_BASE + first.y * TILE + TILE + 1);
      this.doorShields.set(player.index, shield);
    }
  }

  // ------------------------------------------------------------------ frame

  override update(_time: number, delta: number): void {
    const dt = Math.min(0.1, Math.max(0, delta / 1000));
    this.runtime.tick(dt);
    this.sync(dt);

    if (this.runtime.isLowQuality() !== this.lastQuality) {
      this.lastQuality = this.runtime.isLowQuality();
      void 0;
      for (const torch of this.torches) torch.image.setVisible(!this.lastQuality);
      // the mansion texture bakes glows and cobwebs, so re-bake it when the
      // player switches quality in the options panel
      bakeMansion(this, this.match.world, this.lastQuality);
      this.map?.setTexture(MANSION_TEXTURE);
    }
  }

  private sync(dt: number): void {
    this.syncAmbient(dt);
    this.syncPlayers(dt);
    this.syncDoors(dt);
    this.syncBuildings();
    this.syncEnemies(dt);
    this.syncProjectiles();
    this.syncEffects(dt);
  }

  /** Ambient animation that does not depend on any entity: flames and glows. */
  private syncAmbient(_dt: number): void {
    if (this.runtime.isLowQuality()) return;
    const now = this.time.now / 1000;
    for (const torch of this.torches) {
      const flicker = Math.sin(now * 11 + torch.phase) * 0.5 + Math.sin(now * 23 + torch.phase * 2) * 0.25;
      torch.image.setScale(1 + flicker * 0.12, 1 + flicker * 0.22);
      torch.image.setAlpha(0.82 + flicker * 0.14);
    }
  }

  private syncPlayers(dt: number): void {
    for (const player of this.match.players) {
      const sprite = this.actorSprites.get(player.index);
      const label = this.nameLabels.get(player.index);
      if (!sprite) continue;

      const target = { x: player.x * TILE, y: player.y * TILE };
      const shown = this.renderPos.get(player.index) ?? target;
      const next = shouldSnap(shown.x, shown.y, target.x, target.y)
        ? target
        : { x: smoothTo(shown.x, target.x, dt), y: smoothTo(shown.y, target.y, dt) };
      this.renderPos.set(player.index, next);
      sprite.setPosition(next.x, next.y);
      sprite.setDepth(DEPTH_OBJECT_BASE + player.y * TILE);

      const cornered = this.enemyInRoom(player);
      // Face the way the sprite is actually travelling, so a moving actor is
      // never seen walking sideways.
      const drift = { x: target.x - shown.x, y: target.y - shown.y };
      const facing =
        player.moving && Math.hypot(drift.x, drift.y) > 0.01
          ? facingFromVector(drift.x, drift.y, player.facing as Facing)
          : (player.facing as Facing);
      const anim = survivorAnimState({
        alive: player.alive,
        victory: this.match.state === 'victory' && !player.isBot,
        hitFlash: player.hitFlash,
        repairing: player.repairRemaining > 0 || player.action === 'repair',
        building: player.action === 'build' && player.actionTimer > 0,
        upgrading: player.action === 'upgrade' && player.actionTimer > 0,
        cornered: cornered && player.alive,
        moving: player.moving,
        running: player.moving && (cornered || player.hitFlash > 0),
        facing,
      });
      const key = animKey(survivorSheetKey(player.index), rowForActorState(anim.state, anim.facing));
      if (this.actorAnims.get(player.index) !== key) {
        this.actorAnims.set(player.index, key);
        // `true` restarts only when the animation really changed: re-entering
        // the same state keeps its frame, so nothing stutters on a held key
        sprite.play(key, true);
      }
      // locomotion playback follows the actor's real speed so feet never skate
      const speed = player.moving ? PLAYER.speed : 0;
      sprite.anims.timeScale = locomotionTimeScale(anim.state, speed, WALK_REFERENCE);

      sprite.setAlpha(player.alive ? 1 : 0.9);
      if (player.hitFlash > 0) {
        sprite.setTintFill(0xffd2d4);
      } else {
        sprite.clearTint();
      }

      // Sleep pose: curled lean + slow breath, plus a floating Z. Purely view
      // state — the simulation decides `player.sleeping`.
      if (player.sleeping && player.alive) {
        const breath = Math.sin(this.time.now / 900 + player.index) * 0.02;
        sprite.setAngle(-9);
        sprite.setScale(1, 0.96 + breath);
      } else {
        sprite.setAngle(0);
        sprite.setScale(1, 1);
      }
      const zzz = this.sleepMarks.get(player.index);
      if (zzz) {
        zzz.setVisible(player.sleeping && player.alive);
        if (player.sleeping && player.alive) {
          const phase = (this.time.now / 1400 + player.index * 0.3) % 1;
          zzz.setPosition(next.x + 10 + phase * 5, next.y - 24 - phase * 10);
          zzz.setAlpha(0.95 - phase * 0.65);
          zzz.setDepth(DEPTH_OBJECT_BASE + player.y * TILE + 1);
        }
      }

      const bed = this.bedSprites.get(player.index);
      const bedKey = bedTextureKey(player.bed.level);
      if (bed && bed.texture.key !== bedKey) {
        bed.setTexture(bedKey);
        // a bed upgrade pops: brief scale tween, never a per-frame restart
        this.tweens.add({ targets: bed, scale: { from: 1.12, to: 1 }, duration: 220, ease: 'Quad.easeOut' });
      }
      // income glow: the bed breathes while it is printing gold
      const glow = this.bedGlows.get(player.index);
      if (glow) {
        const beat = Math.sin(this.time.now / 420 + player.index) * 0.5 + 0.5;
        glow.setAlpha(player.alive && player.bed.income > 0 ? 0.12 + beat * 0.16 : 0);
        glow.setScale(0.42 + beat * 0.06);
      }

      if (label) {
        label.setPosition(player.x * TILE, player.y * TILE + 8);
        label.setDepth(DEPTH_OVERLAY - 2);
        label.setAlpha(player.alive ? 1 : 0.55);
        if (!player.alive && label.text !== `${player.isBot ? player.name : 'You'} ✕`) {
          label.setText(`${player.isBot ? player.name : 'You'} ✕`);
          label.setColor('#8c5158');
        }
      }
    }
    void dt;
  }

  private syncDoors(dt: number): void {
    for (const player of this.match.players) {
      const door = this.doorSprites.get(player.index);
      if (!door) continue;
      const state = !player.door.alive ? 'broken' : player.door.hpRatio < 0.4 ? 'damaged' : 'intact';
      const key = doorTextureKey(player.door.level, state);
      if (door.texture.key !== key) door.setTexture(key);

      // A door that gets smashed plays a short shake + dust puff exactly once.
      const wasBroken = this.doorBroken.get(player.index) ?? false;
      if (!player.door.alive && !wasBroken) {
        this.doorBroken.set(player.index, true);
        this.tweens.add({
          targets: door,
          x: { from: door.x - 3, to: door.x },
          duration: 160,
          yoyo: true,
          repeat: 1,
          ease: 'Sine.easeInOut',
        });
        const anchor = this.match.world.roomById(player.roomId).doorAnchor;
        this.spawnPuff(anchor.x + 0.5, anchor.y + 0.5, 0xff9aa0, 2.4);
      } else if (player.door.alive && wasBroken) {
        this.doorBroken.set(player.index, false);
      }
      door.setAlpha(player.door.alive ? 1 : 0.75);

      // Smooth health bar: the displayed value chases the real one, so a hit
      // reads as a slide instead of a teleport.
      const target = player.door.hpRatio;
      const shown = Phaser.Math.Linear(this.doorRatio.get(player.index) ?? target, target, Math.min(1, dt * 9));
      this.doorRatio.set(player.index, shown);
      const bar = this.doorBars.get(player.index);
      if (bar) {
        bar.setVisible(player.door.alive && shown < 0.999);
        bar.width = Math.max(2, TILE * 1.6 * shown);
        bar.fillColor = shown > 0.5 ? 0xe0a44b : shown > 0.25 ? 0xe0834b : 0xe0464b;
      }
      this.doorHp.set(player.index, player.door.hp);

      const shield = this.doorShields.get(player.index);
      if (shield) {
        shield.setVisible(player.shielded && player.door.alive);
        if (player.shielded) shield.setAlpha(0.55 + Math.sin(this.time.now / 90) * 0.3);
      }
    }
  }

  private syncBuildings(): void {
    const seen = new Set<number>();
    for (const player of this.match.players) {
      for (const building of player.buildings) {
        seen.add(building.id);
        let sprite = this.buildingSprites.get(building.id);
        const key = buildingTextureKey(building.type, Math.min(building.level, 3));
        const x = building.cell.x * TILE + TILE / 2;
        const y = building.cell.y * TILE + TILE / 2;
        if (!sprite) {
          sprite = this.add.image(x, y, key).setOrigin(0.5, 0.5);
          this.buildingSprites.set(building.id, sprite);
        } else if (sprite.texture.key !== key) {
          sprite.setTexture(key);
          this.tweens.add({ targets: sprite, scale: { from: 1.18, to: 1 }, duration: 200, ease: 'Back.easeOut' });
        }
        sprite.setPosition(x, y);
        sprite.setDepth(DEPTH_OBJECT_BASE + building.cell.y * TILE + TILE - 2);
        if (building.isTurret) {
          // painters bake the turret pointing up; aim is radians in world space.
          // Rotate towards the target instead of snapping, so sweeping looks alive.
          const wanted = building.aim + Math.PI / 2;
          sprite.rotation = Phaser.Math.Angle.RotateTo(sprite.rotation, wanted, 0.22);
        }
        if (building.flash > 0) {
          sprite.setTintFill(0xffffff);
          sprite.setAlpha(0.65 + Math.min(0.35, building.flash));
        } else {
          sprite.clearTint();
          sprite.setAlpha(1);
        }
      }
    }
    for (const [id, sprite] of this.buildingSprites) {
      if (seen.has(id)) continue;
      sprite.destroy();
      this.buildingSprites.delete(id);
    }
  }

  /**
   * The horde: one pooled sprite per live enemy, keyed by `uid`. Positions are
   * interpolated between simulation steps and the walk cadence follows the
   * archetype's speed, so a Runner visibly outpaces a Brute.
   */
  private syncEnemies(dt: number): void {
    const seen = new Set<number>();
    for (const enemy of this.match.enemies) {
      if (!enemy.alive && enemy.state !== 'dying') continue;
      seen.add(enemy.uid);
      let sprite = this.enemySprites.get(enemy.uid);
      if (!sprite) {
        sprite = this.add
          .sprite(enemy.x * TILE, enemy.y * TILE, HUNTER_SHEET_KEY, 0)
          .setOrigin(0.5, 0.86)
          .setScale(enemy.def.scale);
        sprite.setTint(Phaser.Display.Color.HexStringToColor(enemy.def.colours.body).color);
        this.enemySprites.set(enemy.uid, sprite);
        this.enemyPos.set(enemy.uid, { x: enemy.x * TILE, y: enemy.y * TILE });
      }
      const target = { x: enemy.x * TILE, y: enemy.y * TILE };
      const current = this.enemyPos.get(enemy.uid) ?? target;
      const next =
        shouldSnap(current.x, current.y, target.x, target.y)
          ? target
          : { x: smoothTo(current.x, target.x, dt), y: smoothTo(current.y, target.y, dt) };
      this.enemyPos.set(enemy.uid, next);
      sprite.setPosition(next.x, next.y);
      sprite.setDepth(DEPTH_OBJECT_BASE + enemy.y * TILE);
      const moving = enemy.path.length > 0;
      const attacking = enemy.state === 'attackingDoor' || enemy.state === 'attackingPlayer';
      const state = attacking ? 'doorAttack' : moving ? 'walk' : 'idle';
      const facing = enemy.facing >= 0 ? 'right' : 'left';
      const key = animKey(HUNTER_SHEET_KEY, rowForHunterState(state as never, facing as never));
      if (this.enemyAnims.get(enemy.uid) !== key) {
        this.enemyAnims.set(enemy.uid, key);
        sprite.play(key, true);
      }
      sprite.anims.timeScale = Math.max(0.6, Math.min(2.2, enemy.def.speed / HUNTER_WALK_REFERENCE));
      if (enemy.hitFlash > 0) sprite.setTintFill(0xffd7d7);
      else sprite.setTint(Phaser.Display.Color.HexStringToColor(enemy.def.colours.body).color);
      sprite.setAlpha(enemy.state === 'dying' ? Math.max(0, enemy.fuse / 0.45) : 1);
      sprite.setScale(enemy.def.scale * (enemy.isBoss ? 1.15 : 1));
    }
    for (const [uid, sprite] of this.enemySprites) {
      if (seen.has(uid)) continue;
      sprite.destroy();
      this.enemySprites.delete(uid);
      this.enemyPos.delete(uid);
      this.enemyAnims.delete(uid);
    }
  }

  /** Bullets in flight, drawn from the simulation projectile pool. */
  private syncProjectiles(): void {
    const gfx = this.projectileGfx;
    if (!gfx) return;
    gfx.clear();
    for (const projectile of this.match.projectiles) {
      if (!projectile.active) continue;
      const colour = Phaser.Display.Color.HexStringToColor(projectile.colour).color;
      gfx.fillStyle(colour, 0.95);
      const size = projectile.kind === 'plasma' ? 5 : projectile.kind === 'pellet' ? 2 : 2.6;
      gfx.fillCircle(projectile.x * TILE, projectile.y * TILE, size);
    }
  }

  private enemyInRoom(player: Player): boolean {
    const room = this.match.world.roomById(player.roomId);
    for (const enemy of this.match.enemies) {
      if (!enemy.alive) continue;
      const cell = { x: Math.floor(enemy.x), y: Math.floor(enemy.y) };
      if (this.match.world.roomOf(cell.x, cell.y)?.id === room.id) return true;
    }
    return false;
  }

  // ----------------------------------------------------------------- effects

  /**
   * Effects are mirrored from the simulation list. Views are pooled and keyed by
   * the effect object itself, so list compaction cannot leak or double-spawn.
   */
  private syncEffects(dt: number): void {
    const list = this.match.effects.list;
    const alive = new Set<Effect>();
    for (const effect of list) {
      alive.add(effect);
      this.ensureEffectView(effect);
    }

    for (let i = this.textFx.length - 1; i >= 0; i--) {
      const view = this.textFx[i];
      if (!alive.has(view.effect)) {
        view.text.setVisible(false);
        this.textPool.push(view.text);
        this.fxStats.released += 1;
        this.textFx.splice(i, 1);
        continue;
      }
      const t = Math.min(1, view.effect.age / Math.max(0.001, view.effect.life));
      view.text.setY(view.text.y - view.rise * dt);
      view.text.setAlpha(1 - t * t);
    }

    for (let i = this.pelletFx.length - 1; i >= 0; i--) {
      const view = this.pelletFx[i];
      if (!alive.has(view.effect)) {
        view.image.setVisible(false);
        this.pelletPool.push(view.image);
        this.fxStats.released += 1;
        this.pelletFx.splice(i, 1);
        continue;
      }
      const e = view.effect;
      const t = Math.min(1, e.age / Math.max(0.001, e.life));
      const x = Phaser.Math.Linear(e.x, e.tx ?? e.x, t) * TILE;
      const y = Phaser.Math.Linear(e.y, e.ty ?? e.y, t) * TILE;
      view.image.setPosition(x, y);
      view.image.setAlpha(t > 0.85 ? (1 - t) / 0.15 : 1);
    }

    for (let i = this.puffFx.length - 1; i >= 0; i--) {
      const view = this.puffFx[i];
      if (!alive.has(view.effect)) {
        view.image.setVisible(false);
        this.puffPool.push(view.image);
        this.fxStats.released += 1;
        this.puffFx.splice(i, 1);
        continue;
      }
      const e = view.effect;
      const t = Math.min(1, e.age / Math.max(0.001, e.life));
      const radius = (e.radius ?? 0.6) * TILE * (0.3 + t * 0.9);
      view.image.setScale((radius / 64) * (1 + view.drift * 0.15));
      view.image.setAlpha((1 - t) * 0.55);
    }
  }

  private ensureEffectView(effect: Effect): void {
    this.fxStats.spawned += 1;
    if (effect.kind === 'damage' || effect.kind === 'gold' || effect.kind === 'energy' || effect.kind === 'text') {
      if (this.textFx.some((view) => view.effect === effect)) return;
      const colour =
        effect.kind === 'damage'
          ? '#ff8f92'
          : effect.kind === 'gold'
            ? '#e8c87a'
            : effect.kind === 'energy'
              ? '#8fd0ff'
              : '#e6e2d4';
      const text = this.takeText(colour, effect.kind === 'damage');
      text.setText(String(effect.text ?? ''));
      text.setPosition(effect.x * TILE, effect.y * TILE);
      text.setVisible(true);
      this.textFx.push({ text, effect, rise: effect.kind === 'damage' ? 18 : 24 });
      return;
    }

    if (effect.kind === 'projectile') {
      if (this.pelletFx.some((view) => view.effect === effect)) return;
      const image = this.pelletPool.pop() ?? this.createPellet();
      image.setVisible(true).setPosition(effect.x * TILE, effect.y * TILE);
      this.pelletFx.push({ image, effect });
      return;
    }

    if (effect.kind === 'hit' || effect.kind === 'build' || effect.kind === 'repair' || effect.kind === 'shield'
      || effect.kind === 'death' || effect.kind === 'cast' || effect.kind === 'levelup') {
      if (this.puffFx.some((view) => view.effect === effect)) return;
      const tint =
        effect.kind === 'repair'
          ? 0x7fd39b
          : effect.kind === 'shield'
            ? 0x4f9de8
            : effect.kind === 'cast'
              ? 0xb98bf0
              : effect.kind === 'levelup'
                ? 0xe8c87a
                : effect.kind === 'death'
                  ? 0x8d2027
                  : effect.kind === 'build'
                    ? 0xd9b071
                    : 0xff9aa0;
      const image = this.puffPool.pop() ?? this.createPuff();
      image.setVisible(true).setTint(tint).setPosition(effect.x * TILE, effect.y * TILE);
      this.puffFx.push({ image, effect, drift: Math.random() });
    }
  }

  /**
   * A puff the scene spawns itself (a door breaking). These are owned by their
   * tween rather than by the simulation effect list, so they are never in
   * `puffFx` and can only be released once.
   */
  private spawnPuff(x: number, y: number, tint: number, radius: number): void {
    const image = this.puffPool.pop() ?? this.createPuff();
    image.setVisible(true).setTint(tint).setPosition(x * TILE, y * TILE).setAlpha(0.6);
    image.setScale(0.25);
    this.tweens.add({
      targets: image,
      alpha: 0,
      scale: Math.max(0.4, radius * 0.32),
      duration: 420,
      ease: 'Quad.easeOut',
      onComplete: () => {
        image.setVisible(false);
        this.puffPool.push(image);
        this.fxStats.released += 1;
      },
    });
  }

  private createPellet(): Phaser.GameObjects.Image {
    this.fxStats.created += 1;
    return this.add.image(0, 0, PELLET_TEXTURE).setDepth(DEPTH_OVERLAY - 10);
  }

  private createPuff(): Phaser.GameObjects.Image {
    this.fxStats.created += 1;
    return this.add.image(0, 0, 'glow').setDepth(DEPTH_OVERLAY - 12);
  }

  private takeText(colour: string, damage: boolean): Phaser.GameObjects.Text {
    const pooled = this.textPool.pop();
    if (pooled) {
      pooled.setColor(colour);
      pooled.setFontSize(damage ? 11 : 10);
      return pooled;
    }
    this.fxStats.created += 1;
    return this.add
      .text(0, 0, '', {
        fontFamily: '"Inter", "Segoe UI", system-ui, sans-serif',
        fontSize: damage ? '11px' : '10px',
        color: colour,
        stroke: '#05060a',
        strokeThickness: 3,
      })
      .setOrigin(0.5, 0.5)
      .setDepth(DEPTH_OVERLAY);
  }

  // ------------------------------------------------------------------ helpers

  private tileAt(worldX: number, worldY: number): { x: number; y: number } {
    return { x: Math.floor(worldX / TILE), y: Math.floor(worldY / TILE) };
  }

  /** Debug/QA snapshot used by the headless render test. */
  debugCounts(): {
    torches: number;
    liveText: number;
    livePellets: number;
    livePuffs: number;
    pooled: number;
    fx: { spawned: number; created: number; released: number };
  } {
    return {
      torches: this.torches.length,
      liveText: this.textFx.length,
      livePellets: this.pelletFx.length,
      livePuffs: this.puffFx.length,
      pooled: this.textPool.length + this.pelletPool.length + this.puffPool.length,
      fx: { ...this.fxStats },
    };
  }

  /** Highlights the build target chosen in the DOM build panel. */
  setSelection(cell: { x: number; y: number } | null): void {
    if (!cell) {
      this.selectRect?.setVisible(false);
      return;
    }
    this.moveRect(this.selectRect, cell.x, cell.y, true);
  }

  private moveRect(rect: Phaser.GameObjects.Rectangle | undefined, x: number, y: number, visible: boolean): void {
    if (!rect) return;
    rect.setPosition(x * TILE + TILE / 2, y * TILE + TILE / 2);
    rect.setVisible(visible);
  }
}
