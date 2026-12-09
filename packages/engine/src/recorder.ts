import { TICKS_PER_SECOND } from "./types";
import type { BaseState, GameEngine, InputLog } from "./types";

/**
 * Drives a live run: collects key presses, feeds at most one per tick into the
 * engine, and records exactly what was fed. The log it produces is what gets
 * submitted, and replaying it reproduces this run exactly.
 */
export class Recorder<S extends BaseState, A extends string> {
  state: S;
  readonly log: InputLog<A> = [];
  private queue: A[] = [];

  constructor(
    readonly engine: GameEngine<S, A>,
    readonly seed: number,
    /** Presses waiting beyond this are dropped (stops mashing piling up). */
    private readonly maxQueued = 3,
  ) {
    this.state = engine.createGame(seed);
  }

  get over(): boolean {
    return this.engine.isOver(this.state);
  }

  /** Queue a physical key press; it is applied on the next tick. */
  press(action: A): void {
    if (this.over) return;
    if (this.queue.length < this.maxQueued) this.queue.push(action);
  }

  /** Advance one simulation tick. */
  tick(): void {
    if (this.over) return;
    let input = this.queue.shift() ?? null;
    // Never record a burst the server would reject as inhuman: past the
    // per-second limit, extra presses are simply dropped.
    if (input !== null && this.recentInputs() >= this.engine.maxActionsPerSecond) input = null;
    if (input !== null) this.log.push({ tick: this.state.tick, action: input });
    this.state = this.engine.step(this.state, input);
  }

  private recentInputs(): number {
    const from = this.state.tick - TICKS_PER_SECOND;
    let n = 0;
    for (let i = this.log.length - 1; i >= 0 && this.log[i]!.tick > from; i--) n++;
    return n;
  }
}
