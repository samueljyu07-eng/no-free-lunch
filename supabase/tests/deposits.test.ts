import { describe, expect, it } from "vitest";
import { ECONOMY } from "../../apps/web/src/config/economy";
import { usePool } from "./helpers";

const { q, fails, newUser, wallet, balance, asFails, as } = usePool();

async function eligibleUser() {
  const u = await newUser();
  await q("select public.profile_confirm_eligibility($1, 'BC')", [u]);
  return u;
}

async function create(user: string, amount: number, method = "interac", provider = "fake"): Promise<string> {
  const [r] = await q<{ id: string }>("select public.deposit_create($1, $2, $3, $4) as id", [user, provider, method, amount]);
  return r!.id;
}

async function credit(id: string, amount: number, paymentRef: string | null = `pi_${crypto.randomUUID()}`, provider = "fake") {
  const [r] = await q<{ r: { status: string; already: boolean } }>(
    "select public.deposit_credit($1, $2, $3, $4) as r",
    [provider, id, amount, paymentRef],
  );
  return r!.r;
}

describe("deposit_create", () => {
  it("needs age, province and rules confirmed first", async () => {
    const u = await newUser();
    expect(await fails("select public.deposit_create($1, 'fake', 'interac', 1000)", [u])).toMatch(/not_eligible/);
  });

  it("enforces the per-method minimums", async () => {
    const u = await eligibleUser();
    expect(
      await fails("select public.deposit_create($1, 'fake', 'interac', $2)", [u, ECONOMY.minDepositInteracTokens - 1]),
    ).toMatch(/below_minimum/);
    expect(
      await fails("select public.deposit_create($1, 'fake', 'card', $2)", [u, ECONOMY.minDepositCardTokens - 1]),
    ).toMatch(/below_minimum/);
    await create(u, ECONOMY.minDepositInteracTokens, "interac");
    await create(u, ECONOMY.minDepositCardTokens, "card");
  });

  it("enforces the weekly limit across credited and open deposits", async () => {
    const u = await eligibleUser();
    const a = await create(u, 20_000);
    await credit(a, 20_000);
    await create(u, 4_000); // still pending
    expect(await fails("select public.deposit_create($1, 'fake', 'interac', 1001)", [u])).toMatch(/over_limit/);
    await create(u, 1_000); // exactly reaches 25,000
  });

  it("lowering the limit is instant; raising it waits", async () => {
    const u = await eligibleUser();
    const [low] = await q<{ r: { limit: number; pending: number | null } }>("select public.deposit_limit_set($1, 1000) as r", [u]);
    expect(low!.r).toMatchObject({ limit: 1000, pending: null });
    expect(await fails("select public.deposit_create($1, 'fake', 'interac', 1001)", [u])).toMatch(/over_limit/);

    const [high] = await q<{ r: { limit: number; pending: number; pending_at: string } }>(
      "select public.deposit_limit_set($1, 50000) as r",
      [u],
    );
    expect(high!.r).toMatchObject({ limit: 1000, pending: 50000 });
    const wait = new Date(high!.r.pending_at).getTime() - Date.now();
    expect(wait).toBeGreaterThan((ECONOMY.depositLimitRaiseDelayHours - 0.1) * 3_600_000);
    expect(await fails("select public.deposit_create($1, 'fake', 'interac', 1001)", [u])).toMatch(/over_limit/);
    // Once the delay has passed the raise applies.
    await q("update public.profiles set pending_deposit_limit_at = now() - interval '1 second' where id = $1", [u]);
    await create(u, 30_000);
  });

  it("locked accounts can't deposit", async () => {
    const u = await eligibleUser();
    await q("update public.profiles set locked_at = now() where id = $1", [u]);
    expect(await fails("select public.deposit_create($1, 'fake', 'interac', 1000)", [u])).toMatch(/account_locked/);
  });
});

