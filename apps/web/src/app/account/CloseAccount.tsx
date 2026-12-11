"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { CLOSE_PHRASE } from "@/lib/account";

export function CloseAccount() {
  const router = useRouter();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ready = text.trim().toLowerCase() === CLOSE_PHRASE;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!ready) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/account/close", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirm: text }),
      });
      if (res.ok) {
        // Signed out now: go home and re-render the header without the session.
        router.push("/");
        router.refresh();
        return;
      }
      const data = await res.json().catch(() => ({}));
      setError(String(data.error ?? "Couldn't close the account. Try again."));
    } catch {
      setError("Network error. Try again.");
    }
    setBusy(false);
  }

  return (
    <form onSubmit={submit} className="mt-4 grid max-w-sm gap-2 text-sm">
      <label htmlFor="close-confirm" className="text-white/70">
        Type <span className="font-mono text-white">{CLOSE_PHRASE}</span> to confirm
      </label>
      <input
        id="close-confirm"
        value={text}
        onChange={(e) => setText(e.target.value)}
        autoComplete="off"
        className="rounded-lg bg-black/40 px-3 py-2 ring-1 ring-white/15 focus:outline-none focus:ring-red-400"
      />
      <button
        disabled={!ready || busy}
        className="rounded-lg bg-red-600 px-4 py-2 font-semibold text-white enabled:hover:bg-red-500 disabled:opacity-40"
      >
        {busy ? "Closing…" : "Close my account"}
      </button>
      {error && <p role="alert" className="text-red-300">{error}</p>}
    </form>
  );
}
