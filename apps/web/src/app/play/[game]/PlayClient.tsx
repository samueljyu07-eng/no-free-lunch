"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { getEngine, toSeed, verifyRun, type GameId, type InputLog } from "@nfl/engine";
import { GameStage, type RunResult, type StagePhase } from "@/components/GameStage";
import { GAMES } from "@/games/meta";
import { formatDollars, formatDuration, formatTokens } from "@/lib/format";

/** Practice runs use this seed (never a live window's seed) unless ?seed= is given. */
export const PRACTICE_SEED = 20261209;

interface Board {
  configured: boolean;
  window?: {
    windowId: number;
    closesAt: string;
    pot: number;
    playPrice: number;
    plays: number;
    topScore: number | null;
  } | null;
  leaderboard?: { rank: number; name: string; score: number; isMe: boolean }[];
  last?: { closesAt: string; pot: number; winner: string | null; winningScore: number | null } | null;
  me?: { name: string | null; balance: number; freePlayAvailable: boolean; locked: boolean } | null;
}

type Run =
  | { kind: "practice"; seed: number }
  | { kind: "window"; seed: number; playId: string; price: number; free: boolean; expiresAt: string };

type Outcome =
  | { kind: "practice"; ok: true; score: number; inputs: number; endTick: number }
  | { kind: "practice"; ok: false; reason: string }
  | { kind: "window"; status: "submitting" }
  | { kind: "window"; status: "verified"; score: number; rank: number | null }
  | { kind: "window"; status: "rejected" | "expired" | "error"; reason: string };

async function fetchBoard(game: GameId): Promise<Board> {
  try {
    const res = await fetch(`/api/board?game=${game}`, { cache: "no-store" });
    return res.ok ? await res.json() : { configured: false };
  } catch {
    return { configured: false };
  }
}

