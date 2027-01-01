/** Entry point: wires the simulation, renderer, HUD and audio together. */

import { Sfx } from './audio/sfx';
import { Game } from './game/game';
import { Renderer } from './render/renderer';
import { loadSave, writeSave } from './save';
import { Hud } from './ui/hud';

const canvas = document.getElementById('game') as HTMLCanvasElement | null;
if (!canvas) throw new Error('Missing #game canvas');

const game = new Game();
const renderer = new Renderer(canvas, game);
const save = loadSave();
const sfx = new Sfx(save.muted);

const stage = document.getElementById('stage');
let paused = true;
let started = false;
let lastFrame = performance.now();

/** Locks the dock while an overlay is in charge. */
function setLocked(locked: boolean): void {
  stage?.classList.toggle('locked', locked);
}

const hud = new Hud(game, renderer, save, {
  onStart() {
    game.reset();
    hud.refresh();
    started = true;
    paused = false;
    setLocked(false);
    sfx.unlock();
    sfx.play('click');
    lastFrame = performance.now();
  },
  onRevive() {
    if (!game.revive()) {
      hud.reopenGameOver();
      return;
    }
    hud.refresh();
    paused = false;
    setLocked(false);
    lastFrame = performance.now();
  },
  onRetry() {
    game.reset();
    hud.refresh();
    started = true;
    paused = false;
    setLocked(false);
    lastFrame = performance.now();
    sfx.play('click');
  },
  onMenu() {
    started = false;
    paused = true;
    setLocked(true);
    game.reset();
    hud.refresh();
    hud.showTitle();
  },
  onPause() {
    if (!started) return;
    paused = true;
    setLocked(true);
    hud.showPause();
  },
  onResume() {
    paused = false;
    setLocked(false);
    hud.hidePause();
    lastFrame = performance.now();
  },
  onMute(muted: boolean) {
    sfx.setMuted(muted);
    writeSave(save);
  },
});

// ------------------------------------------------------------------- input

canvas.addEventListener('pointerdown', (event) => {
  sfx.unlock();
  if (paused || !started || game.phase === 'gameover') return;
  event.preventDefault();
  const tile = renderer.tileFromPoint(event.clientX, event.clientY);
  if (tile) hud.onWorldTap(tile);
});

window.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    if (!started) return;
    if (hud.pausedVisible) {
      paused = false;
      setLocked(false);
      hud.hidePause();
      lastFrame = performance.now();
    } else {
      paused = true;
      setLocked(true);
      hud.showPause();
    }
    return;
  }
  if (!started || paused) return;
  if (event.key === ' ' || event.key === 'Enter') {
    event.preventDefault();
    game.readyUp();
  } else if (event.key.toLowerCase() === 's') {
    game.toggleSleep();
  } else if (event.key.toLowerCase() === 'b') {
    game.upgradeBed();
  } else if (event.key.toLowerCase() === 'd') {
    game.upgradeDoor();
  }
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden && started && !paused) {
    paused = true;
    setLocked(true);
    hud.showPause();
  }
});

// ------------------------------------------------------------------ resize

const resize = (): void => {
  renderer.resize();
};

if (typeof ResizeObserver !== 'undefined') {
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
}
window.addEventListener('resize', resize);
window.addEventListener('orientationchange', () => window.setTimeout(resize, 120));

// -------------------------------------------------------------------- loop

function drainEvents(): void {
  const events = game.drainEvents();
  if (events.length === 0) return;
  for (const event of events) {
    if (event.type === 'sfx') sfx.play(event.name, event.gain ?? 1);
    if (event.type === 'gameover') {
      save.bestWave = Math.max(save.bestWave, event.wave);
      save.totalKills += event.kills;
      save.bestGold = Math.max(save.bestGold, event.gold);
      save.runs += 1;
      writeSave(save);
      hud.refreshRecord();
      setLocked(true);
    }
  }
  hud.handleEvents(events);
}

function frame(now: number): void {
  const dt = Math.min(0.05, Math.max(0, (now - lastFrame) / 1000));
  lastFrame = now;
  if (!paused) {
    game.update(dt);
    drainEvents();
    hud.tick(dt);
  }
  renderer.render(dt);
  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);

// Expose for debugging / balancing runs in the console.
(window as unknown as { survivalNights?: unknown }).survivalNights = { game, renderer, hud, save };
