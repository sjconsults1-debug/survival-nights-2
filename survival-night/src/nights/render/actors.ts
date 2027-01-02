/**
 * Character art and animation, generated at boot.
 *
 * Every frame is painted by one parametric humanoid renderer: legs, torso, head
 * and arms are posed from a phase value, so idle/walk/run/attack/reload/hurt/
 * heal/death share a body and stay in proportion. Four directions × eight clips
 * gives a 32-row sheet per character, and enemies reuse the same renderer with a
 * hunched zombie pose and their own palette.
 */

import type { Dir4 } from '../core/math';
import { TAU } from '../core/math';
import { ENEMIES, type EnemyKind } from '../data/enemies';
import { WEAPONS, type WeaponId } from '../data/weapons';
import type { AnimName } from '../sim/game';
import type { Ctx2D } from './iso';

export const ACTOR_CELL = { w: 76, h: 112 };
export const SHEET_COLUMNS = 8;

export const PLAYER_CLIPS: AnimName[] = ['idle', 'walk', 'run', 'attack', 'reload', 'hurt', 'heal', 'death'];
export const ENEMY_CLIPS: AnimName[] = ['idle', 'walk', 'attack', 'hurt', 'death'];

export const CLIP_FRAMES: Record<AnimName, number> = {
  idle: 4,
  walk: 6,
  run: 6,
  attack: 4,
  reload: 4,
  hurt: 2,
  heal: 4,
  death: 6,
};

export const CLIP_FPS: Record<AnimName, number> = {
  idle: 5,
  walk: 10,
  run: 14,
  attack: 12,
  reload: 8,
  hurt: 8,
  heal: 8,
  death: 7,
};

export const DIRS: Dir4[] = ['s', 'e', 'n', 'w'];

export interface Style {
  skin: string;
  hair: string;
  cloth: string;
  trim: string;
  /** Pixels from feet to crown. */
  height: number;
  bulk: number;
  zombie: boolean;
  accent: string;
  /** Boss/elite decorations. */
  spikes: boolean;
}

export const PLAYER_STYLE: Style = {
  skin: '#e3b48d',
  hair: '#2b2320',
  cloth: '#3f4a5a',
  trim: '#7fe3d4',
  height: 62,
  bulk: 1,
  zombie: false,
  accent: '#7fe3d4',
  spikes: false,
};

export function enemyStyle(kind: EnemyKind): Style {
  const def = ENEMIES[kind];
  return {
    skin: def.skin,
    hair: def.cloth,
    cloth: def.cloth,
    trim: def.accent,
    height: 58 * def.scale,
    bulk: def.mass > 1.8 ? 1.35 : def.mass > 1.1 ? 1.1 : 0.95,
    zombie: true,
    accent: def.accent,
    spikes: kind === 'boss' || kind === 'elite',
  };
}

/** Row index of a clip+direction inside a sheet. */
export function rowFor(clip: AnimName, dir: Dir4, clips: AnimName[] = PLAYER_CLIPS): number {
  return clips.indexOf(clip) * DIRS.length + DIRS.indexOf(dir);
}

export function sheetSizeFor(clips: AnimName[]): { width: number; height: number } {
  return { width: ACTOR_CELL.w * SHEET_COLUMNS, height: ACTOR_CELL.h * clips.length * DIRS.length };
}

/** Phaser frame index for a clip/direction/frame. */
export function frameIndex(clip: AnimName, dir: Dir4, frame: number, clips: AnimName[] = PLAYER_CLIPS): number {
  const row = rowFor(clip, dir, clips);
  return row * SHEET_COLUMNS + Math.max(0, Math.min(CLIP_FRAMES[clip] - 1, frame));
}

/** Frame within a clip for a clock (seconds). */
export function frameForTime(clip: AnimName, time: number): number {
  const frames = CLIP_FRAMES[clip];
  const fps = CLIP_FPS[clip];
  return Math.floor(time * fps) % frames;
}

// --------------------------------------------------------------------- drawing

interface Pose {
  /** -1..1 leg/arm swing. */
  swing: number;
  /** Vertical bob in pixels. */
  bob: number;
  /** Lean in pixels (positive = forward/right). */
  lean: number;
  /** 0..1 collapse for the death clip. */
  collapse: number;
  /** Arm extension for attack/reload. */
  arm: number;
  /** Both arms raised (heal). */
  raise: number;
  /** Hit reaction. */
  recoil: number;
}

