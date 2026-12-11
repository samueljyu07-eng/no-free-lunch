import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { apiError, readJson, rpcErrorResponse } from "@/lib/api";
import { providerFor, type DepositMethod } from "@/lib/payments";
import { createAdminClient } from "@/lib/supabase/admin";
import { getUser } from "@/lib/supabase/server";
import { reportError } from "@/lib/report";

/**
 * Start a TEST-MODE deposit: {amount (tokens = cents), method}. Creates a
 * pending deposit (eligibility, minimum and weekly-limit checks happen in the
 * database), then returns the provider's hosted payment page. The balance is
 * credited only when the provider's signed webhook confirms payment.
 */
export async function POST(req: Request) {
  const { user } = await getUser();
  if (!user) return apiError(401, "Sign in first.");
  const body = await readJson(req);
  const method = body?.method;
  const amount = body?.amount;
  if (method !== "interac" && method !== "card") return apiError(400, "Choose Interac or card.");
  if (typeof amount !== "number" || !Number.isInteger(amount) || amount <= 0 || amount > 10_000_000) {
    return apiError(400, "Enter a whole number of tokens.");
  }
  const provider = providerFor(method as DepositMethod);
  if (!provider) return apiError(503, "Deposits aren't switched on.");

  const admin = createAdminClient();
  const { data: depositId, error } = await admin.rpc("deposit_create", {
    p_user: user.id,
    p_provider: provider.id,
    p_method: method,
    p_amount: amount,
  });
  if (error) return rpcErrorResponse(error);

  const h = await headers();
  const origin = process.env.NEXT_PUBLIC_SITE_URL ?? `${h.get("x-forwarded-proto") ?? "http"}://${h.get("host")}`;
  try {
    const checkout = await provider.createCheckout({
      depositId: depositId as string,
      amount,
      method,
      email: user.email ?? null,
      successUrl: `${origin}/wallet?deposit=${depositId}`,
      cancelUrl: `${origin}/wallet?deposit=${depositId}&cancelled=1`,
    });
    await admin.rpc("deposit_attach_checkout", { p_deposit: depositId, p_checkout_ref: checkout.checkoutRef });
    return NextResponse.json({ url: checkout.url, depositId });
  } catch (e) {
    await reportError("payments.checkout", e, { provider: provider.id, deposit: depositId });
    await admin.rpc("deposit_fail", { p_provider: provider.id, p_deposit: depositId });
    return apiError(502, "Couldn't reach the payment provider. Try again.");
  }
}
