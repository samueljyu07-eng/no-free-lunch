"use client";

import Link from "next/link";

/** Shown when a page fails to render. The server has already reported it; the digest matches the server log. */
export default function ErrorPage({ error, retry }: { error: unknown; retry: () => void }) {
  const digest = error instanceof Error && "digest" in error ? String((error as { digest?: string }).digest) : null;
  return (
    <div className="mx-auto w-full max-w-xl px-4 py-16 text-center">
      <h1 className="text-2xl font-black">Something went wrong</h1>
      <p className="mt-2 text-white/60">
        We&apos;ve logged the problem. Your balance and runs are safe: they only change on the server.
      </p>
      <div className="mt-6 flex justify-center gap-3">
        <button onClick={() => retry()} className="rounded-lg bg-white px-4 py-2 text-sm font-semibold text-black hover:bg-white/90">
          Try again
        </button>
        <Link href="/" className="rounded-lg bg-white/10 px-4 py-2 text-sm font-semibold hover:bg-white/15">
          Home
        </Link>
      </div>
      {digest && <p className="mt-6 font-mono text-xs text-white/35">Reference: {digest}</p>}
    </div>
  );
}
