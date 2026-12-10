export function NotConfigured() {
  return (
    <div className="rounded-xl bg-amber-400/10 p-5 text-sm ring-1 ring-amber-400/30">
      <p className="font-semibold text-amber-300">Supabase isn&apos;t connected yet</p>
      <p className="mt-1 text-white/70">
        Add your project&apos;s keys to <code className="font-mono">apps/web/.env.local</code> and apply the
        migration (see README → Supabase). The games still work without it.
      </p>
    </div>
  );
}
