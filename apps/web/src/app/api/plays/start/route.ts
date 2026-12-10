import { NextResponse } from "next/server";
import { isGameId } from "@nfl/engine";
import { apiError, readJson, rpcErrorResponse } from "@/lib/api";
import { createAdminClient } from "@/lib/supabase/admin";
import { getUser } from "@/lib/supabase/server";

/**
 * Start a play in the game's current window: charges the play (or uses the
 * daily free play) and returns the window's seed. Body: {game, free, requestId}.
 * Retrying with the same requestId returns the same play, charged once.
 */
export async function POST(req: Request) {
  const { user } = await getUser();
  if (!user) return apiError(401, "Sign in to play for the pot.");
  const body = await readJson(req);
  const game = body?.game;
  const requestId = body?.requestId;
  if (!isGameId(game)) return apiError(400, "Unknown game.");
  if (typeof requestId !== "string" || !/^[\w-]{8,100}$/.test(requestId)) return apiError(400, "Bad request id.");

  const { data, error } = await createAdminClient().rpc("play_start", {
    p_user: user.id,
    p_game: game,
    p_free: body?.free === true,
    p_request_id: requestId,
  });
  if (error) return rpcErrorResponse(error);
  const r = data as { play_id: string; seed: number; price: number; kind: string; expires_at: string; closes_at: string; window_id: number };
  return NextResponse.json({
    playId: r.play_id,
    windowId: Number(r.window_id),
    seed: Number(r.seed),
    price: Number(r.price),
    kind: r.kind,
    expiresAt: r.expires_at,
    closesAt: r.closes_at,
  });
}
