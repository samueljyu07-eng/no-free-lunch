import "server-only";
import { createClient } from "@supabase/supabase-js";

/**
 * Service-role client for server routes that move money (bypasses RLS and may
 * call ledger_post / player_spend). Never import this from client code.
 */
export function createAdminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) throw new Error("Supabase service key is not configured");
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}
