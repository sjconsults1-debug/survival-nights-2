/**
 * Bottom-sheet panels: the build menu, the upgrade/inspect panel, the Dream
 * Shop and Settings. Everything is wired to real commands on the Match and
 * shows the reason when an action is refused.
 */

import {
  SHOP_ITEMS,
  TOWERS,
  TOWER_ORDER,
  type BuildCategory,
  type ShopItemId,
  type TowerId,
} from '../game/GameConfig';
import type { Match } from '../game/Match';
import type { Cell } from '../game/World';
import type { Building } from '../entities/Building';
import { canAfford, costOf, validatePlacement } from '../systems/BuildingSystem';
import { DEFAULT_SETTINGS, loadSettings, saveSettings, resetProgress, type Settings } from '../systems/SaveSystem';

const CATEGORIES: BuildCategory[] = ['Basics', 'Earn Gold', 'High Tech', 'Cool Tech', 'Workshop'];
const SHOP_CATEGORIES = ['High Tech', 'Cool Tech', 'Workshop'] as const;

type Target =
  | { kind: 'none' }
  | { kind: 'build'; cell: Cell }
  | { kind: 'building'; id: number }
  | { kind: 'bed' }
  | { kind: 'door' };

export interface PanelHooks {
  onToast: (message: string, kind?: 'info' | 'good' | 'bad') => void;
  onSettingsChange: (settings: Settings) => void;
}

export class Panels {
  private target: Target = { kind: 'none' };
  private buildTab: BuildCategory = 'Basics';
  private shopTab: (typeof SHOP_CATEGORIES)[number] = 'High Tech';
  private match: Match | null = null;
  settings: Settings = DEFAULT_SETTINGS;

  private readonly buildPanel: HTMLElement;
  private readonly buildTabs: HTMLElement;
  private readonly buildList: HTMLElement;
  private readonly upgradePanel: HTMLElement;
  private readonly upgradeTitle: HTMLElement;
  private readonly upgradeBody: HTMLElement;
  private readonly shopPanel: HTMLElement;
  private readonly shopTabs: HTMLElement;
  private readonly shopList: HTMLElement;
  private readonly shopShards: HTMLElement;
  private readonly settingsPanel: HTMLElement;

  constructor(
    private readonly doc: Document,
    private readonly hooks: PanelHooks,
  ) {
    this.buildPanel = must(doc, 'panel-build');
    this.buildTabs = must(doc, 'build-tabs');
    this.buildList = must(doc, 'build-list');
    this.upgradePanel = must(doc, 'panel-upgrade');
    this.upgradeTitle = must(doc, 'upgrade-title');
    this.upgradeBody = must(doc, 'upgrade-body');
    this.shopPanel = must(doc, 'panel-shop');
    this.shopTabs = must(doc, 'shop-tabs');
    this.shopList = must(doc, 'shop-list');
    this.shopShards = must(doc, 'shop-shards');
    this.settingsPanel = must(doc, 'panel-settings');

    doc.querySelectorAll<HTMLElement>('[data-close]').forEach((button) => {
      button.addEventListener('click', () => this.closeAll());
    });

    this.buildList.addEventListener('click', (event) => this.onBuildClick(event));
    this.upgradeBody.addEventListener('click', (event) => this.onUpgradeClick(event));
    this.shopList.addEventListener('click', (event) => this.onShopClick(event));

    this.buildTabs.addEventListener('click', (event) => {
      const target = (event.target as HTMLElement).closest('[data-tab]') as HTMLElement | null;
      if (!target) return;
      this.buildTab = target.dataset.tab as BuildCategory;
      this.renderBuild();
    });

    this.shopTabs.addEventListener('click', (event) => {
      const target = (event.target as HTMLElement).closest('[data-shop-tab]') as HTMLElement | null;
      if (!target) return;
      this.shopTab = target.dataset.shopTab as (typeof SHOP_CATEGORIES)[number];
      this.renderShop();
    });

    this.wireSettings();
  }

  setMatch(match: Match): void {
    this.match = match;
  }