export function PlayClient({ game }: { game: GameId }) {
  const meta = GAMES[game];
  const router = useRouter();
  const params = useSearchParams();
  const seedParam = params.get("seed");
  const practiceSeed = toSeed(seedParam && Number.isFinite(Number(seedParam)) ? Number(seedParam) : PRACTICE_SEED);

  const [board, setBoard] = useState<Board | null>(null);
  const [chosenRun, setRun] = useState<Run | null>(null);
  const [runKey, setRunKey] = useState(0);
  const [phase, setPhase] = useState<StagePhase>("ready");
  const [score, setScore] = useState(0);
  const [log, setLog] = useState<InputLog | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [replaying, setReplaying] = useState(false);
  const [starting, setStarting] = useState<"paid" | "free" | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Without a server, go straight to practice (the phase 1 behaviour).
  const offline = !!board && !board.configured;
  const run = useMemo<Run | null>(
    () => chosenRun ?? (offline ? { kind: "practice", seed: practiceSeed } : null),
    [chosenRun, offline, practiceSeed],
  );

  const refresh = useCallback(() => fetchBoard(game).then(setBoard), [game]);

  useEffect(() => {
    let alive = true;
    const load = () => fetchBoard(game).then((b) => alive && setBoard(b));
    void load();
    const t = setInterval(load, 30_000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [game]);

  const mount = (r: Run | null) => {
    setRun(r);
    setPhase("ready");
    setScore(0);
    setLog(null);
    setOutcome(null);
    setReplaying(false);
    setRunKey((k) => k + 1);
  };

  const toLobby = useCallback(() => {
    setError(null);
    if (board?.configured) mount(null);
    else mount({ kind: "practice", seed: practiceSeed });
  }, [board?.configured, practiceSeed]);

  async function startWindowPlay(free: boolean) {
    setStarting(free ? "free" : "paid");
    setError(null);
    try {
      const res = await fetch("/api/plays/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ game, free, requestId: crypto.randomUUID() }),
      });
      const body = await res.json();
      if (!res.ok) {
        setError(body.error ?? "Couldn't start the play.");
        if (res.status === 401) router.push("/login");
        return;
      }
      mount({ kind: "window", seed: body.seed, playId: body.playId, price: body.price, free, expiresAt: body.expiresAt });
      void refresh();
    } catch {
      setError("Network error. Nothing was charged unless the play started; check your wallet.");
    } finally {
      setStarting(null);
    }
  }

  const onFinish = useCallback(
    async ({ log: runLog }: RunResult) => {
      if (!run) return;
      setLog(runLog);
      if (run.kind === "practice") {
        const v = verifyRun(getEngine(game), run.seed, runLog);
        setOutcome(v.ok ? { kind: "practice", ok: true, score: v.score, inputs: v.inputs, endTick: v.endTick } : { kind: "practice", ok: false, reason: v.detail });
        return;
      }
      setOutcome({ kind: "window", status: "submitting" });
      try {
        const res = await fetch("/api/plays/submit", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ playId: run.playId, log: runLog }),
        });
        const body = await res.json();
        if (!res.ok) setOutcome({ kind: "window", status: "error", reason: body.error ?? "Submission failed." });
        else if (body.status === "verified") setOutcome({ kind: "window", status: "verified", score: body.score, rank: body.rank });
        else setOutcome({ kind: "window", status: body.status, reason: body.reason ?? "" });
      } catch {
        setOutcome({ kind: "window", status: "error", reason: "Network error while submitting. Try again from this screen." });
      }
      void refresh();
    },
    [game, run, refresh],
  );

  const retrySubmit = () => {
    if (log) void onFinish({ log, state: { tick: 0, over: true, score: 0 } });
  };

  // Shortcuts after a run: R = again (practice) or back to the lobby, Esc = quit.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.repeat) return;
      if (e.code === "Escape") router.push("/");
      if (e.code === "KeyR" && phase === "over") {
        if (run?.kind === "practice") mount({ kind: "practice", seed: run.seed });
        else toLobby();
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [phase, run, router, toLobby]);

  const w = board?.window ?? null;
  const me = board?.me ?? null;

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-1 flex-col gap-6 px-4 py-6 lg:flex-row lg:items-start lg:px-8">
      <section className="relative min-w-0 flex-1">
        {run ? (
          <>
            <GameStage
              key={`${game}:${runKey}`}
              game={game}
              seed={run.seed}
              mode={replaying ? "replay" : "play"}
              replayLog={replaying ? (log ?? undefined) : undefined}
              speed={replaying ? 2 : 1}
              onPhase={setPhase}
              onTick={(s) => setScore(s.score)}
              onFinish={replaying ? undefined : onFinish}
            />
            {run.kind === "window" && phase !== "over" && (
              <div className="pointer-events-none absolute left-1/2 top-3 -translate-x-1/2 rounded-full bg-black/60 px-3 py-1 text-xs font-semibold text-amber-300">
                {run.free ? "Free play" : `Paid play · ${formatTokens(run.price)} tokens`} · counts for the pot
              </div>
            )}
            {phase === "over" && outcome && (
              <GameOver
                outcome={outcome}
                replaying={replaying}
                onAgain={() => (run.kind === "practice" ? mount({ kind: "practice", seed: run.seed }) : toLobby())}
                againLabel={run.kind === "practice" ? "Practice again" : "Play again"}
                onReplay={() => {
                  setReplaying(true);
                  setPhase("countdown");
                  setRunKey((k) => k + 1);
                }}
                onRetry={retrySubmit}
              />
            )}
          </>
        ) : (
          <Lobby
            game={game}
            board={board}
            starting={starting}
            error={error}
            onPaid={() => startWindowPlay(false)}
            onFree={() => startWindowPlay(true)}
            onPractice={() => mount({ kind: "practice", seed: practiceSeed })}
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
          <Stat label={replaying ? "Replay score" : "Score"} value={score} big />
          <Stat label="Top score" value={w?.topScore ?? "—"} big />
        </div>

        <Panel title="This window">
          {board?.configured && w ? (
            <dl className="grid grid-cols-2 gap-y-2 text-sm">
              <dt className="text-white/50">Pot</dt>
              <dd className="text-right font-semibold tabular-nums">
                {formatTokens(w.pot)} <span className="text-white/40">({formatDollars(w.pot)})</span>
              </dd>
              <dt className="text-white/50">Play price</dt>
              <dd className="text-right tabular-nums">{formatTokens(w.playPrice)} tokens</dd>
              <dt className="text-white/50">Payout in</dt>
              <dd className="text-right tabular-nums">
                <Countdown to={w.closesAt} onDone={refresh} />
              </dd>
              <dt className="text-white/50">Plays</dt>
              <dd className="text-right tabular-nums">{w.plays}</dd>
            </dl>
          ) : (
            <p className="text-sm text-white/40">
              {board === null ? "Loading…" : board.configured ? "Window not open yet." : "Server not connected: practice mode only."}
            </p>
          )}
          {board?.last && (
            <p className="mt-3 border-t border-white/10 pt-3 text-xs text-white/50">
              Last window:{" "}
              {board.last.winner
                ? `${board.last.winner} won ${formatTokens(board.last.pot)} tokens with ${board.last.winningScore}`
                : `no valid runs, ${formatTokens(board.last.pot)} tokens carried over`}
            </p>
          )}
        </Panel>

        <Panel title="Leaderboard">
          <Leaderboard rows={board?.leaderboard ?? []} />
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
              <span className="text-white/50">Again (after a run)</span>
            </li>
            <li className="flex justify-between gap-3">
              <kbd className="font-mono text-white/90">Esc</kbd>
              <span className="text-white/50">Quit</span>
            </li>
          </ul>
        </Panel>

        {me && (
          <p className="text-xs text-white/40">
            Playing as <span className="font-mono text-white/60">{me.name}</span> · balance {formatTokens(me.balance)} tokens
          </p>
        )}
      </aside>
    </div>
  );
}

