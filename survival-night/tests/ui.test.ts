// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Match } from '../src/game/Match';
import { Enemy } from '../src/entities/Enemy';
import { Hud } from '../src/ui/Hud';
import { Panels } from '../src/ui/Panels';
import { Screens } from '../src/ui/Screens';

function loadPage(): void {
  const html = readFileSync('index.html', 'utf8');
  const body = html.slice(html.indexOf('<body>') + 6, html.indexOf('</body>'));
  document.body.innerHTML = body;
}

const click = (el: Element | null): void => {
  if (!el) throw new Error('element to click is missing');
  el.dispatchEvent(new MouseEvent('click', { bubbles: true }));
};

function freeCell(match: Match): { x: number; y: number } {
  const room = match.world.roomById(match.human.roomId);
  const cell = match.world
    .roomCells(room)
    .find(
      (c) =>
        !(c.x === room.bed.x && c.y === room.bed.y) &&
        !match.human.buildings.some((b) => b.cell.x === c.x && b.cell.y === c.y),
    );
  if (!cell) throw new Error('no free cell');
  return { x: cell.x, y: cell.y };
}

/** A tiny fake 2D context so canvas-drawing UI code runs under jsdom. */
function fakeContext(): Record<string, unknown> {
  const calls: string[] = [];
  const noop = (name: string) => () => calls.push(name);
  const ctx = {
    calls,
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    globalAlpha: 1,
    font: '',
    textAlign: 'center',
    textBaseline: 'middle',
    clearRect: noop('clearRect'),
    fillRect: noop('fillRect'),
    strokeRect: noop('strokeRect'),
    beginPath: noop('beginPath'),
    closePath: noop('closePath'),
    moveTo: noop('moveTo'),
    lineTo: noop('lineTo'),
    quadraticCurveTo: noop('quadraticCurveTo'),
    arc: noop('arc'),
    fill: noop('fill'),
    stroke: noop('stroke'),
    fillText: noop('fillText'),
    createLinearGradient: () => ({ addColorStop: noop('addColorStop') }),
    createRadialGradient: () => ({ addColorStop: noop('addColorStop') }),
  };
  return ctx;
}

beforeEach(() => {
  loadPage();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => fakeContext() as never);
});

describe('HUD', () => {
  it('shows currencies, roster, mission and action states', () => {
    const match = new Match();
    const hud = new Hud(document);
    hud.setVisible(true);
    hud.sync(match);

    expect(document.getElementById('gold-value')?.textContent).toBe(String(match.human.gold));
    expect(document.querySelectorAll('#roster .roster-slot')).toHaveLength(6);
    expect(document.querySelector('#roster .roster-slot.you')).not.toBeNull();
    // every portrait actually drew something
    const portrait = (HTMLCanvasElement.prototype.getContext as unknown as { mock: { results: { value: { calls: string[] } }[] } })
      .mock.results[0].value;
    expect(portrait.calls.length).toBeGreaterThan(5);
    expect(document.getElementById('mission-status')?.textContent).toBe('Undone');
    expect(document.getElementById('mission-text')?.textContent).toBeTruthy();

    // top bar / actions become visible with the match
    expect(document.getElementById('top-bar')?.classList.contains('hidden')).toBe(false);
    expect(document.getElementById('actions')?.classList.contains('hidden')).toBe(false);

    // full door -> Fix is disabled; the shield starts ready
    const fix = document.getElementById('btn-fix') as HTMLButtonElement;
    const shield = document.getElementById('btn-shield') as HTMLButtonElement;
    expect(fix.disabled).toBe(true);
    expect(shield.disabled).toBe(false);
    expect(document.getElementById('shield-note')?.textContent).toBe('Ready');

    match.human.door.hp = 200;
    hud.sync(match);
    expect(fix.disabled).toBe(false);
  });

  it('shows player health and reacts to damage', () => {
    const match = new Match();
    const hud = new Hud(document);
    hud.setVisible(true);
    hud.sync(match);
    const vitals = document.getElementById('vitals') as HTMLElement;
    const fill = document.getElementById('vitals-fill') as HTMLElement;
    const value = document.getElementById('vitals-value') as HTMLElement;
    expect(vitals.classList.contains('hidden')).toBe(false);
    expect(fill.style.width).toBe('100%');
    expect(value.textContent).toBe('100');

    match.human.health = 25;
    hud.sync(match);
    expect(fill.style.width).toBe('25%');
    expect(value.textContent).toBe('25');
    expect(vitals.classList.contains('low')).toBe(true);

    match.human.health = 100;
    hud.sync(match);
    expect(fill.style.width).toBe('100%');
    expect(vitals.classList.contains('low')).toBe(false);
  });

  it('marks eliminated survivors with a cross and tracks the horde target', () => {
    const match = new Match();
    const hud = new Hud(document);
    hud.sync(match);
    match.eliminate(match.players[1], 'test');
    const enemy = new Enemy({ id: 'walker', night: 1, x: match.portal.x + 0.5, y: match.portal.y + 0.5 });
    enemy.state = 'hunting';
    enemy.targetIndex = 2;
    match.enemies.push(enemy);
    hud.sync(match);
    const slots = document.querySelectorAll('#roster .roster-slot');
    expect(slots[1].classList.contains('dead')).toBe(true);
    expect(slots[2].classList.contains('targeted')).toBe(true);
  });

  it('renders notifications and the countdown', () => {
    const match = new Match();
    const hud = new Hud(document);
    match.notify('The dead have entered the mansion', 'danger');
    hud.sync(match);
    const banners = document.querySelectorAll('#notifications .notification');
    // one banner from match start plus the one just raised
    expect(banners).toHaveLength(2);
    expect(banners[banners.length - 1].textContent).toContain('entered the mansion');
    expect(document.getElementById('countdown')?.classList.contains('hidden')).toBe(false);
    expect(document.getElementById('countdown-value')?.textContent).toBe(String(match.countdown));
  });

  it('wires the shield and fix buttons to the match commands', () => {
    const match = new Match();
    let shields = 0;
    let fixes = 0;
    const hud = new Hud(
      document,
      () => {
        shields += 1;
        match.shield();
      },
      () => {
        fixes += 1;
        match.repair();
      },
    );
    hud.sync(match);
    click(document.getElementById('btn-shield'));
    expect(shields).toBe(1);
    expect(match.human.shieldTimer).toBeGreaterThan(0);
    match.human.door.hp = 100;
    hud.sync(match);
    click(document.getElementById('btn-fix'));
    expect(fixes).toBe(1);
    expect(match.human.repairRemaining).toBeGreaterThan(0);
  });
});

