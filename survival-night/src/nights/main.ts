/**
 * SURVIVAL NIGHTS — application entry point.
 *
 * Wires the pieces together: Phaser boots the isometric scene, the simulation is
 * stepped from the scene's update loop with a real delta, the DOM screens drive
 * the meta game (menu, shop, upgrades, settings), and the HUD reads state. All
 * gameplay input is gated while a screen is open, so buying a rifle can never
 * walk the survivor into a wall.
 */

import * as Phaser from 'phaser';
import { AudioEngine, type SfxName } from './audio/audio';
import { consumeEdges, InputBinder } from './core/input';
import { clamp } from './core/math';
import {
  browserStore,
  defaultProgress,
  loadProgress,
  recordRun,
  saveProgress,
  saveSettings,
  type ModeId,
  type Progress,
  type Settings,
} from './core/storage';
import { MODES, SUPPLIES_TO_WIN, STRUCTURES, type AbilityId, type StructureId, type SupplyKind } from './data/modes';
import { WEAPONS, type WeaponId } from './data/weapons';
import { Hud } from './ui/hud';
import { Screens } from './ui/screens';
import { NightsScene, type NightsBridge } from './render/scene';
import { isoBounds, screenToIso } from './render/iso';
import {
  buildStructure,
  buyAbility,
  buySupply,
  buyWeapon,
  createGame,
  drainEvents,
  interact,
  reinforceBase,
  restartGame,
  scoreOf,
  startNextNight,
  switchWeapon,
  togglePause,
  updateGame,
  upgradeWeapon,
  type GameEvent,
  type GameState,
} from './sim/game';

const store = browserStore();
let progress: Progress = loadProgress(store);
let settings: Settings = progress.settings;

const audio = new AudioEngine();
audio.setMusicVolume(settings.music);
audio.setSfxVolume(settings.sfx);

const coarsePointer = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;

let state: GameState | null = null;
let runSerial = 1;
let resultRecorded = false;
let placing: StructureId | null = null;
let shopReturn: 'game' | 'pause' | 'intermission' = 'game';
let lastPhase: GameState['phase'] | null = null;
let footstepTimer = 0;
let scene: NightsScene | null = null;

const hud = new Hud();

// --------------------------------------------------------------------- helpers

function command(result: { ok: boolean; reason?: string }, success: string): void {
  if (result.ok) {
    audio.play('ui');
    hud.toast(success, 'good', 1.6);
  } else {
    audio.play('empty');
    hud.toast(result.reason ?? 'Cannot do that', 'warn', 1.6);
  }
  screens.renderShop();
  screens.renderUpgrades();
}

function applySettings(next: Settings): void {
  settings = next;
  progress = saveSettings(store, progress, next);
  audio.setMusicVolume(next.music);
  audio.setSfxVolume(next.sfx);
  screens.applySettings(next);
  syncGate();
}

function toggleFullscreen(): void {
  if (!document.fullscreenElement) void document.documentElement.requestFullscreen?.().catch(() => undefined);
  else void document.exitFullscreen?.().catch(() => undefined);
}

function resetProgress(): void {
  progress = { ...defaultProgress(), settings };
  saveProgress(store, progress);
  screens.renderMenu();
  screens.renderModes();
  screens.renderScores();
  hud.toast('Progress reset', 'warn');
}

/** Single source of truth for whether gameplay input is live. */
function syncGate(): void {
  const onGameplay = screens.active === '';
  const playing = state?.phase === 'playing';
  binder.setEnabled(Boolean(onGameplay && playing));
  hud.setTouchControls(Boolean(onGameplay && playing && settings.touch && coarsePointer));
  const hideHud =
    !state ||
    screens.active === 'screen-loading' ||
    screens.active === 'screen-menu' ||
    screens.active === 'screen-modes' ||
    screens.active === 'screen-result';
  if (hideHud) hud.hide();
  else hud.show();
  document.getElementById('rotate-hint')?.classList.toggle('hidden', !(coarsePointer && window.innerHeight > window.innerWidth));
}

