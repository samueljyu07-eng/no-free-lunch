import { describe, expect, it } from "vitest";
import {
  MAX_INPUTS,
  MAX_TICKS,
  Recorder,
  piano,
  snake,
  stack,
  verifyRun,
  type InputLog,
} from "../src";
import { pianoBot, snakeBot, stackBot } from "./bots";

const SEED = 777;

function rejects(log: unknown, engine: Parameters<typeof verifyRun>[0] = piano) {
  const r = verifyRun(engine, SEED, log);
  if (r.ok) throw new Error(`expected rejection, got score ${r.score}`);
  return r.reason;
}

describe("replay verification rejects tampered logs", () => {
  const good = pianoBot(SEED);

  it("accepts the untouched log", () => {
    expect(verifyRun(piano, SEED, good.log)).toMatchObject({ ok: true, score: good.score });
  });

  it("rejects non-arrays and malformed entries", () => {
    expect(rejects({})).toBe("not_an_array");
    expect(rejects("[]")).toBe("not_an_array");
    expect(rejects([null])).toBe("bad_entry");
    expect(rejects([{ tick: 1 }])).toBe("bad_entry");
    expect(rejects([{ tick: "1", action: "lane0" }])).toBe("bad_entry");
    expect(rejects([{ tick: 1, action: "lane0", score: 9999 }])).toBe("bad_entry");
  });

  it("rejects bad ticks and unknown actions", () => {
    expect(rejects([{ tick: 1.5, action: "lane0" }])).toBe("tick_out_of_range");
    expect(rejects([{ tick: -1, action: "lane0" }])).toBe("tick_out_of_range");
    expect(rejects([{ tick: MAX_TICKS, action: "lane0" }])).toBe("tick_out_of_range");
    expect(rejects([{ tick: 5, action: "lane9" }])).toBe("unknown_action");
    expect(rejects([{ tick: 5, action: "drop" }])).toBe("unknown_action");
  });

  it("rejects more than one action per tick", () => {
    const log = [...good.log];
    log.splice(3, 0, { ...log[3]! });
    expect(rejects(log)).toBe("duplicate_tick");
  });

  it("rejects out-of-order ticks", () => {
    const log = [...good.log];
    [log[4], log[5]] = [log[5]!, log[4]!];
    expect(rejects(log)).toBe("out_of_order");
  });

  it("rejects inputs after game over", () => {
    const log: InputLog = [...good.log, { tick: good.endTick + 10, action: "lane0" }];
    expect(rejects(log)).toBe("input_after_game_over");
  });

  it("rejects inhumanly fast input", () => {
    const burst = Array.from({ length: 21 }, (_, i) => ({ tick: 100 + i * 2, action: "lane0" }));
    expect(rejects(burst)).toBe("too_fast");
    // 20 in a second is allowed by the rate check (it then fails on game rules, not speed).
    const ok = Array.from({ length: 20 }, (_, i) => ({ tick: 100 + i * 3, action: "lane0" }));
    expect(verifyRun(piano, SEED, ok).ok === false && rejects(ok)).not.toBe("too_fast");
  });

  it("rejects absurdly long logs", () => {
    const log = Array.from({ length: MAX_INPUTS + 1 }, (_, i) => ({ tick: i * 4, action: "drop" }));
    expect(rejects(log, stack)).toBe("too_many_inputs");
  });

  it("a log replayed against another window's seed does not reproduce the score", () => {
    const r = verifyRun(piano, SEED + 1, good.log);
    expect(r.ok ? r.score : -1).not.toBe(good.score);
  });

  it("shifting inputs changes the official score (the server, not the client, decides it)", () => {
    const run = stackBot(SEED);
    // Every drop 40 ticks late lands far off the tower.
    const shifted = run.log.map((e) => ({ ...e, tick: e.tick + 40 }));
    const r = verifyRun(stack, SEED, shifted);
    // Either an early miss (lower score) or later drops land after game over.
    expect(r.ok ? r.score : -1).toBeLessThan(run.score);
  });

  it("verifies snake runs too", () => {
    const run = snakeBot(SEED);
    expect(verifyRun(snake, SEED, run.log)).toMatchObject({ ok: true, score: run.score });
  });
});

describe("Recorder", () => {
  it("records at most one input per tick and drops presses past the rate limit", () => {
    const rec = new Recorder(piano, SEED);
    for (let t = 0; t < 120 && !rec.over; t++) {
      rec.press("lane0");
      rec.press("lane1");
      rec.tick();
    }
    const ticks = rec.log.map((e) => e.tick);
    expect(new Set(ticks).size).toBe(ticks.length);
    // Whatever a masher produces, the server accepts the log as human-plausible.
    const r = verifyRun(piano, SEED, rec.log);
    expect(r.ok).toBe(true);
  });

  it("ignores presses after game over", () => {
    const rec = new Recorder(stack, SEED);
    rec.press("drop");
    rec.tick(); // offset is far from the tower: a complete miss
    expect(rec.over).toBe(true);
    rec.press("drop");
    rec.tick();
    expect(rec.log).toHaveLength(1);
  });
});