const NEUTRAL: Pose = { swing: 0, bob: 0, lean: 0, collapse: 0, arm: 0, raise: 0, recoil: 0 };

/** Pose for one frame of a clip. Pure maths, so it is easy to test. */
export function poseFor(clip: AnimName, frame: number): Pose {
  const frames = CLIP_FRAMES[clip];
  const t = frames > 0 ? frame / frames : 0;
  const phase = t * TAU;
  switch (clip) {
    case 'idle':
      return { ...NEUTRAL, bob: Math.sin(phase) * 1.1, swing: Math.sin(phase) * 0.08 };
    case 'walk':
      return { ...NEUTRAL, swing: Math.sin(phase), bob: Math.abs(Math.cos(phase)) * 1.4 };
    case 'run':
      return { ...NEUTRAL, swing: Math.sin(phase) * 1.35, bob: Math.abs(Math.cos(phase)) * 2.4, lean: 2.2 };
    case 'attack': {
      // snap forward on frame 0, settle back over the clip
      const k = t < 0.25 ? t / 0.25 : 1 - (t - 0.25) / 0.75;
      return { ...NEUTRAL, arm: k, recoil: -k * 1.5 };
    }
    case 'reload':
      return { ...NEUTRAL, arm: 0.35, bob: Math.sin(phase) * 0.8, lean: 0.6 };
    case 'hurt':
      return { ...NEUTRAL, recoil: 2.4 + (frame === 0 ? 1 : 0), lean: -1.6 };
    case 'heal':
      return { ...NEUTRAL, raise: 0.6 + Math.sin(phase) * 0.25, bob: -1.2 };
    case 'death': {
      const k = frames > 1 ? frame / (frames - 1) : 0;
      return { ...NEUTRAL, collapse: k, bob: k * 6, lean: k * 4 };
    }
    default:
      return NEUTRAL;
  }
}

/**
 * Draws one actor frame with its feet at (0, 0) in the current transform.
 * `dir` mirrors and profiles the body; `pose` drives the limbs.
 */