const screens: Screens = new Screens(
  {
    startRun: (mode) => startRun(mode),
    resume: () => resumeGame(),
    restart: () => restartRun(),
    quitToMenu: () => quitToMenu(),
    openShop: () => openShop(),
    closeShop: () => closeShop(),
    openUpgrades: () => openUpgrades(),
    startNextNight: () => nextNight(),
    buyWeapon: (id) => {
      if (state) command(buyWeapon(state, id), `${WEAPONS[id].name} purchased`);
    },
    equipWeapon: (id) => {
      if (!state) return;
      switchWeapon(state, id);
      audio.play('ui');
      screens.renderShop();
    },
    upgradeWeapon: (id) => {
      if (!state) return;
      command(upgradeWeapon(state, id), `${WEAPONS[id].name} upgraded`);
    },
    buyAbility: (id) => {
      if (!state) return;
      const result = buyAbility(state, id);
      command(result, `Ability upgraded to level ${state.abilities[id]}`);
    },
    buySupply: (kind) => {
      if (!state) return;
      command(buySupply(state, kind), kind === 'medkit' ? 'Medkit used' : 'Ammo resupplied');
    },
    reinforceBase: () => {
      if (!state) return;
      command(reinforceBase(state), 'Generator reinforced');
    },
    setBuildMode: (kind) => beginBuild(kind),
    saveSettings: (next) => applySettings(next),
    resetProgress: () => resetProgress(),
    fullscreen: () => toggleFullscreen(),
    state: () => state,
    progress: () => progress,
  },
  settings,
);

// ----------------------------------------------------------------------- runs

function startRun(mode: ModeId): void {
  state = createGame(mode);
  state.generation = runSerial++;
  resultRecorded = false;
  lastPhase = state.phase;
  placing = null;
  screens.hideAll();
  hud.show();
  audio.resume();
  audio.startMusic(mode);
  const def = MODES[mode];
  if (mode === 'guard') hud.toast('Protect the generator — buy turrets with B', 'warn', 3.4);
  else if (mode === 'zombie') hud.toast(`Loot ${SUPPLIES_TO_WIN} supplies before the last night`, 'warn', 3.4);
  else hud.toast(`${def.title} — survive ${def.nights} nights`, 'warn', 3.0);
  syncGate();
}

function pauseForMenu(): void {
  if (state && state.phase === 'playing') togglePause(state);
}

function openShop(): void {
  if (!state) return;
  shopReturn = screens.active === 'screen-pause' ? 'pause' : screens.active === 'screen-intermission' ? 'intermission' : 'game';
  const returnTo = screens.active;
  pauseForMenu();
  screens.show('screen-shop', returnTo === 'screen-pause' ? 'screen-pause' : undefined);
  audio.play('ui');
  syncGate();
}

function closeShop(): void {
  if (!state) return;
  audio.play('ui');
  if (shopReturn === 'pause') {
    screens.renderPause(state);
    screens.show('screen-pause');
  } else if (shopReturn === 'intermission') {
    screens.renderIntermission(state);
    screens.show('screen-intermission');
  } else {
    screens.hideAll();
    if (state.phase === 'paused') togglePause(state);
  }
  syncGate();
}

function openUpgrades(): void {
  if (!state) return;
  shopReturn = screens.active === 'screen-pause' ? 'pause' : screens.active === 'screen-intermission' ? 'intermission' : 'game';
  const returnTo = screens.active;
  pauseForMenu();
  screens.show('screen-upgrades', returnTo === 'screen-pause' ? 'screen-pause' : undefined);
  audio.play('ui');
  syncGate();
}

function resumeGame(): void {
  if (!state) return;
  screens.hideAll();
  if (state.phase === 'paused') togglePause(state);
  if (state.phase === 'intermission') {
    nextNight();
    return;
  }
  audio.play('ui');
  syncGate();
}

function nextNight(): void {
  if (!state) return;
  screens.hideAll();
  startNextNight(state);
  lastPhase = state.phase;
  audio.play('wave');
  hud.toast(`Night ${state.night} begins`, 'warn', 2.2);
  syncGate();
}

