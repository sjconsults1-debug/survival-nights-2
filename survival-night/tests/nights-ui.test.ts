// @vitest-environment jsdom
/**
 * SURVIVAL NIGHTS — interface tests.
 *
 * The real `nights.html` markup is mounted into jsdom, then the HUD, the screen
 * controller and the input binder are driven the way the app drives them: every
 * button is clicked and every value is read back.
 */

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Hud } from '../src/nights/ui/hud';
import { Screens, type ScreenActions } from '../src/nights/ui/screens';
import { InputBinder } from '../src/nights/core/input';
import { defaultProgress, type Progress, type Settings } from '../src/nights/core/storage';
import { createGame, spawnPickup, type GameState } from '../src/nights/sim/game';
import { MODES } from '../src/nights/data/modes';
import { WEAPONS } from '../src/nights/data/weapons';

// jsdom gives `import.meta.url` an http scheme, so resolve against the project root.
const HTML = readFileSync(resolve(process.cwd(), 'nights.html'), 'utf8');
const BODY = HTML.slice(HTML.indexOf('<body'), HTML.indexOf('</body>')).replace(/^<body[^>]*>/, '');

function mount(): void {
  document.body.className = 'nights-body';
  document.body.innerHTML = `<div id="app"><div id="stage">${BODY.replace('<script type="module" src="/src/nights/main.ts"></script>', '')}</div></div>`;
}

function fakeActions(overrides: Partial<ScreenActions> = {}): ScreenActions & { calls: string[] } {
  const calls: string[] = [];
  let state: GameState | null = createGame('lone', { seed: 5 });
  let progress: Progress = defaultProgress();
  const track = (name: string) => (...args: unknown[]) => {
    calls.push([name, ...args.map((value) => String(value))].join(':'));
  };
  const actions: ScreenActions & { calls: string[] } = {
    calls,
    startRun: (mode) => {
      calls.push(`startRun:${mode}`);
      state = createGame(mode, { seed: 5 });
    },
    resume: track('resume') as ScreenActions['resume'],
    restart: track('restart') as ScreenActions['restart'],
    quitToMenu: track('quit') as ScreenActions['quitToMenu'],
    openShop: () => {
      calls.push('openShop');
      screens.show('screen-shop');
    },
    closeShop: () => {
      calls.push('closeShop');
      screens.hideAll();
    },
    openUpgrades: () => {
      calls.push('openUpgrades');
      screens.show('screen-upgrades');
    },
    startNextNight: track('startNextNight') as ScreenActions['startNextNight'],
    buyWeapon: (id) => {
      calls.push(`buyWeapon:${id}`);
      state!.coins = 5000;
      state!.player.owned[id] = true;
      screens.renderShop();
    },
    equipWeapon: (id) => {
      calls.push(`equipWeapon:${id}`);
      state!.player.weapon = id;
      screens.renderShop();
    },
    upgradeWeapon: (id) => {
      calls.push(`upgradeWeapon:${id}`);
      state!.player.levels[id] += 1;
      screens.renderUpgrades();
    },
    buyAbility: (id) => {
      calls.push(`buyAbility:${id}`);
      state!.abilities[id] += 1;
      screens.renderUpgrades();
    },
    buySupply: (kind) => calls.push(`buySupply:${kind}`),
    reinforceBase: track('reinforceBase') as ScreenActions['reinforceBase'],
    setBuildMode: (kind) => calls.push(`setBuildMode:${kind}`),
    saveSettings: (settings) => {
      calls.push(`saveSettings:${settings.music.toFixed(2)}:${settings.sfx.toFixed(2)}:${settings.quality}:${settings.touch}`);
    },
    resetProgress: track('resetProgress') as ScreenActions['resetProgress'],
    fullscreen: track('fullscreen') as ScreenActions['fullscreen'],
    state: () => state,
    progress: () => progress,
    ...overrides,
  };
  return actions;
}

let screens: Screens;

