/**
 * SURVIVAL NIGHTS — Phaser scene integration.
 *
 * Boots the real scene in jsdom on a Skia canvas, runs the real simulation
 * through the scene's update loop and inspects the result: textures baked,
 * animations registered, sprites created and a frame actually painted.
 */

import { describe, expect, it } from 'vitest';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { renderNightsFrame } from '../tools/nights-harness';

describe('NightsScene', () => {
  it(
    'boots, bakes textures and renders a lit isometric frame',
    async () => {
      const frame = await renderNightsFrame({ mode: 'lone', seconds: 2.2, width: 900, height: 620 });
      try {
        expect(frame.phase).toBe('playing');
        expect(frame.time).toBeGreaterThan(1.2);
        // Player + enemies + weapon + muzzle + pooled bullets/loot + fog.
        expect(frame.textures).toBeGreaterThan(12);
        expect(frame.anims).toBeGreaterThan(40);
        expect(frame.sprites).toBeGreaterThan(10);
        expect(frame.png.byteLength).toBeGreaterThan(8_000);

        // Decode the capture and prove it is a real frame, not a black rectangle.
        const image = await loadImage(frame.png);
        const canvas = createCanvas(image.width, image.height);
        const ctx = canvas.getContext('2d');
        ctx.drawImage(image, 0, 0);
        const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
        let lit = 0;
        let brightest = 0;
        for (let i = 0; i < data.length; i += 4 * 53) {
          const value = data[i] + data[i + 1] + data[i + 2];
          if (value > 60) lit += 1;
          brightest = Math.max(brightest, value);
        }
        expect(brightest).toBeGreaterThan(180);
        expect(lit).toBeGreaterThan(50);
      } finally {
        frame.destroy();
      }
    },
    40_000,
  );

  it(
    'renders every mode without throwing',
    async () => {
      for (const mode of ['zombie', 'guard'] as const) {
        const frame = await renderNightsFrame({ mode, seconds: 1.2, width: 720, height: 520 });
        try {
          expect(frame.mode).toBe(mode);
          expect(frame.sprites).toBeGreaterThan(5);
          expect(frame.png.byteLength).toBeGreaterThan(4_000);
        } finally {
          frame.destroy();
        }
      }
    },
    60_000,
  );
});