  get isOpen(): boolean {
    return [this.buildPanel, this.upgradePanel, this.shopPanel, this.settingsPanel].some(
      (panel) => !panel.classList.contains('hidden'),
    );
  }

  get currentTarget(): Target {
    return this.target;
  }

  closeAll(): void {
    for (const panel of [this.buildPanel, this.upgradePanel, this.shopPanel, this.settingsPanel]) {
      panel.classList.add('hidden');
    }
    this.target = { kind: 'none' };
  }

  // ------------------------------------------------------------------ build

  openBuild(cell: Cell): void {
    if (!this.match) return;
    const room = this.match.world.roomById(this.match.human.roomId);
    if (this.match.world.roomOf(cell.x, cell.y)?.id !== room.id) return;
    if (cell.x === room.bed.x && cell.y === room.bed.y) return;
    if (this.match.human.buildings.some((b) => b.cell.x === cell.x && b.cell.y === cell.y)) return;
    this.closeAll();
    this.target = { kind: 'build', cell };
    this.buildPanel.classList.remove('hidden');
    this.renderBuild();
  }

  private renderBuild(): void {
    const match = this.match;
    if (!match || this.target.kind !== 'build') return;
    const human = match.human;
    this.buildTabs.innerHTML = CATEGORIES.map(
      (category) =>
        `<button class="tab ${category === this.buildTab ? 'active' : ''}" data-tab="${category}" type="button">${category}</button>`,
    ).join('');

    const ids = TOWER_ORDER.filter((id) => TOWERS[id].category === this.buildTab);
    if (ids.length === 0) {
      this.buildList.innerHTML = '<p class="row-note">Nothing in this category yet.</p>';
      return;
    }

    this.buildList.innerHTML = ids
      .map((id) => {
        const def = TOWERS[id];
        const cost = costOf(def);
        const check = validatePlacement(match, human, id, (this.target as { cell: Cell }).cell);
        const affordable = canAfford(human, cost.amount, cost.currency);
        const currencyClass = cost.currency === 'energy' ? 'energy' : '';
        const icon = cost.currency === 'energy' ? 'icon-bolt' : 'icon-coin';
        const level = def.levels[0];
        const stats =
          level.damage > 0
            ? `Damage ${level.damage} · Range ${level.range}`
            : def.description;
        const requirement = !check.ok && check.reason ? `<p class="req">${check.reason}</p>` : '';
        return `
          <div class="build-row" data-row="${id}">
            <div class="build-icon">${initials(def.name)}</div>
            <div class="build-info">
              <h3>${level.name}</h3>
              <p>${stats}</p>
              ${requirement || `<p>${def.description}</p>`}
            </div>
            <button class="buy-btn ${currencyClass}" type="button" data-buy="${id}" ${check.ok && affordable ? '' : 'disabled'}>
              <i class="${icon}"></i>${cost.amount}
            </button>
          </div>`;
      })
      .join('');
  }

  private onBuildClick(event: Event): void {
    const button = (event.target as HTMLElement).closest('[data-buy]') as HTMLElement | null;
    if (!button || !this.match) return;
    const type = button.dataset.buy as TowerId;
    if (this.target.kind !== 'build') return;
    const result = this.match.place(type, this.target.cell);
    this.hooks.onToast(result.ok ? `${TOWERS[type].name} built` : (result.reason ?? 'Cannot build'), result.ok ? 'good' : 'bad');
    if (result.ok) this.closeAll();
    else this.renderBuild();
  }

  // --------------------------------------------------------------- upgrade

  openBuilding(building: Building): void {
    this.closeAll();
    this.target = { kind: 'building', id: building.id };
    this.upgradePanel.classList.remove('hidden');
    this.renderUpgrade();
  }

  openBed(): void {
    this.closeAll();
    this.match?.inspectBed();
    this.target = { kind: 'bed' };
    this.upgradePanel.classList.remove('hidden');
    this.renderUpgrade();
  }

