import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { fakeEnabled, fakeProvider } from "./fake";
import { stripeEnabled, stripeProvider } from "./stripe";
import type { DepositMethod, PaymentEvent, PaymentProvider, ProviderId } from "./types";

export type { DepositMethod, PaymentEvent, ProviderId } from "./types";

/** Providers switched on by env. Empty = deposits are off. */
export function enabledProviders(): PaymentProvider[] {
  const out: PaymentProvider[] = [];
  if (stripeEnabled()) out.push(stripeProvider);
  if (fakeEnabled()) out.push(fakeProvider);
  return out;
}

export function getProvider(id: string): PaymentProvider | null {
  return enabledProviders().find((p) => p.id === id) ?? null;
}

/** The provider used for a method: Stripe for cards when configured, else the fake one. */
export function providerFor(method: DepositMethod): PaymentProvider | null {
  return enabledProviders().find((p) => p.methods.includes(method)) ?? null;
}

export function paymentsSummary() {
  const providers = enabledProviders();
  const methods = (["interac", "card"] as const).filter((m) => providers.some((p) => p.methods.includes(m)));
  return {
    enabled: providers.length > 0,
    methods,
    providers: providers.map((p) => ({ id: p.id as ProviderId, label: p.label, methods: p.methods })),
  };
}

/**
 * Apply a verified provider event to the ledger. Every call is idempotent, so
 * provider retries are safe.
 */
export async function applyPaymentEvent(e: PaymentEvent): Promise<{ ok: boolean; detail: string }> {
  const admin = createAdminClient();
  switch (e.type) {
    case "paid": {
      const { data, error } = await admin.rpc("deposit_credit", {
        p_provider: e.provider,
        p_deposit: e.depositId,
        p_amount: e.amount,
        p_payment_ref: e.paymentRef,
      });
      if (error) return { ok: false, detail: `${error.hint ?? "error"}: ${error.message}` };
      return { ok: true, detail: JSON.stringify(data) };
    }
    case "failed": {
      const { error } = await admin.rpc("deposit_fail", { p_provider: e.provider, p_deposit: e.depositId });
      return error ? { ok: false, detail: error.message } : { ok: true, detail: "failed" };
    }
    case "disputed": {
      const { data, error } = await admin.rpc("deposit_reverse", { p_provider: e.provider, p_payment_ref: e.paymentRef });
      return error ? { ok: false, detail: error.message } : { ok: true, detail: JSON.stringify(data) };
    }
    case "ignored":
      return { ok: true, detail: `ignored: ${e.reason}` };
  }
}
