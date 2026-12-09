export * from "./types";
export * from "./prng";
export * from "./replay";
export * from "./recorder";
export * from "./games/snake";
export * from "./games/piano";
export * from "./games/stack";

import { snake } from "./games/snake";
import { piano } from "./games/piano";
import { stack } from "./games/stack";
import type { BaseState, GameEngine, GameId } from "./types";

export const GAME_IDS: readonly GameId[] = ["snake", "piano", "stack"];

const ENGINES: Record<GameId, GameEngine<any, any>> = { snake, piano, stack };

export function getEngine(id: GameId): GameEngine<BaseState, string> {
  return ENGINES[id];
}

export function isGameId(v: unknown): v is GameId {
  return typeof v === "string" && (GAME_IDS as readonly string[]).includes(v);
}
