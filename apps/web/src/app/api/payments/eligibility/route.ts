import { NextResponse } from "next/server";
import { ECONOMY } from "@/config/economy";
import { apiError, readJson, rpcErrorResponse } from "@/lib/api";
import { createAdminClient } from "@/lib/supabase/admin";
import { getUser } from "@/lib/supabase/server";

/**
 * Self-declared eligibility before the first deposit: {province, age, rules}.
 * Identity verification (KYC) is a separate step before any cash-out, and the
 * IP-matches-province check comes with real payments.
 */
export async function POST(req: Request) {
  const { user } = await getUser();
  if (!user) return apiError(401, "Sign in first.");
  const body = await readJson(req);
  const province = body?.province;
  if (typeof province !== "string" || !(ECONOMY.allowedProvinces as readonly string[]).includes(province)) {
    return apiError(403, "Deposits aren't available in that province or territory yet.", "province_not_allowed");
  }
  if (body?.age !== true) return apiError(400, `You must be ${ECONOMY.minimumAge} or older.`);
  if (body?.rules !== true) return apiError(400, "Accept the contest rules to continue.");
  const { error } = await createAdminClient().rpc("profile_confirm_eligibility", { p_user: user.id, p_province: province });
  if (error) return rpcErrorResponse(error);
  return NextResponse.json({ ok: true });
}
