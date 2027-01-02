/**
 * Heads-up display.
 *
 * Everything the player needs while fighting lives here: vitals, night and wave
 * counters, currency, score, weapon state, base integrity (Guard only), the
 * night-progress bar, interaction prompts, toasts and the minimap. The HUD only
 * reads state — the shop and other screens live in `screens.ts`.
 */

import { MODES, SUPPLIES_TO_WIN } from '../data/modes';
import { WEAPONS, weaponStats } from '../data/weapons';
import { clamp } from '../core/math';
import type { InputBinder } from '../core/input';
import { abilityEffects } from '../data/modes';
import {
  enemiesLeft,
  nightProgress,
  scoreOf,
  type GameState,
} from '../sim/game';

const $ = <T extends HTMLElement>(id: string): T => {
  const node = document.getElementById(id);
  if (!node) throw new Error(`HUD element #${id} is missing`);
  return node as T;
};

export type ToastKind = 'good' | 'bad' | 'warn' | 'info';

export class Hud {
  private readonly root = $('hud');
  private readonly hpFill = $('hp-fill');
  private readonly hpText = $('hp-text');
  private readonly hpBar = document.querySelector('.bar.hp') as HTMLElement;
  private readonly staminaFill = $('stamina-fill');
  private readonly baseRow = $('base-row');
  private readonly baseFill = $('base-fill');
  private readonly baseText = $('base-text');
  private readonly modeChip = $('mode-chip');
  private readonly nightChip = $('night-chip');
  private readonly phaseChip = $('phase-chip');
  private readonly enemiesValue = $('enemies-value');
  private readonly coinsValue = $('coins-value');
  private readonly scoreValue = $('score-value');
  private readonly weaponName = $('weapon-name');
  private readonly weaponAmmo = $('weapon-ammo');
  private readonly weaponLevel = $('weapon-level');
  private readonly reloadTrack = $('reload-track');
  private readonly reloadFill = $('reload-fill');
  private readonly prompt = $('prompt');
  private readonly progressFill = $('progress-fill');
  private readonly objective = $('objective');
  private readonly toastEl = $('toast');
  private readonly minimap = $('minimap') as HTMLCanvasElement;
  private readonly touch = $('touch-controls');
  private readonly stickEl = $('stick');
  private readonly knob = $('stick-knob');

  private mapLayer: HTMLCanvasElement | null = null;
  private mapGeneration = -1;
  private toastTimer = 0;
  private lastMinimap = 0;
  private touchEnabled = false;

  constructor() {
    this.hide();
  }

  show(): void {
    this.root.classList.remove('hidden');
  }

  hide(): void {
    this.root.classList.add('hidden');
    this.setStick(false, 0, 0);
  }

  /** Shows or hides the on-screen stick and action buttons. */
  setTouchControls(enabled: boolean): void {
    this.touchEnabled = enabled;
    this.touch.classList.toggle('hidden', !enabled);
  }

  get touchControlsEnabled(): boolean {
    return this.touchEnabled;
  }

  private setStick(active: boolean, dx: number, dy: number): void {
    if (!this.touchEnabled) return;
    this.stickEl.classList.toggle('active', active);
    this.knob.style.transform = `translate(${dx * 0.6}px, ${dy * 0.6}px)`;
  }

  toast(text: string, kind: ToastKind = 'info', seconds = 2.4): void {
    this.toastEl.textContent = text;
    this.toastEl.className = `toast ${kind}`;
    this.toastEl.classList.remove('hidden');
    this.toastTimer = seconds;
  }

