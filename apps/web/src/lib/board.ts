import "server-only";
import { GAME_IDS, type GameId } from "@nfl/engine";
import { ECONOMY } from "@/config/economy";
import { reportError } from "@/lib/report";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export interface WindowInfo {
  windowId: number;
  game: GameId;
  startsAt: string;
  closesAt: string;
  pot: number;
  playPrice: number;
  plays: number;
  topScore: number | null;
}

export interface LeaderRow {
  rank: number;
  name: string;
  score: number;
  isMe: boolean;
}

export interface LastResult {
  closesAt: string;
  pot: number;
  winner: string | null;
  winningScore: number | null;
}

interface BoardRow {
  window_id: number;
  game: GameId;
  starts_at: string;
  closes_at: string;
  status: "open" | "closed";
  pot: number;
  play_price: number;
  plays: number;
  top_score: number | null;
  winner: string | null;
  winning_score: number | null;
}

const toInfo = (r: BoardRow): WindowInfo => ({
  windowId: Number(r.window_id),
  game: r.game,
  startsAt: r.starts_at,
  closesAt: r.closes_at,
  pot: Number(r.pot),
  playPrice: Number(r.play_price),
  plays: r.plays,
  topScore: r.top_score,
});

function hasServiceKey() {
  return !!(process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.SUPABASE_SECRET_KEY);
}

/**
 * Open windows for every game. If a game has no open window (nobody has played
 * since the last close) or a window is past its last submission, runs the
 * windows job first, so the site works even before a cron is set up.
 */
export async function loadWindows(): Promise<Partial<Record<GameId, WindowInfo>>> {
  const supabase = await createClient();
  if (!supabase) return {};
  const read = async () => {
    const { data, error } = await supabase.from("window_board").select("*").eq("status", "open");
    if (error) throw new Error(error.message);
    return (data ?? []) as BoardRow[];
  };
  let rows = await read();
  const now = Date.now();
  const graceMs = ECONOMY.playSubmitWindowMinutes * 60_000;
  const current = (g: GameId) =>
    rows.find((r) => r.game === g && Date.parse(r.starts_at) <= now && Date.parse(r.closes_at) > now);
  const stale =
    GAME_IDS.some((g) => !current(g)) || rows.some((r) => Date.parse(r.closes_at) + graceMs <= now);
  if (stale && hasServiceKey()) {
    const { error } = await createAdminClient().rpc("windows_tick");
    if (error) await reportError("board.windows_tick", error);
    rows = await read();
  }
  const out: Partial<Record<GameId, WindowInfo>> = {};
  for (const g of GAME_IDS) {
    const r = current(g);
    if (r) out[g] = toInfo(r);
  }
  return out;
}

export async function loadLeaderboard(windowId: number, limit = 100): Promise<LeaderRow[]> {
  const supabase = await createClient();
  if (!supabase) return [];
  const { data } = await supabase
    .from("leaderboard")
    .select("rank, display_name, score, is_me")
    .eq("window_id", windowId)
    .order("rank")
    .limit(limit);
  return (data ?? []).map((r) => ({ rank: r.rank, name: r.display_name, score: r.score, isMe: !!r.is_me }));
}

export async function loadLastResult(game: GameId): Promise<LastResult | null> {
  const supabase = await createClient();
  if (!supabase) return null;
  const { data } = await supabase
    .from("window_board")
    .select("closes_at, winner, winning_score, settled_pot")
    .eq("game", game)
    .eq("status", "closed")
    .order("closes_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!data) return null;
  return { closesAt: data.closes_at, pot: Number(data.settled_pot ?? 0), winner: data.winner, winningScore: data.winning_score };
}