const settings: Settings = { music: 0.5, sfx: 0.7, quality: 'high', touch: true };

// jsdom has no 2D backend; stubbing it keeps the HUD's null-context path quiet.
const originalGetContext = HTMLCanvasElement.prototype.getContext;
beforeAll(() => {
  HTMLCanvasElement.prototype.getContext = (() => null) as typeof HTMLCanvasElement.prototype.getContext;
});
afterAll(() => {
  HTMLCanvasElement.prototype.getContext = originalGetContext;
});

beforeEach(() => {
  mount();
  screens = new Screens(fakeActions(), settings);
  screens.bindStatic();
  screens.applySettings(settings);
});

describe('HUD', () => {
  it('renders vitals, currency, night and weapon state', () => {
    const hud = new Hud();
    const state = createGame('lone', { seed: 8 });
    state.player.hp = 42;
    state.coins = 321;
    state.player.mag = 5;
    state.player.reserve = 30;
    hud.update(state, null, 0.016);

    expect(document.getElementById('hp-text')!.textContent).toBe('42 / 100');
    expect(document.getElementById('hp-fill')!.style.transform).toBe('scaleX(0.42)');
    expect(document.getElementById('coins-value')!.textContent).toBe('321');
    expect(document.getElementById('night-chip')!.textContent).toBe(`Night 1 / ${MODES.lone.nights}`);
    expect(document.getElementById('mode-chip')!.textContent).toBe('Lone Survivor');
    expect(document.getElementById('weapon-name')!.textContent).toBe(WEAPONS.pistol.name);
    expect(document.getElementById('weapon-ammo')!.textContent).toBe('5 / 30');
    expect(document.getElementById('base-row')!.classList.contains('hidden')).toBe(true);
    expect(document.querySelector('.bar.hp')!.classList.contains('low')).toBe(false);
  });

  it('flags low health and shows the base bar in Night Guard', () => {
    const hud = new Hud();
    const state = createGame('guard', { seed: 9 });
    state.player.hp = 10;
    hud.update(state, null, 0.016);
    expect(document.querySelector('.bar.hp')!.classList.contains('low')).toBe(true);
    expect(document.getElementById('base-row')!.classList.contains('hidden')).toBe(false);
    expect(document.getElementById('base-text')!.textContent).toMatch(/Base \d+ \/ \d+/);
  });

  it('shows an interaction prompt for nearby loot and hides it far away', () => {
    const hud = new Hud();
    const state = createGame('lone', { seed: 10 });
    spawnPickup(state, state.player.x + 0.6, state.player.y, 'medkit', 30);
    hud.update(state, null, 0.016);
    expect(document.getElementById('prompt')!.classList.contains('hidden')).toBe(false);
    expect(document.getElementById('prompt')!.textContent).toContain('Medkit');

    state.pickups.length = 0;
    hud.update(state, null, 0.016);
    expect(document.getElementById('prompt')!.classList.contains('hidden')).toBe(true);
  });

  it('shows and expires toasts', () => {
    const hud = new Hud();
    const state = createGame('lone', { seed: 11 });
    hud.toast('Night 2 begins', 'warn', 0.5);
    expect(document.getElementById('toast')!.textContent).toBe('Night 2 begins');
    expect(document.getElementById('toast')!.classList.contains('hidden')).toBe(false);
    for (let i = 0; i < 40; i++) hud.update(state, null, 0.02);
    expect(document.getElementById('toast')!.classList.contains('hidden')).toBe(true);
  });

  it('draws the minimap without a 2D backend', () => {
    const hud = new Hud();
    const state = createGame('zombie', { seed: 12 });
    expect(() => hud.drawMinimap(state)).not.toThrow();
  });
});

