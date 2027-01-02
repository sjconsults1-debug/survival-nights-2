/**
 * Deterministic RNG helpers.
 *
 * The simulation must be reproducible for tests and for seeded restarts, so
 * every system takes a `() => number` and never calls `Math.random` directly.
 */

export type Rng = () => number;

/** Mulberry32: small, fast, good enough for gameplay rolls. */
export function mulberry32(seed: number): Rng {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A per-player stream, so bots never share one sequence. */
export function playerRng(seed: number, index: number): Rng {
  return mulberry32((seed ^ (index * 2654435761)) >>> 0);
}