  openDoor(): void {
    this.closeAll();
    this.target = { kind: 'door' };
    this.upgradePanel.classList.remove('hidden');
    this.renderUpgrade();
  }

  private renderUpgrade(): void {
    const match = this.match;
    if (!match) return;
    const human = match.human;

    if (this.target.kind === 'building') {
      const building = human.buildings.find((b) => b.id === (this.target as { id: number }).id);
      if (!building) {
        this.closeAll();
        return;
      }
      this.upgradeTitle.textContent = building.name;
      const stats = building.isTurret
        ? `<div class="stat-line"><span>Damage</span><b>${building.damage}</b></div>
           <div class="stat-line"><span>Range</span><b>${building.range}</b></div>
           <div class="stat-line"><span>Attack speed</span><b>${building.fireRate.toFixed(2)}/s</b></div>`
        : `<div class="stat-line"><span>Effect</span><b>${building.def.description}</b></div>`;
      const currency = building.def.energyCost > 0 ? 'energy' : 'gold';
      const refund = building.refund(currency);
      const next = building.isMaxed
        ? '<p class="row-note">Fully upgraded.</p>'
        : `<button class="buy-btn ${currency === 'energy' ? 'energy' : ''}" type="button" data-upgrade="${building.id}" ${
            building.upgradeCost <= (currency === 'gold' ? human.gold : human.energy) ? '' : 'disabled'
          }><i class="${currency === 'energy' ? 'icon-bolt' : 'icon-coin'}"></i>${building.upgradeCost}</button>`;
      this.upgradeBody.innerHTML = `
        <div class="upgrade-hero">
          <div class="portrait">${initials(building.name)}</div>
          <div><h3>${building.name}</h3><p>Level ${building.level} of ${building.maxLevel}</p></div>
        </div>
        ${stats}
        ${next}
        <button class="wide-btn danger" type="button" data-remove="${building.id}">Remove · refund ${refund} ${currency}</button>
      `;
      return;
    }

    if (this.target.kind === 'bed') {
      const bed = human.bed;
      this.upgradeTitle.textContent = 'Bed';
      const requirement =
        bed.next && human.door.level < bed.requiresDoorLevel
          ? `<p class="row-note req">Requires door level ${bed.requiresDoorLevel}</p>`
          : '';
      this.upgradeBody.innerHTML = `
        <div class="upgrade-hero">
          <div class="portrait">${bed.level}</div>
          <div><h3>${bed.name}</h3><p>Output: ${bed.income} gold/s</p></div>
        </div>
        ${
          bed.isMaxed
            ? '<p class="row-note">This bed cannot be improved further.</p>'
            : `<div class="stat-line"><span>Next: ${bed.next?.name}</span><b>${bed.next?.income}/s</b></div>
               ${requirement}
               <button class="buy-btn" type="button" data-bed-upgrade ${
                 human.canUpgradeBed().ok ? '' : 'disabled'
               }><i class="icon-coin"></i>${bed.upgradeCost}</button>
               <p class="row-note">${human.canUpgradeBed().reason ?? 'Upgrade available'}</p>`
        }
      `;
      return;
    }

    if (this.target.kind === 'door') {
      const door = human.door;
      this.upgradeTitle.textContent = 'Door';
      this.upgradeBody.innerHTML = `
        <div class="upgrade-hero">
          <div class="portrait">${door.level}</div>
          <div><h3>${door.name}</h3><p>${Math.ceil(door.hp)} / ${door.maxHp} HP</p></div>
        </div>
        <div class="stat-line"><span>Next door</span><b>${human.doorUpgradeLabel}</b></div>
        <div class="stat-line"><span>Next max HP</span><b>${human.nextDoorHp()}</b></div>
        ${
          door.maxLevel
            ? '<p class="row-note">Your door cannot be upgraded further.</p>'
            : `<button class="buy-btn" type="button" data-door-upgrade ${
                human.canUpgradeDoor().ok ? '' : 'disabled'
              }><i class="icon-coin"></i>${door.upgradeCost}</button>
               <p class="row-note">${human.canUpgradeDoor().reason ?? 'Door levels unlock better beds'}</p>`
        }
        <p class="row-note">Use the green <b>Fix</b> button whenever the Dream Hunter is at your door.</p>
      `;
      return;
    }
  }

