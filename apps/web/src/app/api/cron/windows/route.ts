import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { apiError } from "@/lib/api";
import { reportError } from "@/lib/report";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * The payout job: opens every game's current window and settles closed ones.
 * Idempotent; run it every few minutes. Needs `Authorization: Bearer $CRON_SECRET`
 * (Vercel Cron sends this automatically when CRON_SECRET is set).
 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return apiError(503, "CRON_SECRET is not set.");
  const got = Buffer.from(req.headers.get("authorization") ?? "");
  const want = Buffer.from(`Bearer ${secret}`);
  if (got.length !== want.length || !timingSafeEqual(got, want)) return apiError(401, "Unauthorized.");

  const { data, error } = await createAdminClient().rpc("windows_tick");
  if (error) {
    await reportError("cron.windows_tick", error);
    return apiError(500, error.message);
  }
  return NextResponse.json(data);
}
