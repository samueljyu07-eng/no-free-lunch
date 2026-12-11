/**
 * Facts the legal pages need. Bracketed values are placeholders: fill them in
 * once the company exists and a lawyer has reviewed the pages (see
 * docs/money-plan.md, step 0). Until then every page shows a draft notice.
 */
export const LEGAL = {
  /** Shown on every legal page until a lawyer has signed off. */
  isDraft: true,
  operator: "[Company legal name, once incorporated]",
  operatorAddress: "[Registered office address]",
  contactEmail: "[support email]",
  privacyEmail: "[privacy contact email]",
  /** Where the database is hosted (set when the Supabase project's region is chosen). */
  dataRegion: "[Supabase project region]",
  /** How long money and play records are kept after an account closes. Confirm with the accountant. */
  recordsRetention: "[retention period, e.g. 6 years: confirm with the accountant]",
  governingLaw: "British Columbia and the federal laws of Canada that apply there",
  lastUpdated: "2026-12-10",
} as const;
