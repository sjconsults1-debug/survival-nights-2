/**
 * Guards the contract between index.html and the code: every element the HUD
 * and input layer look up must exist, and the page must not need the network.
 */

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const html = readFileSync(resolve(__dirname, '..', 'index.html'), 'utf8');

const REQUIRED_IDS = [
  'scene',
  'loading',
  'loading-status',
  'loading-bar',
  'title-screen',
  'pause-screen',
  'hud',
  'health-value',
  'health-fill',
  'rooms-claimed',
  'rooms-total',
  'fps',
  'prompt',
  'prompt-text',
  'toasts',
  'controls-hint',
  'mute-label',
  'joystick',
  'joystick-knob',
  'touch-jump',
  'touch-interact',
  'btn-start',
  'btn-resume',
  'btn-restart',
  'btn-mute',
];

describe('index.html', () => {
  it.each(REQUIRED_IDS)('has the #%s element', (id) => {
    expect(html).toContain(`id="${id}"`);
  });

  it('loads the module entry point and the stylesheet', () => {
    expect(html).toContain('src="/src/main.ts"');
    expect(html).toContain('href="/src/style.css"');
    expect(html).toContain('type="module"');
  });

  it('has a viewport meta tag for mobile play', () => {
    expect(html).toMatch(/name="viewport"[^>]*width=device-width/);
  });

  it('never pulls remote assets or fonts', () => {
    expect(html).not.toMatch(/https?:\/\//);
  });

  it('labels every interactive button for accessibility', () => {
    const buttons = [...html.matchAll(/<button\b[^>]*>/g)].map((match) => match[0]);
    expect(buttons.length).toBeGreaterThan(3);
    for (const button of buttons) expect(button).toContain('type="button"');
  });

  it('every on-screen button has a wired handler id', () => {
    for (const id of ['btn-start', 'btn-resume', 'btn-restart', 'btn-mute', 'touch-jump', 'touch-interact']) {
      expect(html).toContain(`id="${id}"`);
    }
    const main = readFileSync(resolve(__dirname, '..', 'src', 'main.ts'), 'utf8');
    for (const id of ['btn-start', 'btn-resume', 'btn-restart', 'btn-mute', 'touch-jump', 'touch-interact']) {
      expect(main, `main.ts should handle #${id}`).toContain(id);
    }
  });
});
