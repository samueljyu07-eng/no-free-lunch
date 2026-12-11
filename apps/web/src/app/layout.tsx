import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { Suspense } from "react";
import { AccountNav } from "@/components/AccountNav";
import { LegalFooter } from "@/components/LegalPage";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Money for Nothing",
  description: "Skill challenges with a shared pot. Same seed for everyone; top score wins.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col bg-zinc-950 text-zinc-100">
        <header className="border-b border-white/10">
          <nav className="mx-auto flex max-w-7xl items-center gap-6 px-4 py-2 lg:px-8">
            <Link href="/" aria-label="Money for Nothing, home" className="shrink-0">
              <Image src="/brand/logo.png" alt="Money for Nothing" width={921} height={581} priority className="h-12 w-auto" />
            </Link>
            <span className="rounded bg-amber-400/15 px-2 py-0.5 text-xs font-semibold text-amber-300">
              Test mode
            </span>
            <Link href="/rules" className="text-sm text-white/50 hover:text-white">
              How it works
            </Link>
            <div className="ml-auto">
              <Suspense fallback={null}>
                <AccountNav />
              </Suspense>
            </div>
          </nav>
        </header>
        <main className="flex flex-1 flex-col">{children}</main>
        <LegalFooter />
      </body>
    </html>
  );
}
