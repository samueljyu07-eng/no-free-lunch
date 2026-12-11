import Link from "next/link";
import type { ReactNode } from "react";
import { LEGAL } from "@/config/legal";

/** Shared frame for Terms, Privacy and the contest rules: title, draft notice, prose styles. */
export function LegalPage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <article className="mx-auto w-full max-w-3xl px-4 py-10 text-white/80 lg:px-8 [&_a]:text-white [&_a]:underline [&_h2]:mt-8 [&_h2]:text-lg [&_h2]:font-bold [&_h2]:text-white [&_li]:mt-1 [&_ol]:list-decimal [&_ol]:pl-5 [&_p]:mt-3 [&_ul]:list-disc [&_ul]:pl-5">
      <h1 className="text-3xl font-black text-white">{title}</h1>
      <p className="mt-1 text-sm text-white/45">Last updated {LEGAL.lastUpdated}</p>
      {LEGAL.isDraft && (
        <p className="mt-4 rounded-lg bg-amber-400/10 p-3 text-sm text-amber-200 ring-1 ring-amber-400/30">
          Draft for the test build. A lawyer has not reviewed this page, and bracketed details are still to be filled
          in. Deposits are test-mode only and tokens have no cash value.
        </p>
      )}
      {children}
    </article>
  );
}

/** Footer links to the legal pages, shown on every page. */
export function LegalFooter() {
  return (
    <footer className="border-t border-white/10">
      <nav className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-4 text-sm text-white/45 lg:px-8">
        <Link href="/rules" className="hover:text-white">Contest rules</Link>
        <Link href="/terms" className="hover:text-white">Terms</Link>
        <Link href="/privacy" className="hover:text-white">Privacy</Link>
        <Link href="/account" className="hover:text-white">Your account and data</Link>
        <span className="ml-auto">19+ · Test mode · Tokens have no cash value</span>
      </nav>
    </footer>
  );
}
