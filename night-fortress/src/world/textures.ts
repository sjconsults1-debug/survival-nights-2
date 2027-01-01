/**
 * Procedural Canvas textures. No image files are shipped; every surface is
 * painted at runtime and cached in memory.
 */

import * as THREE from 'three';

type Painter = (ctx: CanvasRenderingContext2D, size: number) => void;

const cache = new Map<string, THREE.Texture>();

function makeCanvas(size: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  return canvas;
}

function noise(ctx: CanvasRenderingContext2D, size: number, count: number, alpha: number, light = false): void {
  for (let i = 0; i < count; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const s = 1 + Math.random() * 3;
    ctx.fillStyle = light
      ? `rgba(255,255,255,${alpha * Math.random()})`
      : `rgba(0,0,0,${alpha * Math.random()})`;
    ctx.fillRect(x, y, s, s);
  }
}

function texture(key: string, painter: Painter, repeat = 1, size = 256): THREE.Texture {
  const cached = cache.get(key);
  if (cached) return cached;
  const canvas = makeCanvas(size);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D canvas unavailable');
  painter(ctx, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat, repeat);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  cache.set(key, tex);
  return tex;
}

/** Stone corridor floor: large slabs with grout, cracks and grime. */
export function stoneFloorTexture(): THREE.Texture {
  return texture(
    'stoneFloor',
    (ctx, s) => {
      ctx.fillStyle = '#2b313c';
      ctx.fillRect(0, 0, s, s);
      const cells = 2;
      const step = s / cells;
      for (let y = 0; y < cells; y++) {
        for (let x = 0; x < cells; x++) {
          const shade = 38 + Math.floor(Math.random() * 14);
          ctx.fillStyle = `rgb(${shade + 6},${shade + 12},${shade + 22})`;
          ctx.fillRect(x * step + 3, y * step + 3, step - 6, step - 6);
          ctx.strokeStyle = 'rgba(12,14,20,0.85)';
          ctx.lineWidth = 5;
          ctx.strokeRect(x * step + 2, y * step + 2, step - 4, step - 4);
          // chipped corner
          ctx.fillStyle = 'rgba(10,12,18,0.55)';
          ctx.beginPath();
          ctx.arc(x * step + step * 0.5, y * step + step * 0.5, 6 + Math.random() * 10, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      // cracks
      ctx.strokeStyle = 'rgba(8,10,14,0.7)';
      ctx.lineWidth = 2;
      for (let i = 0; i < 5; i++) {
        let x = Math.random() * s;
        let y = Math.random() * s;
        ctx.beginPath();
        ctx.moveTo(x, y);
        for (let k = 0; k < 4; k++) {
          x += (Math.random() - 0.5) * 40;
          y += (Math.random() - 0.5) * 40;
          ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
      noise(ctx, s, 2600, 0.16);
    },
    1,
  );
}

/** Warm wooden floorboards for the rooms. */
export function woodFloorTexture(): THREE.Texture {
  return texture(
    'woodFloor',
    (ctx, s) => {
      ctx.fillStyle = '#6b4a32';
      ctx.fillRect(0, 0, s, s);
      const plank = s / 4;
      for (let i = 0; i < 4; i++) {
        const shade = 96 + Math.floor(Math.random() * 26);
        ctx.fillStyle = `rgb(${shade},${Math.floor(shade * 0.7)},${Math.floor(shade * 0.46)})`;
        ctx.fillRect(0, i * plank + 2, s, plank - 4);
        // grain
        ctx.strokeStyle = 'rgba(52,32,18,0.35)';
        ctx.lineWidth = 1;
        for (let g = 0; g < 7; g++) {
          const y = i * plank + 6 + Math.random() * (plank - 12);
          ctx.beginPath();
          ctx.moveTo(0, y);
          ctx.bezierCurveTo(s * 0.3, y + 4, s * 0.6, y - 4, s, y + 2);
          ctx.stroke();
        }
        ctx.fillStyle = 'rgba(30,18,10,0.5)';
        ctx.fillRect(0, i * plank + plank - 3, s, 3);
        // nail heads
        for (const nx of [10, s - 12]) {
          ctx.beginPath();
          ctx.arc(nx, i * plank + plank * 0.5, 2.4, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(210,200,180,0.28)';
          ctx.fill();
        }
      }
      noise(ctx, s, 1800, 0.12);
    },
    4,
  );
}

/** Grubby brick for corridor walls. */
export function brickTexture(): THREE.Texture {
  return texture(
    'brick',
    (ctx, s) => {
      ctx.fillStyle = '#241a1f';
      ctx.fillRect(0, 0, s, s);
      const bh = s / 8;
      const bw = s / 4;
      for (let row = 0; row < 8; row++) {
        const offset = row % 2 === 0 ? 0 : -bw / 2;
        for (let col = -1; col < 5; col++) {
          const x = col * bw + offset;
          const y = row * bh;
          const r = 66 + Math.floor(Math.random() * 26);
          const g = 44 + Math.floor(Math.random() * 18);
          const b = 46 + Math.floor(Math.random() * 16);
          ctx.fillStyle = `rgb(${r},${g},${b})`;
          ctx.fillRect(x + 2, y + 2, bw - 4, bh - 4);
          ctx.fillStyle = 'rgba(255,220,190,0.05)';
          ctx.fillRect(x + 2, y + 2, bw - 4, 2);
        }
      }
      noise(ctx, s, 2200, 0.18);
    },
    3,
  );
}

/** Striped, stained wallpaper for the rooms. */
export function wallpaperTexture(): THREE.Texture {
  return texture(
    'wallpaper',
    (ctx, s) => {
      ctx.fillStyle = '#3b2a35';
      ctx.fillRect(0, 0, s, s);
      const stripe = s / 8;
      for (let i = 0; i < 8; i++) {
        if (i % 2 === 0) {
          ctx.fillStyle = 'rgba(120,86,96,0.35)';
          ctx.fillRect(i * stripe, 0, stripe, s);
        }
        ctx.fillStyle = 'rgba(20,12,18,0.28)';
        ctx.fillRect(i * stripe, 0, 2, s);
      }
      // faded damask dots
      for (let y = 0; y < 4; y++) {
        for (let x = 0; x < 4; x++) {
          ctx.beginPath();
          ctx.arc(x * (s / 4) + s / 8, y * (s / 4) + s / 8, 5, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(196,150,140,0.12)';
          ctx.fill();
        }
      }
      // water stains
      for (let i = 0; i < 4; i++) {
        const grad = ctx.createRadialGradient(
          Math.random() * s,
          Math.random() * s,
          2,
          Math.random() * s,
          Math.random() * s,
          60,
        );
        grad.addColorStop(0, 'rgba(30,18,20,0.35)');
        grad.addColorStop(1, 'rgba(30,18,20,0)');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, s, s);
      }
      noise(ctx, s, 1400, 0.14);
    },
    2,
  );
}

/** Patterned rug. */
export function rugTexture(): THREE.Texture {
  return texture('rug', (ctx, s) => {
    ctx.fillStyle = '#5d2a35';
    ctx.fillRect(0, 0, s, s);
    ctx.strokeStyle = '#c69a6a';
    ctx.lineWidth = 8;
    ctx.strokeRect(12, 12, s - 24, s - 24);
    ctx.strokeStyle = 'rgba(198,154,106,0.55)';
    ctx.lineWidth = 4;
    ctx.strokeRect(28, 28, s - 56, s - 56);
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.moveTo(s / 2, 48 + i * 22);
      ctx.lineTo(s / 2 + 26, s / 2);
      ctx.lineTo(s / 2, s - 48 - i * 22);
      ctx.lineTo(s / 2 - 26, s / 2);
      ctx.closePath();
      ctx.strokeStyle = `rgba(198,154,106,${0.3 - i * 0.06})`;
      ctx.lineWidth = 3;
      ctx.stroke();
    }
    noise(ctx, s, 900, 0.15);
  });
}

/** Quilted blanket for the beds. */
export function blanketTexture(): THREE.Texture {
  return texture('blanket', (ctx, s) => {
    ctx.fillStyle = '#8e4150';
    ctx.fillRect(0, 0, s, s);
    const step = s / 6;
    ctx.strokeStyle = 'rgba(255,220,220,0.16)';
    ctx.lineWidth = 2;
    for (let i = 0; i <= 6; i++) {
      ctx.beginPath();
      ctx.moveTo(i * step, 0);
      ctx.lineTo(i * step, s);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, i * step);
      ctx.lineTo(s, i * step);
      ctx.stroke();
    }
    noise(ctx, s, 1200, 0.14);
  });
}

/** Dark splatter used as a floor decal. */
export function bloodDecalTexture(): THREE.Texture {
  return texture(
    'blood',
    (ctx, s) => {
      ctx.clearRect(0, 0, s, s);
      for (let i = 0; i < 22; i++) {
        const r = 6 + Math.random() * 34;
        const x = s / 2 + (Math.random() - 0.5) * s * 0.7;
        const y = s / 2 + (Math.random() - 0.5) * s * 0.7;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(${74 + Math.random() * 20},14,20,${0.32 + Math.random() * 0.3})`;
        ctx.fill();
      }
      for (let i = 0; i < 40; i++) {
        ctx.beginPath();
        ctx.arc(Math.random() * s, Math.random() * s, 1 + Math.random() * 4, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(70,12,18,0.5)';
        ctx.fill();
      }
    },
    1,
  );
}

/** Cobweb decal for corners. */
export function cobwebTexture(): THREE.Texture {
  return texture(
    'cobweb',
    (ctx, s) => {
      ctx.clearRect(0, 0, s, s);
      ctx.strokeStyle = 'rgba(220,230,240,0.35)';
      ctx.lineWidth = 1.4;
      for (let i = 0; i < 7; i++) {
        const a = (Math.PI / 2) * (i / 6);
        ctx.beginPath();
        ctx.moveTo(0, s);
        ctx.lineTo(Math.cos(a) * s, s - Math.sin(a) * s);
        ctx.stroke();
      }
      for (let r = 24; r < s; r += 26) {
        ctx.beginPath();
        ctx.arc(0, s, r, -Math.PI / 2, 0);
        ctx.stroke();
      }
    },
    1,
  );
}

/** Rough painted wood for doors, crates and furniture. */
export function crateTexture(): THREE.Texture {
  return texture(
    'crate',
    (ctx, s) => {
      ctx.fillStyle = '#7a5638';
      ctx.fillRect(0, 0, s, s);
      ctx.strokeStyle = 'rgba(40,24,14,0.8)';
      ctx.lineWidth = 6;
      ctx.strokeRect(6, 6, s - 12, s - 12);
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(8, 8);
      ctx.lineTo(s - 8, s - 8);
      ctx.moveTo(s - 8, 8);
      ctx.lineTo(8, s - 8);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255,220,180,0.08)';
      ctx.lineWidth = 2;
      for (let i = 0; i < 4; i++) {
        ctx.beginPath();
        ctx.moveTo(0, 20 + i * 26);
        ctx.lineTo(s, 20 + i * 26);
        ctx.stroke();
      }
      noise(ctx, s, 1200, 0.16);
    },
    1,
  );
}

/** Glowing window pane used on the boarded windows. */
export function windowTexture(): THREE.Texture {
  return texture('window', (ctx, s) => {
    const grad = ctx.createLinearGradient(0, 0, 0, s);
    grad.addColorStop(0, '#20304a');
    grad.addColorStop(0.55, '#3f5a78');
    grad.addColorStop(1, '#101923');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, s, s);
    ctx.strokeStyle = 'rgba(230,240,255,0.5)';
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(s / 2, 0);
    ctx.lineTo(s / 2, s);
    ctx.moveTo(0, s / 2);
    ctx.lineTo(s, s / 2);
    ctx.stroke();
    ctx.strokeStyle = '#241a1f';
    ctx.lineWidth = 14;
    ctx.strokeRect(4, 4, s - 8, s - 8);
    // boards nailed across
    for (let i = 0; i < 3; i++) {
      ctx.save();
      ctx.translate(s / 2, 40 + i * 70);
      ctx.rotate(i % 2 === 0 ? 0.16 : -0.12);
      ctx.fillStyle = '#6b4a30';
      ctx.fillRect(-s * 0.6, -16, s * 1.2, 30);
      ctx.strokeStyle = 'rgba(30,18,10,0.8)';
      ctx.lineWidth = 3;
      ctx.strokeRect(-s * 0.6, -16, s * 1.2, 30);
      ctx.restore();
    }
  });
}

export function disposeTextures(): void {
  for (const tex of cache.values()) tex.dispose();
  cache.clear();
}
