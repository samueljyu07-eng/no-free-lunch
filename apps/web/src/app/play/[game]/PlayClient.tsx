"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { getEngine, toSeed, verifyRun, type GameId, type InputLog, type VerifyResult } from "@nfl/engine";
import { GameStage, type RunResult, type StagePhase } from "@/components/GameStage";
import { GAMES } from "@/games/meta";

/** Phase 1: everyone plays the same fixed test seed unless ?seed= is given. */
export const TEST_SEED = 20261209;

export function PlayClient({ game }: { game: GameId }) {
  const meta = GAMES[game];
  const router = useRouter();
  const params = useSearchParams();
  const seedParam = Number(params.get("seed"));
  const seed = toSeed(Number.isFinite(seedParam) && params.get("seed") ? seedParam : TEST_SEED);

  const [runKey, setRunKey] = useState(0);
  const [phase, setPhase] = useState<StagePhase>("ready");
  const [score, setScore] = useState(0);
  const [result, setResult] = useState<{ log: InputLog; verified: VerifyResult; cause: string | null } | null>(null);
  const [replay, setReplay] = useState<InputLog | null>(null);
  const [best, setBest] = useState(0);

  const restart = useCallback(() => {
    setPhase("ready");
    setReplay(null);
    setResult(null);
    setScore(0);
    setRunKey((k) => k + 1);
  }, []);

  const onFinish = useCallback(
    ({ log, state }: RunResult) => {
      // Phase 1 stand-in for the server: re-simulate the log from the seed and
      // trust only that score. Phase 3 moves this exact call to a server route.
      const verified = verifyRun(getEngine(game), seed, log);
      setResult({ log, verified, cause: (state as { cause?: string | null }).cause ?? null });
      if (verified.ok) setBest((b) => Math.max(b, verified.score));
    },
    [game, seed],
  );

  // Shortcuts after a run: R = play again, Esc = quit.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.repeat) return;
      if (e.code === "Escape") router.push("/");
      if (e.code === "KeyR" && (phase === "over" || replay)) restart();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [phase, replay, restart, router]);

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-1 flex-col gap-6 px-4 py-6 lg:flex-row lg:items-start lg:px-8">
      <section className="relative min-w-0 flex-1">
        <GameStage
          key={`${game}:${seed}:${runKey}`}
          game={game}
          seed={seed}
          mode={replay ? "replay" : "play"}
          replayLog={replay ?? undefined}
          speed={replay ? 2 : 1}
          onPhase={setPhase}
          onTick={(s) => setScore(s.score)}
          onFinish={replay ? undefined : onFinish}
        />
        {phase === "over" && (result || replay) && (
          <GameOver
            replaying={!!replay}
            result={result}
            onAgain={restart}
            onReplay={() => {
              if (!result) return;
              setPhase("countdown");
              setReplay(result.log);
              setRunKey((k) => k + 1);
            }}
          />
        )}
      </section>

      <aside className="w-full shrink-0 space-y-4 lg:w-80">
        <div>
          <h1 className="text-2xl font-bold" style={{ color: meta.accent }}>
            {meta.title}
          </h1>
          <p className="text-sm text-white/60">{meta.tagline}</p>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <Stat label={replay ? "Replay score" : "Score"} value={score} big />
          <Stat label="Your best (local)" value={best} big />
        </div>

        <Panel title="This window">
          <dl className="grid grid-cols-2 gap-y-2 text-sm">
            <dt className="text-white/50">Pot</dt>
            <dd className="text-right text-white/40">not connected</dd>
            <dt className="text-white/50">Play price</dt>
            <dd className="text-right text-white/40">not connected</dd>
            <dt className="text-white/50">Payout in</dt>
            <dd className="text-right text-white/40">not connected</dd>
          </dl>
          <p className="mt-3 text-xs text-white/40">
            Local test build: runs use a fixed seed and are verified in your browser. Pot, pricing,
            countdown and the live leaderboard arrive with the server in phases 2–4.
          </p>
        </Panel>

        <Panel title="Leaderboard">
          <p className="text-sm text-white/40">Live top 100 appears here once runs are submitted to the server.</p>
        </Panel>

        <Panel title="Controls">
          <ul className="space-y-1.5 text-sm">
            {meta.controls.map((c) => (
              <li key={c.keys} className="flex justify-between gap-3">
                <kbd className="font-mono text-white/90">{c.keys}</kbd>
                <span className="text-white/50">{c.does}</span>
              </li>
            ))}
            <li className="flex justify-between gap-3">
              <kbd className="font-mono text-white/90">R</kbd>
              <span className="text-white/50">Play again (after a run)</span>
            </li>
            <li className="flex justify-between gap-3">
              <kbd className="font-mono text-white/90">Esc</kbd>
              <span className="text-white/50">Quit</span>
            </li>
          </ul>
        </Panel>

        <p className="text-xs text-white/35">
          Seed <span className="font-mono">{seed}</span>. Everyone with this seed gets the identical challenge.
        </p>
      </aside>
    </div>
  );
}

