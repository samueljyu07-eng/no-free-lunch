import { afterAll, beforeAll, inject } from "vitest";
import pg from "pg";

/** A pool on the test database, opened and closed with the test file. */
export function usePool() {
  const ref: { pool: pg.Pool } = { pool: undefined as unknown as pg.Pool };
  beforeAll(() => {
    ref.pool = new pg.Pool({ connectionString: inject("databaseUrl"), max: 20 });
  });
  afterAll(() => ref.pool.end());

  const q = async <T extends pg.QueryResultRow = pg.QueryResultRow>(sql: string, params: unknown[] = []) =>
    (await ref.pool.query<T>(sql, params)).rows;

  /** Error for a query that is expected to fail: message plus Postgres hint. */
  async function fails(sql: string, params: unknown[] = []): Promise<string> {
    try {
      await ref.pool.query(sql, params);
    } catch (e) {
      const err = e as Error & { hint?: string };
      return `${err.message} [${err.hint ?? ""}]`;
    }
    throw new Error(`expected failure: ${sql}`);
  }

  async function newUser(): Promise<string> {
    const [row] = await q<{ id: string }>("insert into auth.users (email) values ($1) returning id", [
      `u${crypto.randomUUID()}@test.dev`,
    ]);
    return row!.id;
  }

  async function wallet(user: string) {
    const [w] = await q<{ deposit: string; winnings: string }>(
      "select deposit, winnings from public.wallets where user_id = $1",
      [user],
    );
    return { deposit: Number(w!.deposit), winnings: Number(w!.winnings) };
  }

  async function balance(code: string): Promise<number> {
    const [r] = await q<{ balance: string }>("select balance from public.ledger_accounts where code = $1", [code]);
    return Number(r!.balance);
  }

  async function accountBalance(id: number | string): Promise<number> {
    const [r] = await q<{ balance: string }>("select balance from public.ledger_accounts where id = $1", [id]);
    return Number(r!.balance);
  }

  /** Run a query as a signed-in user (or anon when user is null), rolled back afterwards. */
  async function as<T extends pg.QueryResultRow>(user: string | null, sql: string, params: unknown[] = []) {
    const c = await ref.pool.connect();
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

  return { ref, q, fails, newUser, wallet, balance, accountBalance, as, asFails };
}
