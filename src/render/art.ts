/**
 * Procedural cartoon art. Everything is drawn with canvas primitives so the
 * game ships with zero binary assets, yet keeps the chunky outlined look of
 * the reference game.
 */

import { TILE } from '../game/map';
import type { Enemy, Trap, Turret } from '../game/types';

export const OUTLINE = '#120c16';
export const GOLD = '#ffd75e';
export const GREEN = '#8ef06a';

export function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

export function ellipse(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  rx: number,
  ry: number,
  rot = 0,
): void {
  ctx.beginPath();
  ctx.ellipse(x, y, Math.max(0.1, rx), Math.max(0.1, ry), rot, 0, Math.PI * 2);
}

export function fillStroke(
  ctx: CanvasRenderingContext2D,
  fill: string,
  stroke: string = OUTLINE,
  width = 2,
): void {
  ctx.fillStyle = fill;
  ctx.fill();
  if (width > 0) {
    ctx.lineWidth = width;
    ctx.strokeStyle = stroke;
    ctx.stroke();
  }
}

function eye(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, glow: string): void {
  ctx.save();
  ctx.shadowColor = glow;
  ctx.shadowBlur = 8;
  ellipse(ctx, x, y, r, r * 0.85);
  ctx.fillStyle = glow;
  ctx.fill();
  ctx.restore();
}

export function shadow(ctx: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number): void {
  ctx.save();
  ctx.globalAlpha = 0.35;
  ellipse(ctx, x, y, rx, ry);
  ctx.fillStyle = '#000000';
  ctx.fill();
  ctx.restore();
}

// ------------------------------------------------------------------- enemies

function drawWalker(ctx: CanvasRenderingContext2D, e: Enemy, time: number): void {
  const bob = Math.sin(e.bob) * 1.8;
  const swing = Math.sin(time * 6 + e.id) * 3;
  shadow(ctx, 0, 14, 14, 5);
  ctx.translate(0, bob);

  // arms reaching out
  ctx.save();
  ctx.rotate(0.12);
  roundRect(ctx, -18, -12 + swing * 0.4, 12, 5, 2.5);
  fillStroke(ctx, '#7d8f5a');
  roundRect(ctx, 7, -12 - swing * 0.4, 12, 5, 2.5);
  fillStroke(ctx, '#7d8f5a');
  ctx.restore();

  // torso
  roundRect(ctx, -10, -8, 20, 20, 6);
  fillStroke(ctx, '#6f8a4e');
  // ragged shirt
  ctx.beginPath();
  ctx.moveTo(-10, 2);
  ctx.lineTo(-6, 10);
  ctx.lineTo(-2, 3);
  ctx.lineTo(2, 11);
  ctx.lineTo(6, 3);
  ctx.lineTo(10, 9);
  ctx.lineTo(10, -6);
  ctx.lineTo(-10, -6);
  ctx.closePath();
  fillStroke(ctx, '#3f5138', OUTLINE, 1.5);

  // head
  ellipse(ctx, 0, -15, 9.5, 9);
  fillStroke(ctx, '#c9cfa8');
  // hair tufts
  ctx.beginPath();
  ctx.moveTo(-7, -20);
  ctx.lineTo(-3, -25);
  ctx.lineTo(0, -20);
  ctx.lineTo(3, -25);
  ctx.lineTo(7, -20);
  ctx.closePath();
  fillStroke(ctx, '#5d6644', OUTLINE, 1.5);
  eye(ctx, -3.6, -16, 1.9, '#ff4d4d');
  eye(ctx, 3.6, -16, 1.9, '#ff4d4d');
  // stitched mouth
  ctx.beginPath();
  ctx.moveTo(-4, -9.5);
  ctx.lineTo(4, -9.5);
  ctx.lineWidth = 1.6;
  ctx.strokeStyle = OUTLINE;
  ctx.stroke();
  for (let i = -3; i <= 3; i += 3) {
    ctx.beginPath();
    ctx.moveTo(i, -11);
    ctx.lineTo(i, -8);
    ctx.stroke();
  }
}

