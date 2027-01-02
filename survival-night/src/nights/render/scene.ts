/**
 * The Phaser scene: isometric rendering of the simulation.
 *
 * The simulation is stepped by the app through `bridge.tick`; this scene never
 * mutates game state. It bakes the map into one texture, registers animation
 * sheets, and then syncs sprites to the state every frame.
 *
 * Objects are depth-sorted by their isometric depth (x + y), so a zombie walking
 * behind a wall really is drawn behind it.
 */

import * as Phaser from 'phaser';
import type { GameState } from '../sim/game';
import { drainEvents, playerAnimation } from '../sim/game';
import { ENEMY_ORDER } from '../data/enemies';
import { WEAPONS } from '../data/weapons';
import { clamp } from '../core/math';
import {
  ACTOR_CELL,
  CLIP_FPS,
  CLIP_FRAMES,
  DIRS,
  ENEMY_CLIPS,
  PLAYER_CLIPS,
  bakeEnemySheet,
  bakeItemSprite,
  bakePlayerSheet,
  bakeWeaponSprite,
  createCanvas,
  frameIndex,
  rowFor,
  type SheetCanvas,
} from './actors';
import { TILE_H, TILE_W, ambientTint, isoBounds, isoToScreen, paintGround, type IsoBounds } from './iso';

export const PLAYER_TEXTURE = 'sn-player';
export const ENEMY_TEXTURE = (kind: string) => `sn-enemy-${kind}`;
export const GROUND_TEXTURE = 'sn-ground';

export interface NightsBridge {
  /** Current run, or null while the menu is up. */
  state: GameState | null;
  /** Advances the simulation by a real delta in milliseconds. */
  tick(dtMs: number): void;
  quality(): 'high' | 'low';
  /** Fired once the scene is created; receives the live scene. */
  onSceneReady?(scene: NightsScene): void;
  /** Gameplay events the scene shows as effects (already drained by the app?). */
  onEvents?(events: ReturnType<typeof drainEvents>): void;
}

interface EnemyView {
  sprite: Phaser.GameObjects.Sprite;
  shadow?: Phaser.GameObjects.Image;
}

const DEPTH = {
  ground: 0,
  shadow: 1,
  pickup: 2,
  actor: 10,
  overhead: 9000,
  bullet: 9500,
  fx: 9800,
  ui: 12000,
};

export class NightsScene extends Phaser.Scene {
  private readonly bridge: NightsBridge;
  private bounds: IsoBounds = { width: 0, height: 0, offsetX: 0, offsetY: 0 };
  private ground?: Phaser.GameObjects.Image;
  private playerSprite?: Phaser.GameObjects.Sprite;
  private weaponSprite?: Phaser.GameObjects.Image;
  private muzzle?: Phaser.GameObjects.Image;
  private readonly enemyViews = new Map<number, EnemyView>();
  private readonly bulletImages: Phaser.GameObjects.Image[] = [];
  private readonly pickupImages: Phaser.GameObjects.Image[] = [];
  private readonly structureImages: Phaser.GameObjects.Image[] = [];
  private bars!: Phaser.GameObjects.Graphics;
  private readonly damageTexts: Phaser.GameObjects.Text[] = [];
  private readonly fog: Phaser.GameObjects.Image[] = [];
  private baseImage?: Phaser.GameObjects.Image;
  private bakedGeneration = -1;
  private lastQuality: 'high' | 'low' = 'high';
  private fogSeed = 0;
  /** Full-screen colour wash that sells night-time without tinting every sprite. */
  private veil?: Phaser.GameObjects.Rectangle;

  constructor(bridge: NightsBridge) {
    super('Nights');
    this.bridge = bridge;
  }

