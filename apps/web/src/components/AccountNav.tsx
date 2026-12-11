import Link from "next/link";
import { getUser } from "@/lib/supabase/server";
import { formatTokens } from "@/lib/format";

/** Header: balance + wallet link when signed in, a sign-in link otherwise. Reads cookies, so render inside <Suspense>. */
export async function AccountNav() {
  const { supabase, user } = await getUser();
  if (!supabase) return null;
  if (!user) {
    return (
      <Link href="/login" className="rounded-lg bg-white px-3 py-1.5 text-sm font-semibold text-black hover:bg-white/90">
        Sign in
      </Link>
    );
  }
  const { data } = await supabase.from("wallets").select("total").eq("user_id", user.id).maybeSingle();
  return (
    <div className="flex items-center gap-3 text-sm">
      <Link href="/wallet" className="rounded-lg bg-white/10 px-3 py-1.5 font-semibold tabular-nums hover:bg-white/15">
        {formatTokens(Number(data?.total ?? 0))} tokens
      </Link>
      <Link href="/account" className="text-white/50 hover:text-white">
        Account
      </Link>
      <form action="/auth/signout" method="post">
        <button className="text-white/50 hover:text-white">Sign out</button>
      </form>
    </div>
  );
}
