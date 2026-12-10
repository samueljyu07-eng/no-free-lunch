/**
 * Every economy number lives here, and the database functions are seeded from
 * the same values (see supabase/migrations). Design: docs/money-plan.md.
 *
 * Deposits run in TEST MODE only (fake provider or Stripe test keys). Tokens
 * have no cash value until legal sign-off; live keys are refused in code.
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
  /**
   * Provinces/territories allowed to deposit. Placeholder until the lawyer
   * clears the list (Quebec is likely excluded, so it is left out here).
   */
  allowedProvinces: ["AB", "BC", "MB", "NB", "NL", "NS", "NT", "NU", "ON", "PE", "SK", "YT"],
} as const;

export const PROVINCE_NAMES: Record<string, string> = {
  AB: "Alberta", BC: "British Columbia", MB: "Manitoba", NB: "New Brunswick",
  NL: "Newfoundland and Labrador", NS: "Nova Scotia", NT: "Northwest Territories",
  NU: "Nunavut", ON: "Ontario", PE: "Prince Edward Island", QC: "Quebec",
  SK: "Saskatchewan", YT: "Yukon",
};

/** Play price for a pot, in tokens. Mirrors public.play_price() in the database. */
export function playPrice(potTokens: number): number {
  const permille = Math.round(ECONOMY.playPricePotPercent * 10);
  const variable = Math.ceil((Math.max(potTokens, 0) * permille) / 1000);
  return Math.min(ECONOMY.playPriceCapTokens, ECONOMY.playPriceBaseTokens + variable);
}

/** Split of a paid play: the pot gets the rounded-down share, the rake the rest. */
export function splitPlay(priceTokens: number): { pot: number; rake: number } {
  const pot = Math.floor((priceTokens * ECONOMY.potSharePercent) / 100);
  return { pot, rake: priceTokens - pot };
}