function Lobby({
  game,
  board,
  starting,
  error,
  onPaid,
  onFree,
  onPractice,
}: {
  game: GameId;
  board: Board | null;
  starting: "paid" | "free" | null;
  error: string | null;
  onPaid: () => void;
  onFree: () => void;
  onPractice: () => void;
}) {
  const meta = GAMES[game];
  const w = board?.window;
  const me = board?.me;
  const short = !!(w && me && me.balance < w.playPrice);

  return (
    <div
      className="relative mx-auto flex flex-col items-center justify-center gap-5 overflow-hidden rounded-2xl bg-gradient-to-b from-white/[0.07] to-white/[0.02] p-8 text-center ring-1 ring-white/10"
      style={{ aspectRatio: `${meta.width} / ${meta.height}`, width: `min(100%, calc(min(78vh, 820px) * ${meta.width / meta.height}))` }}
    >
      <div className="h-1.5 w-14 rounded-full" style={{ background: meta.accent }} />
      <h2 className="text-3xl font-black">{meta.title}</h2>
      {board === null ? (
        <p className="text-white/50">Loading…</p>
      ) : (
        <>
          {w && (
            <p className="text-white/60">
              Pot <b className="text-white">{formatTokens(w.pot)} tokens</b> · top score wins at the payout.
              <br />
              Everyone in this window plays the same challenge.
            </p>
          )}
          <div className="grid w-full max-w-xs gap-2">
            {!me ? (
              <Link href="/login" className="rounded-lg bg-white px-4 py-3 font-semibold text-black hover:bg-white/90">
                Sign in to play for the pot
              </Link>
            ) : me.locked ? (
              <p className="rounded-lg bg-red-500/10 p-3 text-sm text-red-300">Your account is locked for review.</p>
            ) : w ? (
              <>
                <button
                  type="button"
                  onClick={onPaid}
                  disabled={!!starting || short}
                  className="rounded-lg bg-white px-4 py-3 font-semibold text-black hover:bg-white/90 disabled:opacity-50"
                >
                  {starting === "paid" ? "Starting…" : `Play for ${formatTokens(w.playPrice)} tokens`}
                </button>
                {short && (
                  <Link href="/wallet" className="text-sm text-amber-300 underline">
                    Not enough tokens: add funds
                  </Link>
                )}
                <button
                  type="button"
                  onClick={onFree}
                  disabled={!!starting || !me.freePlayAvailable}
                  className="rounded-lg bg-white/10 px-4 py-3 font-semibold hover:bg-white/15 disabled:opacity-40"
                >
                  {starting === "free" ? "Starting…" : me.freePlayAvailable ? "Use today's free play" : "Free play used today"}
                </button>
              </>
            ) : (
              <p className="text-sm text-white/50">No window is open for this game right now.</p>
            )}
            <button type="button" onClick={onPractice} className="rounded-lg px-4 py-2 text-sm text-white/60 hover:text-white">
              Practice (free, doesn&apos;t count)
            </button>
          </div>
          {error && <p className="max-w-xs text-sm text-red-300">{error}</p>}
          <p className="max-w-sm text-xs text-white/35">
            Paid plays: 85% goes to the pot, 15% to the house. You have 15 minutes from starting a play to finish it.
          </p>
        </>
      )}
    </div>
  );
}

