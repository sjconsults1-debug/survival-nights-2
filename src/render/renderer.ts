/**
 * Canvas renderer. The static floor plan is baked once into an offscreen
 * canvas; everything that moves is drawn on top each frame.
 */

import { turretStats } from '../game/economy';
import { GRID_H, GRID_W, TILE, WORLD_H, WORLD_W, tileCenter, type GameMap } from '../game/map';
import type { Game } from '../game/game';
import type { Tile, TileKind } from '../game/types';
import { GOLD, drawEnemy, drawSurvivor, drawTrapIcon, drawTurret, ellipse, fillStroke, roundRect } from './art';

const SCONCES = [
  { x: 2.5, y: 4.5 },
  { x: 8.5, y: 4.5 },
  { x: 2.5, y: 9.5 },
  { x: 8.5, y: 9.5 },
];

/** Interior tiles of the player's room (used for the cosier flooring + light). */
const ROOM = { x0: 2, x1: 8, y0: 4, y1: 9 };

function hash(x: number, y: number, seed = 0): number {
  const n = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453;
  return n - Math.floor(n);
}

export class Renderer {
  readonly ctx: CanvasRenderingContext2D;
  private staticLayer: HTMLCanvasElement | null = null;
  private dpr = 1;
  private scale = 1;
  private offX = 0;
  private offY = 0;
  private viewW = 0;
  private viewH = 0;
  selection: Tile | null = null;
  private time = 0;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly game: Game,
  ) {
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('Canvas 2D is not available');
    this.ctx = ctx;
    this.resize();
    this.buildStatic(this.game.map);
  }

  resize(): void {
    const rect = this.canvas.getBoundingClientRect();
    const w = Math.max(1, rect.width);
    const h = Math.max(1, rect.height);
    this.dpr = Math.min(2.5, window.devicePixelRatio || 1);
    this.viewW = w;
    this.viewH = h;
    this.canvas.width = Math.round(w * this.dpr);
    this.canvas.height = Math.round(h * this.dpr);
    const pad = 6;
    this.scale = Math.min((w - pad * 2) / WORLD_W, (h - pad * 2) / WORLD_H);
    this.offX = (w - WORLD_W * this.scale) / 2;
    this.offY = (h - WORLD_H * this.scale) / 2;
  }

  /** Maps a pointer event to world pixels (including shake is intentionally ignored). */
  toWorld(clientX: number, clientY: number): { x: number; y: number } {
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: (clientX - rect.left - this.offX) / this.scale,
      y: (clientY - rect.top - this.offY) / this.scale,
    };
  }

  tileFromPoint(clientX: number, clientY: number): Tile | null {
    const p = this.toWorld(clientX, clientY);
    const x = Math.floor(p.x / TILE);
    const y = Math.floor(p.y / TILE);
    if (x < 0 || y < 0 || x >= GRID_W || y >= GRID_H) return null;
    return { x, y };
  }

  // -------------------------------------------------------------- static bake

  private buildStatic(map: GameMap): void {
    const res = 2;
    const layer = document.createElement('canvas');
    layer.width = WORLD_W * res;
    layer.height = WORLD_H * res;
    const g = layer.getContext('2d');
    if (!g) return;
    g.scale(res, res);

    g.fillStyle = '#0b080e';
    g.fillRect(0, 0, WORLD_W, WORLD_H);

    // Floors first.
    for (let y = 0; y < map.grid.length; y++) {
      for (let x = 0; x < map.grid[y].length; x++) {
        const kind = map.grid[y][x];
        if (kind === 'wall') continue;
        this.paintFloor(g, map, x, y, kind);
      }
    }
    // Then walls.
    for (let y = 0; y < map.grid.length; y++) {
      for (let x = 0; x < map.grid[y].length; x++) {
        if (map.grid[y][x] !== 'wall') continue;
        this.paintWall(g, x, y);
      }
    }
    // Grime, blood and props.
    this.paintStains(g, map);
    this.paintRoomLight(g);
    this.paintBed(g, map);
    this.paintDecor(g);
    this.paintCorridorProps(g);
    this.paintWallShadows(g, map);

    this.staticLayer = layer;
  }

  private paintFloor(
    g: CanvasRenderingContext2D,
    map: GameMap,
    x: number,
    y: number,
    kind: TileKind,
  ): void {
    const px = x * TILE;
    const py = y * TILE;
    const inRoom =
      kind === 'room' || kind === 'slot' || kind === 'bed' || kind === 'door' ||
      (kind === 'floor' && this.isInsideRoomFrame(map, x, y));

    if (inRoom) {
      g.fillStyle = hash(x, y) > 0.5 ? '#8b7b68' : '#93816c';
      g.fillRect(px, py, TILE, TILE);
      // 2x2 warm stone tiles with grout
      g.strokeStyle = 'rgba(58,44,36,0.6)';
      g.lineWidth = 2;
      g.strokeRect(px + 1, py + 1, TILE - 2, TILE - 2);
      g.strokeStyle = 'rgba(64,50,40,0.42)';
      g.lineWidth = 1.4;
      g.beginPath();
      g.moveTo(px + TILE / 2, py + 2);
      g.lineTo(px + TILE / 2, py + TILE - 2);
      g.moveTo(px + 2, py + TILE / 2);
      g.lineTo(px + TILE - 2, py + TILE / 2);
      g.stroke();
      // highlight
      g.fillStyle = 'rgba(255,240,214,0.12)';
      g.fillRect(px + 2, py + 2, TILE - 4, 3);
      // speckles
      for (let i = 0; i < 4; i++) {
        const sx = px + 4 + hash(x, y, i + 1) * (TILE - 8);
        const sy = py + 4 + hash(x, y, i + 11) * (TILE - 8);
        g.fillStyle = 'rgba(40,28,22,0.16)';
        g.fillRect(sx, sy, 2, 2);
      }
    } else {
      // Corridor flagstones
      g.fillStyle = hash(x, y) > 0.5 ? '#3a434f' : '#404a58';
      g.fillRect(px, py, TILE, TILE);
      g.strokeStyle = 'rgba(12,14,20,0.9)';
      g.lineWidth = 2;
      g.strokeRect(px + 1, py + 1, TILE - 2, TILE - 2);
      g.strokeStyle = 'rgba(20,24,32,0.55)';
      g.lineWidth = 1.2;
      g.beginPath();
      g.moveTo(px + 2, py + TILE / 2);
      g.lineTo(px + TILE - 2, py + TILE / 2);
      g.stroke();
      g.fillStyle = 'rgba(178,208,238,0.08)';
      g.fillRect(px + 2, py + 2, TILE - 4, 2);
      // cracks
      if (hash(x, y, 7) > 0.72) {
        g.strokeStyle = 'rgba(10,12,16,0.7)';
        g.lineWidth = 1;
        g.beginPath();
        const cx = px + TILE * hash(x, y, 3);
        const cy = py + TILE * hash(x, y, 4);
        g.moveTo(cx, cy);
        g.lineTo(cx + 6, cy + 9);
        g.lineTo(cx + 2, cy + 17);
        g.stroke();
      }
    }

    if (kind === 'slot') {
      ellipse(g, px + TILE / 2, py + TILE / 2 + 2, 19, 16);
      g.fillStyle = 'rgba(34,34,44,0.9)';
      g.fill();
      g.strokeStyle = 'rgba(168,178,198,0.4)';
      g.lineWidth = 2;
      g.stroke();
      ellipse(g, px + TILE / 2, py + TILE / 2 + 2, 13, 10.5);
      g.strokeStyle = 'rgba(255,220,150,0.12)';
      g.lineWidth = 1.4;
      g.stroke();
      for (let i = 0; i < 4; i++) {
        const a = (Math.PI / 2) * i + Math.PI / 4;
        ellipse(g, px + TILE / 2 + Math.cos(a) * 15, py + TILE / 2 + 2 + Math.sin(a) * 12, 1.6, 1.6);
        g.fillStyle = 'rgba(190,200,215,0.35)';
        g.fill();
      }
    }

    if (kind === 'trapSlot') {
      roundRect(g, px + 3, py + 3, TILE - 6, TILE - 6, 5);
      g.fillStyle = 'rgba(24,26,32,0.55)';
      g.fill();
      g.setLineDash([5, 4]);
      g.strokeStyle = 'rgba(255,196,90,0.35)';
      g.lineWidth = 1.6;
      g.stroke();
      g.setLineDash([]);
    }

    if (kind === 'spawn') {
      ellipse(g, px + TILE / 2, py + TILE / 2, 15, 15);
      g.fillStyle = 'rgba(12,8,14,0.9)';
      g.fill();
      g.strokeStyle = 'rgba(120,40,50,0.6)';
      g.lineWidth = 2;
      g.stroke();
      for (let i = -2; i <= 2; i++) {
        g.beginPath();
        g.moveTo(px + TILE / 2 - 12, py + TILE / 2 + i * 5);
        g.lineTo(px + TILE / 2 + 12, py + TILE / 2 + i * 5);
        g.strokeStyle = 'rgba(90,34,44,0.8)';
        g.lineWidth = 1.6;
        g.stroke();
      }
    }

    if (kind === 'door') {
      g.fillStyle = '#0a070c';
      g.fillRect(px, py, TILE, TILE);
    }
  }

  /** Room floor tiles sit inside the room's wall ring; used for cosier flooring for floor tiles near the room. */
  private isInsideRoomFrame(map: GameMap, x: number, y: number): boolean {
    return x >= ROOM.x0 && x <= ROOM.x1 && y >= ROOM.y0 && y <= ROOM.y1 && map.grid[y][x] !== 'wall';
  }

  private paintWall(g: CanvasRenderingContext2D, x: number, y: number): void {
    const px = x * TILE;
    const py = y * TILE;
    const nearRoom = x >= ROOM.x0 && x <= ROOM.x1 && y >= ROOM.y0 && y <= ROOM.y1;
    const base = nearRoom ? '#4a3236' : '#37282f';
    const brickA = nearRoom ? '#5a3d40' : '#46303a';
    const brickB = nearRoom ? '#4e3437' : '#3d2b33';
    g.fillStyle = base;
    g.fillRect(px, py, TILE, TILE);

    const bh = 12;
    const bw = 24;
    for (let row = 0; row < TILE / bh; row++) {
      const offset = row % 2 === 0 ? 0 : -bw / 2;
      for (let col = -1; col < TILE / bw + 1; col++) {
        const bx = px + col * bw + offset;
        const by = py + row * bh;
        const shade = hash(x * 4 + col, y * 4 + row, 13);
        g.fillStyle = shade > 0.5 ? brickA : brickB;
        g.fillRect(bx + 1.5, by + 1.5, bw - 3, bh - 3);
        g.fillStyle = 'rgba(255,210,180,0.05)';
        g.fillRect(bx + 1.5, by + 1.5, bw - 3, 1.5);
      }
    }
    g.strokeStyle = 'rgba(12,8,14,0.85)';
    g.lineWidth = 2;
    g.strokeRect(px + 1, py + 1, TILE - 2, TILE - 2);
    g.fillStyle = 'rgba(255,220,190,0.06)';
    g.fillRect(px + 2, py + 2, TILE - 4, 2);
  }

  private paintWallShadows(g: CanvasRenderingContext2D, map: GameMap): void {
    const dirs = [
      [0, 1],
      [0, -1],
      [1, 0],
      [-1, 0],
    ] as const;
    for (let y = 0; y < map.grid.length; y++) {
      for (let x = 0; x < map.grid[y].length; x++) {
        if (map.grid[y][x] !== 'wall') continue;
        for (const [dx, dy] of dirs) {
          const nk = map.grid[y + dy]?.[x + dx];
          if (!nk || nk === 'wall') continue;
          const px = (x + 0.5 + dx * 0.5) * TILE;
          const py = (y + 0.5 + dy * 0.5) * TILE;
          const len = 16;
          const grad = g.createLinearGradient(
            px - dx * 1,
            py - dy * 1,
            px + dx * len,
            py + dy * len,
          );
          grad.addColorStop(0, 'rgba(0,0,0,0.55)');
          grad.addColorStop(1, 'rgba(0,0,0,0)');
          g.fillStyle = grad;
          g.fillRect(
            Math.min(px, px + dx * len),
            Math.min(py, py + dy * len),
            dx === 0 ? TILE : len,
            dy === 0 ? TILE : len,
          );
        }
      }
    }
  }

  private paintStains(g: CanvasRenderingContext2D, map: GameMap): void {
    // Blood trail leading to the door.
    const trails = [
      { x: 4, y: 10 },
      { x: 5, y: 11 },
      { x: 6, y: 12 },
      { x: 3, y: 11 },
      { x: 7, y: 13 },
      { x: 1, y: 7 },
      { x: 9, y: 6 },
      { x: 5, y: 2 },
      { x: 6, y: 3 },
    ];
    for (const t of trails) {
      if (map.grid[t.y]?.[t.x] === undefined) continue;
      const px = t.x * TILE + TILE / 2 + (hash(t.x, t.y) - 0.5) * 12;
      const py = t.y * TILE + TILE / 2 + (hash(t.y, t.x) - 0.5) * 12;
      g.save();
      g.globalAlpha = 0.5;
      for (let i = 0; i < 5; i++) {
        const a = hash(t.x, t.y, i) * Math.PI * 2;
        const r = hash(t.y, t.x, i + 3) * 12;
        ellipse(g, px + Math.cos(a) * r, py + Math.sin(a) * r, 4 + hash(i, t.x) * 6, 3 + hash(i, t.y) * 5);
        g.fillStyle = '#3d1218';
        g.fill();
      }
      g.restore();
    }
  }

  private paintBed(g: CanvasRenderingContext2D, map: GameMap): void {
    const c = tileCenter(map.bed);
    const w = TILE - 6;
    const h = TILE - 4;
    const x = c.x - w / 2;
    const y = c.y - h / 2;

    // headboard
    roundRect(g, x, y, w, 9, 3);
    fillStroke(g, '#5b3d2a', '#22140f', 1.8);
    // frame
    roundRect(g, x, y + 4, w, h - 4, 4);
    fillStroke(g, '#7a5236', '#22140f', 2);
    // mattress
    roundRect(g, x + 3, y + 11, w - 6, h - 16, 4);
    fillStroke(g, '#e3dccd', '#3a2a22', 1.4);
    // pillow
    roundRect(g, x + 7, y + 13, w - 14, 9, 4);
    fillStroke(g, '#fbf7ee', '#5a4a3c', 1.2);
    // blanket
    g.beginPath();
    g.moveTo(x + 3, y + 24);
    g.lineTo(x + w - 3, y + 24);
    g.lineTo(x + w - 3, y + h - 5);
    g.lineTo(x + 3, y + h - 5);
    g.closePath();
    fillStroke(g, '#8d4453', '#3a1f26', 1.6);
    g.strokeStyle = 'rgba(255,220,220,0.22)';
    g.lineWidth = 1.2;
    for (let i = 0; i < 3; i++) {
      g.beginPath();
      g.moveTo(x + 8 + i * 10, y + 26);
      g.lineTo(x + 8 + i * 10, y + h - 7);
      g.stroke();
    }
    // folded corner
    g.beginPath();
    g.moveTo(x + w - 3, y + 24);
    g.lineTo(x + w - 13, y + 24);
    g.lineTo(x + w - 3, y + 34);
    g.closePath();
    fillStroke(g, '#f0e8db', '#3a1f26', 1.2);
  }

  private paintCorridorProps(g: CanvasRenderingContext2D): void {
    const crate = (tx: number, ty: number, size: number, rot: number): void => {
      g.save();
      g.translate(tx * TILE + TILE / 2, ty * TILE + TILE / 2);
      g.rotate(rot);
      roundRect(g, -size / 2, -size / 2, size, size, 3);
      fillStroke(g, '#6a4a30', '#241811', 1.8);
      g.strokeStyle = 'rgba(40,26,16,0.8)';
      g.lineWidth = 1.4;
      g.beginPath();
      g.moveTo(-size / 2 + 3, -size / 2 + 3);
      g.lineTo(size / 2 - 3, size / 2 - 3);
      g.moveTo(size / 2 - 3, -size / 2 + 3);
      g.lineTo(-size / 2 + 3, size / 2 - 3);
      g.stroke();
      g.restore();
    };
    const barrel = (tx: number, ty: number): void => {
      const cx = tx * TILE + TILE / 2;
      const cy = ty * TILE + TILE / 2;
      ellipse(g, cx, cy, 15, 16);
      fillStroke(g, '#5a4432', '#241811', 1.8);
      for (const off of [-6, 0, 6]) {
        g.beginPath();
        g.moveTo(cx - 13, cy + off);
        g.quadraticCurveTo(cx, cy + off + 4, cx + 13, cy + off);
        g.strokeStyle = 'rgba(30,20,14,0.8)';
        g.lineWidth = 1.4;
        g.stroke();
      }
      ellipse(g, cx, cy - 15, 15, 4);
      fillStroke(g, '#7a5c40', '#241811', 1.4);
    };
    crate(2, 2, 30, 0.3);
    crate(8, 12, 26, -0.5);
    crate(1, 11, 22, 0.8);
    barrel(3, 12);
    barrel(7, 2);
    // old bones
    g.save();
    g.translate(9 * TILE + 20, 5 * TILE + 26);
    g.strokeStyle = 'rgba(214,206,182,0.5)';
    g.lineWidth = 2.4;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(0, 0);
    g.lineTo(14, 6);
    g.moveTo(4, 8);
    g.lineTo(18, 14);
    g.stroke();
    ellipse(g, 8, 4, 2.4, 2.4);
    g.fillStyle = 'rgba(214,206,182,0.5)';
    g.fill();
    g.restore();
  }

  private paintRoomLight(g: CanvasRenderingContext2D): void {
    const cx = (ROOM.x0 + ROOM.x1 + 1) * 0.5 * TILE;
    const cy = (ROOM.y0 + ROOM.y1 + 1) * 0.5 * TILE;
    const radius = TILE * 3.6;
    const light = g.createRadialGradient(cx, cy, TILE * 0.4, cx, cy, radius);
    light.addColorStop(0, 'rgba(255,214,158,0.20)');
    light.addColorStop(0.55, 'rgba(255,196,130,0.09)');
    light.addColorStop(1, 'rgba(255,180,110,0)');
    g.fillStyle = light;
    // Fill only the room's own footprint so the glow does not leak into the corridors.
    g.fillRect(
      ROOM.x0 * TILE,
      ROOM.y0 * TILE,
      (ROOM.x1 - ROOM.x0 + 1) * TILE,
      (ROOM.y1 - ROOM.y0 + 1) * TILE,
    );
  }

  private paintDecor(g: CanvasRenderingContext2D): void {
    // Wall sconces.
    for (const s of SCONCES) {
      const px = s.x * TILE;
      const py = s.y * TILE;
      roundRect(g, px - 4, py - 2, 8, 10, 2);
      fillStroke(g, '#3a3a44', '#141018', 1.4);
      g.beginPath();
      g.moveTo(px - 5, py - 2);
      g.lineTo(px, py - 12);
      g.lineTo(px + 5, py - 2);
      g.closePath();
      g.fillStyle = '#5a4630';
      g.fill();
      g.strokeStyle = '#20160f';
      g.lineWidth = 1.2;
      g.stroke();
    }

    // Rug in the middle of the room.
    const rug = tileCenter({ x: 5, y: 7 });
    ellipse(g, rug.x, rug.y, 52, 34);
    g.fillStyle = 'rgba(104,52,62,0.55)';
    g.fill();
    g.strokeStyle = 'rgba(222,182,132,0.3)';
    g.lineWidth = 2;
    g.stroke();
    ellipse(g, rug.x, rug.y, 38, 23);
    g.strokeStyle = 'rgba(222,182,132,0.22)';
    g.stroke();

    // Nightstand + chair.
    const stand = tileCenter({ x: 4, y: 6 });
    roundRect(g, stand.x - 12, stand.y - 11, 24, 22, 4);
    fillStroke(g, '#6b4a33', '#241610', 1.8);
    roundRect(g, stand.x - 9, stand.y - 8, 18, 7, 2);
    fillStroke(g, '#8a6144', '#241610', 1.2);
    ellipse(g, stand.x + 5, stand.y + 2, 1.6, 1.6);
    g.fillStyle = '#ffd75e';
    g.fill();

    const chair = tileCenter({ x: 6, y: 6 });
    roundRect(g, chair.x - 11, chair.y - 9, 22, 18, 4);
    fillStroke(g, '#5d4a3a', '#221a16', 1.6);
    roundRect(g, chair.x - 8, chair.y - 6, 16, 8, 3);
    fillStroke(g, '#7d6552', '#221a16', 1);

    // Framed pictures on the room's outer wall.
    for (const spot of [
      { x: 3, y: 4 },
      { x: 7, y: 4 },
    ]) {
      const px = spot.x * TILE + TILE / 2;
      const py = spot.y * TILE + TILE / 2;
      roundRect(g, px - 11, py - 9, 22, 18, 2);
      fillStroke(g, '#8a6a3c', '#231810', 1.6);
      roundRect(g, px - 8, py - 6, 16, 12, 1);
      fillStroke(g, '#3b2b38', '#231810', 1);
      g.fillStyle = 'rgba(255,190,120,0.25)';
      g.beginPath();
      g.arc(px, py + 2, 3.5, Math.PI, 0);
      g.fill();
    }

    // Cobwebs tucked into corridor corners.
    const webs = [
      { x: 1, y: 1 },
      { x: 9, y: 1 },
      { x: 1, y: 13 },
      { x: 9, y: 13 },
    ];
    g.strokeStyle = 'rgba(220,230,240,0.14)';
    g.lineWidth = 1;
    for (const web of webs) {
      const px = web.x * TILE;
      const py = web.y * TILE;
      const flipX = web.x > 5 ? -1 : 1;
      const flipY = web.y > 7 ? -1 : 1;
      for (let i = 1; i <= 3; i++) {
        g.beginPath();
        g.moveTo(px + (flipX > 0 ? 0 : TILE), py + (flipY > 0 ? 0 : TILE));
        g.lineTo(px + (flipX > 0 ? 0 : TILE) + flipX * i * 12, py + (flipY > 0 ? 0 : TILE) + flipY * i * 5);
        g.stroke();
      }
      g.beginPath();
      g.arc(px + (flipX > 0 ? 0 : TILE), py + (flipY > 0 ? 0 : TILE), 22, 0, Math.PI / 2);
      g.stroke();
    }
  }

  // ------------------------------------------------------------------- render

  render(dt: number): void {
    const ctx = this.ctx;
    const game = this.game;
    this.time += dt;
    const t = this.time;

    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.fillStyle = '#08060b';
    ctx.fillRect(0, 0, this.viewW, this.viewH);

    const shake = game.shake;
    const sx = (Math.random() - 0.5) * shake * 7;
    const sy = (Math.random() - 0.5) * shake * 7;

    ctx.save();
    ctx.translate(this.offX + sx, this.offY + sy);
    ctx.scale(this.scale, this.scale);

    if (this.staticLayer) ctx.drawImage(this.staticLayer, 0, 0, WORLD_W, WORLD_H);

    for (const door of game.map.doors) this.drawDoorAt(game, door);
    this.drawTrapSlotHints(game, t);
    this.drawSconces(t);
    this.drawSpawnGlow(game, t);

    if (this.selection) this.drawSelection(game, t);

    for (const trap of game.traps) drawTrapIcon(ctx, trap, t);

    for (const turret of game.turrets) {
      const stats = turretStats(turret.kind, turret.level);
      drawTurret(ctx, turret, `+${Math.round(stats.dmg)}`, t);
    }

    this.drawProjectiles(game);

    const sorted = [...game.enemies].sort((a, b) => a.y - b.y);
    for (const e of sorted) {
      drawEnemy(ctx, e, t);
      this.drawEnemyBar(e);
    }

    this.drawBeams(game);
    this.drawParticles(game);
    this.drawSurvivor(game, t);
    this.drawFloaters(game);

    if (game.phase === 'wave') this.drawWaveVignette(t);
    if (game.hurtFlash > 0.02) this.drawHurtVignette(game.hurtFlash);

    ctx.restore();

    // Subtle frame around the floor plan.
    ctx.save();
    ctx.translate(this.offX, this.offY);
    ctx.scale(this.scale, this.scale);
    ctx.strokeStyle = 'rgba(255,190,90,0.08)';
    ctx.lineWidth = 2 / this.scale;
    ctx.strokeRect(0, 0, WORLD_W, WORLD_H);
    ctx.restore();
  }

  private drawDoorAt(game: Game, door: { x: number; y: number }): void {
    const ctx = this.ctx;
    const c = tileCenter(door);
    const ratio = Math.max(0, game.doorHp / game.doorMax);
    const shake = game.shake;
    const damaged = 1 - ratio;
    ctx.save();
    ctx.translate(c.x, c.y);

    // Stone arch.
    roundRect(ctx, -22, -23, 44, 46, 7);
    fillStroke(ctx, '#37303c', '#0d0a12', 2.4);
    roundRect(ctx, -18, -19, 36, 38, 6);
    ctx.fillStyle = '#090510';
    ctx.fill();

    ctx.save();
    ctx.translate((Math.random() - 0.5) * shake * 5, 0);
    // Wooden door, slightly smaller than the opening so the frame shows.
    roundRect(ctx, -15, -17, 30, 36, 4);
    fillStroke(ctx, ratio < 0.3 ? '#5e3c26' : '#8a5c34', '#26160e', 2);
    // vertical planks
    ctx.strokeStyle = 'rgba(44,26,14,0.75)';
    ctx.lineWidth = 1.4;
    for (let i = -1; i <= 1; i++) {
      ctx.beginPath();
      ctx.moveTo(i * 9, -16);
      ctx.lineTo(i * 9, 18);
      ctx.stroke();
    }
    // iron hinges
    ctx.fillStyle = '#4c4f5a';
    ctx.fillRect(-15, -10, 12, 3.4);
    ctx.fillRect(-15, 6, 12, 3.4);
    for (const hy of [-8.3, 7.7]) {
      ellipse(ctx, -12, hy, 1.4, 1.4);
      ctx.fillStyle = '#b9bcc4';
      ctx.fill();
    }
    // ring handle
    ctx.beginPath();
    ctx.arc(9, 0, 3.4, 0, Math.PI * 2);
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#c9c2a8';
    ctx.stroke();
    // little barred window near the top
    roundRect(ctx, -6, -14, 12, 8, 2);
    ctx.fillStyle = '#140d12';
    ctx.fill();
    ctx.strokeStyle = 'rgba(190,180,160,0.5)';
    ctx.lineWidth = 1;
    for (let i = -1; i <= 1; i++) {
      ctx.beginPath();
      ctx.moveTo(i * 4, -14);
      ctx.lineTo(i * 4, -6);
      ctx.stroke();
    }
    // something is looking back through the bars when the door is battered
    if (ratio < 0.75) {
      const glow = 0.5 + Math.sin(game.time * 5) * 0.3;
      ctx.save();
      ctx.globalAlpha = Math.min(1, (0.75 - ratio) * 2) * glow;
      ctx.shadowColor = '#ff3b52';
      ctx.shadowBlur = 8;
      ellipse(ctx, -2.6, -10, 1.5, 1.5);
      ctx.fillStyle = '#ff5a5a';
      ctx.fill();
      ellipse(ctx, 2.6, -10, 1.5, 1.5);
      ctx.fill();
      ctx.restore();
    }
    // cracks grow as the door loses HP
    if (damaged > 0.15) {
      ctx.strokeStyle = 'rgba(14,8,6,0.9)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(-11, -16);
      ctx.lineTo(-5, -5);
      ctx.lineTo(-9, 4);
      ctx.lineTo(-2, 15);
      ctx.stroke();
      if (damaged > 0.45) {
        ctx.beginPath();
        ctx.moveTo(11, -15);
        ctx.lineTo(4, -4);
        ctx.lineTo(10, 5);
        ctx.lineTo(3, 17);
        ctx.stroke();
      }
      if (damaged > 0.7) {
        ctx.beginPath();
        ctx.moveTo(-1, -16);
        ctx.lineTo(2, -1);
        ctx.lineTo(-4, 9);
        ctx.stroke();
      }
    }
    ctx.restore();

    // threshold step
    const inward = door.y < (ROOM.y0 + ROOM.y1 + 1) / 2 ? 1 : -1;
    roundRect(ctx, -20, inward > 0 ? 20 : -25, 40, 5, 2);
    fillStroke(ctx, '#4a4148', '#0d0a12', 1.4);

    // faint red glow from the corridor side
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const gy = -inward * 24;
    const glow = ctx.createRadialGradient(0, gy, 2, 0, gy, 26);
    glow.addColorStop(0, 'rgba(255,60,60,0.32)');
    glow.addColorStop(1, 'rgba(255,60,60,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(-26, gy - 26, 52, 52);
    ctx.restore();

    // Low-HP warning glow instead of a floating bar (the dock carries the number).
    if (ratio < 0.35) {
      ctx.save();
      ctx.globalAlpha = 0.22 + Math.sin(game.time * 6) * 0.12;
      roundRect(ctx, -17, -18, 34, 38, 3);
      ctx.strokeStyle = '#ff4d4d';
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.restore();
    }
    ctx.restore();
  }

  private drawTrapSlotHints(game: Game, t: number): void {
    if (game.phase !== 'build') return;
    const ctx = this.ctx;
    ctx.save();
    for (const tile of game.map.trapSlots) {
      if (game.trapAt(tile)) continue;
      const c = tileCenter(tile);
      const pulse = 0.25 + Math.sin(t * 3 + tile.x) * 0.12;
      ctx.globalAlpha = pulse;
      roundRect(ctx, c.x - 19, c.y - 19, 38, 38, 5);
      ctx.strokeStyle = GOLD;
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 5]);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = pulse * 1.6;
      ctx.fillStyle = GOLD;
      ctx.font = 'bold 16px "Trebuchet MS", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('+', c.x, c.y);
    }
    for (const tile of game.map.slots) {
      if (game.turretAt(tile)) continue;
      const c = tileCenter(tile);
      const pulse = 0.22 + Math.sin(t * 3 + tile.x * 1.7) * 0.1;
      ctx.globalAlpha = pulse;
      ellipse(ctx, c.x, c.y + 2, 19, 16);
      ctx.strokeStyle = '#9fe8ff';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.globalAlpha = pulse * 1.7;
      ctx.fillStyle = '#bfefff';
      ctx.font = 'bold 16px "Trebuchet MS", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('+', c.x, c.y + 2);
    }
    ctx.restore();
  }

  private drawSconces(t: number): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < SCONCES.length; i++) {
      const s = SCONCES[i];
      const flicker = 0.75 + Math.sin(t * 7 + i * 2.1) * 0.15 + Math.sin(t * 13 + i) * 0.08;
      const x = s.x * TILE;
      const y = s.y * TILE - 6;
      const g = ctx.createRadialGradient(x, y, 2, x, y, 70 * flicker);
      g.addColorStop(0, 'rgba(255,180,90,0.35)');
      g.addColorStop(0.4, 'rgba(255,120,50,0.12)');
      g.addColorStop(1, 'rgba(255,90,40,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, 70 * flicker, 0, Math.PI * 2);
      ctx.fill();
      // flame
      ellipse(ctx, x, y - 2, 3.2, 5.5 + Math.sin(t * 9 + i) * 1.2);
      ctx.fillStyle = 'rgba(255,214,120,0.9)';
      ctx.fill();
    }
    ctx.restore();
  }

  private drawSpawnGlow(game: Game, t: number): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const intensity = game.phase === 'wave' ? 1 : 0.45;
    for (const spawn of game.map.spawns) {
      const c = tileCenter(spawn);
      const pulse = (0.6 + Math.sin(t * 3 + spawn.x) * 0.4) * intensity;
      const g = ctx.createRadialGradient(c.x, c.y, 2, c.x, c.y, 34);
      g.addColorStop(0, `rgba(255,60,70,${0.35 * pulse})`);
      g.addColorStop(1, 'rgba(255,60,70,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(c.x, c.y, 34, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  private drawSelection(game: Game, t: number): void {
    const ctx = this.ctx;
    const sel = this.selection;
    if (!sel) return;
    const c = tileCenter(sel);
    const turret = game.turretAt(sel);
    const trap = game.trapAt(sel);
    ctx.save();
    if (turret) {
      const stats = turretStats(turret.kind, turret.level);
      ctx.globalAlpha = 0.5;
      ellipse(ctx, c.x, c.y, stats.range * TILE, stats.range * TILE);
      ctx.strokeStyle = '#9fe8ff';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.globalAlpha = 0.08;
      ctx.fillStyle = '#9fe8ff';
      ctx.fill();
    }
    ctx.globalAlpha = 0.55 + Math.sin(t * 6) * 0.25;
    roundRect(ctx, c.x - 23, c.y - 23, 46, 46, 6);
    ctx.strokeStyle = trap ? '#ffc45a' : '#ffe9a3';
    ctx.lineWidth = 2.4;
    ctx.stroke();
    ctx.restore();
  }

  private drawProjectiles(game: Game): void {
    const ctx = this.ctx;
    for (const p of game.projectiles) {
      if (p.kind === 'cannon') {
        ellipse(ctx, p.x, p.y, 5.5, 5.5);
        fillStroke(ctx, '#3a2b22', '#140d10', 1.4);
        ellipse(ctx, p.x + 1, p.y - 1, 2.2, 2.2);
        ctx.fillStyle = 'rgba(255,190,120,0.8)';
        ctx.fill();
      } else {
        ctx.save();
        ctx.shadowColor = '#9fe8ff';
        ctx.shadowBlur = 10;
        ellipse(ctx, p.x, p.y, 4.5, 3);
        ctx.fillStyle = '#c9f6ff';
        ctx.fill();
        ctx.restore();
      }
    }
  }

  private drawEnemyBar(e: { x: number; y: number; hp: number; maxHp: number; level: number; radius: number; kind: string }): void {
    const ctx = this.ctx;
    const boss = e.kind === 'boss';
    const w = boss ? 60 : 30;
    const y = e.y - e.radius - (boss ? 30 : 20);
    const ratio = Math.max(0, e.hp / e.maxHp);
    ctx.save();
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.font = `bold ${boss ? 10 : 7.5}px "Trebuchet MS", system-ui, sans-serif`;
    const label = `Lv.${e.level}`;
    const labelW = ctx.measureText(label).width;
    const total = labelW + 4 + w;
    const startX = e.x - total / 2;

    ctx.fillStyle = '#8ef06a';
    ctx.strokeStyle = 'rgba(8,10,8,0.9)';
    ctx.lineWidth = 2.4;
    ctx.strokeText(label, startX, y);
    ctx.fillText(label, startX, y);

    const bx = startX + labelW + 4;
    roundRect(ctx, bx, y - 3, w, 6, 3);
    ctx.fillStyle = 'rgba(10,8,12,0.9)';
    ctx.fill();
    if (ratio > 0) {
      roundRect(ctx, bx + 1, y - 2, Math.max(1, (w - 2) * ratio), 4, 2);
      ctx.fillStyle = boss ? '#ff5a4d' : '#e0483f';
      ctx.fill();
    }
    ctx.restore();
  }

  private drawBeams(game: Game): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const beam of game.beams) {
      const a = Math.max(0, beam.ttl / beam.maxTtl);
      ctx.globalAlpha = a;
      ctx.strokeStyle = beam.color;
      ctx.shadowColor = beam.color;
      ctx.shadowBlur = 12;
      ctx.lineWidth = beam.width * (0.6 + a * 0.8);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(beam.points[0], beam.points[1]);
      for (let i = 2; i < beam.points.length; i += 2) {
        ctx.lineTo(beam.points[i], beam.points[i + 1]);
      }
      ctx.stroke();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = beam.width * 0.4 * a;
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawParticles(game: Game): void {
    const ctx = this.ctx;
    ctx.save();
    for (const p of game.particles) {
      const a = Math.max(0, p.life / p.maxLife);
      ctx.globalAlpha = a;
      ctx.fillStyle = p.color;
      ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
    }
    ctx.restore();
  }

  private drawSurvivor(game: Game, t: number): void {
    const bed = tileCenter(game.map.bed);
    if (game.sleeping) {
      drawSurvivor(this.ctx, bed.x, bed.y, true, t);
    } else {
      const pos = tileCenter({ x: 5, y: 7 });
      drawSurvivor(this.ctx, pos.x, pos.y, false, t);
    }
  }

  private drawFloaters(game: Game): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const f of game.floaters) {
      const a = Math.max(0, Math.min(1, f.ttl / f.maxTtl));
      ctx.globalAlpha = a;
      ctx.font = `bold ${f.size}px "Trebuchet MS", system-ui, sans-serif`;
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(8,6,10,0.9)';
      ctx.strokeText(f.text, f.x, f.y);
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, f.x, f.y);
    }
    ctx.restore();
  }

  private drawWaveVignette(t: number): void {
    const ctx = this.ctx;
    ctx.save();
    const pulse = 0.16 + Math.sin(t * 2.4) * 0.06;
    const g = ctx.createRadialGradient(
      WORLD_W / 2,
      WORLD_H / 2,
      WORLD_H * 0.25,
      WORLD_W / 2,
      WORLD_H / 2,
      WORLD_H * 0.72,
    );
    g.addColorStop(0, 'rgba(120,0,0,0)');
    g.addColorStop(1, `rgba(150,10,20,${pulse})`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, WORLD_W, WORLD_H);
    ctx.restore();
  }

  private drawHurtVignette(strength: number): void {
    const ctx = this.ctx;
    ctx.save();
    const g = ctx.createRadialGradient(
      WORLD_W / 2,
      WORLD_H / 2,
      WORLD_H * 0.2,
      WORLD_W / 2,
      WORLD_H / 2,
      WORLD_H * 0.7,
    );
    g.addColorStop(0, 'rgba(255,0,0,0)');
    g.addColorStop(1, `rgba(255,20,20,${Math.min(0.5, strength * 0.55)})`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, WORLD_W, WORLD_H);
    ctx.restore();
  }
}