function drawRunner(ctx: CanvasRenderingContext2D, e: Enemy, time: number): void {
  const bob = Math.sin(time * 11 + e.id) * 2;
  shadow(ctx, 0, 12, 11, 4);
  ctx.translate(0, bob);
  // legs
  ctx.beginPath();
  ctx.moveTo(-5, 2);
  ctx.lineTo(-7, 13);
  ctx.lineTo(-3, 13);
  ctx.lineTo(0, 4);
  ctx.lineTo(3, 13);
  ctx.lineTo(7, 13);
  ctx.lineTo(5, 2);
  ctx.closePath();
  fillStroke(ctx, '#3d2a4a');
  // hunched body
  ellipse(ctx, 0, -3, 10, 9);
  fillStroke(ctx, '#4b2f5c');
  // hood
  ctx.beginPath();
  ctx.moveTo(-10, -4);
  ctx.quadraticCurveTo(-9, -20, 0, -19);
  ctx.quadraticCurveTo(9, -20, 10, -4);
  ctx.quadraticCurveTo(0, -9, -10, -4);
  ctx.closePath();
  fillStroke(ctx, '#33203f');
  // face void with eyes
  ellipse(ctx, 0, -10, 6, 5);
  ctx.fillStyle = '#0b0710';
  ctx.fill();
  eye(ctx, -2.6, -11, 1.8, '#7ad4ff');
  eye(ctx, 2.6, -11, 1.8, '#7ad4ff');
  // claws
  ctx.beginPath();
  ctx.moveTo(-9, 0);
  ctx.lineTo(-15, 4);
  ctx.moveTo(9, 0);
  ctx.lineTo(15, 4);
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#8a7ba0';
  ctx.stroke();
}

function drawBrute(ctx: CanvasRenderingContext2D, e: Enemy, time: number): void {
  const bob = Math.sin(e.bob * 0.8) * 2.4;
  const breathe = 1 + Math.sin(time * 2.4 + e.id) * 0.03;
  shadow(ctx, 0, 18, 20, 7);
  ctx.translate(0, bob);
  ctx.scale(breathe, breathe);

  // shoulders
  ellipse(ctx, -14, 2, 8, 9);
  fillStroke(ctx, '#8d2b2b');
  ellipse(ctx, 14, 2, 8, 9);
  fillStroke(ctx, '#8d2b2b');
  // torso
  ellipse(ctx, 0, 4, 15, 14);
  fillStroke(ctx, '#a83333');
  // chest plates
  ctx.beginPath();
  ctx.moveTo(-8, -2);
  ctx.lineTo(0, 6);
  ctx.lineTo(8, -2);
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#6d1f1f';
  ctx.stroke();

  // horns
  ctx.beginPath();
  ctx.moveTo(-12, -14);
  ctx.quadraticCurveTo(-20, -22, -12, -26);
  ctx.quadraticCurveTo(-9, -19, -7, -15);
  ctx.closePath();
  fillStroke(ctx, '#d9cfae');
  ctx.beginPath();
  ctx.moveTo(12, -14);
  ctx.quadraticCurveTo(20, -22, 12, -26);
  ctx.quadraticCurveTo(9, -19, 7, -15);
  ctx.closePath();
  fillStroke(ctx, '#d9cfae');

  // big demon head
  ellipse(ctx, 0, -12, 13, 12);
  fillStroke(ctx, '#c23b3b');
  // brow
  ctx.beginPath();
  ctx.moveTo(-11, -16);
  ctx.lineTo(-3, -18);
  ctx.lineTo(-6, -12);
  ctx.closePath();
  fillStroke(ctx, '#8d2323', OUTLINE, 1.2);
  ctx.beginPath();
  ctx.moveTo(11, -16);
  ctx.lineTo(3, -18);
  ctx.lineTo(6, -12);
  ctx.closePath();
  fillStroke(ctx, '#8d2323', OUTLINE, 1.2);
  eye(ctx, -4.6, -13, 2.4, '#ffe14d');
  eye(ctx, 4.6, -13, 2.4, '#ffe14d');
  // gaping mouth + fangs
  ellipse(ctx, 0, -5.5, 8, 5.5);
  ctx.fillStyle = '#1b0c10';
  ctx.fill();
  for (let i = -2; i <= 2; i++) {
    ctx.beginPath();
    ctx.moveTo(i * 3 - 1.4, -9.5);
    ctx.lineTo(i * 3, -4.5);
    ctx.lineTo(i * 3 + 1.4, -9.5);
    ctx.closePath();
    ctx.fillStyle = '#f2e7c8';
    ctx.fill();
  }
  for (let i = -2; i <= 2; i++) {
    ctx.beginPath();
    ctx.moveTo(i * 3 - 1.2, -1.6);
    ctx.lineTo(i * 3, -5.4);
    ctx.lineTo(i * 3 + 1.2, -1.6);
    ctx.closePath();
    ctx.fillStyle = '#f2e7c8';
    ctx.fill();
  }
}

