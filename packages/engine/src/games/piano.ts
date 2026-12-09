import { deriveSeed, u32At } from "../prng";
import { MAX_TICKS } from "../types";
import type { BaseState, GameEngine } from "../types";

/**
 * Piano Tiles: 4 lanes, one black tile per row, rows scroll down.
 * Hit the lowest unhit tile's lane. A wrong lane, or letting that tile scroll
 * fully off the bottom, ends the run. Score = tiles hit.
 *
 * Geometry is integer "units": a row is 1000 units tall and the board shows 4
 * rows. Scrolling starts on the first hit; speed ramps with score.
 */
export const PIANO = {
  lanes: 4,
  rowHeight: 1000,
  visibleRows: 4,
  /** Units per tick at score 0 (1.8 rows/s). */
  baseSpeed: 30,
  /** +speedStep units/tick every tilesPerSpeedUp tiles. */
  speedStep: 2,
  tilesPerSpeedUp: 5,
  /** Cap: 9 rows/s. */
  maxSpeed: 150,
} as const;

export type PianoAction = "lane0" | "lane1" | "lane2" | "lane3";
const LANE_OF: Record<PianoAction, number> = { lane0: 0, lane1: 1, lane2: 2, lane3: 3 };

export interface PianoState extends BaseState {
  /** Seed of the lane sequence (row i's lane = laneAt(laneSeed, i)). */
  laneSeed: number;
  /** Index of the lowest unhit row = tiles hit so far. */
  next: number;
  /** Units scrolled since the first hit. */
  scroll: number;
  started: boolean;
  /** Lane pressed wrongly at game over, for rendering. */
  wrongLane: number;
  /** Tick of the latest hit, for render effects. */
  hitAt: number;
  cause: null | "wrong" | "miss" | "time";
}

export function laneAt(laneSeed: number, row: number): number {
  return u32At(laneSeed, row) % PIANO.lanes;
}

export function scrollSpeed(score: number): number {
  return Math.min(
    PIANO.maxSpeed,
    PIANO.baseSpeed + PIANO.speedStep * Math.floor(score / PIANO.tilesPerSpeedUp),
  );
}

/** Bottom edge of row i, in units above the bottom of the board. */
export function rowBottom(s: PianoState, row: number): number {
  return row * PIANO.rowHeight - s.scroll;
}

const BOARD = PIANO.rowHeight * PIANO.visibleRows;

function createGame(seed: number): PianoState {
  return {
    tick: 0,
    over: false,
    score: 0,
    laneSeed: deriveSeed(seed, 2),
    next: 0,
    scroll: 0,
    started: false,
    wrongLane: -1,
    hitAt: -1,
    cause: null,
  };
}

function step(s: PianoState, input: PianoAction | null): PianoState {
  if (s.over) return s;
  let { next, started, score, hitAt } = s;
  const tick = s.tick + 1;

  if (input !== null) {
    // Only a tile that is at least partly on screen can be hit; a press while
    // the next tile is still above the board is ignored.
    if (rowBottom(s, next) < BOARD) {
      const lane = LANE_OF[input];
      if (lane !== laneAt(s.laneSeed, next)) {
        return { ...s, tick, over: true, cause: "wrong", wrongLane: lane };
      }
      next++;
      score++;
      started = true;
      hitAt = tick;
    }
  }

  const scroll = started ? s.scroll + scrollSpeed(score) : s.scroll;
  const out: PianoState = { ...s, tick, next, score, started, scroll, hitAt };
  if (rowBottom(out, next) + PIANO.rowHeight <= 0) return { ...out, over: true, cause: "miss" };
  if (tick >= MAX_TICKS) return { ...out, over: true, cause: "time" };
  return out;
}

export const piano: GameEngine<PianoState, PianoAction> = {
  id: "piano",
  name: "Piano Tiles",
  actions: ["lane0", "lane1", "lane2", "lane3"],
  maxActionsPerSecond: 20,
  createGame,
  step,
  getScore: (s) => s.score,
  isOver: (s) => s.over,
};
