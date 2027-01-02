/**
 * Input model.
 *
 * The simulation only ever sees an `InputState`, so keyboard, mouse, gamepad-less
 * touch sticks and scripted tests all drive the game through the same contract.
 * `InputBinder` is the DOM half; it writes into the same struct.
 */

import { normalizeMove } from './math';

export interface InputState {
  /** Movement axis, -1..1 each; length is clamped to 1. */
  moveX: number;
  moveY: number;
  /** Aim target in tile coordinates (mouse or right stick). */
  aimX: number;
  aimY: number;
  /** True while the aim came from a pointer this frame. */
  aiming: boolean;
  /** Held fire. */
  firing: boolean;
  /** Edge-triggered requests, consumed by the simulation. */
  reloadPressed: boolean;
  interactPressed: boolean;
  switchPressed: boolean;
  /** 0 = none, otherwise index of the weapon slot requested. */
  switchTo: number;
  /** Sprint modifier (Shift or the run button). */
  sprint: boolean;
}

export const emptyInput = (): InputState => ({
  moveX: 0,
  moveY: 0,
  aimX: 0,
  aimY: 0,
  aiming: false,
  firing: false,
  reloadPressed: false,
  interactPressed: false,
  switchPressed: false,
  switchTo: -1,
  sprint: false,
});

/** Consumes the edge-triggered flags so an action never fires twice. */
export function consumeEdges(input: InputState): InputState {
  const copy = { ...input };
  input.reloadPressed = false;
  input.interactPressed = false;
  input.switchPressed = false;
  input.switchTo = -1;
  return copy;
}

/** Map a stick offset to a normalised movement vector. */
export function joystickVector(dx: number, dy: number, radius: number): { x: number; y: number } {
  if (radius <= 0) return { x: 0, y: 0 };
  const nx = dx / radius;
  const ny = dy / radius;
  const len = Math.hypot(nx, ny);
  if (len < 0.15) return { x: 0, y: 0 };
  return normalizeMove(nx, ny);
}

/** Keyboard axes: opposite keys cancel, diagonals are normalised. */
export function keysToVector(keys: { up: boolean; down: boolean; left: boolean; right: boolean }): {
  x: number;
  y: number;
} {
  const x = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
  const y = (keys.down ? 1 : 0) - (keys.up ? 1 : 0);
  return normalizeMove(x, y);
}

export interface BinderHandlers {
  onPause(): void;
  onFireToggle?(firing: boolean): void;
}

/**
 * Attaches keyboard/mouse/touch listeners to a window, writing into `input`.
 * Returns a disposer so the game can be torn down without leaking listeners.
 */
export class InputBinder {
  readonly input: InputState = emptyInput();
  private readonly element: HTMLElement;
  private readonly win: Window;
  private readonly handlers: BinderHandlers;
  private readonly keys = { up: false, down: false, left: false, right: false };
  private stickPointer: number | null = null;
  private stickOrigin = { x: 0, y: 0 };
  private readonly disposers: (() => void)[] = [];
  /** Used by the HUD to draw the stick knob. */
  stick = { active: false, x: 0, y: 0 };
  /**
   * False while a menu/shop/pause screen is up. A disabled binder ignores every
   * event and zeroes the movement axes, so clicking through the shop can never
   * walk the survivor into a wall or fire a round.
   */
  enabled = true;

  constructor(
    element: HTMLElement,
    win: Window = window,
    handlers: BinderHandlers = { onPause: () => undefined },
  ) {
    this.element = element;
    this.win = win;
    this.handlers = handlers;
    this.bind();
  }

  private on<K extends keyof WindowEventMap>(target: Window | HTMLElement, type: K, fn: (ev: WindowEventMap[K]) => void): void {
    target.addEventListener(type, fn as EventListener);
    this.disposers.push(() => target.removeEventListener(type, fn as EventListener));
  }