function drawGhost(ctx: CanvasRenderingContext2D, e: Enemy, time: number): void {
  const float = Math.sin(time * 2.6 + e.id) * 4;
  ctx.save();
  ctx.globalAlpha = 0.92;
  ctx.translate(0, float);
  ctx.shadowColor = 'rgba(140,220,255,0.7)';
  ctx.shadowBlur = 16;
  // tattered sheet
  ctx.beginPath();
  ctx.moveTo(-13, 6);
  ctx.quadraticCurveTo(-16, -16, 0, -19);
  ctx.quadraticCurveTo(16, -16, 13, 6);
  for (let i = 0; i < 4; i++) {
    const x = 13 - (i + 0.5) * 6.5;
    ctx.lineTo(x + 3.2, 12 + Math.sin(time * 5 + i) * 2);
    ctx.lineTo(x, 6);
  }
  ctx.closePath();
  const g = ctx.createLinearGradient(0, -20, 0, 14);
  g.addColorStop(0, '#eaf6ff');
  g.addColorStop(1, '#9fb4c9');
  ctx.fillStyle = g;
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.lineWidth = 1.6;
  ctx.strokeStyle = 'rgba(30,40,60,0.6)';
  ctx.stroke();
  // hollow eyes
  ellipse(ctx, -4.5, -8, 3, 4);
  ctx.fillStyle = '#1a2230';
  ctx.fill();
  ellipse(ctx, 4.5, -8, 3, 4);
  ctx.fillStyle = '#1a2230';
  ctx.fill();
  eye(ctx, -4.5, -8.5, 1.2, '#8ef0ff');
  eye(ctx, 4.5, -8.5, 1.2, '#8ef0ff');
  // mouth
  ellipse(ctx, 0, 0, 2.2, 3);
  ctx.fillStyle = '#2b3648';
  ctx.fill();
  ctx.restore();
}

function drawBoss(ctx: CanvasRenderingContext2D, e: Enemy): void {
  const bob = Math.sin(e.bob * 0.6) * 3;
  shadow(ctx, 0, 26, 30, 10);
  ctx.translate(0, bob);
  // legs
  roundRect(ctx, -18, 12, 12, 18, 5);
  fillStroke(ctx, '#40304a');
  roundRect(ctx, 6, 12, 12, 18, 5);
  fillStroke(ctx, '#40304a');
  // body
  ellipse(ctx, 0, 2, 26, 24);
  fillStroke(ctx, '#5a3d55');
  // ribcage
  for (let i = -1; i <= 1; i++) {
    ctx.beginPath();
    ctx.arc(0, 2 + i * 7, 12 - Math.abs(i) * 1.5, 0.2, Math.PI - 0.2);
    ctx.lineWidth = 1.8;
    ctx.strokeStyle = '#8f7396';
    ctx.stroke();
  }
  // spikes on shoulders
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(s * 20, -8);
    ctx.lineTo(s * 30, -24);
    ctx.lineTo(s * 32, -4);
    ctx.closePath();
    fillStroke(ctx, '#c8b9a0');
  }
  // head
  ellipse(ctx, 0, -24, 20, 18);
  fillStroke(ctx, '#6b4666');
  // horns
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(s * 12, -34);
    ctx.quadraticCurveTo(s * 26, -46, s * 34, -34);
    ctx.quadraticCurveTo(s * 22, -36, s * 14, -26);
    ctx.closePath();
    fillStroke(ctx, '#d8cbb0');
  }
  eye(ctx, -8, -26, 4.2, '#ff3b52');
  eye(ctx, 8, -26, 4.2, '#ff3b52');
  // jaw
  ctx.beginPath();
  ctx.moveTo(-14, -16);
  ctx.quadraticCurveTo(0, -6, 14, -16);
  ctx.quadraticCurveTo(0, -11, -14, -16);
  ctx.closePath();
  ctx.fillStyle = '#1a0d14';
  ctx.fill();
  for (let i = -3; i <= 3; i++) {
    ctx.beginPath();
    ctx.moveTo(i * 3.6 - 1.2, -15.5);
    ctx.lineTo(i * 3.6, -10.5);
    ctx.lineTo(i * 3.6 + 1.2, -15.5);
    ctx.closePath();
    ctx.fillStyle = '#f5ead0';
    ctx.fill();
  }
}