describe('panels', () => {
  it('opens the build menu on a tile and builds with a real cost', () => {
    const match = new Match();
    const toasts: string[] = [];
    const panels = new Panels(document, {
      onToast: (message) => toasts.push(message),
      onSettingsChange: () => undefined,
    });
    panels.setMatch(match);
    const cell = freeCell(match);
    panels.openBuild(cell);
    const panel = document.getElementById('panel-build');
    expect(panel?.classList.contains('hidden')).toBe(false);
    expect(document.querySelectorAll('#build-tabs .tab')).toHaveLength(5);

    const buy = document.querySelector('[data-buy="ballista"]') as HTMLButtonElement;
    expect(buy).not.toBeNull();
    click(buy);
    expect(match.human.buildings).toHaveLength(1);
    expect(match.human.gold).toBe(60 - 8);
    expect(toasts.length).toBe(1);
    expect(panel?.classList.contains('hidden')).toBe(true);
  });

  it('disables build buttons that are unaffordable or locked behind tech', () => {
    const match = new Match();
    const panels = new Panels(document, { onToast: () => undefined, onSettingsChange: () => undefined });
    panels.setMatch(match);
    panels.openBuild(freeCell(match));
    const rows = document.querySelectorAll('#build-list .build-row');
    expect(rows.length).toBeGreaterThan(0);
    const locked = document.querySelector('[data-buy="cannon"]') as HTMLButtonElement | null;
    if (locked) expect(locked.disabled).toBe(true);

    // every tab can be opened and shows either rows or an empty note
    const labels = Array.from(document.querySelectorAll<HTMLElement>('#build-tabs .tab')).map(
      (tab) => tab.textContent,
    );
    expect(labels).toEqual(['Basics', 'Earn Gold', 'High Tech', 'Cool Tech', 'Workshop']);
    for (let index = 0; index < labels.length; index++) {
      click(document.querySelectorAll<HTMLElement>('#build-tabs .tab')[index]);
      const current = document.querySelectorAll<HTMLElement>('#build-tabs .tab')[index];
      expect(current.classList.contains('active')).toBe(true);
      expect(document.querySelector('#build-list')?.textContent).toBeTruthy();
    }
  });

  it('upgrades the door, then the bed, through the inspect panels', () => {
    const match = new Match();
    const panels = new Panels(document, { onToast: () => undefined, onSettingsChange: () => undefined });
    panels.setMatch(match);
    match.human.gold = 400;

    panels.openBed();
    const bedButton = document.querySelector('[data-bed-upgrade]') as HTMLButtonElement;
    expect(bedButton.disabled).toBe(true); // needs door level 2
    expect(document.getElementById('upgrade-body')?.textContent).toMatch(/door level 2/i);

    panels.openDoor();
    click(document.querySelector('[data-door-upgrade]'));
    expect(match.human.door.level).toBe(2);

    panels.openBed();
    click(document.querySelector('[data-bed-upgrade]'));
    expect(match.human.bed.level).toBe(2);
    panels.refresh();
    expect(document.getElementById('upgrade-body')?.textContent).toMatch(/Rusty Cot/);
  });

  it('shows turret stats and removes a building with a refund', () => {
    const match = new Match();
    const panels = new Panels(document, { onToast: () => undefined, onSettingsChange: () => undefined });
    panels.setMatch(match);
    match.human.gold = 300;
    panels.openBuild(freeCell(match));
    click(document.querySelector('[data-buy="ballista"]'));
    const building = match.human.buildings[0];
    panels.openBuilding(building);
    expect(document.getElementById('upgrade-title')?.textContent).toContain('Ballista');
    const goldBefore = match.human.gold;
    click(document.querySelector(`[data-remove="${building.id}"]`));
    expect(match.human.buildings).toHaveLength(0);
    expect(match.human.gold).toBe(goldBefore + 4);
  });

  it('buys dream shop items for shards', () => {
    const match = new Match();
    const panels = new Panels(document, { onToast: () => undefined, onSettingsChange: () => undefined });
    panels.setMatch(match);
    match.human.shards = 500;
    panels.openShop();
    expect(document.querySelectorAll('#shop-tabs .tab').length).toBe(3);
    click(document.querySelector('[data-shop-buy]'));
    expect(match.human.shopItems.size).toBe(1);
    panels.refresh();
    const owned = document.querySelector('.buy-btn.owned');
    expect(owned?.textContent).toBe('Owned');
  });

  it('saves settings changes and exposes every settings control', () => {
    const seen: number[] = [];
    const panels = new Panels(document, {
      onToast: () => undefined,
      onSettingsChange: (settings) => seen.push(settings.music),
    });
    panels.setMatch(new Match());
    panels.openSettings();
    const music = document.getElementById('music-range') as HTMLInputElement;
    music.value = '80';
    music.dispatchEvent(new Event('input'));
    expect(seen).toContain(0.8);
    const quality = document.getElementById('quality-select') as HTMLSelectElement;
    quality.value = 'low';
    quality.dispatchEvent(new Event('change'));
    expect(panels.settings.quality).toBe('low');
    expect(document.getElementById('btn-reset')).not.toBeNull();
    expect(document.getElementById('btn-fullscreen')).not.toBeNull();
    expect(document.querySelector('.settings-note')?.textContent).toMatch(/WASD/);
  });
});