  /** Gates all gameplay input; menus call this so buying never moves the player. */
  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (enabled) return;
    this.keys.up = this.keys.down = this.keys.left = this.keys.right = false;
    this.stick.active = false;
    this.stick.x = 0;
    this.stick.y = 0;
    this.stickPointer = null;
    this.input.moveX = 0;
    this.input.moveY = 0;
    this.input.firing = false;
    this.input.sprint = false;
    this.input.aiming = false;
    this.input.reloadPressed = false;
    this.input.interactPressed = false;
    this.input.switchPressed = false;
    this.input.switchTo = -1;
  }

  private bind(): void {
    const keydown = (ev: KeyboardEvent) => {
      // Escape (and only Escape) still works while a menu has the game gated, so
      // the same key opens and closes the pause screen.
      if (ev.code === 'Escape') {
        this.handlers.onPause();
        return;
      }
      if (!this.enabled) return;
      switch (ev.code) {
        case 'KeyW':
        case 'ArrowUp':
          this.keys.up = true;
          break;
        case 'KeyS':
        case 'ArrowDown':
          this.keys.down = true;
          break;
        case 'KeyA':
        case 'ArrowLeft':
          this.keys.left = true;
          break;
        case 'KeyD':
        case 'ArrowRight':
          this.keys.right = true;
          break;
        case 'ShiftLeft':
        case 'ShiftRight':
          this.input.sprint = true;
          break;
        case 'KeyR':
          this.input.reloadPressed = true;
          break;
        case 'KeyE':
          this.input.interactPressed = true;
          break;
        case 'KeyQ':
          this.input.switchPressed = true;
          this.input.switchTo = -2;
          break;
        case 'Digit1':
        case 'Digit2':
        case 'Digit3':
        case 'Digit4':
        case 'Digit5':
          this.input.switchTo = Number(ev.code.slice(5)) - 1;
          this.input.switchPressed = true;
          break;
        default:
          return;
      }
      if (ev.code.startsWith('Arrow')) ev.preventDefault();
    };
    const keyup = (ev: KeyboardEvent) => {
      if (!this.enabled) return;
      switch (ev.code) {
        case 'KeyW':
        case 'ArrowUp':
          this.keys.up = false;
          break;
        case 'KeyS':
        case 'ArrowDown':
          this.keys.down = false;
          break;
        case 'KeyA':
        case 'ArrowLeft':
          this.keys.left = false;
          break;
        case 'KeyD':
        case 'ArrowRight':
          this.keys.right = false;
          break;
        case 'ShiftLeft':
        case 'ShiftRight':
          this.input.sprint = false;
          break;
        default:
          break;
      }
    };
    this.on(this.win, 'keydown', keydown);
    this.on(this.win, 'keyup', keyup);
    this.on(this.win, 'blur', () => {
      this.keys.up = this.keys.down = this.keys.left = this.keys.right = false;
      this.input.firing = false;
    });

    const toLocal = (clientX: number, clientY: number) => {
      const rect = this.element.getBoundingClientRect();
      return { x: clientX - rect.left, y: clientY - rect.top, w: rect.width, h: rect.height };
    };

    const pointerMove = (ev: MouseEvent | Touch) => {
      const local = toLocal(ev.clientX, ev.clientY);
      this.lastPointer = local;
    };
    this.on(this.element, 'mousemove', (ev) => pointerMove(ev));
    this.on(this.element, 'mousedown', (ev) => {
      if (!this.enabled) return;
      if (ev.button === 0) this.input.firing = true;
      if (ev.button === 2) this.input.reloadPressed = true;
      pointerMove(ev);
    });
    this.on(this.win, 'mouseup', () => {
      this.input.firing = false;
    });
    this.on(this.element, 'contextmenu', (ev) => ev.preventDefault());

    // Touch: left half is a virtual stick, the action buttons are DOM elements
    // that call `pressFire()`/`pressReload()`.
    this.on(this.element, 'touchstart', (ev) => {
      if (!this.enabled) return;
      const touch = ev.changedTouches[0];
      if (!touch) return;
      const local = toLocal(touch.clientX, touch.clientY);
      this.lastPointer = local;
      if (local.x < local.w * 0.55 && !this.stick.active) {
        this.stick.active = true;
        this.stickPointer = touch.identifier;
        this.stickOrigin = { x: local.x, y: local.y };
        this.stick.x = 0;
        this.stick.y = 0;
      } else {
        this.input.firing = true;
      }
      ev.preventDefault();
    });
    this.on(this.element, 'touchmove', (ev) => {
      if (!this.enabled) return;
      for (const touch of Array.from(ev.changedTouches)) {
        const local = toLocal(touch.clientX, touch.clientY);
        this.lastPointer = local;
        if (touch.identifier === this.stickPointer) {
          this.stick.x = local.x - this.stickOrigin.x;
          this.stick.y = local.y - this.stickOrigin.y;
        }
      }
      ev.preventDefault();
    });
    const endTouch = (ev: TouchEvent) => {
      for (const touch of Array.from(ev.changedTouches)) {
        if (touch.identifier === this.stickPointer) {
          this.stickPointer = null;
          this.stick.active = false;
          this.stick.x = 0;
          this.stick.y = 0;
        }
      }
    };
    this.on(this.element, 'touchend', endTouch);
    this.on(this.element, 'touchcancel', endTouch);
  }

  private lastPointer: { x: number; y: number; w: number; h: number } | null = null;

  get pointer(): { x: number; y: number; w: number; h: number } | null {
    return this.lastPointer;
  }

  pressFire(): void {
    if (!this.enabled) return;
    this.input.firing = true;
  }

  releaseFire(): void {
    this.input.firing = false;
  }

  pressReload(): void {
    if (!this.enabled) return;
    this.input.reloadPressed = true;
  }

  pressInteract(): void {
    if (!this.enabled) return;
    this.input.interactPressed = true;
  }

  pressSwitch(slot = -2): void {
    if (!this.enabled) return;
    this.input.switchPressed = true;
    this.input.switchTo = slot;
  }

  /** Folds the current key/stick state into the shared `InputState`. */
  sync(): void {
    if (!this.enabled) {
      this.input.moveX = 0;
      this.input.moveY = 0;
      this.input.sprint = false;
      return;
    }
    const keys = keysToVector(this.keys);
    const stick = joystickVector(this.stick.x, this.stick.y, 52);
    this.input.moveX = keys.x + stick.x;
    this.input.moveY = keys.y + stick.y;
    const move = normalizeMove(this.input.moveX, this.input.moveY);
    this.input.moveX = move.x;
    this.input.moveY = move.y;
  }

  dispose(): void {
    for (const fn of this.disposers) fn();
    this.disposers.length = 0;
  }
}
