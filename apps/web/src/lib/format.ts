import { ECONOMY } from "@/config/economy";

export const formatTokens = (n: number) => n.toLocaleString("en-CA");

/** Play-money dollar equivalent (100 tokens = $1). */
export const formatDollars = (tokens: number) =>
  (tokens / ECONOMY.tokensPerDollar).toLocaleString("en-CA", { style: "currency", currency: "CAD" });

/** "2d 4h 10m", "3h 5m" or "4m 09s" until a moment; "settling…" once it has passed. */
export function formatDuration(ms: number): string {
  if (ms <= 0) return "settling…";
  const s = Math.floor(ms / 1000);
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d > 0) return `${d}d ${h}h ${m}m`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m ${String(s % 60).padStart(2, "0")}s`;
}
