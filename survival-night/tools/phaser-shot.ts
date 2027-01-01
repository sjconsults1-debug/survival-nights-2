/**
 * Renders the real Phaser game to a PNG (see `tools/phaser-harness.ts`).
 *
 *   npm run shot:phaser -- --seconds 40 --out docs/phaser-preview.png
 *
 * Nothing here is a mockup: BootScene bakes the textures, PlayScene creates its
 * sprites, the match is simulated, and the resulting frame is exported.
 */

import { writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderGameFrame } from './phaser-harness';

const here = dirname(fileURLToPath(import.meta.url));

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const readFlag = (name: string): string | null => {
    const index = args.indexOf(name);
    return index >= 0 ? (args[index + 1] ?? null) : null;
  };

  const seconds = Number(readFlag('--seconds') ?? 6);
  const out = resolve(here, '..', readFlag('--out') ?? 'docs/phaser-preview.png');

  const frame = await renderGameFrame({ seconds });
  writeFileSync(out, frame.png);
  console.log(
    `wrote ${out} (${frame.width}×${frame.height})\n` +
      `textures=${frame.textures} anims=${frame.anims} sprites=${frame.sprites} ` +
      `matchTime=${frame.matchTime.toFixed(1)}s monster=${frame.monsterState} players=${frame.players}`,
  );
  frame.destroy();
  process.exit(0);
}

void main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
