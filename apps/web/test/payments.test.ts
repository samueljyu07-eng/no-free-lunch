import { createHmac } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ECONOMY, playPrice, splitPlay } from "@/config/economy";
import { fakeProvider, signFake } from "@/lib/payments/fake";
import { stripeEnabled, stripeKey, stripeProvider, verifyStripeSignature } from "@/lib/payments/stripe";

const SECRET = "whsec_test_secret";

function stripeHeaders(body: string, t = Math.floor(Date.now() / 1000), secret = SECRET) {
  const sig = createHmac("sha256", secret).update(`${t}.${body}`).digest("hex");
  return new Headers({ "stripe-signature": `t=${t},v1=${sig}` });
}

function session(over: Record<string, unknown> = {}) {
  return {
    id: "cs_test_1",
    client_reference_id: "dep-1",
    metadata: { deposit_id: "dep-1" },
    amount_total: 1000,
    currency: "cad",
    payment_status: "paid",
    payment_intent: "pi_1",
    ...over,
  };
}

const event = (type: string, object: unknown, livemode = false) => JSON.stringify({ type, livemode, data: { object } });

afterEach(() => vi.unstubAllEnvs());

describe("Stripe keys", () => {
  it("accepts test keys and refuses live keys", () => {
    vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_abc");
    expect(stripeKey()).toBe("sk_test_abc");
    vi.stubEnv("STRIPE_SECRET_KEY", "sk_live_abc");
    expect(() => stripeKey()).toThrow(/test-mode key/);
    vi.stubEnv("STRIPE_WEBHOOK_SECRET", SECRET);
    expect(stripeEnabled()).toBe(false);
    vi.stubEnv("STRIPE_SECRET_KEY", "rk_live_abc");
    expect(() => stripeKey()).toThrow(/Live keys are refused/);
  });

  it("is off without both a key and a webhook secret", () => {
    vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_abc");
    vi.stubEnv("STRIPE_WEBHOOK_SECRET", "");
    expect(stripeEnabled()).toBe(false);
    vi.stubEnv("STRIPE_WEBHOOK_SECRET", SECRET);
    expect(stripeEnabled()).toBe(true);
  });
});

describe("Stripe webhook signatures", () => {
  const body = event("checkout.session.completed", session());

  it("accepts a valid signature", () => {
    expect(() => verifyStripeSignature(body, stripeHeaders(body).get("stripe-signature"), SECRET)).not.toThrow();
  });

  it("rejects a wrong secret, a changed body, an old timestamp, or no header", () => {
    expect(() => verifyStripeSignature(body, stripeHeaders(body, undefined, "whsec_other").get("stripe-signature"), SECRET)).toThrow(
      /bad Stripe signature/,
    );
    expect(() => verifyStripeSignature(body + " ", stripeHeaders(body).get("stripe-signature"), SECRET)).toThrow(/bad/);
    const old = Math.floor(Date.now() / 1000) - 3600;
    expect(() => verifyStripeSignature(body, stripeHeaders(body, old).get("stripe-signature"), SECRET)).toThrow(/tolerance/);
    expect(() => verifyStripeSignature(body, null, SECRET)).toThrow(/missing/);
    expect(() => verifyStripeSignature(body, "garbage", SECRET)).toThrow(/malformed/);
  });
});

describe("Stripe events", () => {
  const parse = (body: string) => stripeProvider.parseWebhook(body, stripeHeaders(body));
  const setup = () => vi.stubEnv("STRIPE_WEBHOOK_SECRET", SECRET);

  it("a paid checkout becomes a credit for the exact amount", async () => {
    setup();
    expect(await parse(event("checkout.session.completed", session()))).toEqual({
      type: "paid", provider: "stripe", depositId: "dep-1", amount: 1000, paymentRef: "pi_1",
    });
  });

  it("ignores unpaid sessions, other currencies and live-mode events", async () => {
    setup();
    expect((await parse(event("checkout.session.completed", session({ payment_status: "unpaid" })))).type).toBe("ignored");
    expect((await parse(event("checkout.session.completed", session({ currency: "usd" })))).type).toBe("ignored");
    expect(await parse(event("checkout.session.completed", session(), true))).toMatchObject({
      type: "ignored", reason: "live-mode event refused",
    });
  });

  it("maps expiries to failures and disputes to reversals", async () => {
    setup();
    expect(await parse(event("checkout.session.expired", session()))).toEqual({ type: "failed", provider: "stripe", depositId: "dep-1" });
    expect(await parse(event("charge.dispute.created", { payment_intent: "pi_9" }))).toEqual({
      type: "disputed", provider: "stripe", paymentRef: "pi_9",
    });
  });

  it("throws on a bad signature", async () => {
    setup();
    const body = event("checkout.session.completed", session());
    await expect(stripeProvider.parseWebhook(body, new Headers({ "stripe-signature": "t=1,v1=00" }))).rejects.toThrow();
  });

  it("creates a CAD Checkout session for the deposit", async () => {
    vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_abc");
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ id: "cs_test_9", url: "https://checkout.stripe.com/x" })));
    vi.stubGlobal("fetch", fetchMock);
    try {
      const c = await stripeProvider.createCheckout({
        depositId: "dep-9", amount: 2500, method: "card", email: "a@b.c",
        successUrl: "http://localhost/ok", cancelUrl: "http://localhost/no",
      });
      expect(c).toEqual({ url: "https://checkout.stripe.com/x", checkoutRef: "cs_test_9" });
      const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
      expect(url).toBe("https://api.stripe.com/v1/checkout/sessions");
      const form = new URLSearchParams(String(init.body));
      expect(form.get("line_items[0][price_data][currency]")).toBe("cad");
      expect(form.get("line_items[0][price_data][unit_amount]")).toBe("2500");
      expect(form.get("metadata[deposit_id]")).toBe("dep-9");
      expect((init.headers as Record<string, string>)["Idempotency-Key"]).toBe("checkout:dep-9");
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("fake provider", () => {
  it("only accepts webhooks signed with its secret", async () => {
    const body = JSON.stringify({ type: "paid", depositId: "d1", amount: 500, paymentRef: "p1" });
    expect(await fakeProvider.parseWebhook(body, new Headers({ "x-fake-signature": signFake(body) }))).toEqual({
      type: "paid", provider: "fake", depositId: "d1", amount: 500, paymentRef: "p1",
    });
    await expect(fakeProvider.parseWebhook(body, new Headers({ "x-fake-signature": "nope" }))).rejects.toThrow(/signature/);
  });

  it("is disabled in production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const body = JSON.stringify({ type: "paid", depositId: "d1", amount: 500 });
    await expect(fakeProvider.parseWebhook(body, new Headers({ "x-fake-signature": signFake(body) }))).rejects.toThrow(/disabled/);
  });
});

describe("economy maths", () => {
  it("play price: base + 0.5% of the pot, rounded up, capped", () => {
    expect(playPrice(0)).toBe(ECONOMY.playPriceBaseTokens);
    expect(playPrice(1)).toBe(ECONOMY.playPriceBaseTokens + 1);
    expect(playPrice(2000)).toBe(ECONOMY.playPriceBaseTokens + 10);
    expect(playPrice(10_000_000)).toBe(ECONOMY.playPriceCapTokens);
  });

  it("splits every paid play 85/15 without losing a token", () => {
    for (let price = 1; price <= 500; price++) {
      const { pot, rake } = splitPlay(price);
      expect(pot + rake).toBe(price);
      expect(pot).toBe(Math.floor(price * 0.85));
    }
  });
});
