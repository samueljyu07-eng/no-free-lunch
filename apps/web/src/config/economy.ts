/**
 * Every economy number lives here. Phase 1 uses none of these yet; phases 2–4
 * (wallet, play flow, payouts) read them from this file only.
 *
 * PLAY MONEY ONLY. Tokens have no cash value until real payments are added,
 * which needs sign-off first (see README → "Before real money").
 */
export const ECONOMY = {
  /** 100 tokens = $1 (display only in phase 1). */
  tokensPerDollar: 100,
  /** Grant for every new account. */
  signupBonusTokens: 1000,

  /** Play price = base + potPercent of the current pot, capped. Rounded up to whole tokens. */
  playPriceBaseTokens: 25,
  playPricePotPercent: 0.5,
  playPriceCapTokens: 500,

  /** Split of every paid play. Must sum to 100. */
  potSharePercent: 85,
  rakePercent: 15,

  /**
   * The house seeds every new window's pot with this many tokens (on top of
   * any carried-over pot). Funded from the house account through the ledger.
   * Placeholder value: confirm before phase 4.
   */
  windowStartingPotTokens: 1000,

  /** One free play per user per calendar day in this timezone, on any one game. */
  freePlaysPerDay: 1,
  timezone: "America/Vancouver",

  /** Payout windows close at these local times (0 = Sunday). */
  payoutCloses: [
    { weekday: 3, hour: 20, minute: 0 }, // Wednesday 8:00 PM
    { weekday: 5, hour: 20, minute: 0 }, // Friday 8:00 PM
  ],

  /** A playId must be submitted within this long of starting. */
  playSubmitWindowMinutes: 15,
  /** Play starts allowed per user per minute (rate limit). */
  playStartsPerMinute: 10,
} as const;
