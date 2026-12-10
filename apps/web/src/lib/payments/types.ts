/** Payment providers. Real gaming processors (Nuvei, Paysafe, Gigadat) plug in here later. */
export type ProviderId = "fake" | "stripe";
export type DepositMethod = "interac" | "card";

export interface CheckoutRequest {
  depositId: string;
  /** Tokens = cents (CAD). */
  amount: number;
  method: DepositMethod;
  email: string | null;
  successUrl: string;
  cancelUrl: string;
}

export interface Checkout {
  /** Where to send the player: the provider's hosted payment page. */
  url: string;
  /** The provider's id for this checkout. */
  checkoutRef: string;
}

/** What a verified webhook means for us, whatever the provider. */
export type PaymentEvent =
  | { type: "paid"; provider: ProviderId; depositId: string; amount: number; paymentRef: string | null }
  | { type: "failed"; provider: ProviderId; depositId: string }
  | { type: "disputed"; provider: ProviderId; paymentRef: string }
  | { type: "ignored"; provider: ProviderId; reason: string };

export interface PaymentProvider {
  id: ProviderId;
  label: string;
  methods: readonly DepositMethod[];
  createCheckout(req: CheckoutRequest): Promise<Checkout>;
  /** Verify a webhook's signature and translate it. Throws on a bad signature. */
  parseWebhook(rawBody: string, headers: Headers): Promise<PaymentEvent>;
}
