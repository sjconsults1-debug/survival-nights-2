/**
 * Every non-gameplay screen: loading, menu, mode select, how-to-play, settings,
 * shop, upgrades, pause, intermission, results and high scores.
 *
 * The screens are pure DOM and talk to the rest of the game through the
 * `ScreenActions` callbacks the app hands in, so nothing here can reach into the
 * simulation by accident.
 */

import {
  ABILITIES,
  ABILITY_ORDER,
  MODES,
  MODE_ORDER,
  STRUCTURE_ORDER,
  STRUCTURES,
  SUPPLIES_TO_WIN,
  SUPPLY_PRICES,
  abilityCost,
  type AbilityId,
  type StructureId,
  type SupplyKind,
} from '../data/modes';
import { MAX_LEVEL, WEAPONS, WEAPON_ORDER, upgradePrice, weaponStats, type WeaponId } from '../data/weapons';
import { abilityEffects } from '../data/modes';
import type { ModeId, Progress, Settings } from '../core/storage';
import { scoreOf, type GameState } from '../sim/game';

export type ShopTab = 'weapons' | 'supplies' | 'defence';

export interface ScreenActions {
  startRun(mode: ModeId): void;
  resume(): void;
  restart(): void;
  quitToMenu(): void;
  openShop(): void;
  closeShop(): void;
  openUpgrades(): void;
  startNextNight(): void;
  buyWeapon(id: WeaponId): void;
  equipWeapon(id: WeaponId): void;
  upgradeWeapon(id: WeaponId): void;
  buyAbility(id: AbilityId): void;
  buySupply(kind: SupplyKind): void;
  reinforceBase(): void;
  setBuildMode(kind: StructureId | null): void;
  saveSettings(settings: Settings): void;
  resetProgress(): void;
  fullscreen(): void;
  state(): GameState | null;
  progress(): Progress;
}

const fmt = (value: number): string => Math.round(value).toLocaleString('en-US');

const el = <T extends HTMLElement>(id: string): T => {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Missing screen element #${id}`);
  return node as T;
};

const ALL_SCREENS = [
  'screen-loading',
  'screen-menu',
  'screen-modes',
  'screen-howto',
  'screen-settings',
  'screen-scores',
  'screen-shop',
  'screen-upgrades',
  'screen-pause',
  'screen-intermission',
  'screen-result',
];

export class Screens {
  private readonly actions: ScreenActions;
  private current = 'screen-loading';
  /** Where "back" returns to for how-to/settings/scores. */
  private backTo = 'screen-menu';
  private shopTab: ShopTab = 'weapons';
  private settings: Settings;
  private boundOnce = false;

  constructor(actions: ScreenActions, settings: Settings) {
    this.actions = actions;
    this.settings = settings;
  }

  get active(): string | null {
    return this.current;
  }

  show(id: string, backTo?: string): void {
    if (backTo) this.backTo = backTo;
    this.current = id;
    for (const screen of ALL_SCREENS) {
      el(screen).classList.toggle('hidden', screen !== id);
    }
    if (id === 'screen-shop') this.renderShop();
    if (id === 'screen-upgrades') this.renderUpgrades();
  }

  hideAll(): void {
    this.current = '';
    for (const screen of ALL_SCREENS) el(screen).classList.add('hidden');
  }

  back(): void {
    const target = this.backTo === 'screen-pause' ? 'screen-pause' : 'screen-menu';
    this.show(target);
  }

  // --------------------------------------------------------------- loading

  setLoading(fraction: number, note: string): void {
    el<HTMLElement>('load-fill').style.width = `${Math.round(Math.min(1, Math.max(0.03, fraction)) * 100)}%`;
    el('load-note').textContent = note;
  }

  // ------------------------------------------------------------------ menu

  renderMenu(): void {
    const progress = this.actions.progress();
    const best = Math.max(...MODE_ORDER.map((mode) => progress.highScores[mode]));
    const bestNight = Math.max(...MODE_ORDER.map((mode) => progress.bestNight[mode]));
    el('menu-best').textContent = fmt(best);
    el('menu-night').textContent = bestNight > 0 ? String(bestNight) : '–';
    el('menu-kills').textContent = fmt(progress.kills);
  }

