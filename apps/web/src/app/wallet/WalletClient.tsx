"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { formatDollars } from "@/lib/format";

type Method = "interac" | "card";

async function post(url: string, body: unknown): Promise<{ ok: boolean; data: Record<string, unknown> }> {
  try {
    const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    return { ok: res.ok, data: await res.json() };
  } catch {
    return { ok: false, data: { error: "Network error. Try again." } };
  }
}

export function AddFunds(props: {
  eligible: boolean;
  methods: readonly Method[];
  providers: { id: string; label: string; methods: readonly Method[] }[];
  minInterac: number;
  minCard: number;
  remaining: number;
  minimumAge: number;
  provinces: { code: string; name: string; allowed: boolean }[];
}) {
  const [eligible, setEligible] = useState(props.eligible);
  if (!eligible) return <Eligibility {...props} onDone={() => setEligible(true)} />;
  return <DepositForm {...props} />;
}

function Eligibility({
  minimumAge,
  provinces,
  onDone,
}: {
  minimumAge: number;
  provinces: { code: string; name: string; allowed: boolean }[];
  onDone: () => void;
}) {
  const [province, setProvince] = useState("");
  const [age, setAge] = useState(false);
  const [rules, setRules] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const { ok, data } = await post("/api/payments/eligibility", { province, age, rules });
    setBusy(false);
    if (ok) onDone();
    else setError(String(data.error ?? "Couldn't save."));
  }

  return (
    <form onSubmit={submit} className="mt-3 grid gap-3 text-sm">
      <p className="text-white/60">Before your first deposit:</p>
      <label className="grid gap-1">
        <span className="text-white/50">Province or territory</span>
        <select
          required
          value={province}
          onChange={(e) => setProvince(e.target.value)}
          className="rounded-lg bg-zinc-900 px-3 py-2 ring-1 ring-white/15"
        >
          <option value="">Choose…</option>
          {provinces.map((p) => (
            <option key={p.code} value={p.code} disabled={!p.allowed}>
              {p.name}
              {p.allowed ? "" : " (not available)"}
            </option>
          ))}
        </select>
      </label>
      <label className="flex items-start gap-2">
        <input type="checkbox" checked={age} onChange={(e) => setAge(e.target.checked)} className="mt-1" />
        <span>I am {minimumAge} or older.</span>
      </label>
      <label className="flex items-start gap-2">
        <input type="checkbox" checked={rules} onChange={(e) => setRules(e.target.checked)} className="mt-1" />
        <span>
          I accept the{" "}
          <Link href="/rules" className="underline" target="_blank">
            contest rules
          </Link>{" "}
          (draft).
        </span>
      </label>
      {error && <p className="text-red-300">{error}</p>}
      <button
        disabled={busy || !province || !age || !rules}
        className="justify-self-start rounded-lg bg-white px-4 py-2 font-semibold text-black disabled:opacity-50"
      >
        {busy ? "Saving…" : "Continue"}
      </button>
    </form>
  );
}

const PRESETS = [500, 1000, 2000, 5000];