  create(): void {
    this.cameras.main.setBackgroundColor('#07080b');
    this.scale.on('resize', () => this.applyZoom());
    // Character sheets, item sprites and animations are style-only: bake them once
    // per scene. Re-creating a texture that a running animation still references
    // leaves Phaser with dangling frames.
    this.bakeStaticTextures();
    this.bakeActorSheets();

    this.bars = this.add.graphics();
    this.bars.setDepth(DEPTH.overhead);
    this.veil = this.add
      .rectangle(0, 0, this.scale.width, this.scale.height, 0x060b16, 0.45)
      .setOrigin(0, 0)
      .setScrollFactor(0)
      .setDepth(DEPTH.fx - 2);
    this.lastQuality = this.bridge.quality();
    this.rebuild();
    this.bridge.onSceneReady?.(this);
  }

  // ------------------------------------------------------------------ baking

  private bakeActorSheets(): void {
    const bake = (key: string, canvas: HTMLCanvasElement, clips: typeof PLAYER_CLIPS) => {
      if (this.textures.exists(key)) return;
      const texture = this.textures.addCanvas(key, canvas);
      if (!texture) return;
      const columns = Math.floor(canvas.width / ACTOR_CELL.w);
      const rows = Math.floor(canvas.height / ACTOR_CELL.h);
      let index = 0;
      for (let row = 0; row < rows; row++) {
        for (let column = 0; column < columns; column++) {
          texture.add(index, 0, column * ACTOR_CELL.w, row * ACTOR_CELL.h, ACTOR_CELL.w, ACTOR_CELL.h);
          index += 1;
        }
      }
      for (const clip of clips) {
        for (const dir of DIRS) {
          const animKey = this.animKey(key, clip, dir);
          if (this.anims.exists(animKey)) continue;
          const start = rowFor(clip, dir, clips) * columns;
          const frames = CLIP_FRAMES[clip];
          this.anims.create({
            key: animKey,
            frames: this.anims.generateFrameNumbers(key, { start, end: start + frames - 1 }),
            frameRate: CLIP_FPS[clip],
            repeat: clip === 'death' || clip === 'hurt' || clip === 'attack' ? 0 : -1,
          });
        }
      }
    };

    bake(PLAYER_TEXTURE, bakePlayerSheet(), PLAYER_CLIPS);
    for (const kind of ENEMY_ORDER) {
      bake(ENEMY_TEXTURE(kind), bakeEnemySheet(kind), ENEMY_CLIPS);
    }
  }

  private animKey(sheet: string, clip: string, dir: string): string {
    return `${sheet}:${clip}:${dir}`;
  }

  private bakeItemTexture(key: string, kind: Parameters<typeof bakeItemSprite>[0]): void {
    if (this.textures.exists(key)) return;
    const { canvas } = createCanvas(48, 48);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const painted = bakeItemSprite(kind);
    ctx.drawImage(painted, 0, 0);
    this.textures.addCanvas(key, canvas);
  }

  private bakeStaticTextures(): void {
    this.bakeItemTexture('sn-coin', 'coin');
    this.bakeItemTexture('sn-ammo', 'ammo');
    this.bakeItemTexture('sn-medkit', 'medkit');
    this.bakeItemTexture('sn-supply', 'supply');
    this.bakeItemTexture('sn-bullet', 'bullet');
    this.bakeItemTexture('sn-shadow', 'shadow');
    this.bakeItemTexture('sn-fog', 'fog');
    this.bakeItemTexture('sn-barricade', 'barricade');
    this.bakeItemTexture('sn-spikes', 'spikes');
    this.bakeItemTexture('sn-turret', 'turret');
    this.bakeItemTexture('sn-base', 'base');
    this.bakeItemTexture('sn-muzzle', 'muzzle');
    this.bakeItemTexture('sn-spark', 'spark');

    for (const id of Object.keys(WEAPONS) as (keyof typeof WEAPONS)[]) {
      const key = `sn-weapon-${id}`;
      if (this.textures.exists(key)) continue;
      const sheet = bakeWeaponSprite(id);
      this.textures.addCanvas(key, sheet);
    }
  }

