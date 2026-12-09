import type { BaseState, GameId, PianoState, SnakeState, StackState } from "@nfl/engine";
import { SNAKE } from "@nfl/engine";
import { renderSnake } from "./render/snake";
import { renderPiano } from "./render/piano";
import { renderStack } from "./render/stack";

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
};

/** Keys whose default browser action (scrolling) is blocked while a game is active. */
export const BLOCKED_KEYS = new Set(["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space", "PageUp", "PageDown", "Home", "End"]);
