import * as Phaser from 'phaser';
import { TILE } from '../game/GameConfig';
import type { Match } from '../game/Match';
import type { Player } from '../entities/Player';
import type { ActorState } from '../render/anim';
import { animKey, HUNTER_SHEET_KEY, rowForActorState, rowForHunterState, survivorSheetKey } from './anim-map';
import {
  bakeMansion,
  bedTextureKey,
  buildingTextureKey,
  doorTextureKey,
  MANSION_TEXTURE,
} from './textures';
import type { GameRuntime } from './runtime';

/** Depth layers: the world is y-sorted, these sit above/below it. */
const DEPTH_GROUND = 0;
const DEPTH_OBJECT_BASE = 100;
const DEPTH_OVERLAY = 9000;

interface EffectView {
  text: Phaser.GameObjects.Text;
  age: number;
  life: number;
  rise: number;
}

/**
 * The gameplay scene.
 *
 * Rendering strategy: the mansion is one pre-baked image (thousands of tiles
 * cost nothing at runtime), dynamic objects are plain sprites whose textures
 * are swapped when their level/state changes, and characters are Phaser
 * sprites driven by real spritesheet animations. The simulation itself lives
 * outside Phaser in `systems/` and is stepped through `GameRuntime.tick`.
 */
export class PlayScene extends Phaser.Scene {
  private map?: Phaser.GameObjects.Image;
  private readonly bedSprites = new Map<number, Phaser.GameObjects.Image>();
  private readonly doorSprites = new Map<number, Phaser.GameObjects.Image>();
  private readonly doorShields = new Map<number, Phaser.GameObjects.Ellipse>();
  private readonly buildingSprites = new Map<number, Phaser.GameObjects.Image>();
  private readonly actorSprites = new Map<number, Phaser.GameObjects.Sprite>();
  private readonly actorAnims = new Map<number, string>();
  private readonly nameLabels = new Map<number, Phaser.GameObjects.Text>();
  private hunter?: Phaser.GameObjects.Sprite;
  private hunterAura?: Phaser.GameObjects.Image;
  private hunterAnim = '';
  private hoverRect?: Phaser.GameObjects.Rectangle;
  private selectRect?: Phaser.GameObjects.Rectangle;
  private readonly effects: EffectView[] = [];
  private effectCursor = 0;
  private lastQuality = true;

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
      this.runtime.onTileClick(tile.x, tile.y, pointer.rightButtonDown() ? 2 : 0);
    });
    this.input.on('pointermove', (pointer: Phaser.Input.Pointer) => {
      const tile = this.tileAt(pointer.worldX, pointer.worldY);
      this.runtime.onTileHover(tile.x, tile.y);
      this.moveRect(this.hoverRect, tile.x, tile.y, true);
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

  private createActors(): void {
    for (const player of this.match.players) {
      const key = survivorSheetKey(player.index);
      const sprite = this.add
        .sprite(player.x * TILE, player.y * TILE, key, 0)
        .setOrigin(0.5, 0.82)
        .setDepth(DEPTH_OBJECT_BASE + player.y * TILE);
      this.actorSprites.set(player.index, sprite);
      this.actorAnims.set(player.index, '');

      const label = this.add
        .text(player.x * TILE, player.y * TILE + 6, player.isBot ? player.name : 'You', {
          fontFamily: '"Inter", "Segoe UI", system-ui, sans-serif',
          fontSize: '9px',
          color: player.isBot ? '#9aa0aa' : '#7fd39b',
        })
        .setOrigin(0.5, 0)
        .setDepth(DEPTH_OVERLAY - 2);
      this.nameLabels.set(player.index, label);
    }

    this.hunter = this.add
      .sprite(this.match.monster.x * TILE, this.match.monster.y * TILE, HUNTER_SHEET_KEY, 0)
      .setOrigin(0.5, 0.86)
      .setVisible(false)
      .setDepth(DEPTH_OBJECT_BASE);
    this.hunterAura = this.add
      .image(this.match.monster.x * TILE, this.match.monster.y * TILE, 'glow')
      .setTint(0xb98bf0)
      .setScale(0.9)
      .setAlpha(0)
      .setDepth(DEPTH_OBJECT_BASE - 1);
  }

  private createDoorsAndBeds(): void {
    for (const player of this.match.players) {
      const room = this.match.world.roomById(player.roomId);
      const bed = this.add
        .image((room.bed.x + 0.5) * TILE, (room.bed.y + 0.5) * TILE, bedTextureKey(player.bed.level))
        .setOrigin(0.5, 0.62)
        .setDepth(DEPTH_OBJECT_BASE + (room.bed.y + 0.5) * TILE);
      this.bedSprites.set(player.index, bed);

      const first = room.doorCells[0];
      const door = this.add
        .image(first.x * TILE, first.y * TILE, doorTextureKey(player.door.level, 'intact'))
        .setOrigin(0, 0)
        .setDepth(DEPTH_OBJECT_BASE + first.y * TILE + TILE);
      this.doorSprites.set(player.index, door);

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
      this.hunterAura?.setVisible(!this.lastQuality);
      // the mansion texture bakes glows and cobwebs, so re-bake it when the
      // player switches quality in the options panel
      bakeMansion(this, this.match.world, this.lastQuality);
      this.map?.setTexture(MANSION_TEXTURE);
    }
  }

  private sync(dt: number): void {
    this.syncPlayers(dt);
    this.syncDoors();
    this.syncBuildings();
    this.syncHunter(dt);
    this.syncEffects(dt);
  }

  private syncPlayers(dt: number): void {
    for (const player of this.match.players) {
      const sprite = this.actorSprites.get(player.index);
      const label = this.nameLabels.get(player.index);
      if (!sprite) continue;

      sprite.setPosition(player.x * TILE, player.y * TILE);
      sprite.setDepth(DEPTH_OBJECT_BASE + player.y * TILE);

      const state = this.playerState(player);
      const key = animKey(survivorSheetKey(player.index), rowForActorState(state, player.facing));
      if (this.actorAnims.get(player.index) !== key) {
        this.actorAnims.set(player.index, key);
        sprite.play(key, true);
      }
      sprite.setAlpha(player.alive ? 1 : 0.9);
      if (player.hitFlash > 0) {
        sprite.setTintFill(0xffd2d4);
      } else {
        sprite.clearTint();
      }

      const bed = this.bedSprites.get(player.index);
      const bedKey = bedTextureKey(player.bed.level);
      if (bed && bed.texture.key !== bedKey) bed.setTexture(bedKey);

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

  private syncDoors(): void {
    for (const player of this.match.players) {
      const door = this.doorSprites.get(player.index);
      if (!door) continue;
      const state = !player.door.alive ? 'broken' : player.door.hpRatio < 0.4 ? 'damaged' : 'intact';
      const key = doorTextureKey(player.door.level, state);
      if (door.texture.key !== key) door.setTexture(key);
      door.setAlpha(player.door.alive ? 1 : 0.75);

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
        }
        sprite.setPosition(x, y);
        sprite.setDepth(DEPTH_OBJECT_BASE + building.cell.y * TILE + TILE - 2);
        if (building.isTurret) {
          // the painter aims along +aim; sprites are baked pointing up
          sprite.setRotation(building.aim + Math.PI / 2);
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

  private syncHunter(dt: number): void {
    const monster = this.match.monster;
    const sprite = this.hunter;
    if (!sprite) return;
    const spawning = monster.state === 'waiting' && this.match.countdown > 0 && this.match.countdown <= 2;
    const dying = monster.state === 'dead';
    const visible = (monster.alive && monster.state !== 'waiting') || spawning || dying;
    sprite.setVisible(visible);
    if (!visible) {
      this.hunterAura?.setAlpha(0);
      return;
    }

    sprite.setPosition(monster.x * TILE, monster.y * TILE);
    sprite.setDepth(DEPTH_OBJECT_BASE + monster.y * TILE);
    const state = this.hunterState();
    const key = animKey(HUNTER_SHEET_KEY, rowForHunterState(state, monster.facing));
    if (this.hunterAnim !== key) {
      this.hunterAnim = key;
      sprite.play(key, true);
    }
    if (monster.hitFlash > 0) sprite.setTintFill(0xffd7d7);
    else sprite.clearTint();
    if (dying) sprite.setAlpha(Math.max(0, 1 - (sprite.anims.currentFrame?.index ?? 0) / 8));

    const aura = this.hunterAura;
    if (aura) {
      aura.setPosition(monster.x * TILE, monster.y * TILE - 6);
      aura.setDepth(DEPTH_OBJECT_BASE + monster.y * TILE - 1);
      const target = monster.casting && !this.runtime.isLowQuality() ? 0.8 : 0;
      aura.setAlpha(Phaser.Math.Linear(aura.alpha, target, Math.min(1, dt * 8)));
      aura.setTint(monster.casting ? 0xb98bf0 : 0x8d2027);
      aura.setScale(0.7 + Math.sin(this.time.now / 160) * 0.05);
    }
  }

  private syncEffects(dt: number): void {
    const list = this.match.effects.list;
    if (list.length < this.effectCursor) this.effectCursor = 0;
    for (let index = this.effectCursor; index < list.length; index++) {
      const effect = list[index];
      if (effect.kind !== 'damage' && effect.kind !== 'gold' && effect.kind !== 'energy' && effect.kind !== 'text') {
        continue;
      }
      const value = String(effect.text ?? '');
      const colour =
        effect.kind === 'damage' ? '#ff8f92' : effect.kind === 'gold' ? '#e8c87a' : effect.kind === 'energy' ? '#8fd0ff' : '#e6e2d4';
      const label = this.add
        .text(effect.x * TILE, effect.y * TILE, value, {
          fontFamily: '"Inter", "Segoe UI", system-ui, sans-serif',
          fontSize: effect.kind === 'damage' ? '11px' : '10px',
          color: colour,
          stroke: '#05060a',
          strokeThickness: 3,
        })
        .setOrigin(0.5, 0.5)
        .setDepth(DEPTH_OVERLAY);
      this.effects.push({ text: label, age: 0, life: effect.life, rise: effect.kind === 'damage' ? 18 : 24 });
    }
    this.effectCursor = list.length;

    for (let i = this.effects.length - 1; i >= 0; i--) {
      const view = this.effects[i];
      view.age += dt;
      const t = Math.min(1, view.age / Math.max(0.001, view.life));
      view.text.setY(view.text.y - view.rise * dt);
      view.text.setAlpha(1 - t);
      if (t >= 1) {
        view.text.destroy();
        this.effects.splice(i, 1);
      }
    }
  }

  // ------------------------------------------------------------------ helpers

  private playerState(player: Player): ActorState {
    if (!player.alive) return 'eliminated';
    if (this.match.state === 'victory' && !player.isBot) return 'victory';
    if (player.hitFlash > 0) return 'hurt';
    if (player.repairRemaining > 0) return 'repair';
    if (player.actionTimer > 0) return 'build';
    if (player.moving) return 'walk';
    return 'idle';
  }

  private hunterState() {
    const monster = this.match.monster;
    if (monster.state === 'dead') return 'defeat' as const;
    if (monster.levelFlash > 0) return 'levelUp' as const;
    if (monster.state === 'waiting') return 'spawn' as const;
    if (monster.casting) return 'cast' as const;
    if (monster.stunTimer > 0 || monster.hitFlash > 0) return 'hurt' as const;
    if (monster.state === 'escaping') return 'retreat' as const;
    if (monster.state === 'attackingDoor' || monster.state === 'attackingPlayer') return 'doorAttack' as const;
    if (monster.path.length > 0) return 'walk' as const;
    return 'idle' as const;
  }

  private tileAt(worldX: number, worldY: number): { x: number; y: number } {
    return { x: Math.floor(worldX / TILE), y: Math.floor(worldY / TILE) };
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