  /** Called every frame from the update loop. */
  update(state: GameState | null, input: InputBinder | null, dt: number): void {
    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) this.toastEl.classList.add('hidden');
    }
    if (!state) return;

    const p = state.player;
    const stats = weaponStats(p.weapon, p.levels[p.weapon], abilityEffects(state.abilities).damage);
    const hpRatio = clamp(p.hp / p.maxHp, 0, 1);
    this.hpFill.style.transform = `scaleX(${hpRatio})`;
    this.hpText.textContent = `${Math.ceil(p.hp)} / ${Math.round(p.maxHp)}`;
    this.hpBar.classList.toggle('low', hpRatio < 0.3);
    this.staminaFill.style.transform = `scaleX(${clamp(p.stamina / p.maxStamina, 0, 1)})`;

    if (state.base) {
      this.baseRow.classList.remove('hidden');
      const ratio = clamp(state.base.hp / state.base.maxHp, 0, 1);
      this.baseFill.style.transform = `scaleX(${ratio})`;
      this.baseText.textContent = `Base ${Math.max(0, Math.ceil(state.base.hp))} / ${Math.round(state.base.maxHp)}`;
    } else {
      this.baseRow.classList.add('hidden');
    }

    const def = MODES[state.mode];
    if (def.hasDayNight) {
      this.modeChip.textContent = 'Zombie Survival';
      this.nightChip.textContent = `Cycle ${state.night} / ${def.nights} · ${Math.ceil(Math.max(0, state.cycleTimer))}s`;
    } else {
      this.modeChip.textContent = def.title;
      this.nightChip.textContent = `Night ${state.night} / ${def.nights}`;
    }

    const phaseText = state.phase === 'intermission' ? 'Intermission' : state.nightPhase === 'day' ? 'Daylight' : 'Night';
    this.phaseChip.textContent = state.phase === 'paused' ? 'Paused' : phaseText;
    this.phaseChip.classList.toggle('day', state.nightPhase === 'day');

    this.enemiesValue.textContent = String(enemiesLeft(state));
    this.coinsValue.textContent = String(Math.max(0, Math.round(state.coins)));
    this.scoreValue.textContent = String(scoreOf(state));

    const weapon = WEAPONS[p.weapon];
    this.weaponName.textContent = weapon.name;
    this.weaponLevel.textContent = `Lv ${p.levels[p.weapon]}`;
    this.weaponAmmo.textContent = p.reloading > 0 ? 'RELOADING' : `${p.mag} / ${p.reserve}`;
    const reloading = p.reloading > 0;
    this.reloadTrack.classList.toggle('hidden', !reloading);
    if (reloading) {
      const duration = Math.max(0.05, stats.reloadTime);
      this.reloadFill.style.width = `${clamp(1 - p.reloading / duration, 0, 1) * 100}%`;
    }

    this.progressFill.style.width = `${nightProgress(state) * 100}%`;
    this.objective.textContent = this.objectiveText(state);

    // Interaction prompt: nearest slot within reach.
    let nearest: { label: string; distance: number } | null = null;
    for (const pickup of state.pickups) {
      const distance = Math.hypot(pickup.x - p.x, pickup.y - p.y);
      if (distance > 1.3) continue;
      const label =
        pickup.kind === 'medkit'
          ? 'Medkit'
          : pickup.kind === 'ammo'
            ? 'Ammo crate'
            : pickup.kind === 'supply'
              ? 'Supply crate'
              : 'Coins';
      if (!nearest || distance < nearest.distance) nearest = { label, distance };
    }
    if (nearest && state.phase === 'playing') {
      this.prompt.textContent = `${nearest.label} — press E`;
      this.prompt.classList.remove('hidden');
    } else {
      this.prompt.classList.add('hidden');
    }

    if (input) {
      const stick = input.stick;
      this.setStick(stick.active, stick.x, stick.y);
    }

    const now = performance.now();
    if (now - this.lastMinimap > 90) {
      this.lastMinimap = now;
      this.drawMinimap(state);
    }
  }

  private objectiveText(state: GameState): string {
    const def = MODES[state.mode];
    if (state.phase === 'victory') return 'You survived';
    if (state.phase === 'defeat') return 'The night won';
    if (state.phase === 'intermission') return 'Restock before the next night';
    if (state.mode === 'zombie') {
      if (state.nightPhase === 'day') {
        return `Loot supplies — ${state.supplies} / ${SUPPLIES_TO_WIN} recovered`;
      }
      return `Hold out — ${enemiesLeft(state)} hostiles left`;
    }
    if (state.mode === 'guard') {
      const hp = state.base ? Math.round(state.base.hp) : 0;
      return `Defend the generator (${hp} HP) · ${enemiesLeft(state)} hostiles`;
    }
    return `Night ${state.night} of ${def.nights} · ${enemiesLeft(state)} hostiles left`;
  }

  // ------------------------------------------------------------------ minimap

  private buildMapLayer(state: GameState): void {
    const size = 196;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const { world } = state;
    const scale = size / Math.max(world.w, world.h);
    ctx.fillStyle = '#070a0e';
    ctx.fillRect(0, 0, size, size);
    for (let y = 0; y < world.h; y++) {
      for (let x = 0; x < world.w; x++) {
        const tile = world.tiles[y * world.w + x];
        const solid = world.solid[y * world.w + x] === 1;
        ctx.fillStyle = solid
          ? tile === 'water'
            ? '#12303d'
            : '#1b232d'
          : tile === 'road'
            ? '#2a3138'
            : tile === 'floor'
              ? '#27303a'
              : tile === 'grass'
                ? '#1e2a1e'
                : '#161d18';
        ctx.fillRect(x * scale, y * scale, Math.ceil(scale), Math.ceil(scale));
      }
    }
    if (world.base) {
      ctx.fillStyle = '#ffb45c';
      ctx.fillRect(world.base.x * scale - 1, world.base.y * scale - 1, scale + 2, scale + 2);
    }
    for (const spot of world.supplySpots) {
      ctx.fillStyle = 'rgba(201, 227, 106, 0.55)';
      ctx.fillRect(spot.x * scale, spot.y * scale, Math.max(1.5, scale * 0.7), Math.max(1.5, scale * 0.7));
    }
    this.mapLayer = canvas;
    this.mapGeneration = state.generation;
  }

  drawMinimap(state: GameState): void {
    if (!this.mapLayer || this.mapGeneration !== state.generation) this.buildMapLayer(state);
    const layer = this.mapLayer;
    if (!layer) return;
    const ctx = this.minimap.getContext('2d');
    if (!ctx) return;
    const size = this.minimap.width;
    ctx.clearRect(0, 0, size, size);
    ctx.drawImage(layer, 0, 0, size, size);
    const { world } = state;
    const scale = size / Math.max(world.w, world.h);

    // Structures
    for (const structure of state.structures) {
      if (!structure.alive) continue;
      ctx.fillStyle = structure.kind === 'turret' ? '#7fe3d4' : '#8d949c';
      ctx.fillRect(structure.x * scale - 1, structure.y * scale - 1, 3, 3);
    }
    // Pickups
    for (const pickup of state.pickups) {
      ctx.fillStyle = pickup.kind === 'medkit' ? '#ff7b7b' : pickup.kind === 'ammo' ? '#9fb0c8' : '#ffd75e';
      ctx.fillRect(pickup.x * scale, pickup.y * scale, 2, 2);
    }
    // Enemies
    for (const enemy of state.enemies) {
      if (!enemy.alive) continue;
      ctx.fillStyle = enemy.kind === 'boss' ? '#ff4d4d' : enemy.kind === 'elite' ? '#ff9f2e' : '#e2504f';
      const r = enemy.kind === 'boss' ? 3.5 : 2;
      ctx.beginPath();
      ctx.arc(enemy.x * scale, enemy.y * scale, r, 0, Math.PI * 2);
      ctx.fill();
    }
    // Player
    const p = state.player;
    ctx.fillStyle = '#7fe3d4';
    ctx.beginPath();
    ctx.arc(p.x * scale, p.y * scale, 3.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(127,227,212,0.6)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(p.x * scale, p.y * scale);
    ctx.lineTo(p.x * scale + Math.cos(p.aimAngle) * 8, p.y * scale + Math.sin(p.aimAngle) * 8);
    ctx.stroke();
  }
}
