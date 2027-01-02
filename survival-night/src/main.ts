/**
 * Entry point.
 *
 * Responsibilities are deliberately split:
 *   - this file owns the match, the DOM UI (HUD, panels, screens) and input;
 *   - `phaser/` renders that state (Phaser 3 scenes, sprites, animations);
 *   - `game/`, `entities/` and `systems/` stay pure TypeScript with no DOM or
 *     Phaser dependency, which is what makes them testable in Node.
 *
 * The simulation always advances in SIM_STEP slices (20 Hz) whatever the
 * display refresh rate is; Phaser's update only supplies the frame delta.
 */

import './style.css';
import { SIM_STEP, TILE } from './game/GameConfig';
import { Match, type MoveInput } from './game/Match';
import { doorOpenAt, solidObjectAt } from './systems/Collision';
import type { Difficulty } from './game/GameConfig';
import { KeyboardInput, VirtualJoystick, combineInputs } from './ui/Input';
import type { Cell } from './game/World';
import { Sfx } from './audio/Sfx';
import { Hud } from './ui/Hud';
import { Panels } from './ui/Panels';
import { Screens } from './ui/Screens';
import { recordMatch } from './systems/SaveSystem';
import type { GameRuntime } from './phaser/runtime';
import type * as Phaser from 'phaser';

const el = <T extends HTMLElement>(id: string): T => {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Missing element #${id}`);
  return node as T;
};

const stage = el<HTMLElement>('game');

const match = new Match();
const sfx = new Sfx();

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
/** Tile under the pointer, forwarded to the scene for its hover highlight. */
let hover: Cell | null = null;
void hover;

// ---------------------------------------------------------------- rendering

/** Low quality drops glows/particles; the scene re-bakes the map when it flips. */
function applyQuality(): void {
  if (panels.settings.quality === 'low') {
    game?.scene.getScene('PlayScene')?.cameras.main.setZoom(1);
  }
}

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
      match.world.findPath(
        here,
        clickTarget,
        (cell) => doorOpenAt(match, cell),
        (cell) => solidObjectAt(match, cell),
      ) ?? [];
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
// Phaser forwards clicks/taps as tile coordinates (scene input → runtime).

function handleTileClick(x: number, y: number, button: number): void {
  sfx.unlock();
  if (paused) return;
  hover = { x, y };
  handleClick({ x, y });
  void button;
}

function handleTileHover(x: number | null, y: number | null): void {
  hover = x === null || y === null ? null : { x, y };
}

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
  focusCamera();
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

let accumulator = 0;
let uiTimer = 0;

/** Called by the Phaser scene once per rendered frame. */
function tick(dt: number): void {
  if (!paused) {
    accumulator += dt;
    let steps = 0;
    while (accumulator >= SIM_STEP && steps < 10) {
      match.update(SIM_STEP, currentInput(SIM_STEP));
      accumulator -= SIM_STEP;
      steps += 1;
    }
    if (steps === 10) accumulator = 0;
    checkResult();
  }

  uiTimer += dt;
  if (uiTimer >= 0.066) {
    uiTimer = 0;
    hud.sync(match);
    panels.refresh();
  }
}

/** Keeps the camera on the survivor after a restart. */
function focusCamera(): void {
  const scene = game?.scene.getScene('PlayScene');
  if (!scene) return;
  scene.cameras.main.centerOn(match.human.x * TILE, match.human.y * TILE);
}

// ------------------------------------------------------------------- boot

const runtime: GameRuntime = {
  match,
  tick,
  isPaused: () => paused,
  isLowQuality: () => panels.settings.quality === 'low',
  onTileClick: handleTileClick,
  onTileHover: handleTileHover,
  onReady: () => {
    rendererReady = true;
    const loading = document.getElementById('loading');
    if (loading) {
      loading.classList.add('hidden');
      window.setTimeout(() => loading.remove(), 400);
    }
  },
};

match.reset();
hud.setVisible(false);

/**
 * Debug/QA handle: lets tests (and a curious player in the console) inspect and
 * drive the live match without reaching into module internals. In tests Phaser
 * is not booted (jsdom has no WebGL/canvas), so `tick` is called directly.
 */
declare global {
  interface Window {
    survivalNight?: {
      match: Match;
      tick: (dt: number) => void;
      handleTileClick: (x: number, y: number) => void;
      imageScale: number;
    };
  }
}
window.survivalNight = {
  match,
  tick,
  handleTileClick: (x: number, y: number) => handleTileClick(x, y, 0),
  imageScale: window.devicePixelRatio || 1,
};

/**
 * Phaser is not booted under Vitest: jsdom cannot provide a real 2D/WebGL
 * context, and the simulation + HUD are exercised directly instead.
 */
const inTests = import.meta.env.MODE === 'test';
let game: Phaser.Game | undefined;
let rendererReady = false;

/** If Phaser cannot start (no WebGL/Canvas), say so instead of showing a void. */
function showBootError(detail: string): void {
  if (document.getElementById('boot-error')) return;
  const banner = document.createElement('div');
  banner.id = 'boot-error';
  banner.className = 'boot-error';
  banner.innerHTML =
    '<strong>The 2D renderer could not start.</strong>' +
    `<span>${detail}</span>` +
    '<span>Enable hardware acceleration / Canvas 2D and reload.</span>';
  stage.append(banner);
}

function bootRenderer(): void {
  // Loaded lazily so Phaser's browser feature detection never runs under Vitest.
  void import('./phaser/game')
    .then(({ createGame }) => {
      game = createGame(stage, runtime);
      window.setTimeout(() => {
        if (!rendererReady) showBootError('Phaser 3 did not reach its first frame.');
      }, 8000);
    })
    .catch((error: unknown) => {
      showBootError(error instanceof Error ? error.message : 'Unknown renderer error.');
    });
}

if (!inTests) {
  bootRenderer();
} else {
  runtime.onReady?.();
}

const loading = document.getElementById('loading');
if (loading && inTests) {
  loading.classList.add('hidden');
}
