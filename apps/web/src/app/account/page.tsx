import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { NotConfigured } from "@/components/NotConfigured";
import { formatTokens } from "@/lib/format";
import { supabaseEnv } from "@/lib/supabase/env";
import { getUser } from "@/lib/supabase/server";
import { CloseAccount } from "./CloseAccount";

export const metadata = { title: "Your account · Money for Nothing" };

export default function AccountPage() {
  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-10 lg:px-8">
      <h1 className="text-3xl font-black">Your account and data</h1>
      <p className="mt-1 text-sm text-white/55">
        See what we hold, download it, or close your account. Details are in the{" "}
        <Link href="/privacy" className="underline hover:text-white">privacy policy</Link>.
      </p>
      <div className="mt-6">
        {supabaseEnv() ? (
          <Suspense fallback={<p className="text-white/50">Loading account…</p>}>
            <AccountView />
          </Suspense>
        ) : (
          <NotConfigured />
        )}
      </div>
    </div>
  );
}

async function AccountView() {
  const { supabase, user } = await getUser();
  if (!supabase) return <NotConfigured />;
  if (!user) redirect("/login");

  const [{ data: profile }, { data: wallet }] = await Promise.all([
    supabase.from("profiles").select("display_name, province, created_at").eq("id", user.id).maybeSingle(),
    supabase.from("wallets").select("total").eq("user_id", user.id).maybeSingle(),
  ]);
  const total = Number(wallet?.total ?? 0);

  return (
    <div className="grid gap-4">
      <section className="rounded-xl bg-white/5 p-5 ring-1 ring-white/10">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-white/50">Account</h2>
        <dl className="mt-3 grid grid-cols-[10rem_1fr] gap-y-2 text-sm">
          <dt className="text-white/50">Email</dt>
          <dd>{user.email}</dd>
          <dt className="text-white/50">Player name</dt>
          <dd className="font-mono">{profile?.display_name}</dd>
          <dt className="text-white/50">Province</dt>
          <dd>{profile?.province ?? "Not set"}</dd>
          <dt className="text-white/50">Member since</dt>
          <dd>{profile?.created_at ? new Date(profile.created_at).toLocaleDateString("en-CA") : "—"}</dd>
        </dl>
      </section>

      <section className="rounded-xl bg-white/5 p-5 ring-1 ring-white/10">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-white/50">Download your data</h2>
        <p className="mt-2 text-sm text-white/70">
          A JSON file with your profile, every token movement, every run (including input logs) and your deposits.
        </p>
        {/* A plain link: the browser downloads the file the route returns. */}
        <a
          href="/api/account/export"
          className="mt-3 inline-block rounded-lg bg-white px-4 py-2 text-sm font-semibold text-black hover:bg-white/90"
        >
          Download my data
        </a>
      </section>

      <section className="rounded-xl bg-red-500/5 p-5 ring-1 ring-red-500/30">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-red-300">Close account</h2>
        <ul className="mt-2 list-disc pl-5 text-sm text-white/70">
          <li>
            This is permanent. Your {formatTokens(total)} tokens are forfeited (they&apos;re play money with no cash
            value).
          </li>
          <li>Your runs in windows that are still open are withdrawn and can&apos;t win.</li>
          <li>Your email and sign-in details are deleted. Signing up again later starts a new account.</li>
          <li>
            Ledger, play and deposit records are kept under an anonymous account number, as the privacy policy explains.
          </li>
        </ul>
        <CloseAccount />
      </section>
    </div>
  );
}
