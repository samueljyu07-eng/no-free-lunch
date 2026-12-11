import { describe, expect, it } from "vitest";
import { ECONOMY } from "../../apps/web/src/config/economy";
import { usePool } from "./helpers";

const { q, fails, newUser, wallet, balance } = usePool();

type Close = { status: string; already: boolean; forfeited?: number; runs_withdrawn?: number };

async function close(user: string): Promise<Close> {
  const [r] = await q<{ r: Close }>("select public.profile_close($1) as r", [user]);
  return r!.r;
}

async function freshGame(): Promise<string> {
  const id = `test_${crypto.randomUUID().slice(0, 8)}`;
  await q("insert into public.games (id) values ($1)", [id]);
  return id;
}

async function startAndSubmit(user: string, game: string, score: number) {
  const [s] = await q<{ r: { play_id: string } }>("select public.play_start($1, $2, false, $3) as r", [
    user, game, crypto.randomUUID(),
  ]);
  const play = s!.r.play_id;
  await q("select public.play_submit($1, $2, true, $3, 60, 0, '[]'::jsonb, null)", [play, user, score]);
  return play;
}

describe("profile_close", () => {
  it("forfeits the balance to house:promo through the ledger and anonymises the profile", async () => {
    const u = await newUser();
    await q("select public.profile_confirm_eligibility($1, 'BC')", [u]);
    const promoBefore = await balance("house:promo");

    const r = await close(u);
    expect(r).toMatchObject({ status: "closed", already: false, forfeited: ECONOMY.signupBonusTokens });
    expect(await wallet(u)).toEqual({ deposit: 0, winnings: 0 });
    expect(await balance("house:promo")).toBe(promoBefore + ECONOMY.signupBonusTokens);

    const [p] = await q(
      "select email, province, age_confirmed_at, rules_accepted_at, locked_at, closed_at from public.profiles where id = $1",
      [u],
    );
    expect(p).toMatchObject({ email: null, province: null, age_confirmed_at: null, rules_accepted_at: null });
    expect(p!.locked_at).not.toBeNull();
    expect(p!.closed_at).not.toBeNull();

    const [tx] = await q("select kind from public.ledger_transactions where idempotency_key = $1", [`close:${u}`]);
    expect(tx!.kind).toBe("account_close");
  });

  it("is idempotent", async () => {
    const u = await newUser();
    await close(u);
    expect(await close(u)).toMatchObject({ status: "closed", already: true });
  });

  it("withdraws runs from open windows so a closed account can't win, and blocks new plays", async () => {
    const game = await freshGame();
    const closer = await newUser();
    const other = await newUser();
    const mine = await startAndSubmit(closer, game, 50);
    await startAndSubmit(other, game, 10);

    const r = await close(closer);
    expect(r.runs_withdrawn).toBe(1);
    const [p] = await q("select status, reject_reason from public.plays where id = $1", [mine]);
    expect(p).toMatchObject({ status: "rejected", reject_reason: "account_closed" });

    const board = await q<{ score: number }>("select score from public.leaderboard where game = $1", [game]);
    expect(board.map((b) => b.score)).toEqual([10]);

    expect(await fails("select public.play_start($1, $2, true, $3)", [closer, game, crypto.randomUUID()])).toMatch(
      /account_locked/,
    );
  });

  it("refuses while a recent deposit could still be credited", async () => {
    const u = await newUser();
    await q("select public.profile_confirm_eligibility($1, 'BC')", [u]);
    await q("select public.deposit_create($1, 'fake', 'interac', $2)", [u, ECONOMY.minDepositInteracTokens]);
    expect(await fails("select public.profile_close($1)", [u])).toMatch(/deposit_pending/);
  });

  it("lets the auth user be deleted while the ledger keeps the tombstone", async () => {
    const u = await newUser();
    await close(u);
    await q("delete from auth.users where id = $1", [u]);
    const [p] = await q("select closed_at from public.profiles where id = $1", [u]);
    expect(p!.closed_at).not.toBeNull();
    const accounts = await q("select id from public.ledger_accounts where user_id = $1", [u]);
    expect(accounts).toHaveLength(2);
  });

  it("can only be called by the server", async () => {
    const [r] = await q<{ anon: boolean; authed: boolean; server: boolean }>(
      `select has_function_privilege('anon', 'public.profile_close(uuid)', 'execute') as anon,
              has_function_privilege('authenticated', 'public.profile_close(uuid)', 'execute') as authed,
              has_function_privilege('service_role', 'public.profile_close(uuid)', 'execute') as server`,
    );
    expect(r).toEqual({ anon: false, authed: false, server: true });
  });
});