describe('screens', () => {
  it('runs the lobby Ready countdown and starts the match', () => {
    vi.useFakeTimers();
    const started: string[] = [];
    const screens = new Screens({
      onReady: () => started.push('ready'),
      onReplay: () => started.push('replay'),
      onLobby: () => started.push('lobby'),
      onHow: () => started.push('how'),
      onDifficultyChange: () => undefined,
    });
    expect(document.querySelectorAll('#lobby-slots .lobby-slot')).toHaveLength(6);
    const ready = document.getElementById('btn-ready') as HTMLButtonElement;
    click(ready);
    expect(ready.disabled).toBe(true);
    vi.advanceTimersByTime(2600);
    expect(started).toContain('ready');
    expect(document.getElementById('screen-title')?.classList.contains('hidden')).toBe(true);
    vi.useRealTimers();
    screens.hideHow();
  });

  it('shows the how-to card and closes it', () => {
    const screens = new Screens({
      onReady: () => undefined,
      onReplay: () => undefined,
      onLobby: () => undefined,
      onHow: () => undefined,
      onDifficultyChange: () => undefined,
    });
    click(document.getElementById('btn-how'));
    expect(document.getElementById('screen-how')?.classList.contains('hidden')).toBe(false);
    click(document.querySelector('[data-close-screen="screen-how"]'));
    expect(document.getElementById('screen-how')?.classList.contains('hidden')).toBe(true);
    screens.hideHow();
  });

  it('reports victory and defeat with real statistics', () => {
    const match = new Match();
    const screens = new Screens({
      onReady: () => undefined,
      onReplay: () => undefined,
      onLobby: () => undefined,
      onHow: () => undefined,
      onDifficultyChange: () => undefined,
    });
    match.human.totalGoldEarned = 432;
    match.human.buildingsBuilt = 7;
    match.time = 125;
    match.state = 'victory';
    for (const bot of match.players.filter((p) => p.isBot)) match.eliminate(bot, 'test');
    screens.showResult(match);
    expect(document.getElementById('result-title')?.textContent).toBe('You Survived');
    const stats = document.getElementById('result-stats')?.textContent ?? '';
    expect(stats).toContain('2m 05s');
    expect(stats).toContain('432');
    expect(stats).toContain('7');

    const defeat = new Match();
    defeat.eliminate(defeat.human, 'The Dream Hunter found you under the bed.');
    screens.showResult(defeat);
    expect(document.getElementById('result-title')?.textContent).toBe('You Fell');
    expect(document.getElementById('result-sub')?.textContent).toContain('under the bed');
  });

  it('replays and returns to the lobby through buttons', () => {
    const seen: string[] = [];
    const screens = new Screens({
      onReady: () => seen.push('ready'),
      onReplay: () => seen.push('replay'),
      onLobby: () => seen.push('lobby'),
      onHow: () => seen.push('how'),
      onDifficultyChange: () => undefined,
    });
    screens.showResult(new Match());
    click(document.getElementById('btn-replay'));
    expect(seen).toContain('replay');
    screens.showResult(new Match());
    click(document.getElementById('btn-lobby'));
    expect(seen).toContain('lobby');
    expect(screens.isTitleVisible).toBe(true);
  });
});
