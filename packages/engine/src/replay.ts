import { MAX_INPUTS, MAX_TICKS, TICKS_PER_SECOND } from "./types";
import type { BaseState, GameEngine, InputEvent, InputLog } from "./types";

export type RejectReason =
  | "not_an_array"
  | "too_many_inputs"
  | "bad_entry"
  | "unknown_action"
  | "tick_out_of_range"
  | "duplicate_tick"
  | "out_of_order"
  | "too_fast"
  | "input_after_game_over";

export interface VerifyOk {
  ok: true;
  score: number;
  /** Tick on which the run ended. */
  endTick: number;
  inputs: number;
}

export interface VerifyRejected {
  ok: false;
  reason: RejectReason;
  detail: string;
  index?: number;
}

export type VerifyResult = VerifyOk | VerifyRejected;

function reject(reason: RejectReason, detail: string, index?: number): VerifyRejected {
  return { ok: false, reason, detail, index };
}

/**
 * Structural and human-plausibility checks that need no simulation.
 * On success returns the log narrowed to typed events.
 */
export function checkLog<A extends string>(
  engine: GameEngine<BaseState, A>,
  raw: unknown,
): { ok: true; log: InputLog<A> } | VerifyRejected {
  if (!Array.isArray(raw)) return reject("not_an_array", "input log must be an array");
  if (raw.length > MAX_INPUTS) return reject("too_many_inputs", `more than ${MAX_INPUTS} inputs`);

  const allowed = new Set<string>(engine.actions);
  const log: InputLog<A> = [];
  let prev = -1;
  for (let i = 0; i < raw.length; i++) {
    const e = raw[i] as Partial<InputEvent> | null;
    if (
      e === null ||
      typeof e !== "object" ||
      Object.keys(e).length !== 2 ||
      typeof e.tick !== "number" ||
      typeof e.action !== "string"
    ) {
      return reject("bad_entry", "each entry must be exactly {tick, action}", i);
    }
    if (!Number.isInteger(e.tick) || e.tick < 0 || e.tick >= MAX_TICKS) {
      return reject("tick_out_of_range", `tick ${e.tick} is not an integer in [0, ${MAX_TICKS})`, i);
    }
    if (!allowed.has(e.action)) return reject("unknown_action", `unknown action "${e.action}"`, i);
    if (e.tick === prev) return reject("duplicate_tick", `more than one action on tick ${e.tick}`, i);
    if (e.tick < prev) return reject("out_of_order", `tick ${e.tick} comes after tick ${prev}`, i);
    prev = e.tick;
    log.push({ tick: e.tick, action: e.action as A });
  }

  // Sliding one-second window: no human sustains more than this.
  const limit = engine.maxActionsPerSecond;
  for (let hi = 0, lo = 0; hi < log.length; hi++) {
    while (log[hi]!.tick - log[lo]!.tick >= TICKS_PER_SECOND) lo++;
    if (hi - lo + 1 > limit) {
      return reject("too_fast", `more than ${limit} actions within one second at tick ${log[hi]!.tick}`, hi);
    }
  }
  return { ok: true, log };
}

/**
 * Re-simulate a run from its seed and input log and return the official score.
 * This is the only source of truth for scores: the client never reports one.
 */
export function verifyRun<S extends BaseState, A extends string>(
  engine: GameEngine<S, A>,
  seed: number,
  raw: unknown,
): VerifyResult {
  const checked = checkLog(engine as unknown as GameEngine<BaseState, A>, raw);
  if (!checked.ok) return checked;
  const log = checked.log;

  let state = engine.createGame(seed);
  let i = 0;
  // Every engine ends the run by MAX_TICKS, so this loop always terminates.
  while (!engine.isOver(state)) {
    const next = log[i];
    let input: A | null = null;
    if (next && next.tick === state.tick) {
      input = next.action;
      i++;
    }
    state = engine.step(state, input);
  }
  if (i < log.length) {
    return reject(
      "input_after_game_over",
      `input at tick ${log[i]!.tick} but the run ended at tick ${state.tick}`,
      i,
    );
  }
  return { ok: true, score: engine.getScore(state), endTick: state.tick, inputs: log.length };
}

/** Index a log by tick, for playback. */
export function inputsByTick<A extends string>(log: InputLog<A>): Map<number, A> {
  return new Map(log.map((e) => [e.tick, e.action]));
}
