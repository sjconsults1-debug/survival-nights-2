/**
 * Renders a SURVIVAL NIGHTS frame headlessly and writes it to `docs/`.
 *
 * Usage: `npm run shot:nights -- --mode lone --seconds 3`
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { renderNightsFrame } from './nights-harness';

function arg(name: string, fallback: string): string {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 && process.argv[index + 1] ? process.argv[index + 1] : fallback;
}

const mode = arg('mode', 'lone') as 'lone' | 'zombie' | 'guard';
const seconds = Number(arg('seconds', '3'));
const out = resolve(process.cwd(), 'docs', arg('out', 'nights-preview.png'));

const frame = await renderNightsFrame({ mode, seconds, width: 1024, height: 700 });
mkdirSync(resolve(process.cwd(), 'docs'), { recursive: true });
writeFileSync(out, frame.png);
console.log(
  `wrote ${out} (${frame.width}x${frame.height}, ${frame.textures} textures, ${frame.anims} anims, ${frame.sprites} sprites, t=${frame.time.toFixed(1)}s, ${frame.enemies} enemies, ${frame.phase})`,
);
frame.destroy();
