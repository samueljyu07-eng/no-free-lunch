import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getEngine, verifyRun, GAME_IDS, type GameId } from "../src";
import { pianoBot, snakeBot, stackBot, wriggleBot, type BotRun } from "./bots";

const BOTS: Record<GameId, (seed: number) => BotRun> = {
  snake: snakeBot,
  piano: pianoBot,
  stack: stackBot,
  wriggle: wriggleBot,
};

/** FNV-1a over the JSON of every state in a run: a fingerprint of the whole trajectory. */
function trajectoryHash(game: GameId, seed: number, run: BotRun): string {
  const engine = getEngine(game);
  const byTick = new Map(run.log.map((e) => [e.tick, e.action]));
  let s = engine.createGame(seed);
  let h = 0x811c9dc5;
  const mix = (str: string) => {
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
  };
  mix(JSON.stringify(s));
  while (!engine.isOver(s)) {
    s = engine.step(s, byTick.get(s.tick) ?? null);
    mix(JSON.stringify(s));
  }
  return (h >>> 0).toString(16);
}

/**
 * Golden fingerprints, computed once. The Node and browser projects both have
 * to reproduce these exact values, which proves they simulate identically.
 */
const GOLDEN: Record<GameId, { seed: number; score: number; endTick: number; hash: string }> = {
  snake: { seed: 12345, score: 25, endTick: 2530, hash: "e7dda403" },
  piano: { seed: 12345, score: 60, endTick: 1482, hash: "28e74e64" },
  stack: { seed: 12345, score: 30, endTick: 1512, hash: "f6e0c985" },
  wriggle: { seed: 12345, score: 12, endTick: 8693, hash: "51b8b2ba" },
};

describe.each(GAME_IDS)("%s determinism", (game) => {
  // No hidden randomness or clock reads: any call fails the test.
  beforeEach(() => {
    vi.spyOn(Math, "random").mockImplementation(() => {
      throw new Error("Math.random used in game logic");
    });
    vi.spyOn(Date, "now").mockImplementation(() => {
      throw new Error("Date.now used in game logic");
    });
    vi.spyOn(performance, "now").mockImplementation(() => {
      throw new Error("performance.now used in game logic");
    });
  });
  afterEach(() => vi.restoreAllMocks());

  it("same seed + input log gives the same score across 1000 runs", { timeout: 60_000 }, () => {
    const seed = 987654321;
    const run = BOTS[game](seed);
    expect(run.score).toBeGreaterThan(5);
    const engine = getEngine(game);
    for (let i = 0; i < 1000; i++) {
      const r = verifyRun(engine, seed, run.log);
      if (!r.ok || r.score !== run.score || r.endTick !== run.endTick) {
        throw new Error(`run ${i} diverged: ${JSON.stringify(r)} vs score ${run.score}`);
      }
    }
  });

  it("the replay matches the live recorded run exactly", () => {
    for (const seed of [1, 2, 3, 0xdeadbeef, 2 ** 32 - 1]) {
      const run = BOTS[game](seed);
      const r = verifyRun(getEngine(game), seed, run.log);
      expect(r).toMatchObject({ ok: true, score: run.score, endTick: run.endTick });
    }
  });

  it("matches the golden trajectory fingerprint", () => {
    const g = GOLDEN[game];
    const run = BOTS[game](g.seed);
    const got = { seed: g.seed, score: run.score, endTick: run.endTick, hash: trajectoryHash(game, g.seed, run) };
    expect(got).toEqual(g);
  });

  it("every player in a window gets the identical challenge", () => {
    const engine = getEngine(game);
    expect(JSON.stringify(engine.createGame(42))).toBe(JSON.stringify(engine.createGame(42)));
    expect(JSON.stringify(engine.createGame(42))).not.toBe(JSON.stringify(engine.createGame(43)));
  });
});
