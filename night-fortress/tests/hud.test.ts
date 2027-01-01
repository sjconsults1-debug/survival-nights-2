// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { Hud } from '../src/ui/Hud';

const MARKUP = `
  <div id="loading"><p id="loading-status"></p><div id="loading-bar"></div></div>
  <div id="title-screen" class="hidden"></div>
  <div id="pause-screen" class="hidden"></div>
  <div id="hud" class="hidden">
    <span id="health-value"></span>
    <div id="health-fill"></div>
    <span id="rooms-claimed"></span>
    <span id="rooms-total"></span>
    <span id="fps"></span>
    <div id="prompt" class="hidden"><span id="prompt-text"></span></div>
    <div id="toasts"></div>
    <p id="controls-hint"></p>
    <span id="mute-label"></span>
  </div>
  <button id="btn-start" type="button"></button>
`;

function buildHud(): Hud {
  document.body.innerHTML = MARKUP;
  // jsdom in this environment does not always provide rAF; the toast uses it.
  if (!('requestAnimationFrame' in globalThis)) {
    (globalThis as unknown as { requestAnimationFrame: (cb: () => void) => number }).requestAnimationFrame =
      () => 0;
  }
  return new Hud(document);
}

describe('HUD', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('throws a clear error when the page is missing an element', () => {
    document.body.innerHTML = '<div id="loading"></div>';
    expect(() => new Hud(document)).toThrow(/missing from the page/);
  });

  it('shows health and marks the low-health state', () => {
    const hud = buildHud();
    hud.setHealth(100, 100);
    expect(document.getElementById('health-value')?.textContent).toBe('100');
    expect((document.getElementById('health-fill') as HTMLElement).style.width).toBe('100%');
    expect(document.getElementById('health-fill')?.classList.contains('low')).toBe(false);

    hud.setHealth(21.6, 100);
    expect(document.getElementById('health-value')?.textContent).toBe('22');
    expect(document.getElementById('health-fill')?.classList.contains('low')).toBe(true);

    hud.setHealth(-10, 100);
    expect(document.getElementById('health-value')?.textContent).toBe('0');
  });

  it('updates the claimed room counter', () => {
    const hud = buildHud();
    hud.setRooms(2, 4);
    expect(document.getElementById('rooms-claimed')?.textContent).toBe('2');
    expect(document.getElementById('rooms-total')?.textContent).toBe('4');
  });

  it('shows and hides the interaction prompt', () => {
    const hud = buildHud();
    const prompt = document.getElementById('prompt') as HTMLElement;
    hud.setPrompt('Claim the Bunk Room');
    expect(prompt.classList.contains('hidden')).toBe(false);
    expect(document.getElementById('prompt-text')?.textContent).toBe('Claim the Bunk Room');
    hud.setPrompt(null);
    expect(prompt.classList.contains('hidden')).toBe(true);
  });

  it('queues toasts and can clear them', () => {
    const hud = buildHud();
    hud.toast('Claimed the Bunk Room', 'claim');
    const toasts = document.getElementById('toasts') as HTMLElement;
    expect(toasts.children).toHaveLength(1);
    expect(toasts.firstElementChild?.textContent).toBe('Claimed the Bunk Room');
    expect(toasts.firstElementChild?.className).toContain('claim');
    hud.clearToasts();
    expect(toasts.children).toHaveLength(0);
  });

  it('switches screens and the loading status', () => {
    const hud = buildHud();
    hud.hideLoading();
    expect(document.getElementById('loading')?.classList.contains('hidden')).toBe(true);
    hud.showTitle();
    expect(document.getElementById('title-screen')?.classList.contains('hidden')).toBe(false);
    hud.showPause(true);
    expect(document.getElementById('pause-screen')?.classList.contains('hidden')).toBe(false);
    hud.showPause(false);
    expect(document.getElementById('pause-screen')?.classList.contains('hidden')).toBe(true);
    hud.setLoadingStatus('Ready', 1);
    expect(document.getElementById('loading-status')?.textContent).toBe('Ready');
    expect((document.getElementById('loading-bar') as HTMLElement).style.width).toBe('100%');
  });

  it('surfaces fatal errors instead of a black screen', () => {
    const hud = buildHud();
    hud.showLoadingError('WebGL2 is unavailable');
    expect(document.getElementById('loading-status')?.textContent).toBe('WebGL2 is unavailable');
    expect(document.getElementById('loading-status')?.classList.contains('error')).toBe(true);
    expect(document.getElementById('loading')?.classList.contains('hidden')).toBe(false);
  });

  it('wires buttons through its helper', () => {
    const hud = buildHud();
    let clicked = 0;
    hud.on('btn-start', 'click', () => {
      clicked++;
    });
    (document.getElementById('btn-start') as HTMLButtonElement).click();
    expect(clicked).toBe(1);
    // Unknown ids are ignored rather than throwing.
    expect(() => hud.on('btn-missing', 'click', () => undefined)).not.toThrow();
  });

  it('reflects the mute state and hint fading', () => {
    const hud = buildHud();
    hud.setMuted(true);
    expect(document.getElementById('mute-label')?.textContent).toBe('Sound off');
    hud.setMuted(false);
    expect(document.getElementById('mute-label')?.textContent).toBe('Sound on');
    hud.setHintVisible(false);
    expect(document.getElementById('controls-hint')?.classList.contains('faded')).toBe(true);
  });
});
