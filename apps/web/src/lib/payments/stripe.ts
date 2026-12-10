import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import type { PaymentEvent, PaymentProvider } from "./types";

/**
 * Stripe Checkout, TEST MODE ONLY. Stripe restricts skill gaming, so this is
 * for building and testing the flow; production needs an approved gaming
 * processor. Live keys are refused.
 */
const API = "https://api.stripe.com/v1";
const SIGNATURE_TOLERANCE_S = 300;

export function stripeKey(): string | null {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) return null;
  if (!/^(sk|rk)_test_/.test(key)) {
    throw new Error("STRIPE_SECRET_KEY must be a test-mode key (sk_test_ or rk_test_). Live keys are refused.");
  }
  return key;
}

export function stripeEnabled(): boolean {
  try {
    return !!stripeKey() && !!process.env.STRIPE_WEBHOOK_SECRET;
  } catch {
    return false;
  }
}

async function stripePost(path: string, form: Record<string, string>, idempotencyKey: string) {
  const res = await fetch(`${API}${path}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${stripeKey()}`,
      "Content-Type": "application/x-www-form-urlencoded",
      "Idempotency-Key": idempotencyKey,
    },
    body: new URLSearchParams(form),
  });
  const json = (await res.json()) as Record<string, unknown> & { error?: { message: string } };
  if (!res.ok) throw new Error(`Stripe: ${json.error?.message ?? res.statusText}`);
  return json;
}

/** Check a Stripe-Signature header (t=...,v1=...) against the raw body. */
export function verifyStripeSignature(rawBody: string, header: string | null, secret: string, nowS = Date.now() / 1000) {
  if (!header) throw new Error("missing Stripe-Signature");
  const parts = header.split(",").map((p) => p.split("=") as [string, string]);
  const t = Number(parts.find(([k]) => k === "t")?.[1]);
  const sigs = parts.filter(([k]) => k === "v1").map(([, v]) => v);
  if (!Number.isFinite(t) || sigs.length === 0) throw new Error("malformed Stripe-Signature");
  if (Math.abs(nowS - t) > SIGNATURE_TOLERANCE_S) throw new Error("Stripe-Signature timestamp out of tolerance");
  const want = Buffer.from(createHmac("sha256", secret).update(`${t}.${rawBody}`).digest("hex"));
  const ok = sigs.some((s) => {
    const got = Buffer.from(s);
    return got.length === want.length && timingSafeEqual(got, want);
  });
  if (!ok) throw new Error("bad Stripe signature");
}

interface StripeSession {
  id: string;
  client_reference_id: string | null;
  metadata?: Record<string, string>;
  amount_total: number | null;
  currency: string | null;
  payment_status: string;
  payment_intent: string | null;
}

export const stripeProvider: PaymentProvider = {
  id: "stripe",
  label: "Card (Stripe test mode)",
  // Stripe has no online Interac; Interac comes with a gaming processor.
  methods: ["card"],

  async createCheckout(req) {
    const form: Record<string, string> = {
      mode: "payment",
      success_url: req.successUrl,
      cancel_url: req.cancelUrl,
      client_reference_id: req.depositId,
      "metadata[deposit_id]": req.depositId,
      "payment_intent_data[metadata][deposit_id]": req.depositId,
      "line_items[0][quantity]": "1",
      "line_items[0][price_data][currency]": "cad",
      "line_items[0][price_data][unit_amount]": String(req.amount),
      "line_items[0][price_data][product_data][name]": `${req.amount.toLocaleString("en-CA")} tokens (test mode)`,
      // payment_method_types was removed in Stripe API 2026-11-18; this replaces it.
      "allowed_payment_method_types[0]": "card",
    };
    if (req.email) form.customer_email = req.email;
    const s = (await stripePost("/checkout/sessions", form, `checkout:${req.depositId}`)) as unknown as {
      id: string;
      url: string;
    };
    return { url: s.url, checkoutRef: s.id };
  },

  async parseWebhook(rawBody, headers): Promise<PaymentEvent> {
    const secret = process.env.STRIPE_WEBHOOK_SECRET;
    if (!secret) throw new Error("STRIPE_WEBHOOK_SECRET is not set");
    verifyStripeSignature(rawBody, headers.get("stripe-signature"), secret);
    const event = JSON.parse(rawBody) as { type: string; livemode: boolean; data: { object: Record<string, unknown> } };
    if (event.livemode) return { type: "ignored", provider: "stripe", reason: "live-mode event refused" };

    switch (event.type) {
      case "checkout.session.completed":
      case "checkout.session.async_payment_succeeded": {
        const s = event.data.object as unknown as StripeSession;
        const depositId = s.metadata?.deposit_id ?? s.client_reference_id;
        if (!depositId) return { type: "ignored", provider: "stripe", reason: "no deposit id" };
        if (s.payment_status !== "paid") return { type: "ignored", provider: "stripe", reason: "not paid yet" };
        if (s.currency !== "cad" || s.amount_total == null) {
          return { type: "ignored", provider: "stripe", reason: `unexpected currency ${s.currency}` };
        }
        return { type: "paid", provider: "stripe", depositId, amount: s.amount_total, paymentRef: s.payment_intent };
      }
      case "checkout.session.expired":
      case "checkout.session.async_payment_failed": {
        const s = event.data.object as unknown as StripeSession;
        const depositId = s.metadata?.deposit_id ?? s.client_reference_id;
        return depositId
          ? { type: "failed", provider: "stripe", depositId }
          : { type: "ignored", provider: "stripe", reason: "no deposit id" };
      }
      case "charge.dispute.created": {
        const pi = (event.data.object as { payment_intent?: string }).payment_intent;
        return pi
          ? { type: "disputed", provider: "stripe", paymentRef: pi }
          : { type: "ignored", provider: "stripe", reason: "dispute without payment_intent" };
      }
      default:
        return { type: "ignored", provider: "stripe", reason: `unhandled ${event.type}` };
    }
  },
};
