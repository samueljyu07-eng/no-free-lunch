import { NextResponse } from "next/server";
import { CLOSE_PHRASE } from "@/lib/account";
import { apiError, isCrossSite, readJson, rpcErrorResponse } from "@/lib/api";
import { reportError } from "@/lib/report";
import { createAdminClient } from "@/lib/supabase/admin";
import { getUser } from "@/lib/supabase/server";

/**
 * Close the signed-in player's account: anonymise the profile and forfeit the
 * balance (profile_close), then delete the auth user so the email and sign-in
 * data are gone. Safe to retry: profile_close is idempotent.
 */
export async function POST(req: Request) {
  if (isCrossSite(req)) return apiError(403, "Forbidden.");
  const { supabase, user } = await getUser();
  if (!supabase || !user) return apiError(401, "Sign in first.");
  const body = await readJson(req);
  if (typeof body?.confirm !== "string" || body.confirm.trim().toLowerCase() !== CLOSE_PHRASE) {
    return apiError(400, `Type "${CLOSE_PHRASE}" to confirm.`, "not_confirmed");
  }

  const admin = createAdminClient();
  const { error } = await admin.rpc("profile_close", { p_user: user.id });
  if (error) return rpcErrorResponse(error);

  const { error: delError } = await admin.auth.admin.deleteUser(user.id);
  if (delError) {
    // The account is already closed and locked; deleting the sign-in can be retried.
    await reportError("account_close.delete_user", delError, { user: user.id });
    return apiError(500, "Your account is closed, but we couldn't finish removing your sign-in. Try again.", "server_error");
  }
  await supabase.auth.signOut();
  return NextResponse.json({ ok: true });
}
