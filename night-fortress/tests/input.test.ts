// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { InputManager } from '../src/engine/InputManager';

function makeInput(): { input: InputManager; canvas: HTMLCanvasElement } {
  document.body.innerHTML = `
    <canvas id="scene"></canvas>
    <div id="joystick"><div id="joystick-knob"></div></div>
  `;
  const canvas = document.getElementById('scene') as HTMLCanvasElement;
  const input = new InputManager(
    canvas,
    document.getElementById('joystick'),
    document.getElementById('joystick-knob'),
  );
  return { input, canvas };
}

function key(type: 'keydown' | 'keyup', code: string): void {
  window.dispatchEvent(new KeyboardEvent(type, { code, bubbles: true }));
}

describe('input', () => {
  let input: InputManager;

  beforeEach(() => {
    input?.dispose();
    input = makeInput().input;
  });

  it('maps WASD and the arrow keys to movement axes', () => {
    key('keydown', 'KeyW');
    expect(input.moveAxis()).toEqual({ x: 0, z: 1 });
    key('keyup', 'KeyW');
    key('keydown', 'ArrowDown');
    expect(input.moveAxis()).toEqual({ x: 0, z: -1 });
    key('keyup', 'ArrowDown');
    key('keydown', 'KeyA');
    expect(input.moveAxis()).toEqual({ x: -1, z: 0 });
    key('keyup', 'KeyA');
    key('keydown', 'KeyD');
    expect(input.moveAxis()).toEqual({ x: 1, z: 0 });
    expect(input.moving).toBe(true);
  });

  it('normalises diagonals so movement is not faster on the diagonal', () => {
    key('keydown', 'KeyW');
    key('keydown', 'KeyD');
    const axis = input.moveAxis();
    expect(Math.hypot(axis.x, axis.z)).toBeCloseTo(1, 5);
  });

  it('cancel opposing keys', () => {
    key('keydown', 'KeyW');
    key('keydown', 'KeyS');
    expect(input.moveAxis()).toEqual({ x: 0, z: 0 });
  });

  it('queues one-shot actions exactly once', () => {
    key('keydown', 'Space');
    expect(input.consume('jump')).toBe(true);
    expect(input.consume('jump')).toBe(false);

    key('keydown', 'KeyE');
    expect(input.consume('interact')).toBe(true);
    key('keydown', 'Escape');
    expect(input.consume('pause')).toBe(true);
    key('keydown', 'KeyB');
    expect(input.consume('build')).toBe(true);
  });

  it('ignores auto-repeat for actions but keeps the key held', () => {
    key('keydown', 'KeyW');
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW', repeat: true }));
    expect(input.moveAxis().z).toBe(1);
    expect(input.consume('jump')).toBe(false);
  });

  it('tracks the run modifier', () => {
    expect(input.running).toBe(false);
    key('keydown', 'ShiftLeft');
    expect(input.running).toBe(true);
    key('keyup', 'ShiftLeft');
    expect(input.running).toBe(false);
  });

  it('lets the on-screen buttons queue actions', () => {
    input.press('jump');
    expect(input.consume('jump')).toBe(true);
    input.press('interact');
    input.clearQueued();
    expect(input.consume('interact')).toBe(false);
  });

  it('clears held keys when the window loses focus', () => {
    key('keydown', 'KeyW');
    window.dispatchEvent(new Event('blur'));
    expect(input.moveAxis()).toEqual({ x: 0, z: 0 });
  });

  it('drains accumulated look deltas', () => {
    expect(input.takeLookDelta()).toEqual({ x: 0, y: 0 });
    expect(input.takeZoomDelta()).toBe(0);
  });

  it('removes its listeners on dispose', () => {
    input.dispose();
    key('keydown', 'KeyW');
    expect(input.moveAxis()).toEqual({ x: 0, z: 0 });
  });
});