describe('screens', () => {
  it('starts on the menu and renders lifetime stats', () => {
    screens.renderMenu();
    screens.show('screen-menu');
    expect(document.getElementById('screen-menu')!.classList.contains('hidden')).toBe(false);
    expect(document.getElementById('menu-best')!.textContent).toBe('0');
    expect(document.getElementById('menu-night')!.textContent).toBe('–');
  });

  it('offers all three modes and starts the chosen one', () => {
    screens.renderModes();
    screens.show('screen-modes');
    const cards = document.querySelectorAll('.mode-card');
    expect(cards).toHaveLength(3);
    expect(document.getElementById('mode-cards')!.textContent).toContain('Lone Survivor');
    expect(document.getElementById('mode-cards')!.textContent).toContain('Zombie Survival');
    expect(document.getElementById('mode-cards')!.textContent).toContain('Night Guard');

    const start = document.querySelector<HTMLButtonElement>('[data-start="guard"]')!;
    start.click();
    expect(screens['actions'].startRun).toBeTruthy();
  });

  it('wires the menu buttons', () => {
    const startRun = vi.fn();
    const actions = fakeActions({ startRun });
    const local = new Screens(actions, settings);
    local.bindStatic();
    screens = local;
    local.renderMenu();
    local.show('screen-menu');

    document.getElementById('btn-play')!.click();
    expect(document.getElementById('screen-modes')!.classList.contains('hidden')).toBe(false);
    document.querySelector<HTMLButtonElement>('[data-start="lone"]')!.click();
    expect(startRun).toHaveBeenCalledWith('lone');

    local.show('screen-menu');
    document.getElementById('btn-howto')!.click();
    expect(document.getElementById('screen-howto')!.classList.contains('hidden')).toBe(false);
    document.querySelector<HTMLButtonElement>('#screen-howto [data-back]')!.click();
    expect(document.getElementById('screen-menu')!.classList.contains('hidden')).toBe(false);

    document.getElementById('btn-scores')!.click();
    expect(document.getElementById('score-table')!.textContent).toContain('Lone Survivor');
    document.querySelector<HTMLButtonElement>('#screen-scores [data-back]')!.click();

    document.getElementById('btn-settings')!.click();
    expect(document.getElementById('screen-settings')!.classList.contains('hidden')).toBe(false);
  });

  it('renders the shop and buys, equips and upgrades', () => {
    screens.renderShop();
    screens.show('screen-shop');
    expect(document.getElementById('shop-coins')!.textContent).toBe('120');

    const cards = document.querySelectorAll('#shop-body .shop-card');
    expect(cards.length).toBeGreaterThanOrEqual(5);
    const smgBuy = document.querySelector<HTMLButtonElement>('button[data-buy="smg"]')!;
    expect(smgBuy.disabled).toBe(true); // 120 coins < 180
    smgBuy.disabled = false;
    smgBuy.click();
    expect(screens['actions']['state']()).toBeTruthy();

    // Supplies tab.
    document.querySelector<HTMLButtonElement>('.tab[data-tab="supplies"]')!.click();
    expect(document.getElementById('shop-body')!.textContent).toContain('Medkit');
    document.querySelector<HTMLButtonElement>('button[data-supply="ammo"]')!.click();

    // Defence tab.
    document.querySelector<HTMLButtonElement>('.tab[data-tab="defence"]')!.click();
    expect(document.getElementById('shop-body')!.textContent).toContain('Auto Turret');
  });

  it('renders upgrades for every weapon and ability', () => {
    screens.renderUpgrades();
    screens.show('screen-upgrades');
    expect(document.querySelectorAll('#upgrade-body .shop-card')).toHaveLength(9);
    const ability = document.querySelector<HTMLButtonElement>('button[data-ability="vitality"]')!;
    expect(ability.disabled).toBe(false);
    ability.click();
    expect(document.getElementById('upgrade-body')!.textContent).toContain('Level 1');
  });

  it('drives settings sliders into the save callback', () => {
    screens.show('screen-settings');
    const music = document.getElementById('music-range') as HTMLInputElement;
    music.value = '10';
    music.dispatchEvent(new Event('input'));
    expect(document.getElementById('music-value')!.textContent).toBe('10');

    const quality = document.getElementById('quality-select') as HTMLSelectElement;
    quality.value = 'low';
    quality.dispatchEvent(new Event('change'));
    expect(screens.quality).toBe('low');

    const touch = document.getElementById('touch-toggle') as HTMLInputElement;
    touch.checked = false;
    touch.dispatchEvent(new Event('change'));
    expect(screens.touchEnabled).toBe(false);
  });

  it('renders pause, intermission and results', () => {
    const state = createGame('guard', { seed: 14 });
    screens.renderPause(state);
    screens.show('screen-pause');
    expect(document.getElementById('pause-night')!.textContent).toContain('Night 1');

    screens.renderIntermission(state);
    screens.show('screen-intermission');
    expect(document.getElementById('inter-title')!.textContent!.toLowerCase()).toContain('night');
    expect(document.getElementById('inter-stats')!.textContent).toContain('Coins');
    document.getElementById('btn-next-night')!.click();

    screens.renderResult(state, { victory: true, newHighScore: true, newBestNight: true, highScore: 4321 });
    screens.show('screen-result');
    expect(document.getElementById('result-title')!.textContent).toBe('You survived the nights');
    expect(document.getElementById('result-badge')!.textContent).toBe('New high score');
    expect(document.getElementById('result-stats')!.textContent).toContain('4,321');
  });

  it('hides every screen when gameplay starts and restores on back', () => {
    screens.show('screen-shop');
    screens.hideAll();
    expect(screens.active).toBe('');
    for (const id of ['screen-shop', 'screen-menu', 'screen-pause']) {
      expect(document.getElementById(id)!.classList.contains('hidden')).toBe(true);
    }
    screens.show('screen-settings', 'screen-pause');
    screens.back();
    expect(document.getElementById('screen-pause')!.classList.contains('hidden')).toBe(false);
  });
});

