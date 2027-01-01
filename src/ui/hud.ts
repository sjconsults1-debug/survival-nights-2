/**
 * DOM HUD: dock, teammate cards, contextual panels, banners, toasts and the
 * start / pause / game-over screens. All state comes from the Game instance.
 */

import {
  MAX_LEVEL,
  TRAPS,
  TRAP_ORDER,
  TURRETS,
  TURRET_ORDER,
  bedIncome,
  bedUpgradeCost,
  doorUpgradeCost,
  repairCost,
  sleepRate,
  trapStats,
  trapUpgradeCost,
  trapSellValue,
  turretStats,
  turretUpgradeCost,
  turretSellValue,
  waveComposition,
  isBossWave,
} from '../game/economy';
import { tileAt } from '../game/map';
import type { Game } from '../game/game';
import type { GameEvent, Tile, TrapKind, TurretKind } from '../game/types';
import type { Renderer } from '../render/renderer';
import type { SaveData } from '../save';

export interface HudHooks {
  onRevive(): void;
  onStart(): void;
  onRetry(): void;
  onMenu(): void;
  onPause(): void;
  onResume(): void;
  onMute(muted: boolean): void;
}

function el<T extends HTMLElement = HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Missing element #${id}`);
  return node as T;
}

function fmtTime(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds));
  return `0:${s.toString().padStart(2, '0')}`;
}

export class Hud {
  private readonly goldEl = el('gold');
  private readonly incomeEl = el('income');
  private readonly waveEl = el('wave-label');
  private readonly phaseEl = el('phase-label');
  private readonly timerFill = el('timer-fill');
  private readonly doorHpEl = el('door-hp');
  private readonly doorMaxEl = el('door-max');
  private readonly doorFill = el('door-fill');
  private readonly bedLevelEl = el('bed-level');
  private readonly bedCostEl = el('bed-cost');
  private readonly doorLevelEl = el('door-level');
  private readonly doorCostEl = el('door-cost');
  private readonly sleepRateEl = el('sleep-rate');
  private readonly readyTimerEl = el('ready-timer');
  private readonly btnBed = el<HTMLButtonElement>('btn-bed');
  private readonly btnDoor = el<HTMLButtonElement>('btn-door');
  private readonly btnSleep = el<HTMLButtonElement>('btn-sleep');
  private readonly btnReady = el<HTMLButtonElement>('btn-ready');
  private readonly alliesEl = el('allies');
  private readonly hintEl = el('hint');
  private readonly panelEl = el('panel');
  private readonly bannerEl = el('banner');
  private readonly toastsEl = el('toasts');
  private readonly overlayStart = el('overlay-start');
  private readonly overlayOver = el('overlay-over');
  private readonly overlayPause = el('overlay-pause');
  private readonly bestEl = el('best-record');
  private readonly overSub = el('over-sub');
  private readonly overStats = el('over-stats');
  private readonly reviveBtn = el<HTMLButtonElement>('btn-revive');
  private readonly reviveNote = el('revive-note');
  private readonly soundBtn = el<HTMLButtonElement>('btn-sound');
  private readonly pauseMuteBtn = el<HTMLButtonElement>('btn-pause-mute');
  private readonly nightEl = el('night-label');

  private openTile: Tile | null = null;
  private allyButtons: HTMLButtonElement[] = [];
  private bannerQueue: { text: string; sub?: string; tone: string; duration: number }[] = [];
  private bannerTime = 0;
  private bannerActive = false;
  private lastHint = '';
  private lastGold = -1;
  private lastPhaseKey = '';

  constructor(
    private readonly game: Game,
    private readonly renderer: Renderer,
    private readonly save: SaveData,
    private readonly hooks: HudHooks,
  ) {
    this.buildAllies();
    this.bind();
    this.refreshRecord();
    this.updateSoundLabels();
  }

  // ------------------------------------------------------------------- setup

  private buildAllies(): void {
    this.alliesEl.innerHTML = '';
    this.allyButtons = this.game.allies.map((ally, index) => {
      const btn = document.createElement('button');
      btn.className = 'ally';
      btn.type = 'button';
      btn.title = `Reinforce ${ally.name} (55g)`;
      btn.innerHTML = `
        <span class="face" style="background:${ally.hue}">${ally.name[0]}</span>
        <span class="meta">
          <span class="name">${ally.name}</span>
          <span class="hp"><i style="width:100%"></i></span>
        </span>`;
      btn.addEventListener('click', () => {
        this.game.reinforceAlly(index);
        this.refresh();
      });
      this.alliesEl.appendChild(btn);
      return btn;
    });
    this.refreshAllies();
  }

