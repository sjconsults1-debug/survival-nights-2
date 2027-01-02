import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { Match } from '../src/game/Match';
import { Enemy } from '../src/entities/Enemy';
import { Camera } from '../src/render/Camera';
import { SceneRenderer } from '../src/render/SceneRenderer';
import type { Ctx2D } from '../src/render/draw';
import { SvgCanvas } from '../tools/canvas-svg';

function setup(seconds = 0): { match: Match; camera: Camera; renderer: SceneRenderer } {
  const match = new Match({ rng: () => 0.4 });
  for (let i = 0; i < seconds * 20; i++) match.update(1 / 20, { x: 0, y: 0 });
  const camera = new Camera(match.world);
  camera.snapTo({ x: match.human.x, y: match.human.y });
  return { match, camera, renderer: new SceneRenderer() };
}

function render(match: Match, camera: Camera, renderer: SceneRenderer, clock = 1): SvgCanvas {
  camera.snapTo({ x: match.human.x, y: match.human.y });
  const canvas = new SvgCanvas(420, 760);
  renderer.draw(canvas as unknown as Ctx2D, match, camera, { clock });
  return canvas;
}

const count = (haystack: string, needle: string): number => haystack.split(needle).length - 1;

describe('world renderer', () => {
  it('renders a full mansion frame as vector art', () => {
    const { match, camera, renderer } = setup();
    const svg = render(match, camera, renderer);
    expect(svg.toSvg().startsWith('<svg')).toBe(true);
    expect(count(svg.toSvg(), '<path')).toBeGreaterThan(150);
    expect(svg.toSvg()).toContain('width="420"');
    expect(svg.toSvg()).toContain('height="760"');
  });

  it('draws floors, walls, the bed and build hints around the player', () => {
    const { match, camera, renderer } = setup();
    const svg = render(match, camera, renderer).toSvg();
    // room floor + corridor + wall tones from the palette
    expect(svg).toContain('#38443c');
    expect(svg).toContain('#2a2a27');
    expect(svg).toContain('#16181c');
    // the plus-sign build hints are strokes
    expect(count(svg, 'stroke')).toBeGreaterThan(40);
  });

  it('draws buildings, the Dream Hunter and the health bar', () => {
    const { match, camera, renderer } = setup();
    const human = match.human;
    human.gold = 3_000;
    const room = match.world.roomById(human.roomId);
    const cells = match.world
      .roomCells(room)
      .filter((c) => !(c.x === room.bed.x && c.y === room.bed.y))
      .slice(0, 5);
    match.place('ballista', cells[0]);
    match.place('mimic', cells[1]);
    match.waves.halted = true;
    const enemy = new Enemy({ id: 'butcher', night: 5, x: human.x + 1, y: human.y + 1, isBoss: true });
    enemy.state = 'hunting';
    match.enemies.push(enemy);
    const svg = render(match, camera, renderer).toSvg();
    expect(svg).toContain('The Butcher');
    expect(svg).toContain('You');
    expect(count(svg, '<path')).toBeGreaterThan(150);
  });

  it('renders damage states, shields and effects', () => {
    const { match, camera, renderer } = setup(25);
    const human = match.human;
    human.door.hp = 120;
    human.shieldTimer = 3;
    match.effects.gold(human.x, human.y, 12);
    match.effects.projectile(human.x, human.y, human.x + 2, human.y);
    match.effects.burst('death', human.x + 1, human.y + 1, 1, 0.9);
    const svg = render(match, camera, renderer, 5).toSvg();
    expect(svg).toContain('+12');
    expect(count(svg, '<path')).toBeGreaterThan(150);
  });

  it('keeps rendering after a long match and follows the camera', () => {
    const { match, camera, renderer } = setup(120);
    const first = render(match, camera, renderer).toSvg();
    match.human.x += 6;
    match.human.y += 3;
    const second = render(match, camera, renderer).toSvg();
    expect(first).not.toBe(second);
    expect(second.startsWith('<svg')).toBe(true);
  });

  it('clamps the camera to the map edges', () => {
    const { match, camera } = setup();
    camera.snapTo({ x: 0, y: 0 });
    expect(camera.x).toBeGreaterThanOrEqual(camera.halfWidthTiles);
    camera.snapTo({ x: match.world.cols, y: match.world.rows });
    expect(camera.x).toBeLessThanOrEqual(match.world.cols - camera.halfWidthTiles);
    expect(camera.y).toBeLessThanOrEqual(match.world.rows - camera.halfHeightTiles);
  });
});

describe('markup', () => {
  it('ships no emoji and no external image assets', () => {
    const html = readFileSync('index.html', 'utf8');
    const emoji = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/u;
    expect(emoji.test(html)).toBe(false);
    expect(html).not.toMatch(/<img\b/);
    expect(html).not.toMatch(/https?:\/\/[^"]+\.(png|jpg|svg|mp3)/);
  });

  it('wires every panel and screen the UI code looks up', () => {
    const html = readFileSync('index.html', 'utf8');
    const ids = [
      'game',
      'btn-back',
      'gold-value',
      'energy-value',
      'shard-value',
      'btn-shop',
      'btn-settings',
      'roster',
      'mission',
      'mission-index',
      'mission-text',
      'mission-status',
      'countdown',
      'countdown-value',
      'notifications',
      'btn-shield',
      'shield-note',
      'btn-fix',
      'fix-note',
      'vitals',
      'vitals-fill',
      'vitals-value',
      'panel-build',
      'build-tabs',
      'build-list',
      'panel-upgrade',
      'upgrade-title',
      'upgrade-body',
      'panel-shop',
      'shop-tabs',
      'shop-list',
      'shop-shards',
      'panel-settings',
      'music-range',
      'sfx-range',
      'mute-toggle',
      'quality-select',
      'btn-fullscreen',
      'btn-reset',
      'screen-title',
      'lobby-slots',
      'btn-ready',
      'btn-how',
      'screen-how',
      'screen-result',
      'result-title',
      'result-sub',
      'result-stats',
      'btn-replay',
      'btn-lobby',
    ];
    for (const id of ids) expect(html).toContain(`id="${id}"`);
  });
});
