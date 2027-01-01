/**
 * Entry point: owns the canvas, the fixed-timestep simulation loop, input and
 * the wiring between the Match (pure logic) and the DOM UI.
 *
 * The simulation always advances in SIM_STEP slices (20 Hz) no matter what the
 * display refresh rate is, exactly as the spec requires.
 */

import './style.css';
import { SIM_STEP, VIEW } from './game/GameConfig';
import { Match, type MoveInput } from './game/Match';
import type { Difficulty } from './game/GameConfig';
import { KeyboardInput, VirtualJoystick, combineInputs } from './ui/Input';
import type { Cell } from './game/World';
import { Camera } from './render/Camera';
import { SceneRenderer } from './render/SceneRenderer';
import type { Ctx2D } from './render/draw';
import { Sfx } from './audio/Sfx';
import { Hud } from './ui/Hud';
import { Panels } from './ui/Panels';
import { Screens } from './ui/Screens';
import { recordMatch } from './systems/SaveSystem';

const el = <T extends HTMLElement>(id: string): T => {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Missing element #${id}`);
  return node as T;
};

const canvas = el<HTMLCanvasElement>('game');
const maybeCtx = canvas.getContext('2d');
if (!maybeCtx) throw new Error('Canvas 2D is not available in this browser');
const ctx: CanvasRenderingContext2D = maybeCtx;

const match = new Match();
const camera = new Camera(match.world);
const renderer = new SceneRenderer();
const sfx = new Sfx();

/**
 * Debug/QA handle: lets tests (and a curious player in the console) inspect the
 * live match and camera without reaching into module internals.
 */
declare global {
  interface Window {
    survivalNight?: { match: Match; camera: Camera; renderer: SceneRenderer };
  }
}
window.survivalNight = { match, camera, renderer };

const hud = new Hud(document, () => useShield(), () => useFix());
const panels = new Panels(document, {
  onToast: (message, kind) => {
    match.notify(message, kind === 'bad' ? 'danger' : kind === 'good' ? 'good' : 'info');
    sfx.play(kind === 'bad' ? 'hit' : 'click');
  },
  onSettingsChange: (settings) => {
    sfx.setSettings(settings);
    applyQuality();
  },
});

const screens = new Screens({
  onReady: () => startMatch(),
  onReplay: () => startMatch(),
  onLobby: () => showLobby(),
  onHow: () => sfx.play('click'),
  onDifficultyChange: (difficulty: Difficulty) => {
    match.setDifficulty(difficulty);
    sfx.play('click');
  },
});

panels.setMatch(match);
sfx.setSettings(panels.settings);

let paused = true;
let resultShown = false;
let hover: Cell | null = null;
const clockStarted = performance.now();

// ---------------------------------------------------------------- rendering

function applyQuality(): void {
  const quality = panels.settings.quality;
  const scale = quality === 'low' ? 1 : quality === 'medium' ? 1.5 : Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(VIEW.width * scale);
  canvas.height = Math.round(VIEW.height * scale);
  ctxFrameScale = scale;
}

let ctxFrameScale = 1;
applyQuality();

// ------------------------------------------------------------------- input

const keyboard = new KeyboardInput();
const joystick = new VirtualJoystick(document, () => sfx.unlock());
joystick.detectTouch();

let clickTarget: Cell | null = null;
let path: Cell[] = [];
let pathAge = 0;

window.addEventListener('keydown', (event) => {
  const code = event.key.toLowerCase();
  sfx.unlock();
  if (code === 'escape') {
    event.preventDefault();
    // Escape closes a panel first, then the help screen, then toggles pause.
    if (panels.isOpen) {
      panels.closeAll();
      return;
    }
    if (screens.isHowVisible) {
      screens.hideHow();
      return;
    }
    if (!screens.isTitleVisible && !screens.isResultVisible) togglePause();
    return;
  }
  if (code === ' ' || code === 'spacebar') {
    event.preventDefault();
    useShield();
    return;
  }
  if (code === 'f') {
    event.preventDefault();
    useFix();
    return;
  }
  if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(code)) {
    clickTarget = null;
    path = [];
  }
});

