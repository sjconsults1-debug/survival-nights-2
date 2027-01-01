/**
 * Browser entry point: boots the 3D game, wires the menus and keeps fatal
 * errors visible instead of showing a black screen.
 */

import { Game } from './Game';
import { Hud } from './ui/Hud';
import { AudioManager } from './audio/AudioManager';

const canvas = document.getElementById('scene') as HTMLCanvasElement | null;
const hud = new Hud(document);
const audio = new AudioManager();
let game: Game | null = null;

if (!canvas) {
  hud.showLoadingError('The game canvas is missing from the page.');
} else {
  void boot(canvas);
}

async function boot(target: HTMLCanvasElement): Promise<void> {
  try {
    hud.setLoadingStatus('Carving the floor plan…', 0.15);
    game = await Game.create({ canvas: target, hud, audio });
    hud.setHealth(100, 100);
    hud.setRooms(0, game.rooms.total);
    hud.setLoadingStatus('Ready', 1);
    hud.hideLoading();
    hud.showTitle();
    hud.setMuted(false);

    if (new URLSearchParams(window.location.search).has('autostart')) {
      startGame();
    }
  } catch (error) {
    console.error('[Night Fortress] failed to start', error);
    const message = error instanceof Error ? error.message : String(error);
    hud.showLoadingError(`Could not start the 3D scene: ${message}. A WebGL2-capable browser is required.`);
  }
}

function startGame(): void {
  if (!game) return;
  hud.hideTitle();
  hud.showHud();
  hud.setHintVisible(true);
  void audio.start();
  game.start();
}

hud.on('btn-start', 'click', startGame);

hud.on('btn-resume', 'click', () => {
  game?.setPaused(false);
});

hud.on('btn-restart', 'click', () => {
  if (!game) return;
  game.restart();
  game.setPaused(false);
});

hud.on('btn-mute', 'click', () => {
  const muted = audio.toggleMute();
  hud.setMuted(muted);
  hud.toast(muted ? 'Sound off' : 'Sound on', 'info', 1400);
});

document.getElementById('touch-jump')?.addEventListener('click', () => game?.press('jump'));
document.getElementById('touch-interact')?.addEventListener('click', () => game?.press('interact'));

window.addEventListener('keydown', (event) => {
  if (event.code === 'KeyM') {
    const muted = audio.toggleMute();
    hud.setMuted(muted);
  }
});

// Debug handle: useful for manual verification from the browser console.
declare global {
  interface Window {
    nightFortress?: Game;
  }
}
Object.defineProperty(window, 'nightFortress', {
  get: () => game,
  configurable: true,
});

window.addEventListener('beforeunload', () => {
  game?.dispose();
});
