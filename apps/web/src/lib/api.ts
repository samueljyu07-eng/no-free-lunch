import "server-only";
import { NextResponse } from "next/server";
import { reportError } from "@/lib/report";

/** Postgres error hints raised by the database functions -> HTTP status + player-facing text. */
const HINTS: Record<string, { status: number; message?: string }> = {
  insufficient_funds: { status: 402, message: "Not enough tokens for this play." },
  free_play_used: { status: 409, message: "You've used today's free play." },
  rate_limited: { status: 429, message: "Too many plays started. Wait a minute." },
  account_locked: { status: 423, message: "This account is locked for review. Contact support." },
  unknown_game: { status: 404, message: "Unknown game." },
  not_found: { status: 404 },
  already_submitted: { status: 409, message: "This run was already submitted." },
  not_eligible: { status: 403, message: "Confirm your age, province and the rules first." },
  below_minimum: { status: 400 },
  over_limit: { status: 409 },
  bad_limit: { status: 400 },
  amount_mismatch: { status: 400 },
  bad_state: { status: 409 },
  too_early: { status: 409 },
  deposit_pending: {
    status: 409,
    message: "A deposit is still in progress. Try again once it has finished, or after 24 hours.",
  },
};

export function apiError(status: number, error: string, code?: string) {
  return NextResponse.json({ error, code }, { status });
}

/** Turn a Supabase RPC error into a response, keeping only messages meant for players. */
export function rpcErrorResponse(err: { message: string; hint?: string | null; code?: string | null }) {
  const hint = err.hint ?? "";
  const known = HINTS[hint];
  if (known) return apiError(known.status, known.message ?? err.message, hint);
  // Logged synchronously inside reportError; the optional alert is best effort.
  void reportError("rpc", err);
  return apiError(500, "Something went wrong. Try again.", "server_error");
}

/**
 * For cookie-authenticated POSTs that change an account: refuse requests a
 * browser marks as coming from another site (belt and braces on top of the
 * SameSite=Lax session cookie).
 */
export function isCrossSite(req: Request): boolean {
  const site = req.headers.get("sec-fetch-site");
  return site !== null && site !== "same-origin" && site !== "none";
}

/** Parse a JSON body, or null if it isn't a JSON object. */
export async function readJson(req: Request): Promise<Record<string, unknown> | null> {
  try {
    const body = await req.json();
    return body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}
