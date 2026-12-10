export type GameId = "snake" | "piano" | "stack" | "wriggle";

/** One recorded input. At most one per tick; ticks strictly increase. */
export interface InputEvent<A extends string = string> {
  tick: number;
  action: A;
}

export type InputLog<A extends string = string> = InputEvent<A>[];

/** Fields every game state carries. States are plain, JSON-safe objects. */
export interface BaseState {
  tick: number;
  over: boolean;
  score: number;
}

export interface GameEngine<S extends BaseState = BaseState, A extends string = string> {
  id: GameId;
  name: string;
  /** Every action this game accepts. */
  actions: readonly A[];
  /** Anti-cheat: most actions allowed in any 60-tick (1 s) window. */
  maxActionsPerSecond: number;
  createGame(seed: number): S;
  /**
   * Advance exactly one tick. `input` is the single action pressed on this
   * tick (state.tick before the call), or null. Pure: never mutates `state`.
   */
  step(state: S, input: A | null): S;
  getScore(state: S): number;
  isOver(state: S): boolean;
}

/** Fixed simulation rate. Rendering is decoupled from this. */
export const TICKS_PER_SECOND = 60;

/**
 * Hard cap on run length. Every engine ends the run at this tick, which bounds
 * server replay cost and keeps every run submittable inside the 15-minute
 * play window.
 */
export const MAX_TICKS = 14 * 60 * TICKS_PER_SECOND;

/** Hard cap on inputs in one log (well above anything a human can produce). */
export const MAX_INPUTS = 20_000;