  /** Rebuilds the ground, sprites and pools for the current run. */
  private rebuild(): void {
    const state = this.bridge.state;
    if (!state) return;
    this.bakedGeneration = state.generation;
    this.bounds = isoBounds(state.world);
    // Safety net only: if the texture manager was cleared, restore the sheets. They
    // are never rebuilt for a normal new run, because a running animation holds
    // references to its frames.
    if (!this.textures.exists(PLAYER_TEXTURE)) {
      this.bakeStaticTextures();
      this.bakeActorSheets();
    }

    if (this.ground) this.ground.destroy();
    const { canvas, ctx } = createCanvas(this.bounds.width, this.bounds.height);
    paintGround(ctx, state.world, this.bounds, { quality: this.bridge.quality() });
    const key = `${GROUND_TEXTURE}-${state.generation}`;
    if (this.textures.exists(key)) this.textures.remove(key);
    this.textures.addCanvas(key, canvas);
    this.ground = this.add.image(0, 0, key).setOrigin(0, 0).setDepth(DEPTH.ground);

    if (this.playerSprite) this.playerSprite.destroy();
    this.playerSprite = this.add
      .sprite(0, 0, PLAYER_TEXTURE)
      .setOrigin(0.5, 0.91)
      .setDepth(DEPTH.actor)
      .setScale(1);

    if (this.weaponSprite) this.weaponSprite.destroy();
    this.weaponSprite = this.add.image(0, 0, 'sn-weapon-pistol').setDepth(DEPTH.actor + 1).setOrigin(0.5, 0.6);

    if (this.muzzle) this.muzzle.destroy();
    this.muzzle = this.add.image(0, 0, 'sn-muzzle').setDepth(DEPTH.fx).setVisible(false).setScale(0.6);

    if (this.baseImage) this.baseImage.destroy();
    if (state.base) {
      const point = isoToScreen(state.base.x, state.base.y, this.bounds);
      this.baseImage = this.add
        .image(point.x, point.y + TILE_H / 2, 'sn-base')
        .setDepth(DEPTH.actor - 1)
        .setScale(1.4);
    } else {
      this.baseImage = undefined;
    }

    // Camera framing: roughly 22 tiles across, clamped so small screens still see
    // enough of the horde.
    this.cameras.main.setBounds(0, 0, this.bounds.width, this.bounds.height);
    if (this.playerSprite) this.cameras.main.startFollow(this.playerSprite, true, 0.12, 0.12);
    this.applyZoom();

    this.buildFog(state);
    this.rebuildPools(state);
  }

  private applyZoom(): void {
    const width = this.scale.width || 800;
    const zoom = clamp(width / (TILE_W * 15), 0.55, 1.5);
    this.cameras.main.setZoom(zoom);
  }

  private buildFog(state: GameState): void {
    for (const image of this.fog) image.destroy();
    this.fog.length = 0;
    if (this.bridge.quality() === 'low') return;
    const count = state.mode === 'zombie' ? 14 : 9;
    for (let i = 0; i < count; i++) {
      const x = ((i * 977) % this.bounds.width) + 40;
      const y = ((i * 613) % this.bounds.height) + 40;
      const image = this.add
        .image(x, y, 'sn-fog')
        .setDepth(DEPTH.overhead - 1)
        .setAlpha(0.42)
        .setScale(5 + (i % 3));
      this.fog.push(image);
    }
    this.fogSeed = (this.fogSeed + 1) % 1000;
  }