  renderModes(): void {
    const progress = this.actions.progress();
    el('mode-cards').innerHTML = MODE_ORDER.map((mode) => {
      const def = MODES[mode];
      const bullets = def.bullets.map((line) => `<li>${line}</li>`).join('');
      return `
        <article class="mode-card" style="--accent:${def.accent}">
          <h3>${def.title}</h3>
          <p class="tagline">${def.tagline}</p>
          <p>${def.brief}</p>
          <ul>${bullets}</ul>
          <div class="best">High score <b>${fmt(progress.highScores[mode])}</b> · best night <b>${progress.bestNight[mode] || '–'}</b></div>
          <footer>
            <button class="big-btn" type="button" data-start="${mode}">Start</button>
          </footer>
        </article>`;
    }).join('');
    for (const button of el('mode-cards').querySelectorAll<HTMLButtonElement>('[data-start]')) {
      button.addEventListener('click', () => {
        const mode = button.dataset.start as ModeId;
        this.actions.startRun(mode);
      });
    }
  }

  renderScores(): void {
    const progress = this.actions.progress();
    el('score-table').innerHTML = `
      ${MODE_ORDER.map(
        (mode) => `
        <div class="score-row">
          <div><small>Mode</small><br /><b>${MODES[mode].title}</b></div>
          <div><small>High score</small><br /><b>${fmt(progress.highScores[mode])}</b></div>
          <div><small>Best night</small><br /><b>${progress.bestNight[mode] || '–'}</b></div>
        </div>`,
      ).join('')}
      <div class="score-row">
        <div><small>Runs played</small><br /><b>${fmt(progress.runs)}</b></div>
        <div><small>Total kills</small><br /><b>${fmt(progress.kills)}</b></div>
        <div><small>Saved</small><br /><b>local</b></div>
      </div>`;
  }

  // ---------------------------------------------------------------- settings

  applySettings(settings: Settings): void {
    this.settings = settings;
    el<HTMLInputElement>('music-range').value = String(Math.round(settings.music * 100));
    el<HTMLInputElement>('sfx-range').value = String(Math.round(settings.sfx * 100));
    el('music-value').textContent = String(Math.round(settings.music * 100));
    el('sfx-value').textContent = String(Math.round(settings.sfx * 100));
    el<HTMLSelectElement>('quality-select').value = settings.quality;
    el<HTMLInputElement>('touch-toggle').checked = settings.touch;
  }

  get touchEnabled(): boolean {
    return this.settings.touch;
  }

  get quality(): 'high' | 'low' {
    return this.settings.quality;
  }

  // ------------------------------------------------------------------- shop

  setShopTab(tab: ShopTab): void {
    this.shopTab = tab;
    for (const button of el('shop-tabs').querySelectorAll<HTMLButtonElement>('.tab')) {
      button.classList.toggle('active', button.dataset.tab === tab);
    }
    this.renderShop();
  }

