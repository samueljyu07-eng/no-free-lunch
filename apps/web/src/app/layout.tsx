import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { AccountNav } from "@/components/AccountNav";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "No Free Lunch",
  description: "Skill challenges with a shared pot. Same seed for everyone; top score wins.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col bg-zinc-950 text-zinc-100">
        <header className="border-b border-white/10">
          <nav className="mx-auto flex max-w-7xl items-center gap-6 px-4 py-3 lg:px-8">
            <Link href="/" className="font-black tracking-tight">
              NO FREE LUNCH
            </Link>
            <span className="rounded bg-amber-400/15 px-2 py-0.5 text-xs font-semibold text-amber-300">
              Play money
            </span>
            <div className="ml-auto">
              <Suspense fallback={null}>
                <AccountNav />
              </Suspense>
            </div>
          </nav>
        </header>
        <main className="flex flex-1 flex-col">{children}</main>
      </body>
    </html>
  );
}
