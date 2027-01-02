/** Small maths toolkit shared by the simulation, the renderer and the tests. */

export const TAU = Math.PI * 2;

export const clamp = (value: number, lo: number, hi: number): number =>
  value < lo ? lo : value > hi ? hi : value;

export const clamp01 = (value: number): number => clamp(value, 0, 1);

export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/** Frame-rate independent exponential smoothing. */
export const damp = (current: number, target: number, rate: number, dt: number): number =>
  current + (target - current) * (1 - Math.exp(-rate * Math.max(0, dt)));

/** Move `current` towards `target` by at most `maxDelta`. */
export const approach = (current: number, target: number, maxDelta: number): number => {
  const delta = target - current;
  if (Math.abs(delta) <= maxDelta) return target;
  return current + Math.sign(delta) * maxDelta;
};

export const length = (x: number, y: number): number => Math.hypot(x, y);

export const dist = (ax: number, ay: number, bx: number, by: number): number =>
  Math.hypot(bx - ax, by - ay);

export const dist2 = (ax: number, ay: number, bx: number, by: number): number => {
  const dx = bx - ax;
  const dy = by - ay;
  return dx * dx + dy * dy;
};

/** Shortest signed difference between two angles (radians). */
export const angleDelta = (from: number, to: number): number => {
  let delta = (to - from) % TAU;
  if (delta > Math.PI) delta -= TAU;
  if (delta < -Math.PI) delta += TAU;
  return delta;
};

export const angleLerp = (from: number, to: number, t: number): number =>
  from + angleDelta(from, to) * clamp01(t);

/** Instant turn is jarring, so the aim angle is damped instead of snapped. */
export const angleDamp = (from: number, to: number, rate: number, dt: number): number =>
  from + angleDelta(from, to) * (1 - Math.exp(-rate * Math.max(0, dt)));

export type Dir4 = 'n' | 'e' | 's' | 'w';

/**
 * Sprite sheets are drawn in four directions. Screen-space aim is converted to
 * one of them so the character always faces the cursor.
 */
export const dirFromAngle = (angle: number): Dir4 => {
  const a = ((angle % TAU) + TAU) % TAU;
  if (a >= Math.PI / 4 && a < (3 * Math.PI) / 4) return 's';
  if (a >= (3 * Math.PI) / 4 && a < (5 * Math.PI) / 4) return 'w';
  if (a >= (5 * Math.PI) / 4 && a < (7 * Math.PI) / 4) return 'n';
  return 'e';
};

export const dirVector = (dir: Dir4): { x: number; y: number } =>
  dir === 'n' ? { x: 0, y: -1 } : dir === 's' ? { x: 0, y: 1 } : dir === 'w' ? { x: -1, y: 0 } : { x: 1, y: 0 };

/** Normalise a movement vector, allowing analogue values below 1. */
export const normalizeMove = (x: number, y: number): { x: number; y: number } => {
  const len = Math.hypot(x, y);
  if (!Number.isFinite(len) || len < 0.0001) return { x: 0, y: 0 };
  if (len <= 1) return { x, y };
  return { x: x / len, y: y / len };
};
