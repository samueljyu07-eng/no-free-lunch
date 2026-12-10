import { supabaseEnv } from "@/lib/supabase/env";
import { NotConfigured } from "@/components/NotConfigured";
import { LoginForm } from "./LoginForm";

export default function LoginPage() {
  return (
    <div className="mx-auto w-full max-w-sm px-4 py-16">
      <h1 className="text-3xl font-black">Sign in</h1>
      <p className="mt-2 text-sm text-white/60">
        No password: we email you a link. New accounts start with 1,000 play-money tokens.
      </p>
      <div className="mt-6">{supabaseEnv() ? <LoginForm /> : <NotConfigured />}</div>
    </div>
  );
}