function GameOver({
  outcome,
  replaying,
  onAgain,
  againLabel,
  onReplay,
  onRetry,
}: {
  outcome: Outcome;
  replaying: boolean;
  onAgain: () => void;
  againLabel: string;
  onReplay: () => void;
  onRetry: () => void;
}) {
  const canReplay =
    (outcome.kind === "practice" && outcome.ok) || (outcome.kind === "window" && outcome.status === "verified");
  return (
    <div className="absolute inset-0 flex items-center justify-center">
      <div className="mx-4 w-full max-w-sm rounded-2xl bg-zinc-900/95 p-6 text-center shadow-2xl ring-1 ring-white/10">
        {replaying ? (
          <p className="text-lg font-semibold">Replay finished</p>
        ) : outcome.kind === "practice" ? (
          outcome.ok ? (
            <>
              <p className="text-sm uppercase tracking-widest text-white/50">Practice score</p>
              <p className="my-1 text-6xl font-black">{outcome.score}</p>
              <p className="text-xs text-white/40">Practice runs don&apos;t count for the pot.</p>
            </>
          ) : (
            <>
              <p className="text-lg font-semibold text-red-400">Run rejected</p>
              <p className="text-sm text-white/60">{outcome.reason}</p>
            </>
          )
        ) : outcome.status === "submitting" ? (
          <p className="py-6 text-lg font-semibold text-white/70">Verifying your run on the server…</p>
        ) : outcome.status === "verified" ? (
          <>
            <p className="text-sm uppercase tracking-widest text-white/50">Verified score</p>
            <p className="my-1 text-6xl font-black">{outcome.score}</p>
            <p className="text-sm text-white/60">
              {outcome.rank ? (
                <>
                  You&apos;re <b className="text-white">#{outcome.rank}</b> in this window
                </>
              ) : (
                "Your best run in this window counts."
              )}
            </p>
          </>
        ) : (
          <>
            <p className="text-lg font-semibold text-red-400">
              {outcome.status === "expired" ? "Play expired" : outcome.status === "rejected" ? "Run rejected" : "Not submitted"}
            </p>
            <p className="text-sm text-white/60">{outcome.reason}</p>
            {outcome.status === "error" && (
              <button type="button" onClick={onRetry} className="mt-3 text-sm underline">
                Retry submission
              </button>
            )}
          </>
        )}
        {!(outcome.kind === "window" && outcome.status === "submitting") && (
          <div className="mt-5 flex flex-wrap justify-center gap-2">
            <button
              type="button"
              onClick={onAgain}
              className="rounded-lg bg-white px-4 py-2 text-sm font-semibold text-black hover:bg-white/90"
            >
              {againLabel} <kbd className="ml-1 text-black/50">R</kbd>
            </button>
            {!replaying && canReplay && (
              <button type="button" onClick={onReplay} className="rounded-lg bg-white/10 px-4 py-2 text-sm font-semibold hover:bg-white/20">
                Watch replay
              </button>
            )}
            <Link href="/" className="rounded-lg px-4 py-2 text-sm text-white/60 hover:text-white">
              Quit <kbd className="ml-1 text-white/40">Esc</kbd>
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}

type LeaderRow = { rank: number; name: string; score: number; isMe: boolean };

function Row({ r }: { r: LeaderRow }) {
  return (
    <li className={`flex items-center gap-3 rounded px-2 py-1 text-sm ${r.isMe ? "bg-amber-400/15 text-amber-200" : ""}`}>
      <span className="w-6 text-right tabular-nums text-white/40">{r.rank}</span>
      <span className="flex-1 truncate font-mono">{r.isMe ? `${r.name} (you)` : r.name}</span>
      <span className="font-semibold tabular-nums">{r.score}</span>
    </li>
  );
}

function Leaderboard({ rows }: { rows: LeaderRow[] }) {
  if (rows.length === 0) return <p className="text-sm text-white/40">No verified runs yet. Be the first.</p>;
  const top = rows.slice(0, 10);
  const mine = rows.find((r) => r.isMe && r.rank > 10);
  return (
    <ol className="space-y-0.5">
      {top.map((r) => (
        <Row key={r.rank} r={r} />
      ))}
      {mine && (
        <>
          <li className="px-2 text-white/30">…</li>
          <Row r={mine} />
        </>
      )}
    </ol>
  );
}

function Countdown({ to, onDone }: { to: string; onDone?: () => void }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const ms = Date.parse(to) - now;
  useEffect(() => {
    if (ms <= 0) onDone?.();
  }, [ms <= 0]); // eslint-disable-line react-hooks/exhaustive-deps
  return <>{formatDuration(ms)}</>;
}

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
