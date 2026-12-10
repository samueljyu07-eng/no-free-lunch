import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import pg from "pg";
import { ECONOMY, playPrice } from "../../apps/web/src/config/economy";
import { GAME_IDS } from "../../packages/engine/src/index";

let pool: pg.Pool;

beforeAll(() => {
  pool = new pg.Pool({ connectionString: inject("databaseUrl"), max: 40 });
});
afterAll(() => pool.end());

const q = async <T extends pg.QueryResultRow = pg.QueryResultRow>(sql: string, params: unknown[] = []) =>
  (await pool.query<T>(sql, params)).rows;

async function newUser(email = `u${Math.random().toString(36).slice(2)}@test.dev`): Promise<string> {
  const [row] = await q<{ id: string }>("insert into auth.users (email) values ($1) returning id", [email]);
  return row!.id;
}

async function wallet(user: string) {
  const [w] = await q<{ deposit: string; winnings: string }>(
    "select deposit, winnings from public.wallets where user_id = $1",
    [user],
  );
  return { deposit: Number(w!.deposit), winnings: Number(w!.winnings) };
}

async function accountId(code: string): Promise<number> {
  const [r] = await q<{ id: string }>("select id from public.ledger_accounts where code = $1", [code]);
  return Number(r!.id);
}

async function playerAccount(user: string, kind: "deposit" | "winnings") {
  return accountId(`player:${user}:${kind}`);
}

/** Move house:promo -> a player account (test helper for funding). */
async function fund(user: string, kind: "deposit" | "winnings", amount: number, key = crypto.randomUUID()) {
  const promo = await accountId("house:promo");
  const to = await playerAccount(user, kind);
  await q("select public.ledger_post('test_fund', $1, $2::jsonb)", [
    key,
    JSON.stringify([{ account_id: promo, amount: -amount }, { account_id: to, amount }]),
  ]);
}

/** Error text for a query that is expected to fail. */
async function fails(sql: string, params: unknown[] = []): Promise<string> {
  try {
    await pool.query(sql, params);
  } catch (e) {
    return (e as Error).message;
  }
  throw new Error(`expected failure: ${sql}`);
}

describe("config", () => {
  it("database config matches apps/web/src/config/economy.ts", async () => {
    const rows = await q<{ key: string; value: string }>("select key, value from public.app_config");
    const db = Object.fromEntries(rows.map((r) => [r.key, Number(r.value)]));
    expect(db).toEqual({
      signup_bonus_tokens: ECONOMY.signupBonusTokens,
      play_price_base_tokens: ECONOMY.playPriceBaseTokens,
      play_price_pot_permille: Math.round(ECONOMY.playPricePotPercent * 10),
      play_price_cap_tokens: ECONOMY.playPriceCapTokens,
      pot_share_percent: ECONOMY.potSharePercent,
      window_starting_pot_tokens: ECONOMY.windowStartingPotTokens,
      seeded_windows_per_game: ECONOMY.seedPotsForWeeks * ECONOMY.payoutCloses.length,
      free_plays_per_day: ECONOMY.freePlaysPerDay,
      play_submit_window_minutes: ECONOMY.playSubmitWindowMinutes,
      play_starts_per_minute: ECONOMY.playStartsPerMinute,
      min_deposit_interac_tokens: ECONOMY.minDepositInteracTokens,
      min_deposit_card_tokens: ECONOMY.minDepositCardTokens,
      weekly_deposit_limit_tokens: ECONOMY.weeklyDepositLimitTokens,
      deposit_limit_raise_delay_hours: ECONOMY.depositLimitRaiseDelayHours,
    });
    expect(ECONOMY.potSharePercent + ECONOMY.rakePercent).toBe(100);
  });

  it("timezone, payout schedule and games match the app", async () => {
    const [{ tz }] = (await q<{ tz: string }>("select public.app_timezone() as tz")) as [{ tz: string }];
    expect(tz).toBe(ECONOMY.timezone);
    const sched = await q<{ weekday: number; hour: number; minute: number }>(
      "select weekday, hour, minute from public.payout_schedule order by weekday, hour, minute",
    );
    expect(sched).toEqual([...ECONOMY.payoutCloses].sort((a, b) => a.weekday - b.weekday));
    // Other test files add throwaway test_ games; only the real ones must match.
    const games = await q<{ id: string }>("select id from public.games where id not like 'test\\_%' order by id");
    expect(games.map((g) => g.id)).toEqual([...GAME_IDS].sort());
  });

  it("play price matches playPrice() in economy.ts", async () => {
    for (const pot of [0, 1, 199, 200, 201, 1000, 12_345, 95_000, 95_001, 1_000_000]) {
      const [{ price }] = (await q<{ price: string }>("select public.play_price($1) as price", [pot])) as [{ price: string }];
      expect(Number(price), `pot ${pot}`).toBe(playPrice(pot));
    }
  });
});