  /** Pre-creates the pooled sprites for bullets, loot and structures. */
  private rebuildPools(state: GameState): void {
    for (const image of this.bulletImages) image.destroy();
    this.bulletImages.length = 0;
    const bulletCap = Math.min(96, state.bullets.length);
    for (let i = 0; i < bulletCap; i++) {
      this.bulletImages.push(this.add.image(0, 0, 'sn-bullet').setDepth(DEPTH.bullet).setVisible(false));
    }

    for (const image of this.pickupImages) image.destroy();
    this.pickupImages.length = 0;
    for (const image of this.structureImages) image.destroy();
    this.structureImages.length = 0;

    for (const view of this.enemyViews.values()) {
      view.sprite.destroy();
      view.shadow?.destroy();
    }
    this.enemyViews.clear();

    for (const text of this.damageTexts) text.destroy();
    this.damageTexts.length = 0;
    for (let i = 0; i < 14; i++) {
      const text = this.add
        .text(0, 0, '', { fontFamily: 'monospace', fontSize: '13px', color: '#ffd88a' })
        .setOrigin(0.5, 1)
        .setDepth(DEPTH.fx)
        .setVisible(false);
      this.damageTexts.push(text);
    }
  }

  // ------------------------------------------------------------------ update

  override update(_time: number, deltaMs: number): void {
    this.bridge.tick(deltaMs);
    const state = this.bridge.state;
    if (!state) return;
    if (state.generation !== this.bakedGeneration) this.rebuild();
    if (this.bridge.quality() !== this.lastQuality) {
      this.lastQuality = this.bridge.quality();
      this.rebuild();
    }
    this.sync(state, deltaMs / 1000);
  }

  private depthFor(x: number, y: number): number {
    return DEPTH.actor + (x + y) * 4;
  }