function pathInput(dt: number): MoveInput {
  if (!clickTarget) return { x: 0, y: 0 };
  const human = match.human;
  if (!human.alive) {
    clickTarget = null;
    return { x: 0, y: 0 };
  }
  const here = { x: Math.floor(human.x), y: Math.floor(human.y) };
  if (here.x === clickTarget.x && here.y === clickTarget.y) {
    clickTarget = null;
    path = [];
    return { x: 0, y: 0 };
  }
  pathAge -= dt;
  if (pathAge <= 0) {
    pathAge = 0.4;
    path =
      match.world.findPath(here, clickTarget, (cell) => match.world.roomByDoorCell(cell.x, cell.y)?.id === human.roomId) ??
      [];
  }
  while (path.length > 0) {
    const node = path[0];
    const centre = { x: node.x + 0.5, y: node.y + 0.5 };
    if (Math.hypot(centre.x - human.x, centre.y - human.y) < 0.28) path.shift();
    else break;
  }
  const node = path[0];
  const target = node ? { x: node.x + 0.5, y: node.y + 0.5 } : { x: clickTarget.x + 0.5, y: clickTarget.y + 0.5 };
  const dx = target.x - human.x;
  const dy = target.y - human.y;
  const len = Math.hypot(dx, dy);
  if (len < 0.05) return { x: 0, y: 0 };
  return { x: dx / len, y: dy / len };
}

function currentInput(dt: number): MoveInput {
  const combined = combineInputs(joystick.vector(), keyboard.vector());
  if (combined.x !== 0 || combined.y !== 0) {
    clickTarget = null;
    path = [];
    return combined;
  }
  return pathInput(dt);
}

// ------------------------------------------------------------------ pointer

function toCell(event: PointerEvent | MouseEvent): Cell {
  const rect = canvas.getBoundingClientRect();
  const sx = ((event.clientX - rect.left) / Math.max(1, rect.width)) * VIEW.width;
  const sy = ((event.clientY - rect.top) / Math.max(1, rect.height)) * VIEW.height;
  const world = camera.screenToWorld(sx, sy);
  return { x: Math.floor(world.x), y: Math.floor(world.y) };
}

canvas.addEventListener('pointermove', (event) => {
  hover = toCell(event);
});

canvas.addEventListener('pointerleave', () => {
  hover = null;
});

canvas.addEventListener('pointerdown', (event) => {
  sfx.unlock();
  if (paused) return;
  event.preventDefault();
  const cell = toCell(event);
  handleClick(cell);
});

function handleClick(cell: Cell): void {
  const human = match.human;
  if (!human.alive) return;
  const room = match.world.roomById(human.roomId);
  const clickedRoom = match.world.roomOf(cell.x, cell.y);
  const ownsRoom = clickedRoom?.id === room.id;
  const isDoor = room.doorCells.some((door) => door.x === cell.x && door.y === cell.y);

  if (ownsRoom) {
    if (cell.x === room.bed.x && cell.y === room.bed.y) {
      panels.openBed();
      sfx.play('click');
      return;
    }
    const building = human.buildingAt(cell);
    if (building) {
      panels.openBuilding(building);
      sfx.play('click');
      return;
    }
    panels.openBuild(cell);
    sfx.play('click');
    return;
  }

  if (isDoor) {
    panels.openDoor();
    sfx.play('click');
    return;
  }

  if (clickedRoom) {
    const owner = match.players.find((player) => player.roomId === clickedRoom.id);
    if (owner && owner.index !== human.index) {
      match.notify(`${clickedRoom.name} belongs to ${owner.name}.`, 'info');
      return;
    }
  }

  if (match.world.isFloor(cell.x, cell.y) && !match.world.isDoorCell(cell.x, cell.y)) {
    clickTarget = cell;
    path = [];
    pathAge = 0;
    panels.closeAll();
  }
}

// ----------------------------------------------------------------- commands

function useShield(): void {
  if (paused) return;
  const result = match.shield();
  sfx.play(result.ok ? 'shield' : 'click');
  if (!result.ok && result.reason) match.notify(result.reason, 'danger');
}

function useFix(): void {
  if (paused) return;
  const result = match.repair();
  sfx.play(result.ok ? 'build' : 'click');
  if (!result.ok && result.reason) match.notify(result.reason, 'danger');
}

// ------------------------------------------------------------------- states

/** Escape / the HUD pause button: freezes the match behind an overlay. */
function togglePause(): void {
  if (screens.isPausedVisible) resumeGame();
  else pauseGame();
}