  private bind(): void {
    el<HTMLButtonElement>('btn-play').addEventListener('click', () => {
      this.hide(this.overlayStart);
      this.hooks.onStart();
    });
    this.reviveBtn.addEventListener('click', () => {
      this.hide(this.overlayOver);
      this.hooks.onRevive();
    });
    el<HTMLButtonElement>('btn-retry').addEventListener('click', () => {
      this.hide(this.overlayOver);
      this.hooks.onRetry();
    });
    el<HTMLButtonElement>('btn-menu').addEventListener('click', () => {
      this.hide(this.overlayOver);
      this.hooks.onMenu();
    });
    el<HTMLButtonElement>('btn-pause').addEventListener('click', () => this.hooks.onPause());
    el<HTMLButtonElement>('btn-resume').addEventListener('click', () => this.hooks.onResume());
    el<HTMLButtonElement>('btn-restart').addEventListener('click', () => {
      this.hide(this.overlayPause);
      this.hooks.onRetry();
    });
    const toggleSound = (): void => {
      this.save.muted = !this.save.muted;
      this.updateSoundLabels();
      this.hooks.onMute(this.save.muted);
    };
    this.soundBtn.addEventListener('click', toggleSound);
    this.pauseMuteBtn.addEventListener('click', toggleSound);

    this.btnBed.addEventListener('click', () => {
      this.game.upgradeBed();
      this.refresh();
    });
    this.btnDoor.addEventListener('click', () => {
      if (this.game.doorHp < this.game.doorMax - 0.5) this.game.repairDoor();
      else this.game.upgradeDoor();
      this.refresh();
    });
    this.btnSleep.addEventListener('click', () => {
      this.game.toggleSleep();
      this.refresh();
    });
    this.btnReady.addEventListener('click', () => {
      this.game.readyUp();
      this.closePanel();
      this.refresh();
    });

    this.panelEl.addEventListener('click', (event) => {
      const target = (event.target as HTMLElement).closest('[data-act]') as HTMLElement | null;
      if (!target) return;
      this.onPanelAction(target.dataset.act as string, target.dataset);
    });
  }

  // ------------------------------------------------------------------ panels

