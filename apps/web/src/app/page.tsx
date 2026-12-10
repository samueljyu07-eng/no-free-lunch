import Image from "next/image";
import Link from "next/link";
import { Suspense } from "react";
import { GAME_IDS, type GameId } from "@nfl/engine";
import { Countdown } from "@/components/Countdown";
import { GAMES } from "@/games/meta";
import { loadWindows, type WindowInfo } from "@/lib/board";
import { formatDollars, formatTokens } from "@/lib/format";
import { supabaseEnv } from "@/lib/supabase/env";

export default function Home() {
  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-10 lg:px-8">
      <Image
        src="/brand/logo.png"
        alt="Money for Nothing"
        width={921}
        height={581}
        priority
        className="mb-8 h-40 w-auto sm:h-52"
      />
      <h1 className="text-4xl font-black tracking-tight">Pick a challenge</h1>
      <p className="mt-2 max-w-2xl text-white/60">
        Everyone in a payout window plays the same challenge, so the top score is pure skill. Paid plays build
        the pot; the best verified run when the window closes takes it all. One free play a day.
      </p>
      <Suspense fallback={<Cards windows={{}} loading />}>
        <LiveCards />
      </Suspense>
      <p className="mt-8 text-xs text-white/35">
        Test mode: deposits use simulated or Stripe test payments and tokens have no cash value.{" "}
        <Link href="/rules" className="underline">How it works</Link>
      </p>
    </div>
  );
}

async function LiveCards() {
  const windows = supabaseEnv() ? await loadWindows().catch(() => ({})) : {};
  return <Cards windows={windows} />;
}

function Cards({ windows, loading }: { windows: Partial<Record<GameId, WindowInfo>>; loading?: boolean }) {
  return (
    <div className="mt-8 grid gap-5 md:grid-cols-2 xl:grid-cols-4">
      {GAME_IDS.map((id) => {
        const g = GAMES[id];
        const w = windows[id];
        const dash = <span className="text-white/35">{loading ? "…" : "—"}</span>;
        return (
          <Link
            key={id}
            href={`/play/${id}`}
            className="group rounded-2xl bg-white/5 p-6 ring-1 ring-white/10 transition hover:-translate-y-0.5 hover:bg-white/[0.08]"
          >
            <div className="h-1.5 w-12 rounded-full" style={{ background: g.accent }} />
            <h2 className="mt-4 text-2xl font-bold">{g.title}</h2>
            <p className="mt-1 text-sm text-white/60">{g.tagline}</p>
            <dl className="mt-5 grid grid-cols-2 gap-y-1 text-sm">
              <dt className="text-white/45">Pot</dt>
              <dd className="text-right font-semibold tabular-nums">
                {w ? <>{formatTokens(w.pot)} <span className="font-normal text-white/40">{formatDollars(w.pot)}</span></> : dash}
              </dd>
              <dt className="text-white/45">Play price</dt>
              <dd className="text-right tabular-nums">{w ? `${formatTokens(w.playPrice)} tokens` : dash}</dd>
              <dt className="text-white/45">Payout in</dt>
              <dd className="text-right tabular-nums">{w ? <Countdown to={w.closesAt} /> : dash}</dd>
              <dt className="text-white/45">Top score</dt>
              <dd className="text-right tabular-nums">{w ? (w.topScore ?? "—") : dash}</dd>
            </dl>
            <p className="mt-5 font-mono text-xs text-white/50">{g.controls[0]?.keys}</p>
            <span className="mt-4 inline-block rounded-lg bg-white px-4 py-2 text-sm font-semibold text-black group-hover:bg-white/90">
              {w ? "Play for the pot" : "Play"}
            </span>
          </Link>
        );
      })}
    </div>
  );
}
