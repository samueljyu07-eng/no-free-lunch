import { NextResponse } from "next/server";
import { getEngine, isGameId, verifyRun } from "@nfl/engine";
import { apiError, readJson, rpcErrorResponse } from "@/lib/api";
import { createAdminClient } from "@/lib/supabase/admin";
import { getUser } from "@/lib/supabase/server";

/** Bodies above this are refused before parsing (20,000 inputs fit easily). */
const MAX_BODY_BYTES = 1_000_000;

/**
 * Submit a run: {playId, log}. The server replays the log from the window's
 * seed with the same engine the browser ran; that replay is the official
 * score. The client never sends a score.
 */
export async function POST(req: Request) {
  const { supabase, user } = await getUser();
  if (!supabase || !user) return apiError(401, "Sign in first.");
  if (Number(req.headers.get("content-length") ?? 0) > MAX_BODY_BYTES) return apiError(413, "Run log too large.");
  const body = await readJson(req);
  const playId = body?.playId;
  if (typeof playId !== "string" || !/^[0-9a-f-]{36}$/i.test(playId)) return apiError(400, "Bad play id.");

  const admin = createAdminClient();
  const { data: play, error: readErr } = await admin
    .from("plays")
    .select("id, user_id, game, status, windows!plays_window_id_fkey(seed)")
    .eq("id", playId)
    .eq("user_id", user.id)
    .maybeSingle();
  if (readErr) return rpcErrorResponse(readErr);
  if (!play) return apiError(404, "No such play.");
  if (play.status !== "started") return apiError(409, "This run was already submitted.", "already_submitted");
  if (!isGameId(play.game)) return apiError(500, "Unknown game.");

  const seed = Number((play.windows as unknown as { seed: number }).seed);
  const verdict = verifyRun(getEngine(play.game), seed, body?.log);
  // Keep rejected logs too, for anti-cheat review.
  const log = Array.isArray(body?.log) ? body.log : null;

  const { data, error } = await admin.rpc("play_submit", {
    p_play: playId,
    p_user: user.id,
    p_ok: verdict.ok,
    p_score: verdict.ok ? verdict.score : 0,
    p_end_tick: verdict.ok ? verdict.endTick : 0,
    p_inputs: verdict.ok ? verdict.inputs : 0,
    p_log: log,
    p_reason: verdict.ok ? null : `${verdict.reason}: ${verdict.detail}`,
  });
  if (error) return rpcErrorResponse(error);
  const r = data as { status: string; score: number | null; reason: string | null };

  let rank: number | null = null;
  if (r.status === "verified") {
    const { data: w } = await admin.from("plays").select("window_id").eq("id", playId).single();
    const { data: me } = await supabase
      .from("leaderboard")
      .select("rank")
      .eq("window_id", w!.window_id)
      .eq("is_me", true)
      .maybeSingle();
    rank = me?.rank ?? null;
  }
  return NextResponse.json({ status: r.status, score: r.score, reason: r.reason, rank });
}