  private onUpgradeClick(event: Event): void {
    if (!this.match) return;
    const target = event.target as HTMLElement;
    const upgrade = target.closest('[data-upgrade]') as HTMLElement | null;
    if (upgrade) {
      const result = this.match.upgradeBuilding(Number(upgrade.dataset.upgrade));
      this.hooks.onToast(result.ok ? (result.message ?? 'Upgraded') : (result.reason ?? 'Cannot upgrade'), result.ok ? 'good' : 'bad');
      this.renderUpgrade();
      return;
    }
    const remove = target.closest('[data-remove]') as HTMLElement | null;
    if (remove) {
      const result = this.match.removeBuilding(Number(remove.dataset.remove));
      this.hooks.onToast(result.ok ? (result.message ?? 'Removed') : (result.reason ?? 'Cannot remove'), result.ok ? 'good' : 'bad');
      if (result.ok) this.closeAll();
      return;
    }
    if (target.closest('[data-bed-upgrade]')) {
      const result = this.match.upgradeBed();
      this.hooks.onToast(result.ok ? (result.message ?? 'Bed upgraded') : (result.reason ?? 'Cannot upgrade'), result.ok ? 'good' : 'bad');
      this.renderUpgrade();
      return;
    }
    if (target.closest('[data-door-upgrade]')) {
      const result = this.match.upgradeDoor();
      this.hooks.onToast(result.ok ? (result.message ?? 'Door upgraded') : (result.reason ?? 'Cannot upgrade'), result.ok ? 'good' : 'bad');
      this.renderUpgrade();
    }
  }

  // ------------------------------------------------------------------- shop

  openShop(): void {
    this.closeAll();
    this.shopPanel.classList.remove('hidden');
    this.renderShop();
  }

  private renderShop(): void {
    const match = this.match;
    if (!match) return;
    const human = match.human;
    this.shopShards.textContent = String(Math.floor(human.shards));
    this.shopTabs.innerHTML = SHOP_CATEGORIES.map(
      (category) =>
        `<button class="tab ${category === this.shopTab ? 'active' : ''}" data-shop-tab="${category}" type="button">${category}</button>`,
    ).join('');

    const items = SHOP_ITEMS.filter((item) => item.category === this.shopTab);
    this.shopList.innerHTML = items
      .map((item) => {
        const owned = human.hasShopItem(item.id);
        return `
          <div class="shop-row" data-item="${item.id}">
            <div class="build-icon">${initials(item.name)}</div>
            <div class="build-info">
              <h3>${item.name}${owned ? ' · owned' : ''}</h3>
              <p>${item.description}</p>
            </div>
            <button class="buy-btn shard ${owned ? 'owned' : ''}" type="button" data-shop-buy="${item.id}" ${
              owned || human.shards < item.price ? 'disabled' : ''
            }>${owned ? 'Owned' : `<i class="icon-shard"></i>${item.price}`}</button>
          </div>`;
      })
      .join('');
    if (items.length === 0) this.shopList.innerHTML = '<p class="row-note">Nothing here yet.</p>';
  }

  private onShopClick(event: Event): void {
    const button = (event.target as HTMLElement).closest('[data-shop-buy]') as HTMLElement | null;
    if (!button || !this.match) return;
    const item = button.dataset.shopBuy as ShopItemId;
    const result = this.match.buyShopItem(item);
    this.hooks.onToast(result.ok ? 'Purchased' : (result.reason ?? 'Cannot buy'), result.ok ? 'good' : 'bad');
    this.renderShop();
  }

  // --------------------------------------------------------------- settings