export function drawEnemy(ctx: CanvasRenderingContext2D, e: Enemy, time: number): void {
  ctx.save();
  ctx.translate(e.x, e.y);
  if (e.hurt > 0) {
    // Cheap hit feedback that works in every renderer: a soft halo behind the
    // sprite plus a tiny recoil, instead of compositing a white silhouette.
    ctx.save();
    ctx.globalAlpha = Math.min(0.65, e.hurt * 5);
    ellipse(ctx, 0, -2, e.radius * 1.25, e.radius * 1.35);
    ctx.fillStyle = '#fff4e2';
    ctx.fill();
    ctx.restore();
    ctx.translate(0, -2);
  }
  const scale = e.kind === 'boss' ? 1.05 : 1.12;
  ctx.scale(scale, scale);
  switch (e.kind) {
    case 'walker':
      drawWalker(ctx, e, time);
      break;
    case 'runner':
      drawRunner(ctx, e, time);
      break;
    case 'brute':
      drawBrute(ctx, e, time);
      break;
    case 'ghost':
      drawGhost(ctx, e, time);
      break;
    case 'boss':
      drawBoss(ctx, e);
      break;
  }
  if (e.slowUntil > 0 && e.slowFactor > 0) {
    ctx.save();
    ctx.globalAlpha = 0.35;
    ellipse(ctx, 0, 2, e.radius + 6, e.radius + 4);
    ctx.fillStyle = '#9fe8ff';
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();
}

// ------------------------------------------------------------------- turrets

function turretBase(ctx: CanvasRenderingContext2D, tint: string): void {
  ellipse(ctx, 0, 2, 19, 16);
  fillStroke(ctx, '#2b2f38');
  ellipse(ctx, 0, 0, 15, 12.5);
  fillStroke(ctx, tint, OUTLINE, 1.8);
  // bolts
  for (let i = 0; i < 4; i++) {
    const a = (Math.PI / 2) * i + Math.PI / 4;
    ellipse(ctx, Math.cos(a) * 14, Math.sin(a) * 11.5, 1.6, 1.6);
    ctx.fillStyle = '#0f1216';
    ctx.fill();
  }
}

export function drawTurret(ctx: CanvasRenderingContext2D, t: Turret, dmgLabel: string, time: number): void {
  const cx = (t.x + 0.5) * TILE;
  const cy = (t.y + 0.5) * TILE;
  ctx.save();
  ctx.translate(cx, cy);

  // level pips
  ctx.save();
  for (let i = 0; i < Math.min(t.level, 10); i++) {
    const a = -Math.PI * 0.9 + i * 0.2;
    ellipse(ctx, Math.cos(a) * 20, Math.sin(a) * 16 + 4, 1.5, 1.5);
    ctx.fillStyle = GOLD;
    ctx.fill();
  }
  ctx.restore();

  ctx.save();
  ctx.rotate(t.angle);

  switch (t.kind) {
    case 'nailgun': {
      turretBase(ctx, '#5f7c4a');
      roundRect(ctx, -6, -7, 22, 14, 4);
      fillStroke(ctx, '#7d9c5d');
      roundRect(ctx, 10, -5, 12, 3.4, 1.7);
      fillStroke(ctx, '#2f3a2b', OUTLINE, 1.2);
      roundRect(ctx, 10, 1.6, 12, 3.4, 1.7);
      fillStroke(ctx, '#2f3a2b', OUTLINE, 1.2);
      if (t.flash > 0) {
        ctx.shadowColor = '#b6ff8a';
        ctx.shadowBlur = 14;
        ellipse(ctx, 23, 1, 4, 4);
        ctx.fillStyle = '#eaffd0';
        ctx.fill();
        ctx.shadowBlur = 0;
      }
      break;
    }
    case 'cannon': {
      turretBase(ctx, '#8a5a34');
      ellipse(ctx, 2, 0, 13, 11);
      fillStroke(ctx, '#a86b3c');
      roundRect(ctx, 8, -6.5, 18, 13, 5);
      fillStroke(ctx, '#6b4426');
      ellipse(ctx, 26, 0, 3.5, 6.5);
      ctx.fillStyle = '#1b1310';
      ctx.fill();
      if (t.flash > 0) {
        ctx.shadowColor = '#ffb35c';
        ctx.shadowBlur = 18;
        ellipse(ctx, 28, 0, 7, 7);
        ctx.fillStyle = '#ffd39b';
        ctx.fill();
        ctx.shadowBlur = 0;
      }
      break;
    }
    case 'cryo': {
      turretBase(ctx, '#3f7d8c');
      roundRect(ctx, -8, -8, 18, 16, 6);
      fillStroke(ctx, '#4fb3c9');
      roundRect(ctx, 8, -5, 16, 10, 4);
      fillStroke(ctx, '#2f8195');
      ellipse(ctx, 25, 0, 3, 5);
      ctx.fillStyle = '#cdf4ff';
      ctx.fill();
      // frost puff
      ctx.save();
      ctx.globalAlpha = 0.5 + Math.sin(time * 4 + t.id) * 0.15;
      ellipse(ctx, 24, 0, 8, 7);
      ctx.fillStyle = '#bdf0ff';
      ctx.fill();
      ctx.restore();
      if (t.flash > 0) {
        ctx.shadowColor = '#9fe8ff';
        ctx.shadowBlur = 16;
        ellipse(ctx, 26, 0, 6, 6);
        ctx.fillStyle = '#e8fbff';
        ctx.fill();
        ctx.shadowBlur = 0;
      }
      break;
    }
    case 'coil': {
      turretBase(ctx, '#5a4a74');
      // prongs
      ctx.beginPath();
      ctx.moveTo(-8, 0);
      ctx.lineTo(-3, -9);
      ctx.moveTo(8, 0);
      ctx.lineTo(3, -9);
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#8f7396';
      ctx.stroke();
      const pulse = 0.75 + Math.sin(time * 7 + t.id) * 0.25;
      ctx.save();
      ctx.shadowColor = '#c489ff';
      ctx.shadowBlur = 18 * pulse;
      ellipse(ctx, 0, -2, 7.5, 7.5);
      const g = ctx.createRadialGradient(0, -2, 1, 0, -2, 8);
      g.addColorStop(0, '#f3e6ff');
      g.addColorStop(1, '#9a5ce0');
      ctx.fillStyle = g;
      ctx.fill();
      ctx.restore();
      if (t.flash > 0) {
        ctx.save();
        ctx.globalAlpha = 0.8;
        for (let i = 0; i < 3; i++) {
          const a = time * 6 + (i * Math.PI * 2) / 3;
          ctx.beginPath();
          ctx.moveTo(Math.cos(a) * 9, Math.sin(a) * 9 - 2);
          ctx.lineTo(Math.cos(a) * 16, Math.sin(a) * 16 - 2);
          ctx.lineWidth = 1.5;
          ctx.strokeStyle = '#e3c4ff';
          ctx.stroke();
        }
        ctx.restore();
      }
      break;
    }
  }
  ctx.restore();

  // damage chip (the "+8" badge from the reference game)
  if (dmgLabel) {
    ctx.save();
    ctx.font = 'bold 9px "Trebuchet MS", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const w = ctx.measureText(dmgLabel).width + 8;
    roundRect(ctx, -w / 2, -27, w, 12, 3);
    ctx.fillStyle = 'rgba(12,10,16,0.85)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,215,94,0.35)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = GREEN;
    ctx.fillText(dmgLabel, 0, -20.6);
    ctx.restore();
  }

  ctx.restore();
}

export function drawTrapIcon(ctx: CanvasRenderingContext2D, trap: Trap, time: number): void {
  const cx = (trap.x + 0.5) * TILE;
  const cy = (trap.y + 0.5) * TILE;
  ctx.save();
  ctx.translate(cx, cy);
  const active = trap.flash > 0;
  if (trap.kind === 'spikes') {
    roundRect(ctx, -21, -21, 42, 42, 5);
    fillStroke(ctx, 'rgba(42,38,46,0.92)', 'rgba(160,150,165,0.55)', 1.4);
    const extend = active ? 1 : 0.45;
    for (let gy = -1; gy <= 1; gy++) {
      for (let gx = -1; gx <= 1; gx++) {
        const px = gx * 12;
        const py = gy * 12;
        const h = 7 * extend + Math.sin(time * 2 + gx + gy) * 0.6;
        ctx.beginPath();
        ctx.moveTo(px - 4.5, py + 3);
        ctx.lineTo(px, py - h);
        ctx.lineTo(px + 4.5, py + 3);
        ctx.closePath();
        ctx.fillStyle = active ? '#ffb3a3' : '#dcd6e0';
        ctx.fill();
        ctx.lineWidth = 1.2;
        ctx.strokeStyle = '#20202a';
        ctx.stroke();
      }
    }
  } else {
    roundRect(ctx, -21, -21, 42, 42, 5);
    fillStroke(ctx, 'rgba(24,34,42,0.85)', 'rgba(120,200,225,0.5)', 1.4);
    const glow = active ? 1 : 0.35 + Math.sin(time * 3) * 0.08;
    ctx.save();
    ctx.globalAlpha = glow;
    ctx.shadowColor = '#7ad4ff';
    ctx.shadowBlur = 12;
    ctx.beginPath();
    ctx.moveTo(-9, -8);
    ctx.lineTo(1, -1);
    ctx.lineTo(-4, 1);
    ctx.lineTo(6, 10);
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#9fe8ff';
    ctx.lineCap = 'round';
    ctx.stroke();
    ctx.restore();
    roundRect(ctx, -16, -18, 4, 4, 1);
    ctx.fillStyle = '#7ad4ff';
    ctx.fill();
  }
  if (trap.level > 1) {
    ctx.font = 'bold 8px "Trebuchet MS", system-ui, sans-serif';
    ctx.fillStyle = GOLD;
    ctx.textAlign = 'center';
    ctx.fillText(`L${trap.level}`, 0, 18);
  }
  ctx.restore();
}

// ------------------------------------------------------------------ survivor

export function drawSurvivor(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  sleeping: boolean,
  time: number,
): void {
  ctx.save();
  ctx.translate(x, y);
  if (sleeping) {
    ctx.rotate(-Math.PI / 2);
    ctx.translate(-2, 2);
  }
  shadow(ctx, 0, 17, 11, 4);
  const bob = sleeping ? 0 : Math.sin(time * 2.6) * 0.9;
  ctx.translate(0, bob);
  // legs
  roundRect(ctx, -6, 4, 5, 12, 2.4);
  fillStroke(ctx, '#3f4a6b');
  roundRect(ctx, 1, 4, 5, 12, 2.4);
  fillStroke(ctx, '#3f4a6b');
  // pajama top
  roundRect(ctx, -9, -9, 18, 16, 5);
  fillStroke(ctx, '#5670a8');
  ctx.beginPath();
  ctx.moveTo(-8, -6);
  ctx.lineTo(8, -6);
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = '#8ca4d6';
  ctx.stroke();
  // arms
  roundRect(ctx, -13, -7, 5, 12, 2.4);
  fillStroke(ctx, '#5670a8');
  roundRect(ctx, 8, -7, 5, 12, 2.4);
  fillStroke(ctx, '#5670a8');
  // head
  ellipse(ctx, 0, -16, 8.5, 8.5);
  fillStroke(ctx, '#e7c9a5');
  // hair
  ctx.beginPath();
  ctx.moveTo(-8.5, -20);
  ctx.quadraticCurveTo(-4, -28, 3, -24);
  ctx.quadraticCurveTo(9, -22, 8.5, -16);
  ctx.quadraticCurveTo(4, -21, -3, -20);
  ctx.closePath();
  fillStroke(ctx, '#3a2a22', OUTLINE, 1.4);
  // eyes
  if (sleeping) {
    ctx.beginPath();
    ctx.moveTo(-4.6, -15.5);
    ctx.lineTo(-1.6, -15.5);
    ctx.moveTo(1.6, -15.5);
    ctx.lineTo(4.6, -15.5);
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = OUTLINE;
    ctx.stroke();
  } else {
    ellipse(ctx, -3.2, -16, 1.3, 1.6);
    ctx.fillStyle = OUTLINE;
    ctx.fill();
    ellipse(ctx, 3.2, -16, 1.3, 1.6);
    ctx.fillStyle = OUTLINE;
    ctx.fill();
  }
  // mouth
  ctx.beginPath();
  ctx.arc(0, -10.5, 2.2, 0.15, Math.PI - 0.15);
  ctx.lineWidth = 1.2;
  ctx.strokeStyle = '#8a5a4a';
  ctx.stroke();
  ctx.restore();

  if (sleeping) {
    ctx.save();
    ctx.font = 'bold 12px "Trebuchet MS", system-ui, sans-serif';
    ctx.textAlign = 'center';
    for (let i = 0; i < 3; i++) {
      const phase = (time * 0.7 + i * 0.33) % 1;
      ctx.globalAlpha = 1 - phase;
      ctx.fillStyle = '#cfe6ff';
      ctx.fillText('Z', x - 6 + Math.sin(phase * 4) * 5, y - 20 - phase * 26);
    }
    ctx.restore();
  }
}
