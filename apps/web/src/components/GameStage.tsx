"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  Recorder,
  TICKS_PER_SECOND,
  getEngine,
  inputsByTick,
  type BaseState,
  type GameId,
  type InputLog,
} from "@nfl/engine";
import { BLOCKED_KEYS, GAMES, type Controls } from "@/games/meta";

export type StagePhase = "ready" | "countdown" | "playing" | "over";

export interface RunResult {
  log: InputLog;
  state: BaseState;
}

interface Props {
  game: GameId;
  seed: number;
  /** "play" records a live run; "replay" plays back `replayLog`. */
  mode: "play" | "replay";
  replayLog?: InputLog;
  /** Playback speed multiplier for replays. */
  speed?: number;
  onPhase?: (phase: StagePhase) => void;
  onTick?: (state: BaseState) => void;
  onFinish?: (result: RunResult) => void;
}

const STEP_MS = 1000 / TICKS_PER_SECOND;
const COUNTDOWN_MS = 1800;
/** Most ticks simulated per frame (stops a huge catch-up after a stall). */
const MAX_STEPS_PER_FRAME = 8;

/**
 * One run. Give it a new React `key` for every run (restart, replay): a fresh
 * mount is a fresh Recorder and phase.
 */
export function GameStage({ game, seed, mode, replayLog, speed = 1, onPhase, onTick, onFinish }: Props) {
  const meta = GAMES[game];
  const initial: StagePhase = mode === "replay" ? "countdown" : "ready";
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const recRef = useRef<Recorder<BaseState, string> | null>(null);
  const phaseRef = useRef<StagePhase>(initial);
  const [phase, setPhaseState] = useState<StagePhase>(initial);
  const [count, setCount] = useState(3);
  // Live control state for games that steer continuously (read once per tick).
  const controls = useRef<Controls>({ held: new Set(), pointer: null, pointerDown: false, last: "pointer" });

  // Keep callbacks in refs so the loop never restarts because a parent re-rendered.
  const cb = useRef({ onPhase, onTick, onFinish });
  useLayoutEffect(() => {
    cb.current = { onPhase, onTick, onFinish };
  });

  const setPhase = useCallback((p: StagePhase) => {
    phaseRef.current = p;
    setPhaseState(p);
    cb.current.onPhase?.(p);
  }, []);

  useEffect(() => {
    recRef.current = new Recorder(getEngine(game), seed);
  }, [game, seed]);

  const begin = useCallback(() => {
    if (phaseRef.current === "ready") setPhase("countdown");
  }, [setPhase]);

  // Countdown, then play. The simulation does not run during the countdown.
  useEffect(() => {
    if (phase !== "countdown") return;
    const started = performance.now();
    const ms = mode === "replay" ? 600 : COUNTDOWN_MS;
    const id = setInterval(() => {
      const left = ms - (performance.now() - started);
      if (left <= 0) {
        clearInterval(id);
        setPhase("playing");
      } else setCount(Math.ceil((left / ms) * 3));
    }, 50);
    return () => clearInterval(id);
  }, [phase, mode, setPhase]);

  // Render + fixed-timestep simulation loop.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const fit = () => {
      const dpr = window.devicePixelRatio || 1;
      const w = Math.round(canvas.clientWidth * dpr);
      const h = Math.round(canvas.clientHeight * dpr);
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
    };
    const ro = new ResizeObserver(fit);
    ro.observe(canvas);
    fit();

    const byTick = mode === "replay" && replayLog ? inputsByTick(replayLog) : null;
    let raf = 0;
    let last = performance.now();
    let acc = 0;
    let lastReported = -1;

    const frame = (now: number) => {
      const rec = recRef.current;
      if (rec) {
        const playing = phaseRef.current === "playing";
        if (playing) {
          acc += Math.min(now - last, 250) * (mode === "replay" ? speed : 1);
          let steps = 0;
          const cap = MAX_STEPS_PER_FRAME * (mode === "replay" ? Math.ceil(speed) : 1);
          while (acc >= STEP_MS && steps < cap && !rec.over) {
            if (byTick) {
              const a = byTick.get(rec.state.tick);
              if (a) rec.press(a);
            } else if (meta.poll) {
              const a = meta.poll(rec.state, controls.current);
              if (a) rec.press(a);
            }
            rec.tick();
            acc -= STEP_MS;
            steps++;
          }
          if (steps === cap) acc = 0;
          if (rec.over) {
            acc = 0;
            setPhase("over");
            cb.current.onFinish?.({ log: rec.log, state: rec.state });
          }
        } else {
          acc = 0;
        }
        last = now;

        ctx.setTransform(canvas.width / meta.width, 0, 0, canvas.height / meta.height, 0, 0);
        meta.render(ctx, rec.state, playing ? acc / STEP_MS : 0);
        if (rec.state.tick !== lastReported) {
          lastReported = rec.state.tick;
          cb.current.onTick?.(rec.state);
        }
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [meta, mode, replayLog, speed, setPhase]);

  // Keyboard: one input per physical press; block page scrolling while active.
  useEffect(() => {
    if (mode !== "play") return;
    const down = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLElement && e.target.closest("input, textarea, select, [contenteditable]")) return;
      const p = phaseRef.current;
      const active = p === "ready" || p === "countdown" || p === "playing";
      const action = meta.keys[e.code];
      if (active && (BLOCKED_KEYS.has(e.code) || action)) e.preventDefault();
      if (e.repeat) return;
      controls.current.held.add(e.code);
      if (action || BLOCKED_KEYS.has(e.code) || e.code === "KeyA" || e.code === "KeyD") controls.current.last = "keys";
      if (p === "ready" && (e.code === "Space" || e.code === "Enter")) {
        begin();
        return;
      }
      if (p === "playing" && action) recRef.current?.press(action);
    };
    const up = (e: KeyboardEvent) => controls.current.held.delete(e.code);
    const release = () => {
      controls.current.held.clear();
      controls.current.pointerDown = false;
    };
    const pointerUp = () => (controls.current.pointerDown = false);
    window.addEventListener("keydown", down, { passive: false });
    window.addEventListener("keyup", up);
    window.addEventListener("blur", release);
    window.addEventListener("pointerup", pointerUp);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", release);
      window.removeEventListener("pointerup", pointerUp);
    };
  }, [meta, mode, begin]);

  const toLogical = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return {
      x: ((e.clientX - r.left) / r.width) * meta.width,
      y: ((e.clientY - r.top) / r.height) * meta.height,
    };
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (mode !== "play") return;
    controls.current.pointer = toLogical(e);
    controls.current.last = "pointer";
  };

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (mode !== "play" || e.button !== 0) return;
    if (phaseRef.current === "ready") return begin();
    if (phaseRef.current !== "playing" || !recRef.current) return;
    const { x, y } = toLogical(e);
    controls.current.pointer = { x, y };
    controls.current.pointerDown = true;
    const a = meta.pointer(recRef.current.state, x, y);
    if (a) recRef.current.press(a);
  };

  return (
    <div
      className="relative mx-auto select-none overflow-hidden rounded-2xl shadow-2xl ring-1 ring-white/10"
      style={{
        aspectRatio: `${meta.width} / ${meta.height}`,
        width: `min(100%, calc(min(78vh, 820px) * ${meta.width / meta.height}))`,
      }}
    >
      <canvas
        ref={canvasRef}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onContextMenu={(e) => e.preventDefault()}
        className="block h-full w-full touch-none"
        aria-label={`${meta.title} game board`}
      />
      {phase === "ready" && mode === "play" && (
        <button
          type="button"
          onClick={begin}
          className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/55 text-white backdrop-blur-[2px]"
        >
          <span className="text-3xl font-bold">{meta.title}</span>
          <span className="rounded-full bg-white px-5 py-2 text-sm font-semibold text-black">
            Press Space or click to start
          </span>
          <span className="text-sm text-white/70">{meta.controls[0]?.keys}</span>
        </button>
      )}
      {phase === "countdown" && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/30">
          <span key={count} className="animate-ping-once text-8xl font-black text-white drop-shadow-lg">
            {mode === "replay" ? "▶" : count}
          </span>
        </div>
      )}
    </div>
  );
}