describe("deposit_credit", () => {
  it("credits the deposit balance once, from the provider's clearing account", async () => {
    const u = await eligibleUser();
    const clearing0 = await balance("clearing:fake");
    const id = await create(u, 2_500);
    expect(await credit(id, 2_500, "pi_1" + id)).toEqual({ status: "credited", already: false });
    expect(await credit(id, 2_500, "pi_1" + id)).toEqual({ status: "credited", already: true });
    expect(await wallet(u)).toEqual({ deposit: ECONOMY.signupBonusTokens + 2_500, winnings: 0 });
    expect(await balance("clearing:fake")).toBe(clearing0 - 2_500);
  });

  it("concurrent webhooks for the same payment credit once", async () => {
    const u = await eligibleUser();
    const id = await create(u, 1_000);
    const ref = `pi_${crypto.randomUUID()}`;
    await Promise.allSettled(Array.from({ length: 8 }, () => credit(id, 1_000, ref)));
    expect((await wallet(u)).deposit).toBe(ECONOMY.signupBonusTokens + 1_000);
  });

  it("refuses a wrong amount or the wrong provider", async () => {
    const u = await eligibleUser();
    const id = await create(u, 1_000);
    expect(await fails("select public.deposit_credit('fake', $1, 999, 'x')", [id])).toMatch(/amount_mismatch/);
    expect(await fails("select public.deposit_credit('stripe', $1, 1000, 'x')", [id])).toMatch(/not_found/);
    expect((await wallet(u)).deposit).toBe(ECONOMY.signupBonusTokens);
  });

  it("a failed checkout credits nothing", async () => {
    const u = await eligibleUser();
    const id = await create(u, 1_000);
    await q("select public.deposit_fail('fake', $1)", [id]);
    const [d] = await q<{ status: string }>("select status from public.deposits where id = $1", [id]);
    expect(d!.status).toBe("failed");
    expect((await wallet(u)).deposit).toBe(ECONOMY.signupBonusTokens);
  });
});

describe("deposit_reverse (chargeback)", () => {
  it("takes the deposit back and locks the account", async () => {
    const u = await eligibleUser();
    const id = await create(u, 3_000);
    const ref = `pi_${crypto.randomUUID()}`;
    await credit(id, 3_000, ref);
    const [r] = await q<{ r: { status: string; taken: number; shortfall: number } }>(
      "select public.deposit_reverse('fake', $1) as r",
      [ref],
    );
    expect(r!.r).toEqual({ status: "reversed", taken: 3_000, shortfall: 0 });
    expect((await wallet(u)).deposit).toBe(ECONOMY.signupBonusTokens);
    const [p] = await q<{ locked_at: Date | null; lock_reason: string }>(
      "select locked_at, lock_reason from public.profiles where id = $1",
      [u],
    );
    expect(p!.locked_at).not.toBeNull();
    expect(p!.lock_reason).toBe("chargeback");
    // Idempotent.
    const [again] = await q<{ r: { taken: number } }>("select public.deposit_reverse('fake', $1) as r", [ref]);
    expect(again!.r.taken).toBe(0);
  });

  it("takes only what's left when the money was already spent", async () => {
    const u = await eligibleUser();
    const id = await create(u, 1_000);
    const ref = `pi_${crypto.randomUUID()}`;
    await credit(id, 1_000, ref);
    // Spend 1,700 of the 2,000 total.
    const rake = (await q<{ id: string }>("select id from public.ledger_accounts where code = 'house:rake'"))[0]!.id;
    await q("select public.player_spend($1, 1700, $2, 'test_play', $3)", [u, rake, crypto.randomUUID()]);
    const [r] = await q<{ r: { taken: number; shortfall: number } }>("select public.deposit_reverse('fake', $1) as r", [ref]);
    expect(r!.r).toEqual({ status: "reversed", taken: 300, shortfall: 700 });
    expect(await wallet(u)).toEqual({ deposit: 0, winnings: 0 });
  });
});

describe("deposit permissions", () => {
  it("players see only their own deposits and can't call deposit functions", async () => {
    const a = await eligibleUser();
    const b = await eligibleUser();
    await create(a, 1_000);
    expect(await as(b, "select * from public.deposits where user_id = $1", [a])).toEqual([]);
    expect(await as(a, "select * from public.deposits where user_id = $1", [a])).toHaveLength(1);
    expect(await asFails(a, "select public.deposit_create($1, 'fake', 'interac', 1000)", [a])).toMatch(/permission denied/);
    expect(await asFails(a, "select public.deposit_credit('fake', gen_random_uuid(), 1000, 'x')")).toMatch(/permission denied/);
    expect(await asFails(a, "select public.profile_confirm_eligibility($1, 'BC')", [a])).toMatch(/permission denied/);
    expect(await asFails(a, "update public.deposits set status = 'credited'")).toMatch(/permission denied/);
    expect(await asFails(null, "select * from public.deposits")).toMatch(/permission denied/);
  });

  it("the ledger still balances to zero", async () => {
    const [{ total }] = (await q<{ total: string }>("select sum(balance)::bigint as total from public.ledger_accounts")) as [
      { total: string },
    ];
    expect(Number(total)).toBe(0);
  });
});
