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
import { Enemy } from '../src/entities/Enemy';

const here = dirname(fileURLToPath(import.meta.url));

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const readFlag = (name: string): string | null => {
    const index = args.indexOf(name);
    return index >= 0 ? (args[index + 1] ?? null) : null;
  };

  const seconds = Number(readFlag('--seconds') ?? 6);
  const out = resolve(here, '..', readFlag('--out') ?? 'docs/phaser-preview.png');
  const stage = readFlag('--stage');

  const frame = await renderGameFrame({
    seconds,
    setup: (match) => {
      if (stage !== 'horde') return;
      // Stage a readable horde around the human: a couple of stations, a boss
      // and a mixed crowd, all driven by the real systems.
      const human = match.human;
      const room = match.world.roomById(human.roomId);
      human.gold = 4_000;
      const cells = match.world
        .roomCells(room)
        .filter((cell) => Math.abs(cell.x - room.bed.x) + Math.abs(cell.y - room.bed.y) > 1)
        .slice(0, 3);
      match.place('smg', cells[0]);
      match.place('shotgun', cells[1]);
      match.human.sleeping = true;
      const kinds = ['walker', 'runner', 'spitter', 'brute', 'bloater'] as const;
      kinds.forEach((kind, index) => {
        const enemy = new Enemy({
          id: kind,
          night: 8,
          x: human.x + 2.2 + (index % 3) * 0.9,
          y: human.y + 1.4 + Math.floor(index / 3) * 1.1,
        });
        enemy.state = 'hunting';
        match.enemies.push(enemy);
      });
      const boss = new Enemy({
        id: 'butcher',
        night: 5,
        x: human.x + 2.4,
        y: human.y + 3.1,
        isBoss: true,
      });
      boss.state = 'attackingDoor';
      match.enemies.push(boss);
    },
  });
  writeFileSync(out, frame.png);
  console.log(
    `wrote ${out} (${frame.width}×${frame.height})\n` +
      `textures=${frame.textures} anims=${frame.anims} sprites=${frame.sprites} ` +
      `matchTime=${frame.matchTime.toFixed(1)}s monster=${frame.enemies} players=${frame.players}`,
  );
  frame.destroy();
  process.exit(0);
}

void main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
