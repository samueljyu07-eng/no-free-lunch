import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getUser } from "@/lib/supabase/server";
import { supabaseEnv } from "@/lib/supabase/env";
import { formatDollars, formatTokens } from "@/lib/format";
import { NotConfigured } from "@/components/NotConfigured";

export default function WalletPage() {
  return (
    <div className="mx-auto w-full max-w-4xl px-4 py-10 lg:px-8">
      <h1 className="text-3xl font-black">Wallet</h1>
      <p className="mt-1 text-sm text-white/55">Play money: tokens have no cash value. 100 tokens = $1 for display only.</p>
      <div className="mt-6">
        {supabaseEnv() ? (
          <Suspense fallback={<p className="text-white/50">Loading wallet…</p>}>
            <WalletView />
          </Suspense>
        ) : (
          <NotConfigured />
        )}
      </div>
    </div>
  );
}

const KIND_LABEL: Record<string, string> = {
  signup_bonus: "Welcome tokens",
  play: "Paid play",
  payout: "Pot won",
  refund: "Refund",
};

async function WalletView() {
  const { supabase, user } = await getUser();
  if (!supabase) return <NotConfigured />;
  if (!user) redirect("/login");

  const [{ data: w }, { data: entries }] = await Promise.all([
    supabase.from("wallets").select("deposit, winnings, total").eq("user_id", user.id).maybeSingle(),
    supabase
      .from("ledger_entries")
      .select("id, amount, balance_after, created_at, ledger_accounts(kind), ledger_transactions(kind, memo)")
      .order("id", { ascending: false })
      .limit(100),
  ]);
  const deposit = Number(w?.deposit ?? 0);
  const winnings = Number(w?.winnings ?? 0);

  return (
    <>
      <div className="grid gap-4 sm:grid-cols-3">
        <Balance label="Total" tokens={deposit + winnings} strong />
        <Balance label="Deposit balance" tokens={deposit} note="Spend on plays" />
        <Balance label="Winnings" tokens={winnings} note="Prizes won" />
      </div>

      <h2 className="mt-10 mb-3 text-sm font-semibold uppercase tracking-wider text-white/50">History</h2>
      <div className="overflow-hidden rounded-xl ring-1 ring-white/10">
        <table className="w-full text-sm">
          <thead className="bg-white/5 text-left text-white/50">
            <tr>
              <th className="px-4 py-2 font-medium">When</th>
              <th className="px-4 py-2 font-medium">What</th>
              <th className="px-4 py-2 font-medium">Balance</th>
              <th className="px-4 py-2 text-right font-medium">Amount</th>
            </tr>
          </thead>
          <tbody>
            {(entries ?? []).map((e) => {
              const tx = e.ledger_transactions as unknown as { kind: string; memo: string | null } | null;
              const acct = e.ledger_accounts as unknown as { kind: string } | null;
              const amount = Number(e.amount);
              return (
                <tr key={e.id} className="border-t border-white/5">
                  <td className="px-4 py-2 text-white/60">{new Date(e.created_at).toLocaleString("en-CA")}</td>
                  <td className="px-4 py-2">{tx?.memo ?? KIND_LABEL[tx?.kind ?? ""] ?? tx?.kind}</td>
                  <td className="px-4 py-2 text-white/50">{acct?.kind === "player_winnings" ? "Winnings" : "Deposit"}</td>
                  <td className={`px-4 py-2 text-right tabular-nums ${amount > 0 ? "text-emerald-400" : "text-white/80"}`}>
                    {amount > 0 ? "+" : ""}
                    {formatTokens(amount)}
                  </td>
                </tr>
              );
            })}
            {!entries?.length && (
              <tr>
                <td colSpan={4} className="px-4 py-6 text-center text-white/40">
                  No activity yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </>
  );
}

function Balance({ label, tokens, note, strong }: { label: string; tokens: number; note?: string; strong?: boolean }) {
  return (
    <div className={`rounded-xl p-4 ring-1 ${strong ? "bg-white/10 ring-white/20" : "bg-white/5 ring-white/10"}`}>
      <div className="text-xs text-white/50">{label}</div>
      <div className="mt-1 text-3xl font-bold tabular-nums">{formatTokens(tokens)}</div>
      <div className="text-xs text-white/40">
        {formatDollars(tokens)} play money{note ? ` · ${note}` : ""}
      </div>
    </div>
  );
}
