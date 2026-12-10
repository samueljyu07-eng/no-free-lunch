import { Suspense } from "react";
import { notFound, redirect } from "next/navigation";
import { fakeEnabled } from "@/lib/payments/fake";
import { getUser } from "@/lib/supabase/server";
import { formatDollars, formatTokens } from "@/lib/format";
import { completeFakePayment } from "./actions";

/** The fake provider's "hosted checkout page". Development only. */
export default function FakeCheckoutPage({ params }: PageProps<"/pay/fake/[id]">) {
  return (
    <div className="mx-auto w-full max-w-md px-4 py-16">
      <Suspense fallback={<p className="text-white/50">Loading…</p>}>
        <Checkout params={params} />
      </Suspense>
    </div>
  );
}

async function Checkout({ params }: { params: PageProps<"/pay/fake/[id]">["params"] }) {
  if (!fakeEnabled()) notFound();
  const { id } = await params;
  const { supabase, user } = await getUser();
  if (!supabase) notFound();
  if (!user) redirect("/login");
  const { data: d } = await supabase.from("deposits").select("id, amount, method, status").eq("id", id).maybeSingle();
  if (!d) notFound();
  const amount = Number(d.amount);

  return (
    <div className="rounded-2xl bg-white p-6 text-zinc-900 shadow-2xl">
      <p className="text-xs font-bold uppercase tracking-widest text-amber-600">Test payment, no real money</p>
      <h1 className="mt-2 text-2xl font-black">{formatDollars(amount)} CAD</h1>
      <p className="text-sm text-zinc-500">
        {formatTokens(amount)} tokens by {d.method === "interac" ? "Interac" : "card"} · Money for Nothing
      </p>
      {d.status !== "pending" ? (
        <p className="mt-6 rounded-lg bg-zinc-100 p-3 text-sm">
          This payment is already <b>{d.status}</b>.{" "}
          <a className="underline" href="/wallet">Back to wallet</a>
        </p>
      ) : (
        <form action={completeFakePayment} className="mt-6 grid gap-2">
          <input type="hidden" name="deposit" value={d.id} />
          <button name="outcome" value="paid" className="rounded-lg bg-zinc-900 px-4 py-3 font-semibold text-white hover:bg-zinc-700">
            Pay (simulated)
          </button>
          <button name="outcome" value="failed" className="rounded-lg bg-zinc-100 px-4 py-3 font-semibold hover:bg-zinc-200">
            Decline payment
          </button>
        </form>
      )}
      <p className="mt-4 text-xs text-zinc-400">
        A stand-in for the payment provider&apos;s hosted page. It sends the same signed webhook a real provider would.
      </p>
    </div>
  );
}