function restartRun(): void {
  if (!state) {
    screens.renderModes();
    screens.show('screen-modes');
    return;
  }
  const mode = state.mode;
  state = restartGame(state);
  resultRecorded = false;
  lastPhase = state.phase;
  placing = null;
  screens.hideAll();
  hud.show();
  audio.startMusic(mode);
  hud.toast(`${MODES[mode].title} — restarting`, 'info', 2);
  syncGate();
}

function quitToMenu(): void {
  state = null;
  placing = null;
  lastPhase = null;
  hud.hide();
  screens.renderMenu();
  screens.show('screen-menu');
  audio.startMusic('menu');
  syncGate();
}

function finishRun(): void {
  if (!state) return;
  if (!resultRecorded) {
    resultRecorded = true;
    const victory = state.phase === 'victory';
    const result = recordRun(store, progress, {
      mode: state.mode,
      score: scoreOf(state),
      night: state.night,
      kills: state.kills,
      victory,
    });
    progress = result.progress;
    screens.renderResult(state, {
      victory,
      newHighScore: result.newHighScore,
      newBestNight: result.newBestNight,
      highScore: progress.highScores[state.mode],
    });
    audio.play(victory ? 'victory' : 'death');
  }
  screens.show('screen-result');
  hud.hide();
  syncGate();
}

function beginBuild(kind: StructureId | null): void {
  if (!state) return;
  if (!kind) {
    placing = null;
    syncGate();
    return;
  }
  const def = STRUCTURES[kind];
  if (state.coins < def.price) {
    hud.toast('Not enough coins', 'warn');
    return;
  }
  pauseForMenu();
  placing = kind;
  screens.hideAll();
  hud.show();
  hud.toast(`Click a tile to place the ${def.name}`, 'warn', 4);
  syncGate();
}

// ------------------------------------------------------------------- game loop

function updateAim(): void {
  if (!state || !scene) return;
  binder.sync();
  if (binder.stick.active) {
    binder.input.aiming = false;
    return;
  }
  const pointer = scene.input.activePointer;
  if (!pointer || (pointer.x <= 0 && pointer.y <= 0)) return;
  const world = scene.cameras.main.getWorldPoint(pointer.x, pointer.y);
  const cell = screenToIso(world.x, world.y, isoBounds(state.world));
  if (cell.x >= 0 && cell.y >= 0 && cell.x < state.world.w && cell.y < state.world.h) {
    binder.input.aimX = cell.x;
    binder.input.aimY = cell.y;
    binder.input.aiming = true;
  }
}

function handleEvents(events: GameEvent[]): void {
  if (!state) return;
  const player = state.player;
  for (const event of events) {
    switch (event.type) {
      case 'shot':
        audio.play(event.tag === 'turret' ? 'shoot-turret' : (`shoot-${player.weapon}` as SfxName));
        if (event.tag !== 'turret') scene?.flashMuzzle(player.x, player.y, player.aimAngle);
        break;
      case 'empty':
        audio.play('empty');
        hud.toast('Out of rounds — press R', 'warn', 1.2);
        break;
      case 'reload':
        audio.play('reload');
        break;
      case 'hit':
        audio.play('hit');
        break;
      case 'enemyDeath':
        audio.play('kill');
        break;
      case 'playerHurt':
        audio.play('hurt');
        break;
      case 'playerHeal':
        audio.play('heal');
        break;
      case 'pickup': {
        audio.play(event.tag === 'coin' ? 'coin' : 'pickup');
        const label = event.tag === 'coin' ? '+ coins' : event.tag === 'ammo' ? '+ ammo' : event.tag === 'medkit' ? '+ health' : '+ supply';
        const colour = event.tag === 'coin' ? '#ffd75e' : event.tag === 'medkit' ? '#ff8a8a' : '#9ade6b';
        scene?.floatText(player.x, player.y, label, colour);
        break;
      }
      case 'supply':
        audio.play('pickup');
        hud.toast(`Supply recovered — ${state.supplies} / ${SUPPLIES_TO_WIN}`, 'good', 2.2);
        break;
      case 'nightStart':
        audio.play('night');
        hud.toast(`Night ${state.night} — ${state.spawnRemaining} hostiles`, 'warn', 2.6);
        break;
      case 'nightClear':
        audio.play('day');
        break;
      case 'dayStart':
        hud.toast('Dawn — loot while the dead sleep', 'good', 3);
        break;
      case 'baseHit':
        audio.play('base-hit');
        break;
      case 'build':
        if (event.tag === 'destroyed') {
          audio.play('base-hit');
          hud.toast('A structure was destroyed', 'bad', 1.8);
        } else {
          audio.play('build');
          hud.toast('Structure built', 'good', 1.6);
        }
        break;
      case 'buy':
        audio.play('ui');
        screens.renderShop();
        screens.renderUpgrades();
        break;
      case 'denied':
        audio.play('empty');
        hud.toast(event.tag ?? 'Not possible', 'warn', 1.6);
        break;
      case 'boss':
        audio.play('boss');
        hud.toast('The Night Stalker has arrived', 'bad', 3.4);
        break;
      default:
        break;
    }
  }
}