function pauseGame(): void {
  paused = true;
  panels.closeAll();
  screens.showPause();
  joystick.reset();
  sfx.play('click');
}

function resumeGame(): void {
  if (screens.isTitleVisible || screens.isResultVisible) return;
  paused = false;
  screens.hidePause();
  sfx.play('click');
}

function startMatch(): void {
  match.setDifficulty(screens.difficulty);
  match.reset();
  screens.hidePause();
  panels.closeAll();
  hud.clearTransient();
  hud.setVisible(true);
  screens.hideTitle();
  screens.hideResult();
  resultShown = false;
  paused = false;
  clickTarget = null;
  path = [];
  keyboard.clear();
  joystick.reset();
  camera.snapTo({ x: match.human.x, y: match.human.y });
  sfx.unlock();
  sfx.startAmbient();
  sfx.play('alert');
}

el<HTMLButtonElement>('btn-back').addEventListener('click', () => {
  sfx.play('click');
  showLobby();
});
el<HTMLButtonElement>('btn-shop').addEventListener('click', () => {
  sfx.unlock();
  sfx.play('click');
  panels.openShopIfHidden();
  panels.setMatch(match);
});
el<HTMLButtonElement>('btn-settings').addEventListener('click', () => {
  sfx.play('click');
  panels.openSettings();
});
el<HTMLButtonElement>('btn-pause').addEventListener('click', () => {
  sfx.unlock();
  if (screens.isTitleVisible || screens.isResultVisible) return;
  togglePause();
});
el<HTMLButtonElement>('btn-resume').addEventListener('click', () => resumeGame());
el<HTMLButtonElement>('btn-restart').addEventListener('click', () => {
  screens.hidePause();
  startMatch();
});
el<HTMLButtonElement>('btn-quit').addEventListener('click', () => showLobby());

function showLobby(): void {
  paused = true;
  screens.hidePause();
  panels.closeAll();
  hud.setVisible(false);
  screens.showTitle();
  sfx.stopAmbient();
}

function checkResult(): void {
  if (match.state === 'playing' || resultShown) return;
  resultShown = true;
  paused = true;
  panels.closeAll();
  hud.setVisible(false);
  screens.showResult(match);
  sfx.stopAmbient();
  sfx.play(match.state === 'victory' ? 'win' : 'lose');
  recordMatch({
    victory: match.state === 'victory',
    survivalSeconds: match.time,
    monstersFelled: match.monstersFelled,
  });
}

// ---------------------------------------------------------------- game loop

let lastTime = performance.now();
let accumulator = 0;
let uiTimer = 0;

function frame(now: number): void {
  const dt = Math.min(0.25, Math.max(0, (now - lastTime) / 1000));
  lastTime = now;

  if (!paused) {
    accumulator += dt;
    let steps = 0;
    while (accumulator >= SIM_STEP && steps < 10) {
      match.update(SIM_STEP, currentInput(SIM_STEP));
      accumulator -= SIM_STEP;
      steps += 1;
    }
    if (steps === 10) accumulator = 0;
    camera.follow({ x: match.human.x, y: match.human.y }, dt);
    checkResult();
  }

  const selected = panels.currentTarget.kind === 'build' ? panels.currentTarget.cell : null;
  ctx.setTransform(ctxFrameScale, 0, 0, ctxFrameScale, 0, 0);
  renderer.draw(ctx as unknown as Ctx2D, match, camera, {
    selected,
    hover: paused ? null : hover,
    clock: (now - clockStarted) / 1000,
    // Frozen when paused so the frame animation stops with the simulation.
    dt: paused ? 0 : dt,
    lowQuality: panels.settings.quality === 'low',
  });

  uiTimer += dt;
  if (uiTimer >= 0.066) {
    uiTimer = 0;
    hud.sync(match);
    panels.refresh();
  }

  requestAnimationFrame(frame);
}

// ------------------------------------------------------------------- boot

match.reset();
camera.snapTo({ x: match.human.x, y: match.human.y });
hud.setVisible(false);
requestAnimationFrame(frame);

const loading = document.getElementById('loading');
if (loading) {
  loading.classList.add('hidden');
  window.setTimeout(() => loading.remove(), 400);
}
