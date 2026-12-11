"use server";

import { reportError } from "@/lib/report";
import { redirect } from "next/navigation";
import { applyPaymentEvent } from "@/lib/payments";
import { fakeEnabled, fakeProvider, signFake } from "@/lib/payments/fake";
import { getUser } from "@/lib/supabase/server";

/**
 * Simulates the provider: builds the webhook body, signs it, and runs it
 * through the same verification and handler as a real webhook.
 */
export async function completeFakePayment(form: FormData) {
  if (!fakeEnabled()) throw new Error("fake payments are disabled");
  const { supabase, user } = await getUser();
  if (!supabase || !user) redirect("/login");
  const depositId = String(form.get("deposit") ?? "");
  const outcome = form.get("outcome") === "paid" ? "paid" : "failed";

  // RLS: the player can only see their own deposits.
  const { data: d } = await supabase.from("deposits").select("id, amount, status").eq("id", depositId).maybeSingle();
  if (!d) redirect("/wallet");

  const body = JSON.stringify({
    type: outcome,
    depositId: d.id,
    amount: Number(d.amount),
    paymentRef: `fake_pi_${d.id}`,
  });
  const headers = new Headers({ "x-fake-signature": signFake(body) });
  const event = await fakeProvider.parseWebhook(body, headers);
  const result = await applyPaymentEvent(event);
  if (!result.ok) await reportError("payments.fake", result.detail, { deposit: d.id });
  redirect(`/wallet?deposit=${d.id}${outcome === "failed" ? "&cancelled=1" : ""}`);
}
