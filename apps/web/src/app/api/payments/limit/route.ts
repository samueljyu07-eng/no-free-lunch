import { NextResponse } from "next/server";
import { apiError, readJson, rpcErrorResponse } from "@/lib/api";
import { createAdminClient } from "@/lib/supabase/admin";
import { getUser } from "@/lib/supabase/server";

/** Set the weekly deposit limit: {limit} in tokens. Lowering is instant; raising waits. */
export async function POST(req: Request) {
  const { user } = await getUser();
  if (!user) return apiError(401, "Sign in first.");
  const body = await readJson(req);
  const limit = body?.limit;
  if (typeof limit !== "number" || !Number.isInteger(limit) || limit < 0 || limit > 10_000_000) {
    return apiError(400, "Enter a whole number of tokens.");
  }
  const { data, error } = await createAdminClient().rpc("deposit_limit_set", { p_user: user.id, p_limit: limit });
  if (error) return rpcErrorResponse(error);
  return NextResponse.json(data);
}