describe("sign-up", () => {
  it("creates a profile, two accounts and the welcome tokens", async () => {
    const u = await newUser();
    expect(await wallet(u)).toEqual({ deposit: ECONOMY.signupBonusTokens, winnings: 0 });
    const tx = await q("select * from public.ledger_transactions where idempotency_key = $1", [`signup:${u}`]);
    expect(tx).toHaveLength(1);
  });
});

describe("ledger_post", () => {
  it("rejects unbalanced, one-line and zero-amount transactions", async () => {
    const u = await newUser();
    const dep = await playerAccount(u, "deposit");
    const promo = await accountId("house:promo");
    expect(
      await fails("select public.ledger_post('x', 'k1', $1::jsonb)", [
        JSON.stringify([{ account_id: promo, amount: -5 }, { account_id: dep, amount: 4 }]),
      ]),
    ).toMatch(/unbalanced/);
    expect(
      await fails("select public.ledger_post('x', 'k2', $1::jsonb)", [JSON.stringify([{ account_id: dep, amount: 0 }])]),
    ).toMatch(/at least two/);
    expect(
      await fails("select public.ledger_post('x', 'k3', $1::jsonb)", [
        JSON.stringify([{ account_id: promo, amount: 0 }, { account_id: dep, amount: 0 }]),
      ]),
    ).toMatch(/zero-amount/);
    expect(await wallet(u)).toEqual({ deposit: ECONOMY.signupBonusTokens, winnings: 0 });
  });

  it("never lets a player account go negative", async () => {
    const u = await newUser();
    const dep = await playerAccount(u, "deposit");
    const rake = await accountId("house:rake");
    expect(
      await fails("select public.ledger_post('x', $1, $2::jsonb)", [
        crypto.randomUUID(),
        JSON.stringify([{ account_id: dep, amount: -1001 }, { account_id: rake, amount: 1001 }]),
      ]),
    ).toMatch(/insufficient funds/);
    // ...and the failed attempt left no trace.
    expect(await wallet(u)).toEqual({ deposit: 1000, winnings: 0 });
  });

  it("is idempotent: the same key posts once", async () => {
    const u = await newUser();
    const key = crypto.randomUUID();
    await fund(u, "winnings", 300, key);
    await fund(u, "winnings", 300, key);
    expect((await wallet(u)).winnings).toBe(300);
  });

  it("ledger rows are append-only", async () => {
    expect(await fails("update public.ledger_entries set amount = 1")).toMatch(/append-only/);
    expect(await fails("delete from public.ledger_transactions")).toMatch(/append-only/);
  });

  it("all balances sum to zero and every transaction balances", async () => {
    const [{ total }] = (await q<{ total: string }>("select sum(balance)::bigint as total from public.ledger_accounts")) as [
      { total: string },
    ];
    expect(Number(total)).toBe(0);
    const unbalanced = await q(
      "select transaction_id from public.ledger_entries group by transaction_id having sum(amount) <> 0",
    );
    expect(unbalanced).toEqual([]);
    // Each account's balance equals the sum of its entries.
    const drift = await q(
      `select a.id from public.ledger_accounts a
       left join public.ledger_entries e on e.account_id = a.id
       group by a.id, a.balance having a.balance <> coalesce(sum(e.amount), 0)`,
    );
    expect(drift).toEqual([]);
  });
});