  renderShop(): void {
    const state = this.actions.state();
    if (!state) return;
    const p = state.player;
    el('shop-coins').textContent = fmt(state.coins);
    el('upgrade-coins').textContent = fmt(state.coins);

    if (this.shopTab === 'weapons') {
      el('shop-body').innerHTML = WEAPON_ORDER.map((id) => this.weaponCard(id)).join('');
      for (const button of el('shop-body').querySelectorAll<HTMLButtonElement>('button[data-buy]')) {
        button.addEventListener('click', () => this.actions.buyWeapon(button.dataset.buy as WeaponId));
      }
      for (const button of el('shop-body').querySelectorAll<HTMLButtonElement>('button[data-equip]')) {
        button.addEventListener('click', () => this.actions.equipWeapon(button.dataset.equip as WeaponId));
      }
      return;
    }

    if (this.shopTab === 'supplies') {
      const medkitNote = p.hp >= p.maxHp ? 'Health is full' : `Heals 40 · now ${Math.ceil(p.hp)} / ${Math.round(p.maxHp)}`;
      const ammoNote = `${p.reserve} rounds in reserve`;
      el('shop-body').innerHTML = `
        <article class="shop-card">
          <header><h4>Medkit</h4><span class="price">${SUPPLY_PRICES.medkit} ◉</span></header>
          <p>Field dressing. Restores 40 health instantly.</p>
          <div class="stats"><span>${medkitNote}</span></div>
          <button class="mini-btn primary" data-supply="medkit" type="button" ${state.coins < SUPPLY_PRICES.medkit || p.hp >= p.maxHp ? 'disabled' : ''}>Buy medkit</button>
        </article>
        <article class="shop-card">
          <header><h4>Ammo crate</h4><span class="price">${SUPPLY_PRICES.ammo} ◉</span></header>
          <p>60 rounds for the weapon you are carrying.</p>
          <div class="stats"><span>${ammoNote}</span></div>
          <button class="mini-btn primary" data-supply="ammo" type="button" ${state.coins < SUPPLY_PRICES.ammo ? 'disabled' : ''}>Buy ammo</button>
        </article>`;
      for (const button of el('shop-body').querySelectorAll<HTMLButtonElement>('button[data-supply]')) {
        button.addEventListener('click', () => this.actions.buySupply(button.dataset.supply as SupplyKind));
      }
      return;
    }

    // Defence tab
    const cards = STRUCTURE_ORDER.map((id) => {
      const def = STRUCTURES[id];
      const details =
        id === 'turret'
          ? `${def.damage} damage · ${def.range} tiles · auto-fires`
          : id === 'spikes'
            ? `${def.contactDamage} contact damage · slows`
            : `${def.hp} HP wall · slows attackers`;
      const affordable = state.coins >= def.price;
      return `
        <article class="shop-card">
          <header><h4>${def.name}</h4><span class="price">${def.price} ◉</span></header>
          <p>${def.blurb}</p>
          <div class="stats"><span>${details}</span><span><b>${def.hp}</b> HP</span></div>
          <button class="mini-btn primary" data-build="${id}" type="button" ${affordable ? '' : 'disabled'}>Place (${def.price} ◉)</button>
        </article>`;
    }).join('');

    const base = state.base;
    const baseCard = base
      ? (() => {
          const price = 150 + base.upgrades * 120;
          return `
        <article class="shop-card">
          <header><h4>Reinforce generator</h4><span class="price">${price} ◉</span></header>
          <p>+200 maximum HP and a 300 point repair. Five upgrades available.</p>
          <div class="stats"><span>Integrity <b>${Math.ceil(base.hp)} / ${Math.round(base.maxHp)}</b></span><span>Level <b>${base.upgrades} / 5</b></span></div>
          <button class="mini-btn primary" data-reinforce type="button" ${base.upgrades >= 5 || state.coins < price ? 'disabled' : ''}>Reinforce</button>
        </article>`;
        })()
      : '';

    el('shop-body').innerHTML = cards + baseCard;
    for (const button of el('shop-body').querySelectorAll<HTMLButtonElement>('button[data-build]')) {
      button.addEventListener('click', () => this.actions.setBuildMode(button.dataset.build as StructureId));
    }
    const reinforce = el('shop-body').querySelector<HTMLButtonElement>('button[data-reinforce]');
    reinforce?.addEventListener('click', () => this.actions.reinforceBase());
  }

  private weaponCard(id: WeaponId): string {
    const state = this.actions.state();
    const def = WEAPONS[id];
    const p = state?.player;
    const owned = Boolean(p?.owned[id]);
    const equipped = p?.weapon === id;
    const level = p?.levels[id] ?? 1;
    const stats = weaponStats(id, level, state ? abilityEffects(state.abilities).damage : 0);
    const priceLabel = owned ? 'Owned' : `${def.price} ◉`;
    const action = owned
      ? `<button class="mini-btn ${equipped ? '' : 'primary'}" data-equip="${id}" type="button" ${equipped ? 'disabled' : ''}>${equipped ? 'Equipped' : 'Equip'}</button>`
      : `<button class="mini-btn primary" data-buy="${id}" type="button" ${state && state.coins >= def.price ? '' : 'disabled'}>Buy</button>`;
    return `
      <article class="shop-card ${equipped ? 'equipped' : ''} ${owned ? '' : 'locked'}">
        <header><h4>${def.name}</h4><span class="price">${priceLabel}</span></header>
        <p>${def.blurb}</p>
        <div class="stats">
          <span>DMG <b>${Math.round(stats.damage)}</b></span>
          <span>RNG <b>${stats.range.toFixed(1)}</b></span>
          <span>MAG <b>${stats.magSize}</b></span>
          <span>ROF <b>${stats.fireRate.toFixed(1)}</b>/s</span>
        </div>
        <div class="pips">${Array.from({ length: MAX_LEVEL }, (_, index) => `<span class="pip ${owned && index < level ? 'on' : ''}"></span>`).join('')}</div>
        ${action}
      </article>`;
  }

  // --------------------------------------------------------------- upgrades