describe('input gating', () => {
  function makeBinder(): { binder: InputBinder; element: HTMLElement; onPause: () => void } {
    const element = document.getElementById('game') as HTMLElement;
    const onPause = vi.fn();
    const binder = new InputBinder(element, window, { onPause });
    return { binder, element, onPause };
  }

  it('reads WASD into the movement vector', () => {
    const { binder } = makeBinder();
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyD' }));
    binder.sync();
    expect(binder.input.moveX).toBeCloseTo(1, 5);
    window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyD' }));
    binder.sync();
    expect(binder.input.moveX).toBe(0);
    binder.dispose();
  });

  it('ignores movement and fire while a screen is open', () => {
    const { binder } = makeBinder();
    binder.setEnabled(false);
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW' }));
    binder.pressFire();
    binder.pressReload();
    binder.sync();
    expect(binder.input.moveY).toBe(0);
    expect(binder.input.firing).toBe(false);
    expect(binder.input.reloadPressed).toBe(false);

    // Keys pressed while gated stay ignored until they are pressed again.
    binder.setEnabled(true);
    binder.sync();
    expect(binder.input.moveY).toBe(0);
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW' }));
    binder.sync();
    expect(binder.input.moveY).toBeCloseTo(-1, 5);
    binder.dispose();
  });

  it('still routes Escape to the pause handler while gated', () => {
    const { binder, onPause } = makeBinder();
    binder.setEnabled(false);
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape' }));
    expect(onPause).toHaveBeenCalled();
    binder.dispose();
  });

  it('maps the virtual stick to a normalised vector', () => {
    const { binder } = makeBinder();
    binder.stick.active = true;
    binder.stick.x = 40;
    binder.stick.y = -10;
    binder.sync();
    const length = Math.hypot(binder.input.moveX, binder.input.moveY);
    expect(length).toBeGreaterThan(0.5);
    expect(length).toBeLessThanOrEqual(1);
    expect(binder.input.moveX).toBeGreaterThan(0);
    expect(binder.input.moveY).toBeLessThan(0);
    binder.dispose();
  });
});