describe("player_spend", () => {
  it("spends the deposit balance first, then winnings", async () => {
    const u = await newUser();
    await fund(u, "winnings", 500);
    const rake = await accountId("house:rake");
    await q("select public.player_spend($1, 1200, $2, 'test_play', $3)", [u, rake, crypto.randomUUID()]);
    expect(await wallet(u)).toEqual({ deposit: 0, winnings: 300 });
  });

  it("fails cleanly when the wallet is short", async () => {
    const u = await newUser();
    const rake = await accountId("house:rake");
    expect(
      await fails("select public.player_spend($1, 1001, $2, 'test_play', $3)", [u, rake, crypto.randomUUID()]),
    ).toMatch(/insufficient funds/);
    expect(await wallet(u)).toEqual({ deposit: 1000, winnings: 0 });
  });

  it("concurrent spends can't overdraw a wallet", async () => {
    const u = await newUser(); // 1000 tokens
    await fund(u, "winnings", 500); // 1500 total
    const rake = await accountId("house:rake");
    // 60 simultaneous 100-token plays on separate connections: exactly 15 fit.
    const results = await Promise.allSettled(
      Array.from({ length: 60 }, () =>
        pool.query("select public.player_spend($1, 100, $2, 'test_play', $3)", [u, rake, crypto.randomUUID()]),
      ),
    );
    const ok = results.filter((r) => r.status === "fulfilled").length;
    const rejected = results.filter((r) => r.status === "rejected") as PromiseRejectedResult[];
    expect(ok).toBe(15);
    for (const r of rejected) expect(String(r.reason)).toMatch(/insufficient funds/);
    expect(await wallet(u)).toEqual({ deposit: 0, winnings: 0 });
  });

  it("a retried play with the same key charges once, even concurrently", async () => {
    const u = await newUser();
    const rake = await accountId("house:rake");
    const key = crypto.randomUUID();
    const results = await Promise.allSettled(
      Array.from({ length: 10 }, () =>
        pool.query("select public.player_spend($1, 250, $2, 'test_play', $3) as id", [u, rake, key]),
      ),
    );
    const ids = new Set(
      results.flatMap((r) => (r.status === "fulfilled" ? [String(r.value.rows[0].id)] : [])),
    );
    expect(ids.size).toBe(1);
    expect((await wallet(u)).deposit).toBe(750);
  });
});

describe("row level security", () => {
  /** Run a query as a signed-in user (or anon when user is null). */
  async function as<T extends pg.QueryResultRow>(user: string | null, sql: string, params: unknown[] = []) {
    const c = await pool.connect();
    try {
      await c.query("begin");
      await c.query(`set local role ${user ? "authenticated" : "anon"}`);
      if (user) await c.query("select set_config('request.jwt.claim.sub', $1, true)", [user]);
      return (await c.query<T>(sql, params)).rows;
    } finally {
      await c.query("rollback");
      c.release();
    }
  }

  async function asFails(user: string | null, sql: string, params: unknown[] = []) {
    try {
      await as(user, sql, params);
    } catch (e) {
      return (e as Error).message;
    }
    throw new Error(`expected failure: ${sql}`);
  }

  it("players see only their own wallet, accounts and history", async () => {
    const a = await newUser();
    const b = await newUser();
    const wallets = await as<{ user_id: string }>(a, "select user_id from public.wallets");
    expect(wallets.map((w) => w.user_id)).toEqual([a]);
    const accounts = await as<{ user_id: string }>(a, "select user_id from public.ledger_accounts");
    expect(accounts).toHaveLength(2);
    expect(accounts.every((x) => x.user_id === a)).toBe(true);
    const entries = await as(a, "select * from public.ledger_entries");
    expect(entries).toHaveLength(1); // the welcome bonus
    const txs = await as<{ idempotency_key: string }>(a, "select idempotency_key from public.ledger_transactions");
    expect(txs.map((t) => t.idempotency_key)).toEqual([`signup:${a}`]);
    expect(await as(a, "select * from public.profiles where id = $1", [b])).toEqual([]);
  });

  it("house accounts are invisible to players", async () => {
    const a = await newUser();
    expect(await as(a, "select * from public.ledger_accounts where user_id is null")).toEqual([]);
  });

  it("players cannot write balances or call the money functions", async () => {
    const a = await newUser();
    expect(await asFails(a, "update public.ledger_accounts set balance = 999999")).toMatch(/permission denied/);
    expect(
      await asFails(a, "insert into public.ledger_entries (transaction_id, account_id, amount, balance_after) values (1, 1, 1, 1)"),
    ).toMatch(/permission denied/);
    expect(await asFails(a, "select public.ledger_post('x', 'y', '[]'::jsonb)")).toMatch(/permission denied/);
    expect(
      await asFails(a, "select public.player_spend($1, 1, 1, 'x', 'y')", [a]),
    ).toMatch(/permission denied/);
  });

  it("signed-out visitors see nothing", async () => {
    await newUser();
    expect(await asFails(null, "select * from public.ledger_accounts")).toMatch(/permission denied/);
    expect(await asFails(null, "select * from public.wallets")).toMatch(/permission denied/);
  });
});