  private sync(state: GameState, dt: number): void {
    const bounds = this.bounds;
    const player = state.player;
    const playerPoint = isoToScreen(player.x, player.y, bounds);

    // ---- player ---------------------------------------------------------
    if (this.playerSprite) {
      const clip = playerAnimation(player);
      const anim = this.animKey(PLAYER_TEXTURE, clip, player.dir);
      this.playerSprite.setPosition(playerPoint.x, playerPoint.y);
      this.playerSprite.setDepth(this.depthFor(player.x, player.y));
      if (this.anims.exists(anim) && this.playerSprite.anims.currentAnim?.key !== anim) {
        this.playerSprite.play({ key: anim, startFrame: 0 }, true);
      }
      if (clip === 'death') this.playerSprite.anims.pause();
      this.playerSprite.setAlpha(player.invuln > 0 && Math.floor(player.invuln * 20) % 2 === 0 ? 0.55 : 1);
    }

    if (this.weaponSprite) {
      const def = WEAPONS[player.weapon];
      const flip = Math.cos(player.aimAngle) < 0;
      this.weaponSprite.setTexture(`sn-weapon-${def.id}`);
      this.weaponSprite.setPosition(
        playerPoint.x + Math.cos(player.aimAngle) * 18,
        playerPoint.y - 20 + Math.sin(player.aimAngle) * 8,
      );
      this.weaponSprite.setFlipY(flip);
      this.weaponSprite.setDepth(this.depthFor(player.x, player.y) + 1);
      this.weaponSprite.setVisible(player.alive && player.anim !== 'death');
    }

    // ---- enemies --------------------------------------------------------
    const seen = new Set<number>();
    for (const enemy of state.enemies) {
      if (!enemy.alive && enemy.state !== 'dead') continue;
      seen.add(enemy.id);
      let view = this.enemyViews.get(enemy.id);
      if (!view) {
        const sprite = this.add.sprite(0, 0, ENEMY_TEXTURE(enemy.kind)).setOrigin(0.5, 0.91);
        const shadow = this.add.image(0, 0, 'sn-shadow').setDepth(DEPTH.shadow).setAlpha(0.35).setScale(0.6);
        view = { sprite, shadow };
        this.enemyViews.set(enemy.id, view);
      }
      const point = isoToScreen(enemy.x, enemy.y, bounds);
      const clip = enemy.state === 'dead' ? 'death' : enemy.hurtTimer > 0 ? 'hurt' : enemy.state === 'attack' ? 'attack' : 'walk';
      const anim = this.animKey(ENEMY_TEXTURE(enemy.kind), clip, enemy.dir);
      view.sprite.setPosition(point.x, point.y);
      view.sprite.setDepth(this.depthFor(enemy.x, enemy.y));
      if (this.anims.exists(anim) && view.sprite.anims.currentAnim?.key !== anim) {
        view.sprite.play({ key: anim, startFrame: 0 }, true);
      }
      const fade = enemy.state === 'spawn' ? 1 - Math.max(0, enemy.spawnTimer / 0.45) : 1;
      view.sprite.setAlpha(enemy.state === 'dead' ? Math.max(0, enemy.deathTimer / 0.7) : fade);
      if (view.shadow) {
        view.shadow.setVisible(this.bridge.quality() === 'high');
        view.shadow.setPosition(point.x, point.y + 2);
        view.shadow.setScale(0.5 * (enemy.radius / 0.32));
        view.shadow.setAlpha(0.3);
      }
    }
    for (const [id, view] of this.enemyViews) {
      if (seen.has(id)) continue;
      view.sprite.destroy();
      view.shadow?.destroy();
      this.enemyViews.delete(id);
    }

    // ---- bullets --------------------------------------------------------
    let bulletIndex = 0;
    for (const bullet of state.bullets) {
      if (!bullet.active || bulletIndex >= this.bulletImages.length) continue;
      const image = this.bulletImages[bulletIndex++];
      const point = isoToScreen(bullet.x, bullet.y, bounds);
      image.setVisible(true).setPosition(point.x, point.y - 14);
      image.setRotation(Math.atan2(bullet.vy, bullet.vx));
      image.setTint(bullet.from === 'turret' ? 0x7fe3d4 : 0xffe6a1);
      image.setDepth(DEPTH.bullet);
    }
    for (let i = bulletIndex; i < this.bulletImages.length; i++) this.bulletImages[i].setVisible(false);

    // ---- pickups --------------------------------------------------------
    while (this.pickupImages.length < state.pickups.length) {
      this.pickupImages.push(this.add.image(0, 0, 'sn-coin').setDepth(DEPTH.pickup).setScale(0.5));
    }
    for (let i = 0; i < this.pickupImages.length; i++) {
      const image = this.pickupImages[i];
      const pickup = state.pickups[i];
      if (!pickup) {
        image.setVisible(false);
        continue;
      }
      const point = isoToScreen(pickup.x, pickup.y, bounds);
      image.setVisible(true);
      image.setTexture(
        pickup.kind === 'coin' ? 'sn-coin' : pickup.kind === 'ammo' ? 'sn-ammo' : pickup.kind === 'medkit' ? 'sn-medkit' : 'sn-supply',
      );
      image.setPosition(point.x, point.y - 10 + Math.sin(pickup.bob) * 3);
      image.setDepth(this.depthFor(pickup.x, pickup.y));
      image.setAlpha(Math.min(1, pickup.life / 4));
    }

    // ---- structures -----------------------------------------------------
    while (this.structureImages.length < state.structures.length) {
      this.structureImages.push(this.add.image(0, 0, 'sn-barricade').setDepth(DEPTH.pickup).setScale(0.75));
    }
    for (let i = 0; i < this.structureImages.length; i++) {
      const image = this.structureImages[i];
      const structure = state.structures[i];
      if (!structure) {
        image.setVisible(false);
        continue;
      }
      const point = isoToScreen(structure.x, structure.y, bounds);
      image.setVisible(true);
      image.setTexture(`sn-${structure.kind}`);
      image.setPosition(point.x, point.y);
      image.setDepth(this.depthFor(structure.x, structure.y));
      image.setAlpha(structure.alive ? 1 : 0.35);
    }

    // ---- health bars ----------------------------------------------------
    this.bars.clear();
    if (this.bridge.quality() === 'high') {
      for (const enemy of state.enemies) {
        if (!enemy.alive || enemy.state === 'spawn') continue;
        if (enemy.hp >= enemy.maxHp && enemy.kind !== 'boss' && enemy.kind !== 'elite') continue;
        const point = isoToScreen(enemy.x, enemy.y, bounds);
        const width = enemy.kind === 'boss' ? 46 : 26;
        const top = point.y - (enemy.kind === 'boss' ? 74 : 52);
        this.bars.fillStyle(0x000000, 0.55).fillRect(point.x - width / 2 - 1, top - 1, width + 2, 6);
        this.bars
          .fillStyle(enemy.kind === 'boss' ? 0xff5d5d : 0x9ade6b, 0.95)
          .fillRect(point.x - width / 2, top, width * clamp(enemy.hp / enemy.maxHp, 0, 1), 4);
      }
      if (state.base && this.baseImage) {
        const point = isoToScreen(state.base.x, state.base.y, bounds);
        const width = 70;
        this.bars.fillStyle(0x000000, 0.6).fillRect(point.x - width / 2 - 1, point.y - 44, width + 2, 8);
        this.bars
          .fillStyle(0xffb45c, 0.95)
          .fillRect(point.x - width / 2, point.y - 43, width * clamp(state.base.hp / state.base.maxHp, 0, 1), 6);
      }
    }

    // ---- fog drift ------------------------------------------------------
    for (let i = 0; i < this.fog.length; i++) {
      const image = this.fog[i];
      image.x += Math.cos(i + state.time * 0.05) * dt * 6;
      image.y += Math.sin(i * 0.7 + state.time * 0.04) * dt * 4;
      const nightAlpha = state.nightPhase === 'night' ? 1 : 0.4;
      image.setAlpha((state.mode === 'zombie' ? 0.34 : 0.28) * nightAlpha);
    }

    // ---- ambient light --------------------------------------------------
    const night = state.nightPhase === 'night';
    const mode = state.mode;
    this.cameras.main.setBackgroundColor(night ? '#07080b' : '#12161c');
    if (this.veil) {
      this.veil.setSize(this.scale.width, this.scale.height);
      const base = night ? 0.34 : 0.12;
      // Each mode has its own moonlight: cold blue, sickly green, or amber.
      const colour = mode === 'zombie' ? 0x0a1410 : mode === 'guard' ? 0x120c1a : 0x060b16;
      this.veil.setFillStyle(colour, base);
      this.veil.setAlpha(1);
      this.veil.setVisible(true);
    }
    if (this.ground) this.ground.setTint(0xffffff);
    void ambientTint;
  }

