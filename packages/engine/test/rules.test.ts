import { describe, expect, it } from "vitest";
import {
  MAX_TICKS,
  PIANO,
  SNAKE,
  STACK,
  laneAt,
  moveInterval,
  piano,
  rowBottom,
  scrollSpeed,
  slideSpeed,
  snake,
  stack,
  type PianoAction,
  type SnakeState,
  type StackState,
} from "../src";

function runUntil<S extends { over: boolean }>(s: S, step: (s: S) => S, done: (s: S) => boolean, max = 100_000): S {
  for (let i = 0; i < max && !done(s); i++) s = step(s);
  return s;
}

describe("Snake", () => {
  it("starts length 3 heading right with food off the body", () => {
    const s = snake.createGame(1);
    expect(s.body).toHaveLength(3);
    expect(s.dir).toBe(1);
    expect(s.body).not.toContain(s.food);
  });

  it("dies on the wall (no wrapping)", () => {
    // Steer up immediately; the head is at y=10, so it hits the top wall.
    let s = snake.step(snake.createGame(1), "up");
    s = runUntil(s, (x) => snake.step(x, null), (x) => x.over);
    expect(s.cause === "wall" || s.cause === "self").toBe(true);
    // Going straight right from x=5 always ends on the right wall unless food lands in the way.
    const straight = runUntil(snake.createGame(99), (x) => snake.step(x, null), (x) => x.over);
    expect(straight.cause).toBe("wall");
  });

  it("ignores 180-degree reversals", () => {
    const s = snake.step(snake.createGame(1), "left");
    expect(s.turns).toEqual([]);
  });

  it("dies running into itself", () => {
    const grid = SNAKE.width;
    const s0: SnakeState = {
      ...snake.createGame(1),
      // A length-5 snake curled so turning down-left-up hits its own body.
      body: [10 * grid + 10, 10 * grid + 9, 10 * grid + 8, 10 * grid + 7, 10 * grid + 6],
      food: 0,
      wait: 1,
    };
    let s = snake.step(s0, "down");
    s = runUntil(s, (x) => snake.step(x, x.wait === 1 && x.dir === 2 ? "left" : x.wait === 1 && x.dir === 3 ? "up" : null), (x) => x.over);
    expect(s.cause).toBe("self");
  });

  it("speeds up every 5 food, down to the floor", () => {
    expect(moveInterval(0)).toBe(10);
    expect(moveInterval(4)).toBe(10);
    expect(moveInterval(5)).toBe(9);
    expect(moveInterval(30)).toBe(4);
    expect(moveInterval(500)).toBe(SNAKE.minInterval);
  });
});

describe("Piano Tiles", () => {
  const right = (s: ReturnType<typeof piano.createGame>) => `lane${laneAt(s.laneSeed, s.next)}` as PianoAction;

  it("does not scroll until the first hit", () => {
    let s = piano.createGame(5);
    for (let i = 0; i < 600; i++) s = piano.step(s, null);
    expect(s.scroll).toBe(0);
    expect(s.over).toBe(false);
  });

  it("scores a hit on the right lane", () => {
    const s = piano.step(piano.createGame(5), right(piano.createGame(5)));
    expect(s.score).toBe(1);
    expect(s.started).toBe(true);
  });

  it("ends on a wrong lane", () => {
    const s0 = piano.createGame(5);
    const wrong = `lane${(laneAt(s0.laneSeed, 0) + 1) % 4}` as PianoAction;
    const s = piano.step(s0, wrong);
    expect(s).toMatchObject({ over: true, cause: "wrong", score: 0 });
  });

  it("ends when the lowest tile scrolls off unhit", () => {
    let s = piano.step(piano.createGame(5), right(piano.createGame(5)));
    s = runUntil(s, (x) => piano.step(x, null), (x) => x.over);
    expect(s).toMatchObject({ cause: "miss", score: 1 });
    expect(rowBottom(s, s.next) + PIANO.rowHeight).toBeLessThanOrEqual(0);
  });

  it("ignores presses for tiles still above the board", () => {
    let s = piano.createGame(5);
    for (let i = 0; i < PIANO.visibleRows; i++) s = piano.step(s, right(s));
    // Row 4 sits exactly at the top edge (not yet visible) until scrolling moves it.
    const before = s.next;
    s = { ...s, scroll: 0 };
    s = piano.step(s, "lane0");
    expect(s.next).toBe(before);
    expect(s.over).toBe(false);
  });

  it("ramps scroll speed with score and caps it", () => {
    expect(scrollSpeed(0)).toBe(30);
    expect(scrollSpeed(5)).toBe(32);
    expect(scrollSpeed(10_000)).toBe(PIANO.maxSpeed);
  });
});

describe("Stack", () => {
  const atOffset = (s: StackState, offset: number): StackState => ({ ...s, offset });

  it("a perfect drop keeps the full slab", () => {
    const s = stack.step(atOffset(stack.createGame(3), 10), "drop");
    expect(s.score).toBe(1);
    expect(s.perfect).toBe(true);
    expect(s.slabs[1]).toEqual(s.slabs[0]);
    expect(s.cuts).toHaveLength(0);
  });

  it("cuts the overhang off", () => {
    const s = stack.step(atOffset(stack.createGame(3), 300), "drop");
    expect(s.slabs[1]).toEqual({ x: -200, z: -500, w: 700, d: 1000 });
    expect(s.cuts[0]).toMatchObject({ x: 500, w: 300, level: 1 });
    // Next level slides on the other axis with the trimmed width.
    expect(s.axis).toBe("z");
    const s2 = stack.step(atOffset(s, -100), "drop");
    expect(s2.slabs[2]).toEqual({ x: -200, z: -500, w: 700, d: 900 });
    expect(s2.cuts[1]).toMatchObject({ z: -600, d: 100, level: 2 });
  });

  it("a complete miss ends the run", () => {
    const s = stack.step(atOffset(stack.createGame(3), STACK.baseSize), "drop");
    expect(s).toMatchObject({ over: true, cause: "miss", score: 0 });
  });

  it("bounces between the ends of its range", () => {
    let s = stack.createGame(3);
    for (let i = 0; i < 2000; i++) {
      s = stack.step(s, null);
      expect(Math.abs(s.offset)).toBeLessThanOrEqual(STACK.range);
    }
  });

  it("ramps slide speed with score and caps it", () => {
    expect(slideSpeed(0)).toBe(22);
    expect(slideSpeed(10)).toBe(27);
    expect(slideSpeed(10_000)).toBe(STACK.maxSpeed);
  });

  it("ends at the tick cap if nobody drops", () => {
    const s = runUntil(stack.createGame(3), (x) => stack.step(x, null), (x) => x.over);
    expect(s).toMatchObject({ tick: MAX_TICKS, cause: "time" });
  });
});
