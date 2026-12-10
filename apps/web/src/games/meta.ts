import type { BaseState, GameId, PianoState, SnakeState, StackState, WriggleState } from "@nfl/engine";
import { SNAKE, WRIGGLE, headingTo } from "@nfl/engine";
import { renderSnake } from "./render/snake";
import { renderPiano } from "./render/piano";
import { renderStack } from "./render/stack";
import { renderWriggle } from "./render/wriggle";

/** Live controls for continuously steered games, sampled once per tick. */
export interface Controls {
  /** KeyboardEvent.codes currently held. */
  held: Set<string>;
  /** Last pointer position over the board, in logical coordinates. */
  pointer: { x: number; y: number } | null;
  pointerDown: boolean;
  /** Which device was used last, so keys and mouse don't fight. */
  last: "keys" | "pointer";
}

/** Draws a state in the game's logical coordinates. alpha = progress to the next tick (0..1). */
export type Renderer<S = BaseState> = (ctx: CanvasRenderingContext2D, state: S, alpha: number) => void;

interface GameMetaOf<S> {
  id: GameId;
  title: string;
  tagline: string;
  /** Logical canvas size; the canvas keeps this aspect ratio. */
  width: number;
  height: number;
  accent: string;
  /** KeyboardEvent.code -> action */
  keys: Record<string, string>;
  /** Shown in the side panel. */
  controls: { keys: string; does: string }[];
  render: Renderer<S>;
  /** Mouse backup: a click at logical (x, y) -> action, or null. */
  pointer: (state: S, x: number, y: number) => string | null;
  /**
   * Optional: called once per tick with the held keys and pointer; returns at
   * most one action. For games steered by holding keys or pointing.
   */
  poll?: (state: S, controls: Controls) => string | null;
}

/** A game's metadata with its state type erased, for code that handles any game. */
export type GameMeta = GameMetaOf<BaseState>;

function defineGame<S extends BaseState>(m: GameMetaOf<S>): GameMeta {
  return m as unknown as GameMeta;
}

export const GAMES: Record<GameId, GameMeta> = {
  snake: defineGame<SnakeState>({
    id: "snake",
    title: "Snake",
    tagline: "Eat, grow, don't touch the walls.",
    width: 600,
    height: 600,
    accent: "#4ade80",
    keys: {
      ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right",
      KeyW: "up", KeyS: "down", KeyA: "left", KeyD: "right",
    },
    controls: [
      { keys: "↑ ↓ ← →  or  W A S D", does: "Turn" },
      { keys: "Click", does: "Turn toward the click" },
    ],
    render: renderSnake,
    pointer: (s, x, y) => {
      const cell = 600 / SNAKE.width;
      const head = s.body[0]!;
      const dx = x - ((head % SNAKE.width) + 0.5) * cell;
      const dy = y - (Math.floor(head / SNAKE.width) + 0.5) * cell;
      if (Math.abs(dx) > Math.abs(dy)) return dx > 0 ? "right" : "left";
      return dy > 0 ? "down" : "up";
    },
  }),
  piano: defineGame<PianoState>({
    id: "piano",
    title: "Piano Tiles",
    tagline: "Hit the lowest black tile. Never miss.",
    width: 480,
    height: 640,
    accent: "#e5e7eb",
    keys: { KeyD: "lane0", KeyF: "lane1", KeyJ: "lane2", KeyK: "lane3" },
    controls: [
      { keys: "D  F  J  K", does: "Hit lanes 1–4" },
      { keys: "Click", does: "Hit the clicked lane" },
    ],
    render: renderPiano,
    pointer: (_s, x) => `lane${Math.max(0, Math.min(3, Math.floor(x / 120)))}`,
  }),
  stack: defineGame<StackState>({
    id: "stack",
    title: "Stack",
    tagline: "Drop each slab dead center. Overhang gets cut.",
    width: 480,
    height: 640,
    accent: "#f472b6",
    keys: { Space: "drop" },
    controls: [
      { keys: "Space", does: "Drop the slab" },
      { keys: "Left click", does: "Drop the slab" },
    ],
    render: renderStack,
    pointer: () => "drop",
  }),
  wriggle: defineGame<WriggleState>({
    id: "wriggle",
    title: "Wriggle",
    tagline: "Eat, grow, and make rivals crash into you.",
    width: 640,
    height: 640,
    accent: "#fbbf24",
    keys: {},
    controls: [
      { keys: "Mouse", does: "Steer toward the pointer" },
      { keys: "← →  or  A D", does: "Turn" },
      { keys: "Space / hold click", does: "Boost (burns length)" },
    ],
    render: renderWriggle,
    pointer: () => null,
    poll: pollWriggle,
  }),
};

/** Steering for Wriggle: one action per tick at most, aims spaced aimEvery ticks apart. */
function pollWriggle(s: WriggleState, c: Controls): string | null {
  const me = s.worms[0]!;
  const boost = c.held.has("Space") || c.pointerDown;
  if (boost !== s.boostWanted) return boost ? "boost" : "coast";
  if (s.tick - s.aimAt < WRIGGLE.aimEvery) return null;

  const turn =
    (c.held.has("ArrowRight") || c.held.has("KeyD") ? 1 : 0) -
    (c.held.has("ArrowLeft") || c.held.has("KeyA") ? 1 : 0);
  let target = s.worms[0]!.target;
  if (turn !== 0) target = (me.heading + turn * 6 + 64) & 63;
  else if (c.last === "keys") target = me.heading; // keys released: go straight
  else if (c.pointer) {
    // The camera is centred on the head, so the pointer's offset from the
    // board's centre is the direction to steer.
    const dx = c.pointer.x - 320, dy = c.pointer.y - 320;
    if (dx * dx + dy * dy < 20 * 20) return null;
    target = headingTo(Math.round(dx * 100), Math.round(dy * 100));
  }
  return target === me.target ? null : `aim${target}`;
}

/** Keys whose default browser action (scrolling) is blocked while a game is active. */
export const BLOCKED_KEYS = new Set(["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space", "PageUp", "PageDown", "Home", "End"]);
