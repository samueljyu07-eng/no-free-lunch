import "server-only";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { connection } from "next/server";
import { supabaseEnv } from "./env";

/**
 * A Supabase client acting as the signed-in user (RLS applies). Create one per
 * request. Returns null if Supabase isn't configured.
 */
export async function createClient() {
  const env = supabaseEnv();
  if (!env) return null;
  // Per-user data is request-time only. Without this, partial prefetching
  // prerenders with cookies and Supabase's auth client trips the Date.now()
  // check (it reads the clock for token expiry). Render callers inside <Suspense>.
  await connection();
  const store = await cookies();
  return createServerClient(env.url, env.key, {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (toSet) => {
        try {
          toSet.forEach(({ name, value, options }) => store.set(name, value, options));
        } catch {
          // Called from a Server Component, which can't set cookies. The proxy
          // refreshes the session, so this is safe to ignore.
        }
      },
    },
  });
}

/** The signed-in user, verified with Supabase Auth, or null. */
export async function getUser() {
  const supabase = await createClient();
  if (!supabase) return { supabase: null, user: null };
  const { data } = await supabase.auth.getUser();
  return { supabase, user: data.user };
}
