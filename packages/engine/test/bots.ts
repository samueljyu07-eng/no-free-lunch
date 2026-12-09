/**
 * Deterministic test "players" that produce realistic input logs by driving a
 * Recorder: they read the state each tick and press keys like a human would.
 * Each plays well until it reaches `target`, then stops, so runs end quickly.
 */
import {
  Recorder,
  SNAKE,
  laneAt,
  piano,
  rowBottom,
  slideSpeed,
  snake,
  stack,
  PIANO,
  type GameEngine,
  type BaseState,
  type InputLog,
  type SnakeAction,
} from "../src";

export interface BotRun {
  log: InputLog;
  score: number;
  endTick: number;
}

function drive<S extends BaseState, A extends string>(
  engine: GameEngine<S, A>,
  seed: number,
  decide: (s: S) => A | null,
): BotRun {
  const rec = new Recorder(engine, seed);
  while (!rec.over) {
    const a = decide(rec.state);
    if (a) rec.press(a);
    rec.tick();
  }
  return { log: rec.log, score: rec.state.score, endTick: rec.state.tick };
}

export function snakeBot(seed: number, target = 25): BotRun {
  const W = SNAKE.width;
  return drive(snake, seed, (s) => {
    if (s.score >= target || s.turns.length || s.wait !== 1) return null;
    const head = s.body[0]!;
    const hx = head % W, hy = Math.floor(head / W);
    const fx = s.food % W, fy = Math.floor(s.food / W);
    const solid = new Set(s.body.slice(0, -1));
    const options: [SnakeAction, number, number][] = [
      ["right", 1, 0], ["left", -1, 0], ["down", 0, 1], ["up", 0, -1],
    ];
    const safe = options.filter(([, dx, dy]) => {
      const x = hx + dx, y = hy + dy;
      return x >= 0 && y >= 0 && x < W && y < SNAKE.height && !solid.has(y * W + x);
    });
    safe.sort(
      (a, b) =>
        Math.abs(hx + a[1] - fx) + Math.abs(hy + a[2] - fy) -
        (Math.abs(hx + b[1] - fx) + Math.abs(hy + b[2] - fy)),
    );
    return safe[0]?.[0] ?? null;
  });
}

export function pianoBot(seed: number, target = 60): BotRun {
  let cooldown = 0;
  return drive(piano, seed, (s) => {
    if (s.score >= target) return null;
    if (cooldown-- > 0) return null;
    // Wait until the tile is low on the board, then press (like a human).
    if (rowBottom(s, s.next) > PIANO.rowHeight * 2) return null;
    cooldown = 3 + (s.next % 4);
    return `lane${laneAt(s.laneSeed, s.next)}` as "lane0";
  });
}

export function stackBot(seed: number, target = 30): BotRun {
  return drive(stack, seed, (s) => {
    // Past the target, end the run with a deliberate complete miss.
    if (s.score >= target) return Math.abs(s.offset) >= 1200 ? "drop" : null;
    // Drop when the slab is near the tower, with a little deliberate error.
    const err = ((s.score * 37) % 90) - 45;
    return Math.abs(s.offset - err) <= Math.ceil(slideSpeed(s.score) / 2) ? "drop" : null;
  });
}
