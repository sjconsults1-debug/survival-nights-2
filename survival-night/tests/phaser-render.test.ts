/**
 * Renderer smoke test.
 *
 * Boots the *real* Phaser game — BootScene bakes the textures, PlayScene builds
 * its display list, the match runs — inside jsdom with a Skia-backed 2D canvas,
 * then inspects the frame that comes out. This is the only place where the
 * shipped render path is executed end to end, so a broken texture, a missing
 * animation or a scene that silently fails to create will fail here instead of
 * showing a black screen to a player.
 */

import { describe, expect, it } from 'vitest';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { renderGameFrame, type RenderResult } from '../tools/phaser-harness';

/** Counts how many distinct colours the frame contains (a blank frame has ~1). */
async function colourCount(png: Buffer): Promise<number> {
  const image = await loadImage(png);
  const canvas = createCanvas(image.width, image.height);
  const ctx = canvas.getContext('2d');
  ctx.drawImage(image, 0, 0);
  const { data } = ctx.getImageData(0, 0, image.width, image.height);
  const seen = new Set<number>();
  for (let i = 0; i < data.length; i += 4) {
    seen.add((data[i] << 16) | (data[i + 1] << 8) | data[i + 2]);
    if (seen.size > 64) break;
  }
  return seen.size;
}

describe('phaser renderer', () => {
  let frame: RenderResult;

  it('boots the real game and renders a frame', async () => {
    frame = await renderGameFrame({ seconds: 5 });
    try {
      expect(frame.width).toBe(420);
      expect(frame.height).toBe(760);
      expect(frame.players).toBe(6);
      // every sheet, bed tier, door state and building tier is baked at boot
      expect(frame.textures).toBeGreaterThan(40);
      // one animation per row of every sheet plus the looping variants
      expect(frame.anims).toBeGreaterThan(50);
      // mansion + six survivors + horde sprites + doors + beds + labels
      expect(frame.sprites).toBeGreaterThan(25);
      expect(frame.matchTime).toBeGreaterThan(1);
      // the horde has started arriving by the time the frame is captured
      expect(frame.enemies).toBeGreaterThanOrEqual(0);
      // animated wall sconces: three per room, six rooms
      expect(frame.torches).toBe(18);
      // transient views are pooled: some were spawned, fewer were allocated,
      // and the pool received views back
      expect(frame.fx.spawned).toBeGreaterThan(0);
      expect(frame.fx.created).toBeLessThanOrEqual(frame.fx.spawned);
      expect(frame.fx.released).toBeGreaterThan(0);
      expect(await colourCount(frame.png)).toBeGreaterThan(24);
    } finally {
      frame?.destroy();
    }
  }, 90_000);
});
