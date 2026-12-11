import { NextResponse } from "next/server";
import { apiError } from "@/lib/api";
import { reportError } from "@/lib/report";
import { getUser } from "@/lib/supabase/server";

const PAGE = 1000;

/**
 * Download everything we hold about the signed-in player as JSON (PIPEDA
 * access request). Reads as the player, so Row Level Security limits it to
 * their own rows.
 */
export async function GET() {
  const { supabase, user } = await getUser();
  if (!supabase || !user) return apiError(401, "Sign in first.");

  // Supabase caps a response at 1,000 rows, so page through each table.
  async function all(table: string, select: string, order: string) {
    const rows: unknown[] = [];
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await supabase!.from(table).select(select).order(order).range(from, from + PAGE - 1);
      if (error) throw error;
      rows.push(...(data ?? []));
      if (!data || data.length < PAGE) return rows;
    }
  }

  try {
    const [profile, wallet, ledger, plays, deposits] = await Promise.all([
      supabase.from("profiles").select("*").eq("id", user.id).maybeSingle(),
      supabase.from("wallets").select("deposit, winnings, total").eq("user_id", user.id).maybeSingle(),
      all("ledger_entries", "id, amount, balance_after, created_at, ledger_accounts(kind), ledger_transactions(kind, memo)", "id"),
      all("plays", "*", "started_at"),
      all("deposits", "*", "created_at"),
    ]);
    if (profile.error) throw profile.error;
    if (wallet.error) throw wallet.error;

    const body = {
      exported_at: new Date().toISOString(),
      note: "Test mode: tokens are play money with no cash value. 1 token = 1 cent.",
      account: {
        id: user.id,
        email: user.email,
        created_at: user.created_at,
        last_sign_in_at: user.last_sign_in_at,
      },
      profile: profile.data,
      wallet: wallet.data,
      ledger_entries: ledger,
      plays,
      deposits,
    };
    return new NextResponse(JSON.stringify(body, null, 2), {
      headers: {
        "content-type": "application/json; charset=utf-8",
        "content-disposition": `attachment; filename="money-for-nothing-data-${new Date().toISOString().slice(0, 10)}.json"`,
        "cache-control": "no-store",
      },
    });
  } catch (e) {
    await reportError("account_export", e, { user: user.id });
    return apiError(500, "Couldn't build your export. Try again.", "server_error");
  }
}