export function drawHumanoid(
  ctx: Ctx2D,
  style: Style,
  clip: AnimName,
  dir: Dir4,
  pose: Pose,
  time: number,
): void {
  const mirror = dir === 'w';
  const side = dir === 'e' || dir === 'w';
  const back = dir === 'n';
  const zombie = style.zombie;
  const h = style.height;
  const bulk = style.bulk;
  const swing = pose.swing;
  const outline = '#0a0d12';

  ctx.save();
  if (mirror) ctx.scale(-1, 1);

  // Death rolls the body onto the ground instead of standing up in a grave.
  if (pose.collapse > 0) {
    ctx.translate(0, pose.collapse * h * 0.16);
    ctx.rotate(pose.collapse * (Math.PI / 2.2));
    ctx.translate(0, -pose.collapse * h * 0.1);
  }
  ctx.translate(pose.lean - pose.recoil, pose.bob);

  const hipY = -h * 0.4;
  const shoulderY = -h * 0.74;
  const headR = h * 0.14 * (0.92 + (bulk - 1) * 0.12);
  const headY = -h * 0.885;

  // ---- contact shadow ---------------------------------------------------
  ctx.save();
  ctx.globalAlpha = 0.4 * (1 - pose.collapse * 0.5);
  ctx.fillStyle = '#000';
  ctx.beginPath();
  ctx.ellipse(0, 1, h * 0.24 * bulk, h * 0.085, 0, 0, TAU);
  ctx.fill();
  ctx.restore();

  /** A rounded limb with a dark silhouette so it reads against the ground. */
  const limb = (x0: number, y0: number, x1: number, y1: number, width: number, colour: string): void => {
    ctx.lineCap = 'round';
    ctx.strokeStyle = outline;
    ctx.lineWidth = width + 2.6;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
    ctx.strokeStyle = colour;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
  };

  const trousers = zombie ? '#26242c' : '#2c3340';
  const boots = zombie ? '#181820' : '#15181e';
  const legW = h * 0.1;

  // ---- legs -------------------------------------------------------------
  for (const s of [-1, 1] as const) {
    const hipX = s * (side ? 2.4 : h * 0.072) * bulk;
    const stride = posStride(swing) * (side ? 9 : 6) * (s > 0 ? 1 : side ? -0.7 : -1);
    const ankleX = hipX + stride;
    const ankleY = -h * 0.045 + Math.abs(stride) * 0.08;
    const kneeX = hipX + stride * 0.45;
    const kneeY = (hipY + ankleY) / 2 + Math.abs(stride) * 0.18;
    limb(hipX, hipY, kneeX, kneeY, legW, trousers);
    limb(kneeX, kneeY, ankleX, ankleY, legW * 0.9, trousers);
    // Boot
    ctx.fillStyle = outline;
    ctx.beginPath();
    ctx.ellipse(ankleX + 1, ankleY + 1, legW * 0.85, legW * 0.55, 0, 0, TAU);
    ctx.fill();
    ctx.fillStyle = boots;
    ctx.beginPath();
    ctx.ellipse(ankleX, ankleY, legW * 0.72, legW * 0.45, 0, 0, TAU);
    ctx.fill();
  }

  // ---- arms (behind the torso on the far side) --------------------------
  const armLen = h * 0.3;
  const armW = h * 0.085 * bulk;
  const shoulderX = side ? h * 0.05 : h * 0.155 * bulk;
  const drawArm = (s: 1 | -1, front: boolean): { x: number; y: number } => {
    const sx = side ? s * shoulderX * 0.5 : s * shoulderX;
    const reach = pose.arm * h * 0.22 + pose.raise * h * 0.16 + (zombie ? h * 0.16 : 0);
    const swingRoll = -swing * (side ? 7 : 5);
    const handX = sx + (side ? reach + swingRoll * 0.6 : s * swingRoll);
    const handY =
      shoulderY + armLen - pose.raise * h * 0.24 - (zombie ? h * 0.06 : 0) + (pose.arm > 0 ? -2 : 0);
    const elbowX = (sx + handX) / 2 + (side ? 1 : s * 1.2);
    const elbowY = (shoulderY + handY) / 2 + 2;
    // Sleeve then bare forearm, so the arm has two readable segments.
    limb(sx, shoulderY + 2, elbowX, elbowY, armW, style.cloth);
    limb(elbowX, elbowY, handX, handY, armW * 0.85, style.skin);
    // Hand
    ctx.fillStyle = outline;
    ctx.beginPath();
    ctx.arc(handX, handY, armW * 0.62, 0, TAU);
    ctx.fill();
    ctx.fillStyle = style.skin;
    ctx.beginPath();
    ctx.arc(handX, handY, armW * 0.46, 0, TAU);
    ctx.fill();
    void front;
    return { x: handX, y: handY };
  };

  const farHand = side ? null : drawArm(-1, false);

  // ---- torso ------------------------------------------------------------
  const torsoW = (side ? h * 0.2 : h * 0.28) * bulk;
  const torsoTop = shoulderY;
  const torsoBottom = hipY + 3;
  ctx.beginPath();
  const r = Math.min(6, torsoW * 0.28);
  ctx.moveTo(-torsoW / 2 + r, torsoTop);
  ctx.lineTo(torsoW / 2 - r, torsoTop);
  ctx.quadraticCurveTo(torsoW / 2, torsoTop, torsoW / 2, torsoTop + r);
  ctx.lineTo(torsoW * 0.46, torsoBottom);
  ctx.lineTo(-torsoW * 0.46, torsoBottom);
  ctx.lineTo(-torsoW / 2, torsoTop + r);
  ctx.quadraticCurveTo(-torsoW / 2, torsoTop, -torsoW / 2 + r, torsoTop);
  ctx.closePath();
  const jacket = ctx.createLinearGradient(-torsoW / 2, torsoTop, torsoW / 2, torsoBottom);
  jacket.addColorStop(0, style.cloth);
  jacket.addColorStop(1, zombie ? '#191820' : '#232a36');
  ctx.fillStyle = jacket;
  ctx.fill();
  ctx.strokeStyle = outline;
  ctx.lineWidth = 2;
  ctx.stroke();

  // Vest panel and belt.
  ctx.fillStyle = zombie ? 'rgba(20,22,26,0.55)' : 'rgba(12,16,22,0.45)';
  ctx.beginPath();
  ctx.moveTo(-torsoW * 0.22, torsoTop + 3);
  ctx.lineTo(torsoW * 0.22, torsoTop + 3);
  ctx.lineTo(torsoW * 0.18, torsoBottom);
  ctx.lineTo(-torsoW * 0.18, torsoBottom);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#12151b';
  ctx.fillRect(-torsoW * 0.48, torsoBottom - 4, torsoW * 0.96, 4);

  if (!zombie) {
    // Shoulder strap and a teal survival light on the chest.
    ctx.strokeStyle = style.trim;
    ctx.globalAlpha = 0.7;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(-torsoW / 2 + 2, torsoTop + 4);
    ctx.lineTo(torsoW / 2 - 2, torsoBottom - 2);
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.fillStyle = style.trim;
    ctx.beginPath();
    ctx.arc(side ? torsoW * 0.16 : 0, torsoTop + (torsoBottom - torsoTop) * 0.42, 2.2, 0, TAU);
    ctx.fill();
  } else {
    // Ragged hem and exposed ribs.
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    for (let i = -1; i <= 1; i++) {
      ctx.beginPath();
      ctx.moveTo(i * torsoW * 0.28, torsoBottom);
      ctx.lineTo(i * torsoW * 0.28 + 3, torsoBottom + 5);
      ctx.lineTo(i * torsoW * 0.28 - 2, torsoBottom + 4);
      ctx.closePath();
      ctx.fill();
    }
    ctx.strokeStyle = 'rgba(220, 230, 210, 0.18)';
    ctx.lineWidth = 1.4;
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.moveTo(-torsoW * 0.2, torsoTop + 6 + i * 5);
      ctx.lineTo(torsoW * 0.2, torsoTop + 5 + i * 5);
      ctx.stroke();
    }
  }

  // ---- neck and head ----------------------------------------------------
  const neckX = zombie && side ? 2 : 0;
  ctx.fillStyle = style.skin;
  ctx.fillRect(neckX - 3, headY + headR * 0.6, 6, h * 0.05);
  ctx.beginPath();
  ctx.arc(neckX, headY, headR, 0, TAU);
  ctx.fillStyle = style.skin;
  ctx.fill();
  ctx.strokeStyle = outline;
  ctx.lineWidth = 2;
  ctx.stroke();

  // Hair / scalp.
  ctx.fillStyle = style.hair;
  ctx.beginPath();
  ctx.arc(neckX, headY - headR * 0.12, headR * 0.98, Math.PI * 1.02, TAU * 0.99);
  ctx.fill();

  if (zombie) {
    // Sunken eye sockets with glowing irises.
    const eyeY = headY + headR * 0.12;
    const eyeOffset = headR * 0.4;
    ctx.fillStyle = 'rgba(10, 14, 12, 0.75)';
    if (!back) {
      if (side) {
        ctx.beginPath();
        ctx.ellipse(headR * 0.42, eyeY, headR * 0.26, headR * 0.2, 0, 0, TAU);
        ctx.fill();
      } else {
        for (const s of [-1, 1]) {
          ctx.beginPath();
          ctx.ellipse(s * eyeOffset, eyeY, headR * 0.24, headR * 0.19, 0, 0, TAU);
          ctx.fill();
        }
      }
      ctx.fillStyle = style.accent;
      ctx.shadowColor = style.accent;
      ctx.shadowBlur = 6;
      if (side) {
        ctx.beginPath();
        ctx.arc(headR * 0.45, eyeY, headR * 0.12, 0, TAU);
        ctx.fill();
      } else {
        for (const s of [-1, 1]) {
          ctx.beginPath();
          ctx.arc(s * eyeOffset, eyeY, headR * 0.11, 0, TAU);
          ctx.fill();
        }
      }
      ctx.shadowBlur = 0;
    }
  } else if (!back) {
    // Human face: eyes, brow and mouth.
    const eyeY = headY + headR * 0.1;
    ctx.fillStyle = '#1c1a18';
    if (side) {
      ctx.beginPath();
      ctx.arc(headR * 0.45, eyeY, headR * 0.13, 0, TAU);
      ctx.fill();
      ctx.fillStyle = '#c98f6b';
      ctx.beginPath();
      ctx.arc(headR * 0.82, eyeY + headR * 0.28, headR * 0.14, 0, TAU);
      ctx.fill();
    } else {
      for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.arc(s * headR * 0.36, eyeY, headR * 0.13, 0, TAU);
        ctx.fill();
      }
      ctx.strokeStyle = 'rgba(60, 40, 30, 0.8)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(-headR * 0.2, eyeY + headR * 0.46);
      ctx.lineTo(headR * 0.2, eyeY + headR * 0.46);
      ctx.stroke();
    }
  }

  if (style.spikes) {
    // Elite head spikes / a boss crown of bone.
    ctx.strokeStyle = style.accent;
    ctx.lineWidth = 2;
    ctx.globalAlpha = 0.9;
    for (const s of [-1, 0, 1]) {
      ctx.beginPath();
      ctx.moveTo(neckX + s * headR * 0.55, headY - headR * 0.8);
      ctx.lineTo(neckX + s * headR * 0.85, headY - headR * 1.65);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  // ---- near arm and held weapon ----------------------------------------
  const nearHand = drawArm(1, true);
  const hand = nearHand;

  if (!zombie) {
    // Pistol-ish silhouette in the firing hand; the live weapon sprite in the
    // scene is drawn at full detail on top of this.
    ctx.fillStyle = '#15181e';
    ctx.strokeStyle = outline;
    ctx.lineWidth = 1.5;
    const len = side ? 11 : 8;
    ctx.beginPath();
    ctx.rect(hand.x - 1, hand.y - 2.5, len, 4);
    ctx.fill();
    ctx.stroke();
  } else {
    // Claws.
    ctx.strokeStyle = 'rgba(232, 240, 220, 0.6)';
    ctx.lineWidth = 1.4;
    for (let i = -1; i <= 1; i++) {
      ctx.beginPath();
      ctx.moveTo(hand.x + i * 2, hand.y);
      ctx.lineTo(hand.x + i * 2 + (side ? 4 : 0), hand.y + 4);
      ctx.stroke();
    }
  }
  void farHand;

  // ---- moonlit rim ------------------------------------------------------
  const rim = 'rgba(170, 210, 235, 0.28)';
  ctx.strokeStyle = rim;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.arc(neckX, headY, headR * 0.98, Math.PI * 0.85, Math.PI * 1.35);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(-torsoW / 2 + 1, torsoTop + 3);
  ctx.lineTo(-torsoW / 2 + 1, torsoBottom - 1);
  ctx.stroke();

  // ---- clip flourishes --------------------------------------------------
  if (clip === 'heal') {
    ctx.fillStyle = 'rgba(127, 227, 212, 0.85)';
    ctx.shadowColor = 'rgba(127, 227, 212, 0.9)';
    ctx.shadowBlur = 8;
    for (let i = 0; i < 4; i++) {
      const a = time * 3 + i * 1.7;
      ctx.beginPath();
      ctx.arc(Math.cos(a) * h * 0.18, shoulderY - h * 0.1 + Math.sin(a) * h * 0.12, 2, 0, TAU);
      ctx.fill();
    }
    ctx.shadowBlur = 0;
  }

  if (clip === 'reload') {
    // Magazine dropping out of the weapon.
    ctx.fillStyle = '#8b9099';
    ctx.fillRect(hand.x - 2, hand.y + 4 + (time * 26) % 10, 4, 7);
  }

  if (clip === 'hurt') {
    ctx.globalAlpha = 0.5;
    ctx.fillStyle = '#ff6a6a';
    ctx.beginPath();
    ctx.arc(side ? -2 : 0, shoulderY + (hipY - shoulderY) * 0.4, torsoW * 0.55, 0, TAU);
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  if (clip === 'death' && pose.collapse > 0.55) {
    // Pool of blood under the body.
    ctx.fillStyle = 'rgba(90, 16, 20, 0.55)';
    ctx.beginPath();
    ctx.ellipse(0, 2, h * 0.3, h * 0.11, 0, 0, TAU);
    ctx.fill();
  }

  ctx.restore();
}

/** Eases the stride so planted feet look planted, not sliding. */
function posStride(swing: number): number {
  return Math.sign(swing) * Math.pow(Math.abs(swing), 0.82);
}

export interface SheetCanvas {
  canvas: HTMLCanvasElement;
  ctx: Ctx2D;
}

export function createCanvas(width: number, height: number): SheetCanvas {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D canvas unavailable');
  return { canvas, ctx: ctx as unknown as Ctx2D };
}

function paintSheet(ctx: Ctx2D, style: Style, clips: AnimName[]): void {
  for (let ci = 0; ci < clips.length; ci++) {
    const clip = clips[ci];
    for (let di = 0; di < DIRS.length; di++) {
      const dir = DIRS[di];
      const row = ci * DIRS.length + di;
      for (let frame = 0; frame < CLIP_FRAMES[clip]; frame++) {
        const cx = frame * ACTOR_CELL.w + ACTOR_CELL.w / 2;
        const cy = row * ACTOR_CELL.h + ACTOR_CELL.h - 10;
        ctx.save();
        ctx.translate(cx, cy);
        drawHumanoid(ctx, style, clip, dir, poseFor(clip, frame), frame / CLIP_FPS[clip]);
        ctx.restore();
      }
    }
  }
}

/** Full player sheet: 8 clips × 4 directions, 8 columns. */
export function bakePlayerSheet(): HTMLCanvasElement {
  const size = sheetSizeFor(PLAYER_CLIPS);
  const { canvas, ctx } = createCanvas(size.width, size.height);
  paintSheet(ctx, PLAYER_STYLE, PLAYER_CLIPS);
  return canvas;
}

export function bakeEnemySheet(kind: EnemyKind): HTMLCanvasElement {
  const size = sheetSizeFor(ENEMY_CLIPS);
  const { canvas, ctx } = createCanvas(size.width, size.height);
  paintSheet(ctx, enemyStyle(kind), ENEMY_CLIPS);
  return canvas;
}

/** Side-on weapon sprite, 40×16, grip at (8, 11). */
export function bakeWeaponSprite(id: WeaponId): HTMLCanvasElement {
  const def = WEAPONS[id];
  const { canvas, ctx } = createCanvas(48, 20);
  ctx.translate(8, 11);
  ctx.fillStyle = '#15171c';
  ctx.strokeStyle = 'rgba(0,0,0,0.5)';
  switch (def.shape) {
    case 'pistol':
      ctx.fillRect(0, -3, 14, 5);
      ctx.fillRect(2, 1, 4, 6);
      break;
    case 'smg':
      ctx.fillRect(0, -3, 20, 5);
      ctx.fillRect(4, 1, 4, 8);
      ctx.fillRect(12, 1, 3, 6);
      break;
    case 'shotgun':
      ctx.fillRect(0, -3, 30, 4);
      ctx.fillRect(0, -6, 12, 3);
      ctx.fillRect(2, 1, 4, 5);
      break;
    case 'rifle':
      ctx.fillRect(0, -3, 32, 4);
      ctx.fillRect(8, -7, 8, 3);
      ctx.fillRect(2, 1, 4, 6);
      break;
    case 'flamer':
      ctx.fillRect(0, -4, 20, 6);
      ctx.beginPath();
      ctx.arc(22, -1, 5, 0, TAU);
      ctx.fill();
      ctx.fillRect(2, 1, 4, 6);
      break;
  }
  ctx.fillStyle = def.colour;
  ctx.globalAlpha = 0.6;
  ctx.fillRect(0, -2, 10, 1.5);
  ctx.globalAlpha = 1;
  return canvas;
}

/** Small top-down item sprites for loot, structures and effects. */
export function bakeItemSprite(kind: 'coin' | 'ammo' | 'medkit' | 'supply' | 'bullet' | 'spark' | 'shadow' | 'fog' | 'barricade' | 'spikes' | 'turret' | 'base' | 'flash' | 'muzzle'): HTMLCanvasElement {
  const size = 48;
  const { canvas, ctx } = createCanvas(size, size);
  const c = size / 2;
  switch (kind) {
    case 'coin':
      ctx.fillStyle = '#ffd75e';
      ctx.beginPath();
      ctx.ellipse(c, c, 7, 9, 0, 0, TAU);
      ctx.fill();
      ctx.fillStyle = '#b98b1f';
      ctx.beginPath();
      ctx.ellipse(c, c, 3.5, 5, 0, 0, TAU);
      ctx.fill();
      break;
    case 'ammo':
      ctx.fillStyle = '#9fb0c8';
      ctx.fillRect(c - 6, c - 4, 12, 10);
      ctx.fillStyle = '#5b6474';
      ctx.fillRect(c - 6, c - 6, 12, 3);
      break;
    case 'medkit':
      ctx.fillStyle = '#e8eef5';
      ctx.fillRect(c - 8, c - 6, 16, 13);
      ctx.fillStyle = '#d24545';
      ctx.fillRect(c - 1.5, c - 4, 3, 9);
      ctx.fillRect(c - 5, c - 1, 10, 3);
      break;
    case 'supply':
      ctx.fillStyle = '#6a5330';
      ctx.fillRect(c - 9, c - 7, 18, 14);
      ctx.fillStyle = '#d8b45a';
      ctx.fillRect(c - 9, c - 2, 18, 3);
      break;
    case 'bullet':
      ctx.fillStyle = '#ffe6a1';
      ctx.beginPath();
      ctx.ellipse(c, c, 3, 1.6, 0, 0, TAU);
      ctx.fill();
      break;
    case 'spark':
    case 'flash':
      ctx.fillStyle = 'rgba(255,236,170,0.9)';
      ctx.beginPath();
      ctx.arc(c, c, 10, 0, TAU);
      ctx.fill();
      break;
    case 'muzzle':
      ctx.fillStyle = 'rgba(255,214,130,0.9)';
      ctx.beginPath();
      ctx.moveTo(c - 14, c);
      ctx.lineTo(c + 6, c - 7);
      ctx.lineTo(c + 14, c);
      ctx.lineTo(c + 6, c + 7);
      ctx.closePath();
      ctx.fill();
      break;
    case 'shadow':
      ctx.fillStyle = 'rgba(0,0,0,0.32)';
      ctx.beginPath();
      ctx.ellipse(c, c, 16, 8, 0, 0, TAU);
      ctx.fill();
      break;
    case 'fog':
      for (let i = 0; i < 5; i++) {
        const grad = ctx.createRadialGradient(c, c, 2, c, c, 22);
        grad.addColorStop(0, 'rgba(180,205,225,0.10)');
        grad.addColorStop(1, 'rgba(180,205,225,0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(c + (i - 2) * 6, c + ((i % 2) - 0.5) * 5, 20, 0, TAU);
        ctx.fill();
      }
      break;
    case 'barricade':
      ctx.fillStyle = '#5a4630';
      ctx.fillRect(c - 18, c - 6, 36, 14);
      ctx.fillStyle = '#3f3122';
      for (let i = -18; i < 18; i += 9) ctx.fillRect(c + i, c - 6, 3, 14);
      break;
    case 'spikes':
      ctx.fillStyle = '#8d949c';
      for (let i = -14; i <= 14; i += 7) {
        ctx.beginPath();
        ctx.moveTo(c + i - 3, c + 7);
        ctx.lineTo(c + i, c - 9);
        ctx.lineTo(c + i + 3, c + 7);
        ctx.closePath();
        ctx.fill();
      }
      break;
    case 'turret':
      ctx.fillStyle = '#33424a';
      ctx.beginPath();
      ctx.ellipse(c, c + 4, 14, 9, 0, 0, TAU);
      ctx.fill();
      ctx.fillStyle = '#4d6069';
      ctx.fillRect(c - 6, c - 10, 12, 12);
      ctx.fillStyle = '#7fe3d4';
      ctx.beginPath();
      ctx.arc(c, c - 5, 2.4, 0, TAU);
      ctx.fill();
      break;
    case 'base':
      ctx.fillStyle = '#2b3038';
      ctx.beginPath();
      ctx.moveTo(c, c - 26);
      ctx.lineTo(c + 26, c - 6);
      ctx.lineTo(c, c + 18);
      ctx.lineTo(c - 26, c - 6);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#3d4a56';
      ctx.beginPath();
      ctx.moveTo(c, c - 20);
      ctx.lineTo(c + 18, c - 6);
      ctx.lineTo(c, c + 10);
      ctx.lineTo(c - 18, c - 6);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#ffd75e';
      ctx.beginPath();
      ctx.arc(c, c - 6, 6, 0, TAU);
      ctx.fill();
      break;
    default:
      break;
  }
  return canvas;
}

/** Muzzle transform for the weapon sprite (in front of the hand). */
export function weaponOffset(dir: Dir4): { x: number; y: number } {
  switch (dir) {
    case 'e':
      return { x: 8, y: -20 };
    case 'w':
      return { x: -8, y: -20 };
    case 'n':
      return { x: 0, y: -26 };
    default:
      return { x: 0, y: -18 };
  }
}
