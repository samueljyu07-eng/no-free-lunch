import { Suspense } from "react";
import { redirect } from "next/navigation";
import { ECONOMY, PROVINCE_NAMES } from "@/config/economy";
import { NotConfigured } from "@/components/NotConfigured";
import { formatDollars, formatTokens } from "@/lib/format";
import { paymentsSummary } from "@/lib/payments";
import { supabaseEnv } from "@/lib/supabase/env";
import { getUser } from "@/lib/supabase/server";
import { AddFunds, DepositLimit, DepositStatus } from "./WalletClient";

export default function WalletPage({ searchParams }: PageProps<"/wallet">) {
  return (
    <div className="mx-auto w-full max-w-4xl px-4 py-10 lg:px-8">
      <h1 className="text-3xl font-black">Wallet</h1>
      <p className="mt-1 text-sm text-white/55">
        Test mode: deposits use simulated or Stripe test payments, and tokens have no cash value. 100 tokens = $1.
      </p>
      <div className="mt-6">
        {supabaseEnv() ? (
          <Suspense fallback={<p className="text-white/50">Loading wallet…</p>}>
            <WalletView searchParams={searchParams} />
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
  deposit: "Deposit",
  deposit_reversal: "Deposit reversed",
  account_close: "Account closed",
};

async function WalletView({ searchParams }: { searchParams: PageProps<"/wallet">["searchParams"] }) {
  const { supabase, user } = await getUser();
  if (!supabase) return <NotConfigured />;
  if (!user) redirect("/login");
  const sp = await searchParams;
  const depositParam = typeof sp.deposit === "string" ? sp.deposit : null;

  const [{ data: w }, { data: entries }, { data: profile }, { data: deposits }] = await Promise.all([
    supabase.from("wallets").select("deposit, winnings, total").eq("user_id", user.id).maybeSingle(),
    supabase
      .from("ledger_entries")
      .select("id, amount, balance_after, created_at, ledger_accounts(kind), ledger_transactions(kind, memo)")
      .order("id", { ascending: false })
      .limit(100),
    supabase
      .from("profiles")
      .select("display_name, province, age_confirmed_at, rules_accepted_at, locked_at, weekly_deposit_limit, pending_deposit_limit, pending_deposit_limit_at")
      .eq("id", user.id)
      .maybeSingle(),
    supabase
      .from("deposits")
      .select("id, amount, method, provider, status, created_at, credited_at")
      .order("created_at", { ascending: false })
      .limit(10),
  ]);
  const deposit = Number(w?.deposit ?? 0);
  const winnings = Number(w?.winnings ?? 0);
  const payments = paymentsSummary();

  const { limit, usedThisWeek, pendingDue } = depositLimits(profile, deposits ?? []);
  const eligible = !!(profile?.age_confirmed_at && profile?.rules_accepted_at && profile?.province);
  const shown = depositParam ? (deposits ?? []).find((d) => d.id === depositParam) : undefined;

  return (
    <>
      {profile?.locked_at && (
        <p className="mb-6 rounded-xl bg-red-500/10 p-4 text-sm text-red-200 ring-1 ring-red-500/30">
          Your account is locked for review (for example after a disputed payment). Plays and deposits are paused.
        </p>
      )}
      {shown && (
        <DepositStatus status={shown.status} amount={Number(shown.amount)} cancelled={sp.cancelled === "1"} />
      )}

      <div className="grid gap-4 sm:grid-cols-3">
        <Balance label="Total" tokens={deposit + winnings} strong />
        <Balance label="Deposit balance" tokens={deposit} note="Spend on plays" />
        <Balance label="Winnings" tokens={winnings} note="Prizes won" />
      </div>

      <div className="mt-8 grid gap-4 md:grid-cols-[1fr_18rem]">
        <section className="rounded-xl bg-white/5 p-5 ring-1 ring-white/10">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-white/50">Add funds (test mode)</h2>
          {!payments.enabled ? (
            <p className="mt-2 text-sm text-white/50">
              Deposits are switched off. Set <code className="font-mono">STRIPE_SECRET_KEY</code> (test key) or run in
              development to use simulated payments.
            </p>
          ) : profile?.locked_at ? (
            <p className="mt-2 text-sm text-white/50">Unavailable while the account is locked.</p>
          ) : (
            <AddFunds
              eligible={eligible}
              methods={payments.methods}
              providers={payments.providers}
              minInterac={ECONOMY.minDepositInteracTokens}
              minCard={ECONOMY.minDepositCardTokens}
              remaining={Math.max(limit - usedThisWeek, 0)}
              minimumAge={ECONOMY.minimumAge}
              provinces={Object.entries(PROVINCE_NAMES).map(([code, name]) => ({
                code,
                name,
                allowed: (ECONOMY.allowedProvinces as readonly string[]).includes(code),
              }))}
            />
          )}
        </section>
        <section className="rounded-xl bg-white/5 p-5 ring-1 ring-white/10">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-white/50">Weekly deposit limit</h2>
          <p className="mt-2 text-2xl font-bold tabular-nums">{formatDollars(limit)}</p>
          <p className="text-xs text-white/45">{formatDollars(Math.max(limit - usedThisWeek, 0))} left this week</p>
          {profile?.pending_deposit_limit != null && !pendingDue && (
            <p className="mt-2 text-xs text-amber-300">
              Raising to {formatDollars(Number(profile.pending_deposit_limit))} on{" "}
              {new Date(profile.pending_deposit_limit_at!).toLocaleString("en-CA")}
            </p>
          )}
          <DepositLimit current={limit} delayHours={ECONOMY.depositLimitRaiseDelayHours} />
        </section>
      </div>

      {!!deposits?.length && (
        <>
          <h2 className="mt-10 mb-3 text-sm font-semibold uppercase tracking-wider text-white/50">Deposits</h2>
          <ul className="divide-y divide-white/5 overflow-hidden rounded-xl text-sm ring-1 ring-white/10">
            {deposits.map((d) => (
              <li key={d.id} className="flex items-center gap-4 px-4 py-2">
                <span className="text-white/60">{new Date(d.created_at).toLocaleString("en-CA")}</span>
                <span className="flex-1">
                  {d.method === "interac" ? "Interac" : "Card"}{" "}
                  <span className="text-white/40">via {d.provider === "fake" ? "simulated provider" : "Stripe (test)"}</span>
                </span>
                <span className={STATUS_STYLE[d.status] ?? ""}>{d.status}</span>
                <span className="w-24 text-right tabular-nums">{formatDollars(Number(d.amount))}</span>
              </li>
            ))}
          </ul>
        </>
      )}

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
      <p className="mt-6 text-xs text-white/35">
        Playing as <span className="font-mono">{profile?.display_name}</span>. Cash-out is not available: it needs identity
        verification and legal sign-off first.
      </p>
    </>
  );
}

/** Effective weekly limit and what's been deposited in the last 7 days (mirrors public.deposit_limit). */
function depositLimits(
  profile: { weekly_deposit_limit: number | null; pending_deposit_limit: number | null; pending_deposit_limit_at: string | null } | null,
  deposits: { status: string; amount: number; credited_at: string | null }[],
) {
  const now = Date.now();
  const pendingDue = !!profile?.pending_deposit_limit_at && Date.parse(profile.pending_deposit_limit_at) <= now;
  const limit = Number(
    (pendingDue ? profile?.pending_deposit_limit : null) ?? profile?.weekly_deposit_limit ?? ECONOMY.weeklyDepositLimitTokens,
  );
  const weekAgo = now - 7 * 86_400_000;
  const usedThisWeek = deposits
    .filter((d) => d.status === "credited" && d.credited_at && Date.parse(d.credited_at) > weekAgo)
    .reduce((s, d) => s + Number(d.amount), 0);
  return { limit, usedThisWeek, pendingDue };
}

const STATUS_STYLE: Record<string, string> = {
  credited: "text-emerald-400",
  pending: "text-amber-300",
  failed: "text-white/40",
  reversed: "text-red-400",
};

function Balance({ label, tokens, note, strong }: { label: string; tokens: number; note?: string; strong?: boolean }) {
  return (
    <div className={`rounded-xl p-4 ring-1 ${strong ? "bg-white/10 ring-white/20" : "bg-white/5 ring-white/10"}`}>
      <div className="text-xs text-white/50">{label}</div>
      <div className="mt-1 text-3xl font-bold tabular-nums">{formatTokens(tokens)}</div>
      <div className="text-xs text-white/40">
        {formatDollars(tokens)} (test){note ? ` · ${note}` : ""}
      </div>
    </div>
  );
}