function step(dtMs: number): void {
  const dt = clamp(dtMs / 1000, 0, 0.05);
  if (!state) return;

  if (state.phase === 'playing') {
    updateAim();
    const input = consumeEdges(binder.input);
    updateGame(state, dt, input);
    handleEvents(drainEvents(state));

    const player = state.player;
    if (player.moving && player.alive) {
      footstepTimer -= dt;
      if (footstepTimer <= 0) {
        audio.footstep();
        footstepTimer = player.sprinting ? 0.26 : 0.36;
      }
    } else {
      footstepTimer = 0.1;
    }
  } else {
    handleEvents(drainEvents(state));
  }

  if (state.phase !== lastPhase) {
    lastPhase = state.phase;
    if (state.phase === 'intermission' && screens.active === '') {
      screens.renderIntermission(state);
      screens.show('screen-intermission');
      audio.play('day');
    }
    if (state.phase === 'victory' || state.phase === 'defeat') finishRun();
    syncGate();
  }

  hud.update(state, binder, dt);
}

// ------------------------------------------------------------------ bootstrap

const bridge: NightsBridge = {
  get state() {
    return state;
  },
  tick(dtMs) {
    step(dtMs);
  },
  quality: () => settings.quality,
  onSceneReady(readyScene) {
    scene = readyScene;
    scene.input.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
      if (!state || !placing) return;
      const world = scene!.cameras.main.getWorldPoint(pointer.x, pointer.y);
      const cell = screenToIso(world.x, world.y, isoBounds(state.world));
      const result = buildStructure(state, placing, cell.x + 0.5, cell.y + 0.5);
      if (result.ok) {
        audio.play('build');
        hud.toast(`${STRUCTURES[placing].name} placed`, 'good', 1.8);
        placing = null;
        screens.hideAll();
        if (state.phase === 'paused') togglePause(state);
      } else {
        audio.play('empty');
        hud.toast(result.reason ?? 'Cannot build there', 'warn', 1.8);
      }
      syncGate();
    });
  },
};

const config: Phaser.Types.Core.GameConfig = {
  type: Phaser.AUTO,
  parent: 'game',
  backgroundColor: '#05070b',
  scale: { mode: Phaser.Scale.RESIZE, autoCenter: Phaser.Scale.CENTER_BOTH, width: '100%', height: '100%' },
  render: { antialias: true, roundPixels: false, powerPreference: 'high-performance' },
  fps: { target: 60, smoothStep: true },
  scene: [new NightsScene(bridge)],
};

const binder = new InputBinder(document.getElementById('game') as HTMLElement, window, {
  onPause: () => onEscape(),
});