  private wireSettings(): void {
    this.settings = loadSettings();
    const music = must(this.doc, 'music-range') as HTMLInputElement;
    const sfx = must(this.doc, 'sfx-range') as HTMLInputElement;
    const mute = must(this.doc, 'mute-toggle') as HTMLInputElement;
    const quality = must(this.doc, 'quality-select') as HTMLSelectElement;
    music.value = String(Math.round(this.settings.music * 100));
    sfx.value = String(Math.round(this.settings.sfx * 100));
    mute.checked = this.settings.muted;
    quality.value = this.settings.quality;

    const commit = (): void => {
      this.settings = {
        music: Number(music.value) / 100,
        sfx: Number(sfx.value) / 100,
        muted: mute.checked,
        quality: quality.value as Settings['quality'],
        difficulty: this.settings.difficulty,
      };
      saveSettings(this.settings);
      this.hooks.onSettingsChange(this.settings);
    };
    music.addEventListener('input', commit);
    sfx.addEventListener('input', commit);
    mute.addEventListener('change', commit);
    quality.addEventListener('change', commit);

    must(this.doc, 'btn-fullscreen').addEventListener('click', () => {
      const doc = this.doc as Document & { documentElement: HTMLElement };
      if (doc.fullscreenElement) void doc.exitFullscreen?.();
      else void doc.documentElement.requestFullscreen?.().catch(() => undefined);
    });

    must(this.doc, 'btn-reset').addEventListener('click', () => {
      resetProgress();
      this.settings = { ...DEFAULT_SETTINGS };
      music.value = '50';
      sfx.value = '70';
      mute.checked = false;
      quality.value = 'high';
      this.hooks.onSettingsChange(this.settings);
      this.hooks.onToast('Progress reset', 'info');
    });
  }

  openSettings(): void {
    const wasOpen = !this.settingsPanel.classList.contains('hidden');
    this.closeAll();
    if (!wasOpen) this.settingsPanel.classList.remove('hidden');
  }

  openShopIfHidden(): void {
    if (this.shopPanel.classList.contains('hidden')) this.openShop();
    else this.closeAll();
  }

  closeSettings(): void {
    this.settingsPanel.classList.add('hidden');
  }

  /** Cheap per-frame refresh: only affordability flags change. */
  refresh(): void {
    const match = this.match;
    if (!match || !this.isOpen) return;
    const human = match.human;
    if (!this.buildPanel.classList.contains('hidden')) {
      this.buildList.querySelectorAll<HTMLButtonElement>('[data-buy]').forEach((button) => {
        const type = button.dataset.buy as TowerId;
        const def = TOWERS[type];
        const cost = costOf(def);
        const check =
          this.target.kind === 'build'
            ? validatePlacement(match, human, type, this.target.cell)
            : { ok: false };
        button.disabled = !check.ok || !canAfford(human, cost.amount, cost.currency);
      });
    }
    if (!this.shopPanel.classList.contains('hidden')) {
      this.shopShards.textContent = String(Math.floor(human.shards));
      this.shopList.querySelectorAll<HTMLButtonElement>('[data-shop-buy]').forEach((button) => {
        const id = button.dataset.shopBuy as ShopItemId;
        const item = SHOP_ITEMS.find((entry) => entry.id === id);
        if (!item) return;
        const owned = human.hasShopItem(id);
        button.disabled = owned || human.shards < item.price;
        if (owned) {
          button.textContent = 'Owned';
          button.classList.add('owned');
        }
      });
    }
    if (!this.upgradePanel.classList.contains('hidden')) {
      const bedButton = this.upgradeBody.querySelector<HTMLButtonElement>('[data-bed-upgrade]');
      if (bedButton) bedButton.disabled = !human.canUpgradeBed().ok;
      const doorButton = this.upgradeBody.querySelector<HTMLButtonElement>('[data-door-upgrade]');
      if (doorButton) doorButton.disabled = !human.canUpgradeDoor().ok;
    }
  }
}

function must(doc: Document, id: string): HTMLElement {
  const el = doc.getElementById(id);
  if (!el) throw new Error(`Panel element #${id} is missing`);
  return el as HTMLElement;
}

function initials(name: string): string {
  return name
    .split(' ')
    .map((part) => part[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
}
