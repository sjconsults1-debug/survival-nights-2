/**
 * Keyboard + mouse + touch input. Everything the game reads is polled from this
 * object; discrete actions (jump / interact / pause) are queued and consumed
 * once so a key press can never fire twice in a frame.
 */

export type ActionName = 'jump' | 'interact' | 'pause' | 'build';

export interface LookDelta {
  x: number;
  y: number;
}

const MOVE_KEYS = {
  forward: ['KeyW', 'ArrowUp'],
  back: ['KeyS', 'ArrowDown'],
  left: ['KeyA', 'ArrowLeft'],
  right: ['KeyD', 'ArrowRight'],
} as const;

export class InputManager {
  private keys = new Set<string>();
  private queued = new Set<ActionName>();
  private lookDelta: LookDelta = { x: 0, y: 0 };
  private zoomDelta = 0;
  private joystick = { x: 0, y: 0 };
  private joystickPointer: number | null = null;
  private lookPointer: number | null = null;
  private lookPointerPos = { x: 0, y: 0 };
  private disposers: (() => void)[] = [];

  /** True while the pointer is grabbed for free mouse-look. */
  pointerLocked = false;
  /** True once the user has touched a control, used to hide hint text. */
  hasInteracted = false;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly joystickRoot?: HTMLElement | null,
    private readonly joystickKnob?: HTMLElement | null,
  ) {
    this.bind();
  }

  private on<K extends keyof WindowEventMap>(
    target: Window | HTMLElement | Document,
    type: K | string,
    handler: (event: never) => void,
    options?: AddEventListenerOptions,
  ): void {
    const fn = handler as unknown as EventListener;
    target.addEventListener(type, fn, options);
    this.disposers.push(() => target.removeEventListener(type, fn, options));
  }

  private bind(): void {
    this.on(window, 'keydown', (e: KeyboardEvent) => {
      if (e.repeat) {
        if (this.isMoveKey(e.code)) e.preventDefault();
        return;
      }
      this.hasInteracted = true;
      this.keys.add(e.code);
      switch (e.code) {
        case 'Space':
          this.queue('jump');
          e.preventDefault();
          break;
        case 'KeyE':
          this.queue('interact');
          break;
        case 'Escape':
          this.queue('pause');
          break;
        case 'KeyB':
          this.queue('build');
          break;
        default:
          break;
      }
      if (this.isMoveKey(e.code)) e.preventDefault();
    });

    this.on(window, 'keyup', (e: KeyboardEvent) => {
      this.keys.delete(e.code);
    });

    this.on(window, 'blur', () => {
      this.keys.clear();
      this.joystick.x = 0;
      this.joystick.y = 0;
    });

    // Mouse look: pointer lock when available, click-drag otherwise.
    this.on(this.canvas, 'pointerdown', (e: PointerEvent) => {
      this.hasInteracted = true;
      if (e.pointerType === 'mouse' && !this.pointerLocked && this.canvas.requestPointerLock) {
        const result = this.canvas.requestPointerLock() as unknown as Promise<void> | undefined;
        if (result && typeof result.catch === 'function') result.catch(() => undefined);
      }
      // Drag-anywhere look. Pointer lock (when granted) takes over on mousemove,
      // and this path covers browsers/iframes that refuse the lock.
      if (this.lookPointer === null) {
        this.lookPointer = e.pointerId;
        this.lookPointerPos = { x: e.clientX, y: e.clientY };
        this.canvas.setPointerCapture?.(e.pointerId);
      }
    });

    this.on(this.canvas, 'pointermove', (e: PointerEvent) => {
      if (this.pointerLocked && e.pointerType === 'mouse') {
        this.lookDelta.x += e.movementX;
        this.lookDelta.y += e.movementY;
        return;
      }
      if (this.lookPointer === e.pointerId) {
        this.lookDelta.x += e.clientX - this.lookPointerPos.x;
        this.lookDelta.y += e.clientY - this.lookPointerPos.y;
        this.lookPointerPos = { x: e.clientX, y: e.clientY };
      }
    });

    const endLook = (e: PointerEvent): void => {
      if (this.lookPointer === e.pointerId) this.lookPointer = null;
    };
    this.on(this.canvas, 'pointerup', endLook);
    this.on(this.canvas, 'pointercancel', endLook);

    this.on(this.canvas, 'wheel', (e: WheelEvent) => {
      this.zoomDelta += e.deltaY;
      e.preventDefault();
    }, { passive: false });

    this.on(this.canvas, 'contextmenu', (e: Event) => e.preventDefault());

    const onChange = (): void => {
      this.pointerLocked = document.pointerLockElement === this.canvas;
    };
    this.on(document, 'pointerlockchange', onChange as (event: never) => void);

    this.bindJoystick();
  }

  private isMoveKey(code: string): boolean {
    return Object.values(MOVE_KEYS).some((list) => (list as readonly string[]).includes(code));
  }

  private bindJoystick(): void {
    const root = this.joystickRoot;
    const knob = this.joystickKnob;
    if (!root || !knob) return;
    const radius = 46;

    const update = (e: PointerEvent): void => {
      const rect = root.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      let dx = e.clientX - cx;
      let dy = e.clientY - cy;
      const len = Math.hypot(dx, dy);
      if (len > radius) {
        dx = (dx / len) * radius;
        dy = (dy / len) * radius;
      }
      this.joystick.x = dx / radius;
      this.joystick.y = dy / radius;
      knob.style.transform = `translate(${dx}px, ${dy}px)`;
    };

    this.on(root, 'pointerdown', (e: PointerEvent) => {
      this.hasInteracted = true;
      this.joystickPointer = e.pointerId;
      root.setPointerCapture?.(e.pointerId);
      update(e);
      root.classList.add('active');
    });

    this.on(root, 'pointermove', (e: PointerEvent) => {
      if (this.joystickPointer !== e.pointerId) return;
      update(e);
    });

    const release = (e: PointerEvent): void => {
      if (this.joystickPointer !== e.pointerId) return;
      this.joystickPointer = null;
      this.joystick.x = 0;
      this.joystick.y = 0;
      knob.style.transform = 'translate(0px, 0px)';
      root.classList.remove('active');
    };
    this.on(root, 'pointerup', release);
    this.on(root, 'pointercancel', release);
  }

  private queue(action: ActionName): void {
    this.queued.add(action);
  }

  /** On-screen touch buttons feed the same one-shot queue as the keyboard. */
  press(action: ActionName): void {
    this.hasInteracted = true;
    this.queue(action);
  }

  consume(action: ActionName): boolean {
    if (!this.queued.has(action)) return false;
    this.queued.delete(action);
    return true;
  }

  clearQueued(): void {
    this.queued.clear();
  }

  /** Local-space movement axes: x = strafe right, z = forward. */
  moveAxis(): { x: number; z: number } {
    let x = 0;
    let z = 0;
    if (this.anyPressed(MOVE_KEYS.forward)) z += 1;
    if (this.anyPressed(MOVE_KEYS.back)) z -= 1;
    if (this.anyPressed(MOVE_KEYS.right)) x += 1;
    if (this.anyPressed(MOVE_KEYS.left)) x -= 1;
    x += this.joystick.x;
    z -= this.joystick.y;
    const len = Math.hypot(x, z);
    if (len > 1) {
      x /= len;
      z /= len;
    }
    return { x, z };
  }

  private anyPressed(codes: readonly string[]): boolean {
    return codes.some((code) => this.keys.has(code));
  }

  get running(): boolean {
    return this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || Math.hypot(this.joystick.x, this.joystick.y) > 0.86;
  }

  get moving(): boolean {
    const { x, z } = this.moveAxis();
    return x !== 0 || z !== 0;
  }

  takeLookDelta(): LookDelta {
    const delta = this.lookDelta;
    this.lookDelta = { x: 0, y: 0 };
    return delta;
  }

  takeZoomDelta(): number {
    const delta = this.zoomDelta;
    this.zoomDelta = 0;
    return delta;
  }

  dispose(): void {
    for (const dispose of this.disposers) dispose();
    this.disposers = [];
    this.keys.clear();
    this.queued.clear();
  }
}