  /** Slots are ~34 CSS px on a phone, so forgive near-misses. */
  private nearbyInteractive(tile: Tile): Tile | null {
    let best: Tile | null = null;
    let bestDist = 2.2;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        const probe = { x: tile.x + dx, y: tile.y + dy };
        const kind = tileAt(this.game.map, probe.x, probe.y);
        if (kind !== 'slot' && kind !== 'trapSlot' && kind !== 'door' && kind !== 'bed') continue;
        const dist = Math.hypot(dx, dy);
        if (dist < bestDist) {
          bestDist = dist;
          best = probe;
        }
      }
    }
    return best;
  }

  onWorldTap(input: Tile): void {
    if (this.game.phase === 'gameover') return;
    let tile = input;
    let kind = tileAt(this.game.map, tile.x, tile.y);
    if (!kind || kind === 'wall' || kind === 'floor' || kind === 'spawn') {
      const near = this.nearbyInteractive(input);
      if (!near) {
        this.closePanel();
        this.renderer.selection = null;
        return;
      }
      tile = near;
      kind = tileAt(this.game.map, tile.x, tile.y);
    }
    this.renderer.selection = tile;
    if (!kind) {
      this.closePanel();
      return;
    }
    if (kind === 'bed') {
      this.openPanel(this.bedPanel(), 'BED', 'LV ' + this.game.bedLevel);
    } else if (kind === 'door') {
      this.openPanel(this.doorPanel(), 'DOOR', `${Math.ceil(this.game.doorHp)} / ${this.game.doorMax} HP`);
    } else if (kind === 'slot') {
      const turret = this.game.turretAt(tile);
      if (turret) {
        this.openPanel(this.turretPanel(turret.id), TURRETS[turret.kind].name, `LV ${turret.level}`);
      } else {
        this.openTile = tile;
        this.openPanel(this.turretPalette(), 'BUILD TURRET', `WAVE ${this.game.wave}`);
      }
    } else if (kind === 'trapSlot') {
      const trap = this.game.trapAt(tile);
      if (trap) {
        this.openPanel(this.trapPanel(trap.id), TRAPS[trap.kind].name, `LV ${trap.level}`);
      } else {
        this.openTile = tile;
        this.openPanel(this.trapPalette(), 'PLACE TRAP', `WAVE ${this.game.wave}`);
      }
    }
  }

  private openPanel(html: string, title: string, tag: string): void {
    this.panelEl.innerHTML = `
      <div class="panel-head">
        <span class="tag">${tag}</span>
        <b>${title}</b>
        <button class="panel-close" data-act="close" aria-label="Close">✕</button>
      </div>
      ${html}`;
    this.panelEl.classList.remove('hidden');
  }

  closePanel(): void {
    this.panelEl.classList.add('hidden');
    this.panelEl.innerHTML = '';
    this.openTile = null;
    this.renderer.selection = null;
  }

  private turretPalette(): string {
    const cards = TURRET_ORDER.map((kind) => {
      const def = TURRETS[kind];
      const stats = turretStats(kind, 1);
      const unlocked = this.game.isTurretUnlocked(kind);
      const affordable = this.game.canAfford(def.cost);
      const cls = !unlocked ? 'locked' : affordable ? 'affordable' : 'poor';
      const right = unlocked
        ? `<span class="card-cost">${def.cost}<small>gold</small></span>`
        : `<span class="card-cost" style="color:#9c92a6">LOCKED<small>wave ${def.unlockWave}</small></span>`;
      return `<button class="card ${cls}" data-act="build-turret" data-kind="${kind}" ${!unlocked ? 'disabled' : ''}>
          <span class="card-ico" style="--c:${def.color}">${def.name[0]}</span>
          <span class="card-body"><b>${def.name}</b><small>${Math.round(stats.dmg)} dmg · ${stats.interval.toFixed(2)}s · ${def.blurb}</small></span>
          ${right}
        </button>`;
    }).join('');
    return `<div class="cards">${cards}</div>`;
  }

  private trapPalette(): string {
    const cards = TRAP_ORDER.map((kind) => {
      const def = TRAPS[kind];
      const stats = trapStats(kind, 1);
      const unlocked = this.game.isTrapUnlocked(kind);
      const affordable = this.game.canAfford(def.cost);
      const cls = !unlocked ? 'locked' : affordable ? 'affordable' : 'poor';
      const right = unlocked
        ? `<span class="card-cost">${def.cost}<small>gold</small></span>`
        : `<span class="card-cost" style="color:#9c92a6">LOCKED<small>wave ${def.unlockWave}</small></span>`;
      return `<button class="card ${cls}" data-act="build-trap" data-kind="${kind}" ${!unlocked ? 'disabled' : ''}>
          <span class="card-ico" style="--c:${def.color}">${def.name[0]}</span>
          <span class="card-body"><b>${def.name}</b><small>${Math.round(stats.dmg)} dmg / ${stats.interval}s · ${def.blurb}</small></span>
          ${right}
        </button>`;
    }).join('');
    return `<div class="cards">${cards}</div>`;
  }

  private turretPanel(id: number): string {
    const turret = this.game.turrets.find((t) => t.id === id);
    if (!turret) return '';
    const def = TURRETS[turret.kind];
    const stats = turretStats(turret.kind, turret.level);
    const upgradeCost = turretUpgradeCost(turret.kind, turret.level);
    const sellValue = turretSellValue(turret.kind, turret.level);
    const maxed = turret.level >= MAX_LEVEL;
    return `
      <div class="stat-grid">
        <div><span>DMG</span><b>${Math.round(stats.dmg)}</b></div>
        <div><span>RATE</span><b>${stats.interval.toFixed(2)}s</b></div>
        <div><span>RANGE</span><b>${stats.range.toFixed(1)}</b></div>
        <div><span>DPS</span><b>${Math.round(stats.dps)}</b></div>
      </div>
      <div class="panel-actions">
        <button class="primary" data-act="upgrade-turret" data-id="${id}" ${maxed ? 'disabled' : ''}>
          ${maxed ? 'MAX LEVEL' : `UPGRADE · ${upgradeCost}g`}
        </button>
        <button data-act="sell-turret" data-id="${id}">SELL +${sellValue}g</button>
      </div>
      <p style="margin:6px 2px 0;font-size:10.5px;color:#9c92a6">${def.blurb}</p>`;
  }

  private trapPanel(id: number): string {
    const trap = this.game.traps.find((t) => t.id === id);
    if (!trap) return '';
    const stats = trapStats(trap.kind, trap.level);
    const upgradeCost = trapUpgradeCost(trap.kind, trap.level);
    const sellValue = trapSellValue(trap.kind, trap.level);
    const maxed = trap.level >= MAX_LEVEL;
    return `
      <div class="stat-grid">
        <div><span>DMG</span><b>${Math.round(stats.dmg)}</b></div>
        <div><span>EVERY</span><b>${stats.interval.toFixed(2)}s</b></div>
        <div><span>SLOW</span><b>${stats.slowFactor > 0 ? Math.round(stats.slowFactor * 100) + '%' : '—'}</b></div>
        <div><span>LEVEL</span><b>${trap.level}</b></div>
      </div>
      <div class="panel-actions">
        <button class="primary" data-act="upgrade-trap" data-id="${id}" ${maxed ? 'disabled' : ''}>
          ${maxed ? 'MAX LEVEL' : `UPGRADE · ${upgradeCost}g`}
        </button>
        <button data-act="sell-trap" data-id="${id}">SELL +${sellValue}g</button>
      </div>`;
  }

  private bedPanel(): string {
    const cost = bedUpgradeCost(this.game.bedLevel);
    const maxed = this.game.bedLevel >= MAX_LEVEL;
    return `
      <div class="stat-grid">
        <div><span>AWAKE</span><b>${bedIncome(this.game.bedLevel).toFixed(1)}/s</b></div>
        <div><span>ASLEEP</span><b>${sleepRate(this.game.bedLevel).toFixed(1)}/s</b></div>
        <div><span>LEVEL</span><b>${this.game.bedLevel}</b></div>
        <div><span>NEXT</span><b>${maxed ? 'MAX' : bedIncome(this.game.bedLevel + 1).toFixed(1) + '/s'}</b></div>
      </div>
      <div class="panel-actions">
        <button class="primary" data-act="upgrade-bed" ${maxed ? 'disabled' : ''}>${maxed ? 'MAX LEVEL' : `UPGRADE · ${cost}g`}</button>
        <button data-act="toggle-sleep">${this.game.sleeping ? 'WAKE UP' : 'SLEEP'}</button>
      </div>
      <p style="margin:6px 2px 0;font-size:10.5px;color:#9c92a6">Sleeping multiplies gold income, but you cannot build until you wake.</p>`;
  }

  private doorPanel(): string {
    const missing = this.game.doorMax - this.game.doorHp;
    const repair = repairCost(missing);
    const upgrade = doorUpgradeCost(this.game.doorLevel);
    const maxed = this.game.doorLevel >= MAX_LEVEL;
    return `
      <div class="stat-grid">
        <div><span>HP</span><b>${Math.ceil(this.game.doorHp)}</b></div>
        <div><span>MAX</span><b>${this.game.doorMax}</b></div>
        <div><span>LEVEL</span><b>${this.game.doorLevel}</b></div>
        <div><span>NEXT</span><b>${maxed ? 'MAX' : this.game.doorLevel + 1}</b></div>
      </div>
      <div class="panel-actions">
        <button class="primary" data-act="repair-door" ${missing < 1 ? 'disabled' : ''}>
          ${missing < 1 ? 'FULL HP' : `REPAIR · ${repair}g`}
        </button>
        <button data-act="upgrade-door" ${maxed ? 'disabled' : ''}>${maxed ? 'MAX LEVEL' : `UPGRADE · ${upgrade}g`}</button>
      </div>
      <p style="margin:6px 2px 0;font-size:10.5px;color:#9c92a6">If the door breaks, the monsters get in. Everything ends.</p>`;
  }

  private onPanelAction(act: string, data: DOMStringMap): void {
    switch (act) {
      case 'close':
        this.closePanel();
        break;
      case 'build-turret': {
        if (!this.openTile) break;
        if (this.game.buildTurret(this.openTile, data.kind as TurretKind)) {
          const turret = this.game.turretAt(this.openTile);
          if (turret) this.openPanel(this.turretPanel(turret.id), TURRETS[turret.kind].name, `LV ${turret.level}`);
          else this.closePanel();
        } else {
          this.openPanel(this.turretPalette(), 'BUILD TURRET', `WAVE ${this.game.wave}`);
        }
        break;
      }
      case 'build-trap': {
        if (!this.openTile) break;
        if (this.game.buildTrap(this.openTile, data.kind as TrapKind)) {
          const trap = this.game.trapAt(this.openTile);
          if (trap) this.openPanel(this.trapPanel(trap.id), TRAPS[trap.kind].name, `LV ${trap.level}`);
          else this.closePanel();
        } else {
          this.openPanel(this.trapPalette(), 'PLACE TRAP', `WAVE ${this.game.wave}`);
        }
        break;
      }
      case 'upgrade-turret': {
        const id = Number(data.id);
        this.game.upgradeTurret(id);
        const t = this.game.turrets.find((x) => x.id === id);
        if (t) this.openPanel(this.turretPanel(id), TURRETS[t.kind].name, `LV ${t.level}`);
        break;
      }
      case 'sell-turret': {
        this.game.sellTurret(Number(data.id));
        this.closePanel();
        break;
      }
      case 'upgrade-trap': {
        const id = Number(data.id);
        this.game.upgradeTrap(id);
        const t = this.game.traps.find((x) => x.id === id);
        if (t) this.openPanel(this.trapPanel(id), TRAPS[t.kind].name, `LV ${t.level}`);
        break;
      }
      case 'sell-trap':
        this.game.sellTrap(Number(data.id));
        this.closePanel();
        break;
      case 'upgrade-bed':
        this.game.upgradeBed();
        this.openPanel(this.bedPanel(), 'BED', 'LV ' + this.game.bedLevel);
        break;
      case 'toggle-sleep':
        this.game.toggleSleep();
        this.openPanel(this.bedPanel(), 'BED', 'LV ' + this.game.bedLevel);
        break;
      case 'repair-door':
        this.game.repairDoor();
        this.openPanel(this.doorPanel(), 'DOOR', `${Math.ceil(this.game.doorHp)} / ${this.game.doorMax} HP`);
        break;
      case 'upgrade-door':
        this.game.upgradeDoor();
        this.openPanel(this.doorPanel(), 'DOOR', `${Math.ceil(this.game.doorHp)} / ${this.game.doorMax} HP`);
        break;
    }
    this.refresh();
  }

  // ------------------------------------------------------------------ events

  handleEvents(events: GameEvent[]): void {
    for (const event of events) {
      switch (event.type) {
        case 'banner':
          this.queueBanner(event.text, event.sub, event.tone, event.duration ?? 1.8);
          break;
        case 'toast':
          this.toast(event.text, event.tone);
          break;
        case 'sfx':
          // Audio is triggered by the main loop; nothing to do here.
          break;
        case 'waveclear':
          break;
        case 'gameover':
          this.showGameOver(event.wave, event.kills, event.gold);
          break;
      }
    }
  }

  private queueBanner(text: string, sub: string | undefined, tone: string, duration: number): void {
    this.bannerQueue.push({ text, sub, tone, duration });
    if (!this.bannerActive) this.nextBanner();
  }

  private nextBanner(): void {
    const next = this.bannerQueue.shift();
    if (!next) {
      this.bannerActive = false;
      this.bannerEl.classList.remove('show');
      return;
    }
    this.bannerActive = true;
    this.bannerTime = next.duration;
    this.bannerEl.innerHTML = next.text + (next.sub ? `<span class="sub">${next.sub}</span>` : '');
    this.bannerEl.className = `banner show ${next.tone === 'bad' ? 'bad' : ''}`;
  }

  private toast(text: string, tone: string): void {
    const node = document.createElement('div');
    node.className = `toast ${tone}`;
    node.textContent = text;
    this.toastsEl.appendChild(node);
    while (this.toastsEl.children.length > 4) this.toastsEl.firstElementChild?.remove();
    window.setTimeout(() => {
      node.classList.add('out');
      window.setTimeout(() => node.remove(), 320);
    }, 2100);
  }

  // ----------------------------------------------------------------- overlays

  private hide(node: HTMLElement): void {
    node.classList.add('hidden');
  }

  private show(node: HTMLElement): void {
    node.classList.remove('hidden');
  }

  refreshRecord(): void {
    this.bestEl.textContent = `BEST: WAVE ${this.save.bestWave} · KILLS ${this.save.totalKills}`;
  }

  showPause(): void {
    this.show(this.overlayPause);
  }

  hidePause(): void {
    this.hide(this.overlayPause);
  }

  get pausedVisible(): boolean {
    return !this.overlayPause.classList.contains('hidden');
  }

  showTitle(): void {
    this.hide(this.overlayOver);
    this.hide(this.overlayPause);
    this.show(this.overlayStart);
    this.refreshRecord();
  }

  /** Re-opens the death screen, e.g. when a revive was refused. */
  reopenGameOver(): void {
    this.show(this.overlayOver);
  }

  private showGameOver(wave: number, kills: number, gold: number): void {
    const isRecord = wave > this.save.bestWave;
    this.overSub.textContent = isRecord
      ? `New record — you held the door until wave ${wave}.`
      : `The door gave way at wave ${wave}.`;
    this.overStats.innerHTML = `
      <div><span>WAVE REACHED</span><b>${wave}</b></div>
      <div><span>MONSTERS KILLED</span><b>${kills}</b></div>
      <div><span>GOLD EARNED</span><b>${gold}</b></div>
      <div><span>BEST WAVE</span><b>${Math.max(this.save.bestWave, wave)}</b></div>`;
    const canRevive = (this.game.revivesLeft ?? 0) > 0;
    this.reviveBtn.classList.toggle('hidden', !canRevive);
    this.reviveNote.classList.toggle('hidden', !canRevive);
    this.closePanel();
    this.show(this.overlayOver);
    this.refreshRecord();
  }

  updateSoundLabels(): void {
    const label = `SOUND: ${this.save.muted ? 'OFF' : 'ON'}`;
    this.soundBtn.textContent = label;
    this.pauseMuteBtn.textContent = label;
  }

  private refreshAllies(): void {
    this.game.allies.forEach((ally, i) => {
      const btn = this.allyButtons[i];
      if (!btn) return;
      btn.classList.toggle('fallen', ally.fallen);
      const fill = btn.querySelector<HTMLElement>('.hp i');
      if (fill) fill.style.width = `${Math.max(0, (ally.hp / ally.maxHp) * 100)}%`;
      const help = btn.querySelector<HTMLElement>('.help');
      if (ally.fallen) {
        if (!help) {
          const tag = document.createElement('span');
          tag.className = 'help';
          tag.textContent = 'REVIVE';
          btn.querySelector('.meta')?.appendChild(tag);
        } else help.textContent = 'REVIVE';
      } else if (help) {
        help.remove();
      }
    });
  }

  // ------------------------------------------------------------------- frame

  refresh(): void {
    this.refreshAllies();
    this.lastGold = -1;
    this.lastPhaseKey = '';
  }

  tick(dt: number): void {
    const game = this.game;

    this.refreshAllies();

    const goldShown = Math.floor(game.gold);
    if (goldShown !== this.lastGold) {
      this.goldEl.textContent = String(goldShown);
      this.lastGold = goldShown;
    }
    this.incomeEl.textContent = `+${game.incomeRate.toFixed(1)}/s`;

    const phaseKey = `${game.phase}-${game.wave}-${game.sleeping}`;
    if (phaseKey !== this.lastPhaseKey) {
      this.lastPhaseKey = phaseKey;
      this.nightEl.textContent = `NIGHT ${game.wave}`;
      this.btnSleep.classList.toggle('active', game.sleeping);
      this.btnSleep.querySelector('.dock-label')!.textContent = game.sleeping ? 'ASLEEP' : 'SLEEP';
    }

    if (game.phase === 'build') {
      const incoming = waveComposition(game.wave).length;
      this.waveEl.textContent = `WAVE ${game.wave} · ${incoming} INCOMING${isBossWave(game.wave) ? ' · BOSS' : ''}`;
    } else {
      this.waveEl.textContent = `WAVE ${game.wave} · ${game.enemies.length + game.pendingSpawns} LEFT`;
    }
    if (game.phase === 'build') {
      this.phaseEl.textContent = `BUILD ${fmtTime(game.buildTimer)}`;
      this.timerFill.style.width = `${Math.max(0, Math.min(1, game.buildTimer / game.buildDuration)) * 100}%`;
      this.readyTimerEl.textContent = fmtTime(game.buildTimer);
      this.btnReady.disabled = false;
      this.btnReady.querySelector('.dock-label')!.textContent = 'START';
    } else if (game.phase === 'wave') {
      this.phaseEl.textContent = game.enemies.length > 0 ? `FIGHT · ${game.enemies.length} LEFT` : 'INCOMING';
      this.timerFill.style.width = '100%';
      this.readyTimerEl.textContent = 'DEFEND';
      this.btnReady.disabled = true;
      this.btnReady.querySelector('.dock-label')!.textContent = 'FIGHT';
    } else {
      this.phaseEl.textContent = 'NIGHT OVER';
      this.timerFill.style.width = '0%';
      this.btnReady.disabled = true;
    }

    const hpRatio = Math.max(0, game.doorHp / game.doorMax);
    this.doorHpEl.textContent = String(Math.ceil(game.doorHp));
    this.doorMaxEl.textContent = String(game.doorMax);
    this.doorFill.style.width = `${hpRatio * 100}%`;
    this.doorFill.style.background =
      hpRatio > 0.55
        ? 'linear-gradient(90deg,#63d46a,#a6f57a)'
        : hpRatio > 0.25
          ? 'linear-gradient(90deg,#ffb545,#ffd75e)'
          : 'linear-gradient(90deg,#ff3b30,#ff7a5e)';

    this.bedLevelEl.textContent = `LV${game.bedLevel}`;
    this.bedCostEl.textContent = game.bedLevel >= MAX_LEVEL ? 'MAX' : `${bedUpgradeCost(game.bedLevel)}g`;
    this.btnBed.classList.toggle('poor', game.bedLevel < MAX_LEVEL && !game.canAfford(bedUpgradeCost(game.bedLevel)));

    this.doorLevelEl.textContent = `LV${game.doorLevel}`;
    const doorDamaged = game.doorHp < game.doorMax - 0.5;
    if (doorDamaged) {
      this.doorCostEl.textContent = `REPAIR ${repairCost(game.doorMax - game.doorHp)}g`;
      this.btnDoor.classList.toggle('poor', !game.canAfford(repairCost(game.doorMax - game.doorHp)));
    } else {
      this.doorCostEl.textContent = game.doorLevel >= MAX_LEVEL ? 'MAX' : `${doorUpgradeCost(game.doorLevel)}g`;
      this.btnDoor.classList.toggle('poor', game.doorLevel < MAX_LEVEL && !game.canAfford(doorUpgradeCost(game.doorLevel)));
    }

    this.sleepRateEl.textContent = `+${game.incomeRate.toFixed(1)}/s`;

    // Hint line doubles as an onboarding tutorial.
    let hint = '';
    if (game.phase === 'build') {
      if (game.sleeping) hint = 'You earn 2.6× gold while asleep. Tap SLEEP to get up and build.';
      else if (game.turrets.length === 0) hint = 'Tap a glowing slot in your room to build a turret.';
      else if (game.doorHp < game.doorMax * 0.55) hint = 'Your door is nearly broken — repair it before the next wave.';
      else if (game.map.trapSlots.some((tile) => !game.trapAt(tile)) && game.gold >= TRAPS.spikes.cost)
        hint = 'Tap a dashed plate outside the door to place a trap.';
      else if (game.canAfford(doorUpgradeCost(game.doorLevel)) && game.doorLevel < MAX_LEVEL)
        hint = 'Upgrade your door — a stronger door means a longer night.';
    } else if (game.phase === 'wave' && game.pendingSpawns > 0 && game.enemies.length === 0) {
      hint = 'Something is coming through the vents…';
    }
    if (hint !== this.lastHint) {
      this.lastHint = hint;
      this.hintEl.textContent = hint;
      this.hintEl.classList.toggle('hidden', hint === '');
    }

    // Banner timing.
    if (this.bannerActive) {
      this.bannerTime -= dt;
      if (this.bannerTime <= 0) {
        this.bannerActive = false;
        this.bannerEl.classList.remove('show');
        window.setTimeout(() => {
          if (!this.bannerActive) this.nextBanner();
        }, 260);
      }
    }

  }
}