function DepositForm({
  methods,
  providers,
  minInterac,
  minCard,
  remaining,
}: {
  methods: readonly Method[];
  providers: { id: string; label: string; methods: readonly Method[] }[];
  minInterac: number;
  minCard: number;
  remaining: number;
}) {
  const [method, setMethod] = useState<Method>(methods.includes("interac") ? "interac" : "card");
  const [amount, setAmount] = useState(1000);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const min = method === "interac" ? minInterac : minCard;
  const provider = providers.find((p) => p.methods.includes(method));

  async function pay() {
    setBusy(true);
    setError(null);
    const { ok, data } = await post("/api/payments/checkout", { amount, method });
    if (ok && typeof data.url === "string") {
      window.location.assign(data.url);
      return;
    }
    setBusy(false);
    setError(String(data.error ?? "Couldn't start the payment."));
  }

  return (
    <div className="mt-3 grid gap-4 text-sm">
      <div className="flex gap-2">
        {methods.map((m) => (
          <button
            key={m}
            type="button"
            onClick={() => setMethod(m)}
            className={`rounded-lg px-3 py-2 font-semibold ring-1 ${method === m ? "bg-white text-black ring-white" : "ring-white/15 hover:bg-white/10"}`}
          >
            {m === "interac" ? "Interac" : "Card"}
            <span className={`ml-1 text-xs font-normal ${method === m ? "text-black/50" : "text-white/40"}`}>
              min {formatDollars(m === "interac" ? minInterac : minCard)}
            </span>
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {PRESETS.map((p) => (
          <button
            key={p}
            type="button"
            onClick={() => setAmount(p)}
            disabled={p < min}
            className={`rounded-lg px-3 py-1.5 tabular-nums ring-1 disabled:opacity-30 ${amount === p ? "bg-white/15 ring-white/40" : "ring-white/10 hover:bg-white/10"}`}
          >
            {formatDollars(p)}
          </button>
        ))}
        <label className="flex items-center gap-1 text-white/50">
          $
          <input
            type="number"
            min={min / 100}
            step={1}
            value={amount / 100}
            onChange={(e) => setAmount(Math.round(Number(e.target.value) * 100))}
            className="w-20 rounded-lg bg-zinc-900 px-2 py-1.5 text-white ring-1 ring-white/15"
          />
        </label>
      </div>
      <button
        type="button"
        onClick={pay}
        disabled={busy || amount < min || amount > remaining}
        className="justify-self-start rounded-lg bg-white px-4 py-2 font-semibold text-black disabled:opacity-50"
      >
        {busy ? "Opening checkout…" : `Add ${formatDollars(amount)} (${amount.toLocaleString("en-CA")} tokens)`}
      </button>
      {amount > remaining && <p className="text-amber-300">That&apos;s over your weekly limit ({formatDollars(remaining)} left).</p>}
      {error && <p className="text-red-300">{error}</p>}
      <p className="text-xs text-white/40">
        {provider?.id === "stripe"
          ? "Opens Stripe Checkout in test mode. Use card 4242 4242 4242 4242, any future date and any CVC."
          : "Opens a simulated payment page. No real money moves."}{" "}
        Your balance updates once the provider confirms the payment.
      </p>
    </div>
  );
}

export function DepositLimit({ current, delayHours }: { current: number; delayHours: number }) {
  const router = useRouter();
  const [value, setValue] = useState(current / 100);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const tokens = Math.round(value * 100);
    const { ok, data } = await post("/api/payments/limit", { limit: tokens });
    setBusy(false);
    if (!ok) return setMsg(String(data.error ?? "Couldn't save."));
    setMsg(tokens > current ? `Raises take effect after ${delayHours} hours.` : "Saved.");
    router.refresh();
  }

  return (
    <form onSubmit={save} className="mt-4 flex items-center gap-2 text-sm">
      <span className="text-white/50">$</span>
      <input
        type="number"
        min={0}
        step={1}
        value={value}
        onChange={(e) => setValue(Number(e.target.value))}
        className="w-24 rounded-lg bg-zinc-900 px-2 py-1.5 ring-1 ring-white/15"
      />
      <button disabled={busy} className="rounded-lg bg-white/10 px-3 py-1.5 font-semibold hover:bg-white/15 disabled:opacity-50">
        Set
      </button>
      {msg && <span className="text-xs text-white/50">{msg}</span>}
    </form>
  );
}

/** After returning from checkout: shows the deposit's state and waits for the webhook. */
export function DepositStatus({ status, amount, cancelled }: { status: string; amount: number; cancelled: boolean }) {
  const router = useRouter();
  const [tries, setTries] = useState(0);
  useEffect(() => {
    if (status !== "pending" || cancelled || tries >= 15) return;
    const t = setTimeout(() => {
      setTries((n) => n + 1);
      router.refresh();
    }, 2000);
    return () => clearTimeout(t);
  }, [status, cancelled, tries, router]);

  const text =
    status === "credited"
      ? `Payment confirmed: ${formatDollars(amount)} added to your deposit balance.`
      : status === "failed" || cancelled
        ? "Payment cancelled. Nothing was charged."
        : tries >= 15
          ? "Still waiting for the provider to confirm. Your balance updates as soon as it does."
          : "Waiting for the payment provider to confirm…";
  const tone =
    status === "credited"
      ? "bg-emerald-500/10 text-emerald-200 ring-emerald-500/30"
      : status === "failed" || cancelled
        ? "bg-white/5 text-white/60 ring-white/10"
        : "bg-amber-400/10 text-amber-200 ring-amber-400/30";
  return <p className={`mb-6 rounded-xl p-4 text-sm ring-1 ${tone}`}>{text}</p>;
}
