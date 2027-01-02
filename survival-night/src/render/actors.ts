/**
 * Character painters.
 *
 * These are the game's "sprite sheets", expressed as code: one painter per
 * actor, drawing a pose produced by `anim.ts`. The game canvas and the offline
 * sheet exporter (`tools/sprites.ts`) call exactly the same functions, so the
 * PNG sheets in `docs/sprites/` are literally the frames the game draws.
 *
 * All painters draw centred on (0, 0) with the feet at y = ACTOR_GROUND.
 */

import { ACTOR_GROUND, type Facing, type MonsterState, type Pose } from './anim';
import { OUTLINE, roundedRect, type Ctx2D } from './draw';

export interface SurvivorLook {
  skin: string;
  hair: string;
  cloth: string;
  trim: string;
  /** 0-5, each a different hairstyle. */
  hairStyle: number;
  /** 0-2, each a different outfit detail. */
  outfit: number;
}

export interface HunterFrame {
  state: MonsterState;
  frame: number;
  frames: number;
}

const HIP_Y = 6;
const SHOULDER_Y = -2;

function limb(
  ctx: Ctx2D,
  x: number,
  y: number,
  w: number,
  h: number,
  angle: number,
  fill: string,
  outline = 1.2,
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.fillStyle = fill;
  roundedRect(ctx, -w / 2, 0, w, h, w / 2.4);
  ctx.fill();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = outline;
  ctx.stroke();
  ctx.restore();
}

