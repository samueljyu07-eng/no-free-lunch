import { ECONOMY } from "@/config/economy";

export const formatTokens = (n: number) => n.toLocaleString("en-CA");

/** Play-money dollar equivalent (100 tokens = $1). */
export const formatDollars = (tokens: number) =>
  (tokens / ECONOMY.tokensPerDollar).toLocaleString("en-CA", { style: "currency", currency: "CAD" });
