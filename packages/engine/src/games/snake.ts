import { deriveSeed, nextInt } from "../prng";
import { MAX_TICKS } from "../types";
import type { BaseState, GameEngine } from "../types";

/**
 * Snake on a 20x20 grid. Walls kill (no wrapping). Score = food eaten.
 * The snake moves one cell every `moveInterval(score)` ticks, which drops by
 * one tick every 5 food (the difficulty ramp).
 */
export const SNAKE = {
  width: 20,
  height: 20,
  startLength: 3,
  /** Ticks per cell at score 0 (6 cells/s at 60 ticks/s). */
  baseInterval: 10,
  /** Fastest allowed: 15 cells/s. */
  minInterval: 4,
  foodPerSpeedUp: 5,
  /** Turns buffered ahead of the next move, so quick double turns work. */
  maxQueuedTurns: 2,
} as const;

export type SnakeAction = "up" | "down" | "left" | "right";
/** 0 up, 1 right, 2 down, 3 left */
export type Dir = 0 | 1 | 2 | 3;
const DIR_OF: Record<SnakeAction, Dir> = { up: 0, right: 1, down: 2, left: 3 };
const DX = [0, 1, 0, -1] as const;
const DY = [-1, 0, 1, 0] as const;

export interface SnakeState extends BaseState {
  rng: number;
  /** Cells as y * width + x, head first. */
  body: number[];
  dir: Dir;
  turns: Dir[];
  /** Ticks left until the next move. */
  wait: number;
  food: number;
  /** Tick of the last move (for render interpolation). */
  movedAt: number;
  cause: null | "wall" | "self" | "full" | "time";
}

export function moveInterval(score: number): number {
  return Math.max(
    SNAKE.minInterval,
    SNAKE.baseInterval - Math.floor(score / SNAKE.foodPerSpeedUp),
  );
}

function placeFood(body: number[], rng: number): [food: number, rng: number] {
  const cells = SNAKE.width * SNAKE.height;
  const empty = cells - body.length;
  if (empty <= 0) return [-1, rng];
  const occupied = new Uint8Array(cells);
  for (const c of body) occupied[c] = 1;
  const [k, next] = nextInt(rng, empty);
  let seen = 0;
  for (let c = 0; c < cells; c++) {
    if (occupied[c]) continue;
    if (seen === k) return [c, next];
    seen++;
  }
  return [-1, next];
}

function createGame(seed: number): SnakeState {
  const y = Math.floor(SNAKE.height / 2);
  const body: number[] = [];
  for (let i = 0; i < SNAKE.startLength; i++) body.push(y * SNAKE.width + (5 - i));
  const [food, rng] = placeFood(body, deriveSeed(seed, 1));
  return {
    tick: 0,
    over: false,
    score: 0,
    rng,
    body,
    dir: 1,
    turns: [],
    wait: moveInterval(0),
    food,
    movedAt: 0,
    cause: null,
  };
}

function step(s: SnakeState, input: SnakeAction | null): SnakeState {
  if (s.over) return s;
  let turns = s.turns;
  if (input !== null) {
    const d = DIR_OF[input];
    const last = turns.length ? turns[turns.length - 1]! : s.dir;
    // Ignore repeats and 180° reversals; cap the buffer.
    if (d !== last && (d + 2) % 4 !== last && turns.length < SNAKE.maxQueuedTurns) {
      turns = [...turns, d];
    }
  }

  const tick = s.tick + 1;
  if (tick >= MAX_TICKS) return { ...s, tick, turns, over: true, cause: "time" };

  const wait = s.wait - 1;
  if (wait > 0) return { ...s, tick, turns, wait };

  // Move one cell.
  let dir = s.dir;
  if (turns.length) {
    dir = turns[0]!;
    turns = turns.slice(1);
  }
  const head = s.body[0]!;
  const x = (head % SNAKE.width) + DX[dir];
  const y = Math.floor(head / SNAKE.width) + DY[dir];
  if (x < 0 || y < 0 || x >= SNAKE.width || y >= SNAKE.height) {
    return { ...s, tick, turns, dir, wait: 0, over: true, cause: "wall" };
  }
  const next = y * SNAKE.width + x;
  const grows = next === s.food;
  // The tail moves away this tick unless we grow, so it is not an obstacle.
  const solid = grows ? s.body : s.body.slice(0, -1);
  if (solid.includes(next)) {
    return { ...s, tick, turns, dir, wait: 0, over: true, cause: "self" };
  }
  const body = [next, ...solid];
  let { score, food, rng } = s;
  if (grows) {
    score++;
    [food, rng] = placeFood(body, rng);
    if (food < 0) {
      return { ...s, tick, turns, dir, body, score, food, rng, wait: 0, movedAt: tick, over: true, cause: "full" };
    }
  }
  return { ...s, tick, turns, dir, body, score, food, rng, wait: moveInterval(score), movedAt: tick };
}

export const snake: GameEngine<SnakeState, SnakeAction> = {
  id: "snake",
  name: "Snake",
  actions: ["up", "down", "left", "right"],
  maxActionsPerSecond: 15,
  createGame,
  step,
  getScore: (s) => s.score,
  isOver: (s) => s.over,
};
