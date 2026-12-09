import { deriveSeed, nextInt } from "../prng";
import { MAX_TICKS } from "../types";
import type { BaseState, GameEngine } from "../types";

/**
 * Stack: a slab slides back and forth over the tower, alternating between the
 * x and z axes each level. Drop it and the overhang is cut off; a complete miss
 * ends the run. Score = slabs stacked. Slide speed ramps with score; each
 * slab's starting side comes from the seeded PRNG.
 *
 * All coordinates are integer units. The base slab is 1000 x 1000.
 */
export const STACK = {
  baseSize: 1000,
  /** Slab thickness (render only, but kept here with the other geometry). */
  slabHeight: 200,
  /** The slab slides from -range to +range relative to the tower. */
  range: 1400,
  /** Units per tick at score 0. */
  baseSpeed: 22,
  /** +1 unit/tick every speedEvery slabs. */
  speedEvery: 2,
  maxSpeed: 60,
  /** A drop within this many units of perfect snaps to perfect. */
  perfectTolerance: 25,
  /** Cut-off pieces kept for the falling animation. */
  keptCuts: 6,
} as const;

export type StackAction = "drop";
export type Axis = "x" | "z";

export interface Slab {
  x: number;
  z: number;
  w: number;
  d: number;
}

export interface Cut extends Slab {
  level: number;
  tick: number;
}

export interface StackState extends BaseState {
  rng: number;
  /** Placed slabs, base first. slabs.length - 1 === score. */
  slabs: Slab[];
  axis: Axis;
  /** Offset of the moving slab from the top slab along `axis`. */
  offset: number;
  dir: 1 | -1;
  combo: number;
  cuts: Cut[];
  /** Tick of the last drop and whether it was perfect, for render effects. */
  droppedAt: number;
  perfect: boolean;
  cause: null | "miss" | "time";
}

export function slideSpeed(score: number): number {
  return Math.min(STACK.maxSpeed, STACK.baseSpeed + Math.floor(score / STACK.speedEvery));
}

/** The moving slab's footprint. */
export function movingSlab(s: StackState): Slab {
  const top = s.slabs[s.slabs.length - 1]!;
  return s.axis === "x" ? { ...top, x: top.x + s.offset } : { ...top, z: top.z + s.offset };
}

function spawn(rng: number): { offset: number; dir: 1 | -1; rng: number } {
  const [side, next] = nextInt(rng, 2);
  return side === 0
    ? { offset: -STACK.range, dir: 1, rng: next }
    : { offset: STACK.range, dir: -1, rng: next };
}

function createGame(seed: number): StackState {
  const half = STACK.baseSize / 2;
  const first = spawn(deriveSeed(seed, 3));
  return {
    tick: 0,
    over: false,
    score: 0,
    rng: first.rng,
    slabs: [{ x: -half, z: -half, w: STACK.baseSize, d: STACK.baseSize }],
    axis: "x",
    offset: first.offset,
    dir: first.dir,
    combo: 0,
    cuts: [],
    droppedAt: -1,
    perfect: false,
    cause: null,
  };
}

function drop(s: StackState, tick: number): StackState {
  const top = s.slabs[s.slabs.length - 1]!;
  const len = s.axis === "x" ? top.w : top.d;
  let offset = s.offset;
  const perfect = Math.abs(offset) <= STACK.perfectTolerance;
  if (perfect) offset = 0;
  const overlap = len - Math.abs(offset);
  const level = s.slabs.length;

  if (overlap <= 0) {
    const whole: Cut = { ...movingSlab(s), level, tick };
    return { ...s, tick, over: true, cause: "miss", cuts: [...s.cuts, whole].slice(-STACK.keptCuts) };
  }

  const start = (s.axis === "x" ? top.x : top.z) + Math.max(0, offset);
  const placed: Slab =
    s.axis === "x" ? { ...top, x: start, w: overlap } : { ...top, z: start, d: overlap };

  let cuts = s.cuts;
  if (!perfect) {
    // The overhang: on the far side if we overshot, the near side if we undershot.
    const cutStart = offset > 0 ? start + overlap : start - Math.abs(offset);
    const cut: Cut =
      s.axis === "x"
        ? { ...top, x: cutStart, w: Math.abs(offset), level, tick }
        : { ...top, z: cutStart, d: Math.abs(offset), level, tick };
    cuts = [...cuts, cut].slice(-STACK.keptCuts);
  }

  const next = spawn(s.rng);
  return {
    ...s,
    tick,
    score: s.score + 1,
    slabs: [...s.slabs, placed],
    axis: s.axis === "x" ? "z" : "x",
    offset: next.offset,
    dir: next.dir,
    rng: next.rng,
    combo: perfect ? s.combo + 1 : 0,
    cuts,
    droppedAt: tick,
    perfect,
  };
}

function step(s: StackState, input: StackAction | null): StackState {
  if (s.over) return s;
  const tick = s.tick + 1;
  if (input === "drop") return drop(s, tick);
  if (tick >= MAX_TICKS) return { ...s, tick, over: true, cause: "time" };

  let offset = s.offset + s.dir * slideSpeed(s.score);
  let dir = s.dir;
  if (offset >= STACK.range) {
    offset = 2 * STACK.range - offset;
    dir = -1;
  } else if (offset <= -STACK.range) {
    offset = -2 * STACK.range - offset;
    dir = 1;
  }
  return { ...s, tick, offset, dir };
}

export const stack: GameEngine<StackState, StackAction> = {
  id: "stack",
  name: "Stack",
  actions: ["drop"],
  maxActionsPerSecond: 10,
  createGame,
  step,
  getScore: (s) => s.score,
  isOver: (s) => s.over,
};