  /** Spawns a floating number at a world position (damage, coins, supplies). */
  floatText(x: number, y: number, text: string, colour = '#ffd88a'): void {
    const slot = this.damageTexts.find((item) => !item.visible) ?? this.damageTexts[0];
    if (!slot) return;
    const point = isoToScreen(x, y, this.bounds);
    slot
      .setText(text)
      .setColor(colour)
      .setPosition(point.x, point.y - 40)
      .setAlpha(1)
      .setVisible(true);
    this.tweens.add({
      targets: slot,
      y: point.y - 74,
      alpha: 0,
      duration: 620,
      ease: 'Quad.easeOut',
      onComplete: () => slot.setVisible(false),
    });
  }

  /** Muzzle flash at the player's weapon for one frame. */
  flashMuzzle(x: number, y: number, angle: number): void {
    if (!this.muzzle) return;
    const point = isoToScreen(x, y, this.bounds);
    this.muzzle
      .setVisible(true)
      .setPosition(point.x + Math.cos(angle) * 26, point.y - 20 + Math.sin(angle) * 10)
      .setRotation(angle)
      .setAlpha(0.9)
      .setScale(0.5 + Math.random() * 0.2);
    this.time.delayedCall(45, () => this.muzzle?.setVisible(false));
  }

  /** Frame index helper used by the sprite-sheet exporter and tests. */
  static frameIndexFor(clip: Parameters<typeof frameIndex>[0], dir: Parameters<typeof frameIndex>[1], frame: number): number {
    return frameIndex(clip, dir, frame, PLAYER_CLIPS);
  }
}

export { CLIP_FRAMES, TILE_W, TILE_H };
export type { SheetCanvas };
