import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import type { PaymentEvent, PaymentProvider } from "./types";

/**
 * A local stand-in for a payment provider, so the whole deposit flow (hosted
 * page -> signed webhook -> credit) runs with no third-party account.
 * Never available in production builds.
 */
export function fakeEnabled(): boolean {
  return process.env.NODE_ENV !== "production" && process.env.PAYMENTS_FAKE_ENABLED !== "false";
}

function secret(): string {
  return process.env.FAKE_PAYMENTS_SECRET ?? "dev-only-fake-payments-secret";
}

export function signFake(body: string): string {
  return createHmac("sha256", secret()).update(body).digest("hex");
}

export const fakeProvider: PaymentProvider = {
  id: "fake",
  label: "Test payments (simulated)",
  methods: ["interac", "card"],

  async createCheckout(req) {
    const ref = `fake_cs_${req.depositId}`;
    return { url: `/pay/fake/${req.depositId}`, checkoutRef: ref };
  },

  async parseWebhook(rawBody, headers): Promise<PaymentEvent> {
    if (!fakeEnabled()) throw new Error("fake payments are disabled");
    const got = Buffer.from(headers.get("x-fake-signature") ?? "");
    const want = Buffer.from(signFake(rawBody));
    if (got.length !== want.length || !timingSafeEqual(got, want)) throw new Error("bad signature");
    const e = JSON.parse(rawBody) as { type: string; depositId?: string; amount?: number; paymentRef?: string };
    if (e.type === "paid" && e.depositId && typeof e.amount === "number") {
      return { type: "paid", provider: "fake", depositId: e.depositId, amount: e.amount, paymentRef: e.paymentRef ?? null };
    }
    if (e.type === "failed" && e.depositId) return { type: "failed", provider: "fake", depositId: e.depositId };
    if (e.type === "disputed" && e.paymentRef) return { type: "disputed", provider: "fake", paymentRef: e.paymentRef };
    return { type: "ignored", provider: "fake", reason: `unhandled ${e.type}` };
  },
};