function hairShape(ctx: Ctx2D, look: SurvivorLook, facing: Facing): void {
  const hair = look.hair;
  ctx.fillStyle = hair;
  switch (look.hairStyle % 6) {
    case 0: // bowl cut
      ctx.beginPath();
      ctx.arc(0, -9.4, 7.4, Math.PI * 1.02, Math.PI * 1.98);
      ctx.fill();
      break;
    case 1: // long, with strands down the sides
      ctx.beginPath();
      ctx.arc(0, -9.4, 7.5, Math.PI * 0.98, Math.PI * 2.02);
      ctx.fill();
      roundedRect(ctx, -7.6, -9, 2.6, 9, 1.2);
      ctx.fill();
      roundedRect(ctx, 5, -9, 2.6, 9, 1.2);
      ctx.fill();
      break;
    case 2: // top bun
      ctx.beginPath();
      ctx.arc(0, -9.6, 7.2, Math.PI, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(0, -17.2, 3.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 1;
      ctx.stroke();
      break;
    case 3: // side ponytail
      ctx.beginPath();
      ctx.arc(0, -9.4, 7.3, Math.PI * 1.02, Math.PI * 1.98);
      ctx.fill();
      roundedRect(ctx, 5, -12, 3.4, 10, 1.6);
      ctx.fill();
      break;
    case 4: // messy spikes
      ctx.beginPath();
      ctx.arc(0, -9.2, 7.2, Math.PI, Math.PI * 2);
      ctx.fill();
      for (let i = -2; i <= 2; i++) {
        ctx.beginPath();
        ctx.moveTo(i * 3 - 1.4, -14);
        ctx.lineTo(i * 3.4, -19 - (i % 2 === 0 ? 2 : 0));
        ctx.lineTo(i * 3 + 1.4, -14);
        ctx.closePath();
        ctx.fill();
      }
      break;
    default: // beanie
      ctx.beginPath();
      ctx.arc(0, -9.4, 7.4, Math.PI * 1.04, Math.PI * 1.96);
      ctx.fill();
      ctx.fillStyle = look.trim;
      roundedRect(ctx, -7.4, -11.5, 14.8, 2.6, 1.2);
      ctx.fill();
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 0.9;
      ctx.stroke();
      ctx.fillStyle = hair;
      break;
  }
  ctx.strokeStyle = 'rgba(0,0,0,0.4)';
  ctx.lineWidth = 1;
  ctx.stroke();
  void facing;
}

function toolInHand(ctx: Ctx2D, kind: 'hammer' | 'wrench', angle: number, x: number, y: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.strokeStyle = '#8a5f38';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(0, -9);
  ctx.stroke();
  if (kind === 'hammer') {
    ctx.fillStyle = '#9aa3ad';
    roundedRect(ctx, -3.4, -13, 6.8, 4.4, 1.2);
    ctx.fill();
  } else {
    ctx.strokeStyle = '#b9c2cc';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(0, -11, 2.8, 0.4, Math.PI * 1.7);
    ctx.stroke();
  }
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 0.9;
  ctx.stroke();
  ctx.restore();
}

/** One survivor, one frame. */
export function drawSurvivor(
  ctx: Ctx2D,
  look: SurvivorLook,
  pose: Pose,
  facing: Facing,
  opts: { flash?: boolean; shield?: boolean } = {},
): void {
  const flash = opts.flash === true;
  const body = flash ? '#ffd2d4' : look.cloth;
  const skin = flash ? '#ffe2e4' : look.skin;

  ctx.save();
  ctx.globalAlpha = pose.alpha;

  if (pose.fall > 0) {
    // collapsing onto the floor
    ctx.translate(0, ACTOR_GROUND - 3);
    ctx.rotate(pose.fall * 1.35 * (facing === 'left' ? 1 : -1));
    ctx.translate(0, -(ACTOR_GROUND - 3));
  }
  ctx.translate(0, pose.bob);
  ctx.rotate(pose.lean * 0.6);

  const scaleY = pose.squash;
  ctx.scale(1, scaleY);

  // --- legs: the walk cycle alternates lifted feet with planted boots so the
  // movement reads even at a small sprite size.
  const phase = (pose.frame / Math.max(1, pose.frames)) * Math.PI * 2;
  const walking = pose.state === 'walk';
  const swing = Math.sin(phase) * (walking ? 1 : 0.3);
  const legColour = '#20242c';
  const bootColour = flash ? '#ffe2e4' : '#39404d';
  const sideways = facing === 'left' || facing === 'right';
  const legs: [number, number][] = sideways
    ? [
        [-2.2, swing],
        [2.2, -swing],
      ]
    : [
        [-4, swing],
        [4, -swing],
      ];
  for (const [offsetX, phaseSwing] of legs) {
    const lift = Math.max(0, phaseSwing) * (sideways ? 1.4 : 2.6);
    const angle = sideways ? phaseSwing * 0.38 : phaseSwing * 0.12;
    const shift = sideways ? phaseSwing * 2.6 : 0;
    ctx.save();
    ctx.translate(offsetX + shift, HIP_Y - lift * 0.5);
    ctx.rotate(angle);
    ctx.fillStyle = legColour;
    roundedRect(ctx, -2.2, 0, 4.4, 5.8, 1.9);
    ctx.fill();
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 1.1;
    ctx.stroke();
    ctx.fillStyle = bootColour;
    roundedRect(ctx, -2.7, 5.1, 5.4, 2.3, 1.2);
    ctx.fill();
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 0.9;
    ctx.stroke();
    ctx.restore();
  }

  // --- body
  ctx.fillStyle = body;
  roundedRect(ctx, -7.6, -4.5, 15.2, 12.5, 3.6);
  ctx.fill();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 1.8;
  ctx.stroke();

  // outfit detail
  ctx.fillStyle = look.trim;
  if (look.outfit % 3 === 0) {
    ctx.fillRect(-7.6, 2.2, 15.2, 2.6); // scarf
  } else if (look.outfit % 3 === 1) {
    roundedRect(ctx, -4.4, 0.4, 8.8, 7.6, 2); // apron
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.45)';
    ctx.lineWidth = 0.8;
    ctx.stroke();
  } else {
    ctx.fillRect(-7.6, 4.6, 15.2, 1.8); // belt
    ctx.fillStyle = '#d9a441';
    ctx.fillRect(-1.4, 4.2, 2.8, 2.6);
  }

  // --- arms
  const armAngle = pose.armSwing * 0.5;
  const raise = pose.armsUp;
  limb(ctx, -9, SHOULDER_Y, 3.4, 8.5, -0.25 + armAngle - raise * 2.3, body);
  limb(ctx, 9, SHOULDER_Y, 3.4, 8.5, 0.25 - armAngle + raise * 2.3, body);

  if (pose.state === 'build') {
    toolInHand(ctx, 'hammer', -0.6 + pose.tool * 0.9, 9.4, SHOULDER_Y + 3);
  } else if (pose.state === 'repair') {
    toolInHand(ctx, 'wrench', 0.4 + pose.tool * 0.7, 9.4, SHOULDER_Y + 3);
  }

  // --- head (big, cartoon proportions)
  ctx.fillStyle = skin;
  ctx.beginPath();
  ctx.arc(0, -9, 7.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 1.9;
  ctx.stroke();

  hairShape(ctx, look, facing);

  // --- face
  const eyeShift = facing === 'left' ? -1.9 : facing === 'right' ? 1.9 : 0;
  if (facing !== 'up') {
    const eyeY = -8.2;
    ctx.fillStyle = '#12141a';
    if (pose.state === 'eliminated') {
      // X eyes
      ctx.strokeStyle = '#12141a';
      ctx.lineWidth = 1.3;
      for (const ex of [-2.5 + eyeShift, 2.5 + eyeShift]) {
        ctx.beginPath();
        ctx.moveTo(ex - 1.2, eyeY - 1.2);
        ctx.lineTo(ex + 1.2, eyeY + 1.2);
        ctx.moveTo(ex + 1.2, eyeY - 1.2);
        ctx.lineTo(ex - 1.2, eyeY + 1.2);
        ctx.stroke();
      }
    } else if (pose.state === 'hurt') {
      ctx.strokeStyle = '#12141a';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(-3.6 + eyeShift, eyeY);
      ctx.lineTo(-1.4 + eyeShift, eyeY);
      ctx.moveTo(1.4 + eyeShift, eyeY);
      ctx.lineTo(3.6 + eyeShift, eyeY);
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.arc(-2.5 + eyeShift, eyeY, 1.2, 0, Math.PI * 2);
      ctx.arc(2.5 + eyeShift, eyeY, 1.2, 0, Math.PI * 2);
      ctx.fill();
      // tiny highlight so the faces read at small sizes
      ctx.fillStyle = 'rgba(255,255,255,0.75)';
      ctx.beginPath();
      ctx.arc(-2.15 + eyeShift, eyeY - 0.4, 0.42, 0, Math.PI * 2);
      ctx.arc(2.85 + eyeShift, eyeY - 0.4, 0.42, 0, Math.PI * 2);
      ctx.fill();
    }
    // mouth
    ctx.strokeStyle = '#3a2224';
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    if (pose.state === 'victory') {
      ctx.arc(eyeShift, -4.6, 2.1, 0.15 * Math.PI, 0.85 * Math.PI);
    } else if (pose.state === 'hurt' || pose.state === 'eliminated') {
      ctx.moveTo(-1.6 + eyeShift, -4.4);
      ctx.lineTo(1.6 + eyeShift, -4.4);
    } else {
      ctx.moveTo(-1.4 + eyeShift, -4.6);
      ctx.quadraticCurveTo(eyeShift, -3.9, 1.4 + eyeShift, -4.6);
    }
    ctx.stroke();
  } else {
    // back of the head: hair covers the face
    ctx.fillStyle = look.hair;
    ctx.beginPath();
    ctx.arc(0, -8.4, 6.2, 0, Math.PI);
    ctx.fill();
  }

  if (opts.shield) {
    ctx.strokeStyle = 'rgba(79, 157, 232, 0.85)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, -2, 19, 0, Math.PI * 2);
    ctx.stroke();
  }

  ctx.restore();
}

/** One frame of the Dream Hunter. */
export function drawHunter(
  ctx: Ctx2D,
  frame: HunterFrame,
  facing: Facing,
  opts: { flash?: boolean; alpha?: number; scale?: number } = {},
): void {
  const flash = opts.flash === true;
  const f = frame.frame;
  const phase = (f / Math.max(1, frame.frames)) * Math.PI * 2;
  const cloak = flash ? '#ffd7d7' : '#3a0f14';
  const face = flash ? '#fff2f2' : '#8d2027';

  let bob = Math.sin(phase) * 1.2;
  let armAngle = Math.sin(phase) * 0.4;
  let legAngle = Math.sin(phase) * 0.35;
  let scale = 1;
  let alpha = opts.alpha ?? 1;
  let lift = 0;
  let spin = 0;

  switch (frame.state) {
    case 'walk':
      legAngle = Math.sin(phase) * 0.55;
      armAngle = -Math.sin(phase) * 0.6;
      bob = Math.abs(Math.sin(phase)) * 1.6 - 0.8;
      break;
    case 'run':
      // the chase: longer strides, a bobbing cloak and a forward tilt
      legAngle = Math.sin(phase) * 0.95;
      armAngle = -Math.sin(phase) * 0.95;
      bob = Math.abs(Math.sin(phase)) * 2.4 - 1.2;
      spin = Math.sin(phase) * 0.05;
      scale = 1.04;
      break;
    case 'idle':
      bob = Math.sin(phase) * 0.8;
      break;
    case 'doorAttack': {
      // raise, raise, SLAM, SLAM, recoil, reset
      const swing = [1, 1, -0.9, -0.9, -0.2, 0.4][f] ?? 0;
      armAngle = swing * 1.5;
      bob = swing < 0 ? 1.6 : -0.6;
      break;
    }
    case 'cast': {
      armAngle = 1.3 + Math.sin(phase * 2) * 0.15;
      bob = -1.4 + Math.sin(phase) * 0.6;
      break;
    }
    case 'hurt':
      spin = Math.sin(phase * 3) * 0.12;
      bob = -1;
      break;
    case 'levelUp':
      scale = 1 + Math.sin(phase) * 0.08;
      bob = -2;
      break;
    case 'retreat':
      bob = Math.sin(phase) * 2;
      armAngle = -0.9;
      break;
    case 'spawn':
      lift = (1 - f / frame.frames) * 18;
      alpha = Math.min(1, 0.25 + (f / frame.frames) * 0.9);
      scale = 1 + (1 - f / frame.frames) * 0.15;
      break;
    case 'defeat':
      lift = (f / frame.frames) * 6;
      alpha = 1 - f / frame.frames;
      spin = (f / frame.frames) * 0.5;
      break;
    default:
      break;
  }

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(0, lift + bob);
  ctx.rotate(spin);
  ctx.scale(scale * (opts.scale ?? 1), scale * (opts.scale ?? 1));

  // legs
  limb(ctx, -4.4, 8, 4.4, 8, legAngle, '#241016');
  limb(ctx, 4.4, 8, 4.4, 8, -legAngle, '#241016');

  // cloak body
  ctx.fillStyle = cloak;
  ctx.beginPath();
  ctx.moveTo(-12.5, 12);
  ctx.quadraticCurveTo(-15.5, -6, -7, -13.5);
  ctx.quadraticCurveTo(0, -17.5, 7, -13.5);
  ctx.quadraticCurveTo(15.5, -6, 12.5, 12);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2;
  ctx.stroke();

  // cloak folds
  ctx.strokeStyle = 'rgba(0,0,0,0.5)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(-5, 0);
  ctx.lineTo(-7.5, 11);
  ctx.moveTo(5, 0);
  ctx.lineTo(7.5, 11);
  ctx.stroke();

  if (frame.state === 'cast') {
    // magic circle under the hunter
    ctx.strokeStyle = `rgba(185, 139, 240, ${0.45 + Math.sin(phase * 2) * 0.2})`;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(0, ACTOR_GROUND, 15, 0, Math.PI * 2);
    ctx.stroke();
    for (let i = 0; i < 5; i++) {
      const a = phase + (i / 5) * Math.PI * 2;
      ctx.fillStyle = '#b98bf0';
      ctx.beginPath();
      ctx.arc(Math.cos(a) * 15, ACTOR_GROUND + Math.sin(a) * 5, 1.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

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

  // face — from behind you only see the back of its head and neck ridges
  if (facing === 'up') {
    ctx.fillStyle = '#2a0a10';
    ctx.beginPath();
    ctx.arc(0, -6, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 1.8;
    ctx.stroke();
    ctx.strokeStyle = 'rgba(217, 195, 176, 0.45)';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(-4.5, -3);
    ctx.lineTo(0, -1.5);
    ctx.lineTo(4.5, -3);
    ctx.stroke();
  } else {
    ctx.fillStyle = face;
    ctx.beginPath();
    ctx.arc(0, -6, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 1.8;
    ctx.stroke();

    // eyes (they follow the direction it is facing)
    const eyeShift = facing === 'left' ? -1.6 : facing === 'right' ? 1.6 : 0;
    const eyeGlow = frame.state === 'cast' ? '#d9b6ff' : '#ffe08a';
    ctx.fillStyle = eyeGlow;
    ctx.beginPath();
    ctx.arc(-3 + eyeShift, -7, 2, 0, Math.PI * 2);
    ctx.arc(3 + eyeShift, -7, 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#3a0508';
    ctx.beginPath();
    ctx.arc(-3 + eyeShift, -7, 0.85, 0, Math.PI * 2);
    ctx.arc(3 + eyeShift, -7, 0.85, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#3a0508';
    ctx.lineWidth = 0.2;
    ctx.beginPath();
    ctx.moveTo(-3 + eyeShift, -9);
    ctx.lineTo(-4.4 + eyeShift, -10.4);
    ctx.moveTo(3 + eyeShift, -9);
    ctx.lineTo(4.4 + eyeShift, -10.4);
    ctx.stroke();

    // jagged mouth
    ctx.strokeStyle = '#1a0508';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(-3.4, -2.6);
    for (let i = 0; i < 4; i++) {
      ctx.lineTo(-3.4 + (i + 0.5) * 1.7, -1.4);
      ctx.lineTo(-3.4 + (i + 1) * 1.7, -2.6);
    }
    ctx.stroke();
  }

  // arms / claws
  limb(ctx, -11.5, -1, 3.6, 10, -0.5 + armAngle, cloak);
  limb(ctx, 11.5, -1, 3.6, 10, 0.5 - armAngle, cloak);
  ctx.strokeStyle = '#d9c3b0';
  ctx.lineWidth = 1.6;
  for (const side of [-1, 1]) {
    const handX = side * (12 + Math.abs(armAngle) * 2);
    const handY = 5 + armAngle * 3 * side;
    ctx.beginPath();
    ctx.moveTo(handX, handY);
    ctx.lineTo(handX + side * 4.5, handY + 5);
    ctx.moveTo(handX - side, handY + 1.5);
    ctx.lineTo(handX + side * 3.5, handY + 7);
    ctx.stroke();
  }

  ctx.restore();
}