  renderUpgrades(): void {
    const state = this.actions.state();
    if (!state) return;
    el('shop-coins').textContent = fmt(state.coins);
    el('upgrade-coins').textContent = fmt(state.coins);
    const p = state.player;

    const weapons = WEAPON_ORDER.map((id) => {
      const def = WEAPONS[id];
      const owned = p.owned[id];
      const level = p.levels[id];
      const price = upgradePrice(def, level);
      const maxed = level >= MAX_LEVEL;
      const current = weaponStats(id, level, abilityEffects(state.abilities).damage);
      const next = weaponStats(id, Math.min(MAX_LEVEL, level + 1), abilityEffects(state.abilities).damage);
      return `
        <article class="shop-card ${owned ? '' : 'locked'}">
          <header><h4>${def.name}</h4><span class="price">${maxed ? 'MAX' : `${price} ◉`}</span></header>
          <p>Level ${level} of ${MAX_LEVEL}${owned ? '' : ' · buy this weapon in the shop first'}</p>
          <div class="stats">
            <span>DMG <b>${Math.round(current.damage)}</b>${maxed ? '' : ` → <b>${Math.round(next.damage)}</b>`}</span>
            <span>RNG <b>${current.range.toFixed(1)}</b>${maxed ? '' : ` → <b>${next.range.toFixed(1)}</b>`}</span>
          </div>
          <div class="pips">${Array.from({ length: MAX_LEVEL }, (_, index) => `<span class="pip ${index < level ? 'on' : ''}"></span>`).join('')}</div>
          <button class="mini-btn primary" data-upgrade="${id}" type="button" ${
            !owned || maxed || state.coins < price ? 'disabled' : ''
          }>${maxed ? 'Max level' : `Upgrade · ${price} ◉`}</button>
        </article>`;
    }).join('');

    const abilities = ABILITY_ORDER.map((id) => {
      const def = ABILITIES[id];
      const level = state.abilities[id] ?? 0;
      const price = abilityCost(def, level);
      const maxed = level >= def.maxLevel;
      return `
        <article class="shop-card">
          <header><h4>${def.name}</h4><span class="price">${maxed ? 'MAX' : `${price} ◉`}</span></header>
          <p>${def.blurb}</p>
          <div class="stats"><span>Level <b>${level}</b> / ${def.maxLevel}</span><span>${def.perLevel}</span></div>
          <div class="pips">${Array.from({ length: def.maxLevel }, (_, index) => `<span class="pip ${index < level ? 'on' : ''}"></span>`).join('')}</div>
          <button class="mini-btn primary" data-ability="${id}" type="button" ${
            maxed || state.coins < price ? 'disabled' : ''
          }>${maxed ? 'Maxed out' : `Upgrade · ${price} ◉`}</button>
        </article>`;
    }).join('');

    el('upgrade-body').innerHTML = weapons + abilities;
    for (const button of el('upgrade-body').querySelectorAll<HTMLButtonElement>('button[data-upgrade]')) {
      button.addEventListener('click', () => this.actions.upgradeWeapon(button.dataset.upgrade as WeaponId));
    }
    for (const button of el('upgrade-body').querySelectorAll<HTMLButtonElement>('button[data-ability]')) {
      button.addEventListener('click', () => this.actions.buyAbility(button.dataset.ability as AbilityId));
    }
  }

  // ---------------------------------------------------------- pause/results

  renderPause(state: GameState): void {
    el('pause-night').textContent =
      state.mode === 'zombie' ? `Cycle ${state.night} · ${state.nightPhase}` : `Night ${state.night} / ${MODES[state.mode].nights}`;
  }

  renderIntermission(state: GameState): void {
    const def = MODES[state.mode];
    el('inter-title').textContent = state.night > 1 ? `Night ${state.night - 1} cleared` : 'Night cleared';
    el('inter-night').textContent = `Next: night ${state.night}`;
    el('inter-text').textContent =
      state.mode === 'zombie'
        ? `Dawn is here. You have ${Math.ceil(state.cycleTimer)} seconds of daylight to loot before the next wave. ${state.supplies} / ${SUPPLIES_TO_WIN} supplies recovered.`
        : `You have a moment to patch up and spend ${fmt(state.coins)} coins before the horde returns.`;
    el('inter-stats').innerHTML = `
      <div><small>Night</small><b>${state.night} / ${def.nights}</b></div>
      <div><small>Coins</small><b>${fmt(state.coins)}</b></div>
      <div><small>Score</small><b>${fmt(scoreOf(state))}</b></div>
      <div><small>Health</small><b>${Math.ceil(state.player.hp)} / ${Math.round(state.player.maxHp)}</b></div>`;
  }

