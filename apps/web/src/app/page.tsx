import Image from "next/image";
import Link from "next/link";
import { GAME_IDS } from "@nfl/engine";
import { GAMES } from "@/games/meta";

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
        Same seed for everyone in a payout window, so the top score is pure skill. This is the local
        test build: games run on a fixed test seed and nothing is charged.
      </p>
      <div className="mt-8 grid gap-5 md:grid-cols-2 xl:grid-cols-4">
        {GAME_IDS.map((id) => {
          const g = GAMES[id];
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
                <dd className="text-right text-white/35">—</dd>
                <dt className="text-white/45">Play price</dt>
                <dd className="text-right text-white/35">—</dd>
                <dt className="text-white/45">Payout in</dt>
                <dd className="text-right text-white/35">—</dd>
                <dt className="text-white/45">Your best</dt>
                <dd className="text-right text-white/35">—</dd>
              </dl>
              <p className="mt-5 font-mono text-xs text-white/50">{g.controls[0]?.keys}</p>
              <span className="mt-4 inline-block rounded-lg bg-white px-4 py-2 text-sm font-semibold text-black group-hover:bg-white/90">
                Play test run
              </span>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