function onEscape(): void {
  if (placing) {
    placing = null;
    hud.toast('Placement cancelled', 'info', 1.4);
    screens.hideAll();
    if (state && state.phase === 'paused') togglePause(state);
    syncGate();
    return;
  }
  const active = screens.active;
  if (active === 'screen-shop' || active === 'screen-upgrades') {
    closeShop();
    return;
  }
  if (active === 'screen-settings' || active === 'screen-howto' || active === 'screen-scores' || active === 'screen-modes') {
    screens.back();
    syncGate();
    return;
  }
  if (active === 'screen-pause') {
    resumeGame();
    return;
  }
  if (active === 'screen-intermission' || active === 'screen-result') return;
  if (!state) return;
  if (state.phase === 'playing') {
    pauseForMenu();
    screens.renderPause(state);
    screens.show('screen-pause');
    syncGate();
  } else if (state.phase === 'paused') {
    resumeGame();
  }
}

screens.bindStatic();
screens.applySettings(settings);
screens.renderMenu();
screens.renderModes();
screens.renderScores();

// Global shortcuts that sit outside the simulation input gate.
window.addEventListener('keydown', (event) => {
  if (event.code === 'KeyB' && state && state.phase === 'playing' && screens.active === '') {
    openShop();
    event.preventDefault();
    return;
  }
  if (event.code === 'Space') {
    event.preventDefault();
    if (!event.repeat) binder.pressFire();
  }
});
window.addEventListener('keyup', (event) => {
  if (event.code === 'Space') binder.releaseFire();
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden && state?.phase === 'playing') {
    pauseForMenu();
    screens.renderPause(state);
    screens.show('screen-pause');
    syncGate();
  }
});

// HUD buttons and touch actions.
document.getElementById('btn-pause')?.addEventListener('click', () => onEscape());
document.getElementById('btn-shop')?.addEventListener('click', () => openShop());

const fireButton = document.getElementById('btn-fire');
fireButton?.addEventListener('pointerdown', (event) => {
  event.preventDefault();
  binder.pressFire();
});
fireButton?.addEventListener('pointerup', () => binder.releaseFire());
fireButton?.addEventListener('pointercancel', () => binder.releaseFire());
document.getElementById('btn-reload')?.addEventListener('click', () => binder.pressReload());
document.getElementById('btn-interact')?.addEventListener('click', () => binder.pressInteract());
document.getElementById('btn-switch')?.addEventListener('click', () => binder.pressSwitch());
const sprintButton = document.getElementById('btn-sprint');
sprintButton?.addEventListener('pointerdown', (event) => {
  event.preventDefault();
  sprintButton.classList.add('active');
  binder.input.sprint = true;
});
const releaseSprint = (): void => {
  sprintButton?.classList.remove('active');
  binder.input.sprint = false;
};
sprintButton?.addEventListener('pointerup', releaseSprint);
sprintButton?.addEventListener('pointercancel', releaseSprint);

const game = new Phaser.Game(config);

screens.setLoading(0.2, 'Generating the ruined district…');
window.setTimeout(() => screens.setLoading(0.55, 'Painting isometric tiles…'), 140);
window.setTimeout(() => screens.setLoading(0.85, 'Waking the horde…'), 380);
window.setTimeout(() => {
  screens.setLoading(1, 'Ready.');
  screens.renderMenu();
  screens.show('screen-menu');
  audio.startMusic('menu');
  syncGate();
}, 950);

// Small debug handle: handy in the browser console, and used by the smoke tests.
declare global {
  interface Window {
    survivalNights?: {
      state(): GameState | null;
      progress(): Progress;
      startRun(mode: ModeId): void;
      interact(): void;
      buyWeapon(id: WeaponId): void;
      buyAbility(id: AbilityId): void;
      buySupply(kind: SupplyKind): void;
      scene(): NightsScene | null;
      audio: AudioEngine;
      screens: Screens;
    };
  }
}

window.survivalNights = {
  state: () => state,
  progress: () => progress,
  startRun: (mode) => startRun(mode),
  interact: () => {
    if (state) interact(state);
  },
  buyWeapon: (id) => {
    if (state) command(buyWeapon(state, id), `${WEAPONS[id].name} purchased`);
  },
  buyAbility: (id) => {
    if (state) command(buyAbility(state, id), 'Ability upgraded');
  },
  buySupply: (kind) => {
    if (state) command(buySupply(state, kind), 'Supply bought');
  },
  scene: () => scene,
  audio,
  screens,
};

void game;