  renderResult(
    state: GameState,
    info: { victory: boolean; newHighScore: boolean; newBestNight: boolean; highScore: number },
  ): void {
    el('result-title').textContent = info.victory ? 'You survived the nights' : 'You died';
    el('result-reason').textContent = state.phaseReason;
    const badge = el('result-badge');
    const newRecord = info.newHighScore || info.newBestNight;
    badge.classList.toggle('hidden', !newRecord);
    badge.textContent = info.newHighScore ? 'New high score' : 'New best night';
    el('result-stats').innerHTML = `
      <div><small>Mode</small><b>${MODES[state.mode].title}</b></div>
      <div><small>Score</small><b>${fmt(scoreOf(state))}</b></div>
      <div><small>High score</small><b>${fmt(info.highScore)}</b></div>
      <div><small>Night reached</small><b>${state.night}</b></div>
      <div><small>Kills</small><b>${fmt(state.kills)}</b></div>
      <div><small>Coins left</small><b>${fmt(state.coins)}</b></div>`;
  }

  // ------------------------------------------------------------------ wiring

  /** Binds every static button once. Dynamic cards bind themselves on render. */
  bindStatic(): void {
    if (this.boundOnce) return;
    this.boundOnce = true;

    const click = (id: string, fn: () => void): void => {
      el(id).addEventListener('click', () => fn());
    };

    click('btn-play', () => {
      this.renderModes();
      this.show('screen-modes');
    });
    click('btn-howto', () => this.show('screen-howto', 'screen-menu'));
    click('btn-scores', () => {
      this.renderScores();
      this.show('screen-scores', 'screen-menu');
    });
    click('btn-settings', () => this.show('screen-settings', this.current === 'screen-pause' ? 'screen-pause' : 'screen-menu'));

    for (const button of document.querySelectorAll<HTMLButtonElement>('[data-goto]')) {
      button.addEventListener('click', () => this.show(button.dataset.goto as string));
    }
    for (const button of document.querySelectorAll<HTMLButtonElement>('[data-back]')) {
      button.addEventListener('click', () => this.back());
    }
    for (const button of document.querySelectorAll<HTMLButtonElement>('[data-close-shop]')) {
      button.addEventListener('click', () => this.actions.closeShop());
    }

    // Menu goes back to the mode picker so the player can swap modes quickly.
    click('btn-resume', () => this.actions.resume());
    click('btn-pause-shop', () => this.actions.openShop());
    click('btn-pause-upgrades', () => this.actions.openUpgrades());
    click('btn-pause-settings', () => this.show('screen-settings', 'screen-pause'));
    click('btn-pause-restart', () => this.actions.restart());
    click('btn-pause-quit', () => this.actions.quitToMenu());
    click('btn-inter-shop', () => this.actions.openShop());
    click('btn-inter-upgrades', () => this.actions.openUpgrades());
    click('btn-next-night', () => this.actions.startNextNight());
    click('btn-result-restart', () => this.actions.restart());
    click('btn-result-menu', () => this.actions.quitToMenu());

    for (const button of el('shop-tabs').querySelectorAll<HTMLButtonElement>('.tab')) {
      button.addEventListener('click', () => this.setShopTab(button.dataset.tab as ShopTab));
    }

    // Settings controls.
    const music = el<HTMLInputElement>('music-range');
    const sfx = el<HTMLInputElement>('sfx-range');
    const quality = el<HTMLSelectElement>('quality-select');
    const touch = el<HTMLInputElement>('touch-toggle');
    const push = (): void => {
      const next: Settings = {
        ...this.settings,
        music: Number(music.value) / 100,
        sfx: Number(sfx.value) / 100,
        quality: quality.value === 'low' ? 'low' : 'high',
        touch: touch.checked,
      };
      el('music-value').textContent = music.value;
      el('sfx-value').textContent = sfx.value;
      this.settings = next;
      this.actions.saveSettings(next);
    };
    music.addEventListener('input', push);
    sfx.addEventListener('input', push);
    quality.addEventListener('change', push);
    touch.addEventListener('change', push);

    click('btn-fullscreen', () => this.actions.fullscreen());
    click('btn-reset', () => {
      const confirmed = typeof window.confirm === 'function' ? window.confirm('Erase all high scores and settings?') : true;
      if (!confirmed) return;
      this.actions.resetProgress();
      el('settings-note').textContent = 'Progress reset. Fresh city, fresh nightmares.';
    });
  }
}
