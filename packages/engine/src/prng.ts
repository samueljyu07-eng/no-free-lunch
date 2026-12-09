/**
 * mulberry32, written as pure functions over a uint32 state so a game's PRNG
 * position lives inside its (serialisable) state. Integer-only: the same
 * seed gives the same sequence in every JS engine.
 */

/** Normalise any number to a uint32 seed. */
export function toSeed(n: number): number {
  return n >>> 0;
}

/** Advance the PRNG. Returns [uint32 output, next state]. */
export function nextU32(state: number): [value: number, next: number] {
  const next = (state + 0x6d2b79f5) | 0;
  let t = next;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return [(t ^ (t >>> 14)) >>> 0, next >>> 0];
}

/** Integer in [0, n). Returns [value, next state]. */
export function nextInt(state: number, n: number): [value: number, next: number] {
  const [v, next] = nextU32(state);
  return [v % n, next];
}

/**
 * The i-th output of the mulberry32 stream started at `seed`, without walking
 * the stream (mulberry32's state after i steps is seed + i * 0x6D2B79F5).
 */
export function u32At(seed: number, i: number): number {
  const state = (seed + Math.imul(i, 0x6d2b79f5)) | 0;
  return nextU32(state)[0];
}

/** Mix a window seed with a salt so each game gets its own stream. */
export function deriveSeed(seed: number, salt: number): number {
  return nextU32((seed ^ Math.imul(salt, 0x9e3779b1)) >>> 0)[0];
}
