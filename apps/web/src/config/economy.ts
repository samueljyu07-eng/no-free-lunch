/**
 * Every economy number lives here, and the database functions are seeded from
 * the same values (see supabase/migrations). Design: docs/money-plan.md.
 *
 * PLAY MONEY ONLY. Tokens have no cash value until real payments are added,
 * which needs legal sign-off and a separate go-ahead first.
 *
 * 1 token = 1 cent. All amounts are integer tokens.
 */
export const ECONOMY = {
  /** 100 tokens = $1. */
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
   * The house seeds each new window's pot with this many tokens ($10), on top of
   * any carryover, for the first `seedPotsForWeeks` weeks after launch only.
   * Funded from house:seed through the ledger.
   */
  windowStartingPotTokens: 1000,
  seedPotsForWeeks: 4,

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

  // ---- Real-money settings (unused until real payments are approved) ----
  /** Minimum deposits, in tokens (cents). */
  minDepositInteracTokens: 500,
  minDepositCardTokens: 1000,
  /** Withdrawals come from winnings only. */
  minWithdrawalTokens: 2000,
  /** Default weekly deposit limit; lowering is instant, raising waits this long. */
  weeklyDepositLimitTokens: 25_000,
  depositLimitRaiseDelayHours: 24,
  /** Withdrawals above this (or a first win) wait for a manual replay review. */
  manualReviewOverTokens: 50_000,
  manualReviewHoldHours: 48,
  minimumAge: 19,
} as const;
