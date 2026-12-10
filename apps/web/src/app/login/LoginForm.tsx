"use client";

import { useActionState } from "react";
import { sendMagicLink, type LoginState } from "./actions";

export function LoginForm() {
  const [state, action, pending] = useActionState<LoginState, FormData>(sendMagicLink, { status: "idle" });

  if (state.status === "sent") {
    return (
      <div className="rounded-xl bg-emerald-400/10 p-5 ring-1 ring-emerald-400/30">
        <p className="font-semibold text-emerald-300">Check your email</p>
        <p className="mt-1 text-sm text-white/70">
          We sent a sign-in link to <span className="font-mono">{state.email}</span>. Open it on this device.
        </p>
      </div>
    );
  }

  return (
    <form action={action} className="space-y-3">
      <label className="block text-sm text-white/70" htmlFor="email">
        Email
      </label>
      <input
        id="email"
        name="email"
        type="email"
        required
        autoComplete="email"
        defaultValue={state.email}
        placeholder="you@example.com"
        className="w-full rounded-lg bg-white/5 px-3 py-2 ring-1 ring-white/15 outline-none focus:ring-white/40"
      />
      {state.status === "error" && <p className="text-sm text-red-400">{state.message}</p>}
      <button
        type="submit"
        disabled={pending}
        className="w-full rounded-lg bg-white px-4 py-2 font-semibold text-black hover:bg-white/90 disabled:opacity-60"
      >
        {pending ? "Sending…" : "Email me a sign-in link"}
      </button>
    </form>
  );
}
