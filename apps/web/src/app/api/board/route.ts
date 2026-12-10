import { NextResponse, type NextRequest } from "next/server";
import { isGameId } from "@nfl/engine";
import { apiError } from "@/lib/api";
import { loadLastResult, loadLeaderboard, loadWindows } from "@/lib/board";
import { supabaseEnv } from "@/lib/supabase/env";
import { getUser } from "@/lib/supabase/server";
import { ECONOMY } from "@/config/economy";

/**
 * Everything the play screen needs for one game: the open window, the top 100,
 * the last result, and (when signed in) the player's balance and free play.
 */
export async function GET(req: NextRequest) {
  const game = req.nextUrl.searchParams.get("game");
  if (!isGameId(game)) return apiError(404, "Unknown game.");
  if (!supabaseEnv()) return NextResponse.json({ configured: false });

  const [windows, last, { supabase, user }] = await Promise.all([loadWindows(), loadLastResult(game), getUser()]);
  const window = windows[game] ?? null;
  const leaderboard = window ? await loadLeaderboard(window.windowId) : [];

  let me = null;
  if (supabase && user) {
    const day = new Intl.DateTimeFormat("en-CA", { timeZone: ECONOMY.timezone }).format(new Date());
    const [{ data: w }, { count: freeToday }, { data: profile }] = await Promise.all([
      supabase.from("wallets").select("total").eq("user_id", user.id).maybeSingle(),
      supabase.from("plays").select("id", { count: "exact", head: true }).eq("kind", "free").eq("play_day", day),
      supabase.from("profiles").select("display_name, locked_at").eq("id", user.id).maybeSingle(),
    ]);
    me = {
      name: profile?.display_name ?? null,
      balance: Number(w?.total ?? 0),
      freePlayAvailable: (freeToday ?? 0) < ECONOMY.freePlaysPerDay,
      locked: !!profile?.locked_at,
    };
  }

  return NextResponse.json(
    { configured: true, window, leaderboard, last, me, now: new Date().toISOString() },
    { headers: { "Cache-Control": "no-store" } },
  );
}
