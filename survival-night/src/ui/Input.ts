/**
 * Input sources.
 *
 * The simulation only ever sees a normalised move vector, so desktop keyboard,
 * click-to-move and a future/again-mobile virtual joystick are interchangeable.
 * The joystick here is fully wired: it appears on touch devices and feeds the
 * same vector the keyboard does.
 */

export interface MoveVector {
  x: number;
  y: number;
}

const MOVE_KEYS: Record<string, MoveVector> = {
  w: { x: 0, y: -1 },
  arrowup: { x: 0, y: -1 },
  s: { x: 0, y: 1 },
  arrowdown: { x: 0, y: 1 },
  a: { x: -1, y: 0 },
  arrowleft: { x: -1, y: 0 },
  d: { x: 1, y: 0 },
  arrowright: { x: 1, y: 0 },
};

export function isTypingTarget(target: EventTarget | null): boolean {
  const node = target as HTMLElement | null;
  if (!node || !node.tagName) return false;
  return ['INPUT', 'SELECT', 'TEXTAREA'].includes(node.tagName);
}

/** Keyboard movement. Held keys are smoothed into a unit vector. */
export class KeyboardInput {
  private readonly keys = new Set<string>();

  constructor(target: Window = window) {
    target.addEventListener('keydown', (event) => {
      if (isTypingTarget(event.target)) return;
      const code = event.key.toLowerCase();
      if (MOVE_KEYS[code]) {
        this.keys.add(code);
        event.preventDefault();
      }
    });
    target.addEventListener('keyup', (event) => {
      this.keys.delete(event.key.toLowerCase());
    });
    target.addEventListener('blur', () => this.keys.clear());
  }

  get isMoving(): boolean {
    return this.keys.size > 0;
  }

  vector(): MoveVector {
    let x = 0;
    let y = 0;
    for (const code of this.keys) {
      const dir = MOVE_KEYS[code];
      if (!dir) continue;
      x += dir.x;
      y += dir.y;
    }
    return normalise({ x, y });
  }

  clear(): void {
    this.keys.clear();
  }
}

/** On-screen thumb stick for touch devices (spec §10: future mobile). */
export class VirtualJoystick {
  enabled = false;
  private value: MoveVector = { x: 0, y: 0 };
  private pointerId: number | null = null;
  private readonly base: HTMLElement;
  private readonly knob: HTMLElement;
  private readonly radius: number;

  constructor(
    private readonly doc: Document = document,
    private readonly onFirstTouch: () => void = () => undefined,
  ) {
    this.base = must(doc, 'joystick');
    this.knob = must(doc, 'joystick-knob');
    this.radius = 54;
    this.base.addEventListener('pointerdown', (event) => this.begin(event));
    this.base.addEventListener('pointermove', (event) => this.move(event));
    this.base.addEventListener('pointerup', (event) => this.end(event));
    this.base.addEventListener('pointercancel', (event) => this.end(event));
    this.base.addEventListener('lostpointercapture', () => this.reset());
  }

  /** Shows the stick when the device looks touch-first. */
  detectTouch(): void {
    const coarse =
      typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia('(pointer: coarse)').matches
        : false;
    const touch = typeof window !== 'undefined' && 'ontouchstart' in window;
    this.setEnabled(Boolean(coarse || touch));
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    this.base.classList.toggle('hidden', !enabled);
    this.doc.body.classList.toggle('touch', enabled);
    if (!enabled) this.reset();
  }

  vector(): MoveVector {
    return this.enabled ? this.value : { x: 0, y: 0 };
  }

  private begin(event: PointerEvent): void {
    if (!this.enabled) return;
    event.preventDefault();
    this.pointerId = event.pointerId;
    this.base.setPointerCapture?.(event.pointerId);
    this.onFirstTouch();
    this.move(event);
  }

  private move(event: PointerEvent): void {
    if (!this.enabled || this.pointerId !== event.pointerId) return;
    event.preventDefault();
    const rect = this.base.getBoundingClientRect();
    const centreX = rect.left + rect.width / 2;
    const centreY = rect.top + rect.height / 2;
    const dx = event.clientX - centreX;
    const dy = event.clientY - centreY;
    const length = Math.hypot(dx, dy);
    const limit = Math.max(1, rect.width / 2 - 12 || this.radius);
    const clamped = Math.min(1, length / limit);
    const nx = length === 0 ? 0 : (dx / length) * clamped;
    const ny = length === 0 ? 0 : (dy / length) * clamped;
    this.value = { x: nx, y: ny };
    this.knob.style.transform = `translate(${nx * limit}px, ${ny * limit}px)`;
  }

  private end(event: PointerEvent): void {
    if (this.pointerId !== event.pointerId) return;
    this.reset();
  }

  reset(): void {
    this.pointerId = null;
    this.value = { x: 0, y: 0 };
    this.knob.style.transform = 'translate(0px, 0px)';
  }
}

export function normalise(vector: MoveVector): MoveVector {
  const length = Math.hypot(vector.x, vector.y);
  if (length <= 1e-6) return { x: 0, y: 0 };
  if (length <= 1) return vector;
  return { x: vector.x / length, y: vector.y / length };
}

/** Combines several sources: the strongest non-zero vector wins. */
export function combineInputs(...sources: MoveVector[]): MoveVector {
  for (const source of sources) {
    if (Math.hypot(source.x, source.y) > 0.05) return normalise(source);
  }
  return { x: 0, y: 0 };
}

function must(doc: Document, id: string): HTMLElement {
  const el = doc.getElementById(id);
  if (!el) throw new Error(`Input element #${id} is missing`);
  return el;
}
