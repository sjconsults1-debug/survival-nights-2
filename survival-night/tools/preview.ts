/**
 * Headless snapshots of the game view.
 *
 * The renderer draws with the Canvas 2D API; `tools/canvas-svg.ts` records those
 * calls as SVG, and resvg rasterises the SVG to PNG. That lets the art be
 * reviewed without a browser (this sandbox has none).
 *
 *   npm run shots        # writes docs/preview-*.png
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { Resvg } from '@resvg/resvg-js';
import { Match } from '../src/game/Match';
import { Camera } from '../src/render/Camera';
import { SceneRenderer } from '../src/render/SceneRenderer';
import type { Ctx2D } from '../src/render/draw';
import { SvgCanvas } from './canvas-svg';

const OUT_DIR = new URL('../docs/', import.meta.url).pathname;
mkdirSync(OUT_DIR, { recursive: true });

const WIDTH = 420;
const HEIGHT = 760;

interface Shot {
  name: string;
  caption: string;
  build: (match: Match) => void;
  /** Applied after the simulated seconds, for effects that would expire. */
  post?: (match: Match) => void;
  seconds: number;
}

function freeCells(match: Match): { x: number; y: number }[] {
  const human = match.human;
  const room = match.world.roomById(human.roomId);
  return match.world
    .roomCells(room)
    .filter(
      (cell) =>
        !(cell.x === room.bed.x && cell.y === room.bed.y) &&
        !human.buildings.some((b) => b.cell.x === cell.x && b.cell.y === cell.y),
    )
    .sort(
      (a, b) =>
        Math.hypot(a.x + 0.5 - human.x, a.y + 0.5 - human.y) -
        Math.hypot(b.x + 0.5 - human.x, b.y + 0.5 - human.y),
    );
}

/** Picks cells that are at least `gap` tiles apart so sprites do not overlap. */
function spread(cells: { x: number; y: number }[], count: number, gap = 3): { x: number; y: number }[] {
  const picked: { x: number; y: number }[] = [];
  for (const cell of cells) {
    if (picked.length >= count) break;
    if (picked.some((other) => Math.hypot(other.x - cell.x, other.y - cell.y) < gap)) continue;
    picked.push(cell);
  }
  return picked;
}

const shots: Shot[] = [
  {
    name: 'preview-01-room',
    caption: 'A fresh room: bed, door, buildable tiles',
    seconds: 2,
    build: () => undefined,
  },
  {
    name: 'preview-02-defence',
    caption: 'Turrets, Moon Energy and a workshop bench',
    seconds: 6,
    build: (match) => {
      const human = match.human;
      human.gold = 4_000;
      human.energy = 800;
      const cells = spread(freeCells(match), 5, 3.4);
      match.upgradeDoor();
      match.upgradeBed();
      match.place('ballista', cells[0]);
      match.place('moon', cells[1]);
      match.place('repairBench', cells[2]);
      match.place('radar', cells[3]);
      match.place('cannon', cells[4]);
      match.upgradeBuilding(human.buildings[0].id);
      match.upgradeBuilding(human.buildings[0].id);
    },
  },
  {
    name: 'preview-03-hunter',
    caption: 'The Dream Hunter breaks through the door',
    seconds: 8,
    build: (match) => {
      const human = match.human;
      human.gold = 4_000;
      human.energy = 400;
      const cells = spread(freeCells(match), 3, 3.4);
      match.place('ballista', cells[0]);
      match.place('ballista', cells[1]);
      match.place('scripture', cells[2]);
      match.upgradeDoor();
      human.door.hp = human.door.maxHp * 0.35;
      match.summonMonster();
      match.update(1 / 20, { x: 0, y: 0 });
      match.monster.spawn();
      match.monster.level = 3;
      match.monster.hp = match.monster.maxHp * 0.55;
      // in frame, right next to the survivor, mid-swing
      match.monster.x = human.x + 2.4;
      match.monster.y = human.y + 1.6;
      match.monster.state = 'attackingPlayer';
      match.monster.attackTimer = 3;
      match.effects.burst('hit', human.x + 0.6, human.y + 0.4, 0.4, 0.6);
    },
  },
  {
    name: 'preview-04-shield',
    caption: 'Shield up, energy flowing, gold floating',
    seconds: 12,
    build: (match) => {
      match.human.gold = 1_200;
      match.human.energy = 300;
    },
    post: (match) => {
      const human = match.human;
      match.shield();
      match.effects.gold(human.x + 0.6, human.y - 0.9, 16);
      match.effects.energy(human.x - 0.9, human.y - 0.4, 4);
      match.effects.text(human.x, human.y - 1.5, 'Shield up', 3);
      match.effects.burst('shield', human.x, human.y, 1.6, 0.9);
    },
  },
  {
    name: 'preview-05-door',
    caption: 'The hunter hammers a damaged door while the survivor watches',
    seconds: 4,
    build: (match) => {
      const human = match.human;
      const room = match.world.roomById(human.roomId);
      human.gold = 600;
      match.upgradeDoor();
      human.door.hp = human.door.maxHp * 0.42;
      human.x = room.doorAnchor.x - 2.5;
      human.y = room.doorAnchor.y + 1.5;
      match.summonMonster();
      match.update(1 / 20, { x: 0, y: 0 });
      match.monster.spawn();
      match.monster.targetIndex = 0;
      match.monster.state = 'attackingDoor';
      match.monster.x = room.doorAnchor.x + 0.5;
      match.monster.y = room.doorAnchor.y + 0.5;
      match.monster.attackTimer = 1.2;
    },
    post: (match) => {
      match.effects.damage(match.monster.x, match.monster.y - 0.8, 55);
      match.effects.burst('hit', match.monster.x, match.monster.y, 0.4, 0.5);
    },
  },
];

const renderer = new SceneRenderer();
const used: string[] = [];

for (const shot of shots) {
  const match = new Match({ rng: () => 0.45 });
  shot.build(match);
  const steps = Math.round(shot.seconds * 20);
  for (let i = 0; i < steps; i++) {
    match.update(1 / 20, { x: 0, y: 0 });
    if (shot.name === 'preview-03-hunter') {
      const monster = match.monster;
      monster.x = match.human.x + 2.4;
      monster.y = match.human.y + 1.6;
      monster.attackTimer = 3;
    }
  }
  shot.post?.(match);
  const camera = new Camera(match.world);
  camera.snapTo({ x: match.human.x, y: match.human.y });
  const canvas = new SvgCanvas(WIDTH, HEIGHT);
  renderer.draw(canvas as unknown as Ctx2D, match, camera, { clock: shot.seconds });

  const svg = canvas.toSvg();
  const resvg = new Resvg(svg, { fitTo: { mode: 'width', value: WIDTH * 2 } });
  const png = resvg.render().asPng();
  writeFileSync(`${OUT_DIR}${shot.name}.png`, png);
  used.push(`${shot.name}.png — ${shot.caption}`);
  console.log(`wrote docs/${shot.name}.png (${(png.length / 1024).toFixed(1)} kB)`);
}

writeFileSync(`${OUT_DIR}previews.txt`, `${used.join('\n')}\n`);