function GameOver({
  replaying,
  result,
  onAgain,
  onReplay,
}: {
  replaying: boolean;
  result: { log: InputLog; verified: VerifyResult; cause: string | null } | null;
  onAgain: () => void;
  onReplay: () => void;
}) {
  const v = result?.verified;
  return (
    <div className="absolute inset-0 flex items-center justify-center">
      <div className="mx-4 w-full max-w-sm rounded-2xl bg-zinc-900/95 p-6 text-center shadow-2xl ring-1 ring-white/10">
        {replaying ? (
          <p className="text-lg font-semibold">Replay finished</p>
        ) : v?.ok ? (
          <>
            <p className="text-sm uppercase tracking-widest text-white/50">Verified score</p>
            <p className="my-1 text-6xl font-black">{v.score}</p>
            <p className="text-xs text-white/40">
              Re-simulated from {v.inputs} inputs over {v.endTick} ticks
              {result?.cause ? ` · ended by ${CAUSE[result.cause] ?? result.cause}` : ""}
            </p>
          </>
        ) : (
          <>
            <p className="text-lg font-semibold text-red-400">Run rejected</p>
            <p className="text-sm text-white/60">{v && !v.ok ? v.detail : ""}</p>
          </>
        )}
        <div className="mt-5 flex justify-center gap-2">
          <button
            type="button"
            onClick={onAgain}
            className="rounded-lg bg-white px-4 py-2 text-sm font-semibold text-black hover:bg-white/90"
          >
            Play again <kbd className="ml-1 text-black/50">R</kbd>
          </button>
          {!replaying && v?.ok && (
            <button
              type="button"
              onClick={onReplay}
              className="rounded-lg bg-white/10 px-4 py-2 text-sm font-semibold hover:bg-white/20"
            >
              Watch replay
            </button>
          )}
          <Link href="/" className="rounded-lg px-4 py-2 text-sm text-white/60 hover:text-white">
            Quit <kbd className="ml-1 text-white/40">Esc</kbd>
          </Link>
        </div>
      </div>
    </div>
  );
}

const CAUSE: Record<string, string> = {
  wall: "hitting a wall",
  self: "hitting yourself",
  full: "filling the board",
  wrong: "a wrong lane",
  miss: "a miss",
  crash: "crashing into another worm",
  time: "the time limit",
};

function Stat({ label, value, big }: { label: string; value: number | string; big?: boolean }) {
  return (
    <div className="rounded-xl bg-white/5 p-3 ring-1 ring-white/10">
      <div className="text-xs text-white/50">{label}</div>
      <div className={big ? "text-3xl font-bold tabular-nums" : "text-lg"}>{value}</div>
    </div>
  );
}

function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-xl bg-white/5 p-4 ring-1 ring-white/10">
      <h2 className="mb-2 text-xs font-semibold uppercase tracking-wider text-white/50">{title}</h2>
      {children}
    </div>
  );
}
