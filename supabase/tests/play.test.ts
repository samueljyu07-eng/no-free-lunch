import { describe, expect, it } from "vitest";
import { ECONOMY, playPrice, splitPlay } from "../../apps/web/src/config/economy";
import { usePool } from "./helpers";

const { ref, q, fails, newUser, wallet, balance, accountBalance, as, asFails } = usePool();

type Start = { play_id: string; window_id: number; seed: number; price: number; kind: string; expires_at: string };
type Win = { id: string; game: string; pot_account_id: string; house_seed: string; starts_at: Date; closes_at: Date; status: string; seed: string };

async function start(user: string, game: string, free = false, requestId: string = crypto.randomUUID()): Promise<Start> {
  const [r] = await q<{ r: Start }>("select public.play_start($1, $2, $3, $4) as r", [user, game, free, requestId]);
  return r!.r;
}

async function submit(play: string, user: string, ok: boolean, score: number, endTick = 60) {
  const [r] = await q<{ r: { status: string; score: number | null; reason: string | null } }>(
    "select public.play_submit($1, $2, $3, $4, $5, 0, '[]'::jsonb, $6) as r",
    [play, user, ok, score, endTick, ok ? null : "bad log"],
  );
  return r!.r;
}

async function currentWindow(game: string): Promise<Win> {
  const [w] = await q<Win>("select * from public.window_current($1)", [game]);
  return w!;
}

/** Pretend the play started this many seconds ago (so a long run passes the wall-clock check). */
async function backdatePlay(play: string, seconds: number) {
  await q("update public.plays set started_at = started_at - make_interval(secs => $2) where id = $1", [play, seconds]);
}

/** Move a window into the past, past its last submission, so it can be settled. */
async function closeWindow(id: string | number) {
  await q(
    `update public.windows
       set starts_at = now() - interval '30 days' - (id || ' seconds')::interval,
           closes_at = now() - make_interval(mins => $2) - interval '1 minute' - (id || ' seconds')::interval
     where id = $1`,
    [id, ECONOMY.playSubmitWindowMinutes],
  );
}

/** Use a fresh made-up game (prefixed test_) so each test gets its own windows. */
async function freshGame(): Promise<string> {
  const id = `test_${crypto.randomUUID().slice(0, 8)}`;
  await q("insert into public.games (id) values ($1)", [id]);
  return id;
}

/** Weekday and HH:MM of an instant in the app's timezone, e.g. "Fri 20:00". */
function local(d: Date): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: ECONOMY.timezone, weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)!.value;
  return `${get("weekday")} ${get("hour")}:${get("minute")}`;
}

describe("payout schedule", () => {
  // Checked as local wall-clock times so this holds whatever the UTC offset is
  // (tzdata 2026c has BC on permanent UTC-7 from November 2026).
  it("next_close / prev_close follow Wednesday and Friday 8 PM Vancouver time", async () => {
    const at = new Date("2026-12-10T20:00:00Z"); // Thursday midday in Vancouver
    const [r] = await q<{ next: Date; prev: Date }>(
      "select public.next_close($1) as next, public.prev_close($1) as prev", [at],
    );
    expect(local(r!.next)).toBe("Fri 20:00");
    expect(local(r!.prev)).toBe("Wed 20:00");
    expect(r!.next.getTime() - r!.prev.getTime()).toBe(2 * 86_400_000);

    // Across a daylight-saving change (March 2026, still in effect then).
    const [s] = await q<{ next: Date; prev: Date }>(
      "select public.next_close('2026-03-09T20:00:00Z') as next, public.prev_close('2026-03-09T20:00:00Z') as prev",
    );
    expect(local(s!.next)).toBe("Wed 20:00");
    expect(local(s!.prev)).toBe("Fri 20:00");

    // Exactly at a close: that close is "prev"; the next one is later.
    const [t] = await q<{ next: Date; prev: Date }>(
      "select public.next_close($1) as next, public.prev_close($1) as prev", [r!.prev],
    );
    expect(t!.prev.getTime()).toBe(r!.prev.getTime());
    expect(t!.next.getTime()).toBe(r!.next.getTime());
  });
});

describe("windows", () => {
  it("window_current creates one house-seeded window per game and reuses it", async () => {
    const game = await freshGame();
    const a = await currentWindow(game);
    const b = await currentWindow(game);
    expect(a.id).toBe(b.id);
    expect(new Date(a.starts_at).getTime()).toBeLessThanOrEqual(Date.now());
    expect(new Date(a.closes_at).getTime()).toBeGreaterThan(Date.now());
    expect(Number(a.house_seed)).toBe(ECONOMY.windowStartingPotTokens);
    expect(await accountBalance(a.pot_account_id)).toBe(ECONOMY.windowStartingPotTokens);
    expect(Number(a.seed)).toBeGreaterThanOrEqual(0);
    expect(Number(a.seed)).toBeLessThanOrEqual(0xffffffff);
  });

  it("only the first windows of a game are house-seeded", async () => {
    const game = await freshGame();
    const seeds: number[] = [];
    for (let i = 0; i < ECONOMY.seedPotsForWeeks * ECONOMY.payoutCloses.length + 2; i++) {
      const w = await currentWindow(game);
      seeds.push(Number(w.house_seed));
      await closeWindow(w.id); // so the next call makes a new one
    }
    const seeded = ECONOMY.seedPotsForWeeks * ECONOMY.payoutCloses.length;
    expect(seeds.slice(0, seeded).every((s) => s === ECONOMY.windowStartingPotTokens)).toBe(true);
    expect(seeds.slice(seeded)).toEqual([0, 0]);
  });

  it("concurrent callers get the same window", async () => {
    const game = await freshGame();
    const ids = await Promise.all(Array.from({ length: 10 }, () => currentWindow(game).then((w) => w.id)));
    expect(new Set(ids).size).toBe(1);
  });
});

describe("play_start", () => {
  it("charges the live price: 85% to the pot, 15% to the rake", async () => {
    const game = await freshGame();
    const u = await newUser();
    const w = await currentWindow(game);
    const pot0 = await accountBalance(w.pot_account_id);
    const rake0 = await balance("house:rake");
    const s = await start(u, game);
    const price = playPrice(pot0);
    expect(s.price).toBe(price);
    expect(s.kind).toBe("paid");
    expect(String(s.seed)).toBe(String(w.seed));
    const { pot, rake } = splitPlay(price);
    expect(await accountBalance(w.pot_account_id)).toBe(pot0 + pot);
    expect((await balance("house:rake")) - rake0).toBe(rake);
    expect(await wallet(u)).toEqual({ deposit: ECONOMY.signupBonusTokens - price, winnings: 0 });
  });

  it("the price rises with the pot and is capped", async () => {
    const game = await freshGame();
    const w = await currentWindow(game);
    const promo = (await q<{ id: string }>("select id from public.ledger_accounts where code = 'house:promo'"))[0]!.id;
    await q("select public.ledger_post('test', $1, $2::jsonb)", [
      crypto.randomUUID(),
      JSON.stringify([{ account_id: promo, amount: -500_000 }, { account_id: w.pot_account_id, amount: 500_000 }]),
    ]);
    const u = await newUser();
    const s = await start(u, game);
    expect(s.price).toBe(ECONOMY.playPriceCapTokens);
  });

  it("retrying with the same request id returns the same play and charges once", async () => {
    const game = await freshGame();
    const u = await newUser();
    const req = crypto.randomUUID();
    const results = await Promise.all(Array.from({ length: 5 }, () => start(u, game, false, req)));
    expect(new Set(results.map((r) => r.play_id)).size).toBe(1);
    expect((await wallet(u)).deposit).toBe(ECONOMY.signupBonusTokens - results[0]!.price);
  });

  it("a short wallet fails cleanly and leaves no play behind", async () => {
    const game = await freshGame();
    const u = await newUser();
    const dep = (await q<{ id: string }>("select id from public.ledger_accounts where code = $1", [`player:${u}:deposit`]))[0]!.id;
    const rake = (await q<{ id: string }>("select id from public.ledger_accounts where code = 'house:rake'"))[0]!.id;
    await q("select public.ledger_post('test', $1, $2::jsonb)", [
      crypto.randomUUID(),
      JSON.stringify([{ account_id: dep, amount: -990 }, { account_id: rake, amount: 990 }]),
    ]);
    expect(await fails("select public.play_start($1, $2, false, 'r1')", [u, game])).toMatch(/insufficient_funds/);
    expect(await q("select * from public.plays where user_id = $1", [u])).toEqual([]);
  });

  it("one free play per day: free, counts nothing toward the pot", async () => {
    const game = await freshGame();
    const u = await newUser();
    const w = await currentWindow(game);
    const pot0 = await accountBalance(w.pot_account_id);
    const s = await start(u, game, true);
    expect(s).toMatchObject({ price: 0, kind: "free" });
    expect(await accountBalance(w.pot_account_id)).toBe(pot0);
    expect((await wallet(u)).deposit).toBe(ECONOMY.signupBonusTokens);
    expect(await fails("select public.play_start($1, $2, true, 'again')", [u, game])).toMatch(/free_play_used/);
    // ...including on another game.
    expect(await fails("select public.play_start($1, 'snake', true, 'other')", [u])).toMatch(/free_play_used/);
  });

  it("rate-limits play starts per minute", async () => {
    const game = await freshGame();
    const u = await newUser();
    // Give enough tokens for the plays.
    const promo = (await q<{ id: string }>("select id from public.ledger_accounts where code = 'house:promo'"))[0]!.id;
    const dep = (await q<{ id: string }>("select id from public.ledger_accounts where code = $1", [`player:${u}:deposit`]))[0]!.id;
    await q("select public.ledger_post('test', $1, $2::jsonb)", [
      crypto.randomUUID(),
      JSON.stringify([{ account_id: promo, amount: -10_000 }, { account_id: dep, amount: 10_000 }]),
    ]);
    for (let i = 0; i < ECONOMY.playStartsPerMinute; i++) await start(u, game);
    expect(await fails("select public.play_start($1, $2, false, 'one-too-many')", [u, game])).toMatch(/rate_limited/);
  });

  it("locked accounts can't play", async () => {
    const game = await freshGame();
    const u = await newUser();
    await q("update public.profiles set locked_at = now() where id = $1", [u]);
    expect(await fails("select public.play_start($1, $2, false, 'x')", [u, game])).toMatch(/account_locked/);
  });

  it("unknown games are refused", async () => {
    const u = await newUser();
    expect(await fails("select public.play_start($1, 'pong', false, 'x')", [u])).toMatch(/unknown_game/);
  });
});

describe("play_submit", () => {
  it("records a verified score once", async () => {
    const game = await freshGame();
    const u = await newUser();
    const s = await start(u, game);
    await backdatePlay(s.play_id, 10);
    expect(await submit(s.play_id, u, true, 42, 300)).toEqual({ status: "verified", score: 42, reason: null });
    expect(await fails("select public.play_submit($1, $2, true, 99, 60, 0, '[]', null)", [s.play_id, u])).toMatch(
      /already_submitted/,
    );
  });

  it("rejects a run longer than the time since the play started", async () => {
    const game = await freshGame();
    const u = await newUser();
    const s = await start(u, game);
    // 600 ticks = 10 s of play, submitted immediately.
    const r = await submit(s.play_id, u, true, 50, 600);
    expect(r.status).toBe("rejected");
    expect(r.reason).toMatch(/longer than the time/);
  });

  it("expires plays submitted after the window", async () => {
    const game = await freshGame();
    const u = await newUser();
    const s = await start(u, game);
    await q("update public.plays set expires_at = now() - interval '1 second' where id = $1", [s.play_id]);
    expect((await submit(s.play_id, u, true, 5)).status).toBe("expired");
  });

  it("only the player who started a play can submit it", async () => {
    const game = await freshGame();
    const u = await newUser();
    const other = await newUser();
    const s = await start(u, game);
    expect(await fails("select public.play_submit($1, $2, true, 1, 1, 0, '[]', null)", [s.play_id, other])).toMatch(
      /not_found/,
    );
  });
});

describe("leaderboard", () => {
  it("shows each player's best verified run, ties to the earliest", async () => {
    const game = await freshGame();
    const [a, b, c] = [await newUser(), await newUser(), await newUser()];
    const w = await currentWindow(game);
    for (const [user, score] of [[a, 10], [a, 30], [b, 30], [c, 5]] as const) {
      const s = await start(user, game);
      await backdatePlay(s.play_id, 10);
      await submit(s.play_id, user, true, score);
    }
    const rejected = await start(c, game);
    await submit(rejected.play_id, c, false, 0);

    const rows = await q<{ rank: number; score: number; display_name: string }>(
      "select rank, score, display_name from public.leaderboard where window_id = $1 order by rank",
      [w.id],
    );
    const name = async (u: string) =>
      (await q<{ display_name: string }>("select display_name from public.profiles where id = $1", [u]))[0]!.display_name;
    expect(rows).toEqual([
      { rank: 1, score: 30, display_name: await name(a) },
      { rank: 2, score: 30, display_name: await name(b) },
      { rank: 3, score: 5, display_name: await name(c) },
    ]);
    const [board] = await q<{ top_score: number; plays: number }>(
      "select top_score, plays from public.window_board where window_id = $1",
      [w.id],
    );
    expect(board).toEqual({ top_score: 30, plays: 5 });
  });
});

describe("settlement", () => {
  it("pays the whole pot to the top verified score", async () => {
    const game = await freshGame();
    const [a, b] = [await newUser(), await newUser()];
    const w = await currentWindow(game);
    const sa = await start(a, game);
    const sb = await start(b, game);
    await backdatePlay(sa.play_id, 10);
    await backdatePlay(sb.play_id, 10);
    await submit(sa.play_id, a, true, 7);
    await submit(sb.play_id, b, true, 12);
    const pot = await accountBalance(w.pot_account_id);

    expect(await fails("select public.window_settle($1)", [w.id])).toMatch(/too_early/);
    await closeWindow(w.id);
    const [r] = await q<{ r: { result: string; pot: number } }>("select public.window_settle($1) as r", [w.id]);
    expect(r!.r).toMatchObject({ result: "paid", pot });
    expect((await wallet(b)).winnings).toBe(pot);
    expect((await wallet(a)).winnings).toBe(0);
    expect(await accountBalance(w.pot_account_id)).toBe(0);

    // Idempotent.
    const [again] = await q<{ r: { result: string } }>("select public.window_settle($1) as r", [w.id]);
    expect(again!.r.result).toBe("already_closed");
    expect((await wallet(b)).winnings).toBe(pot);
    const [board] = await q<{ winning_score: number; status: string }>(
      "select winning_score, status from public.window_board where window_id = $1",
      [w.id],
    );
    expect(board).toEqual({ winning_score: 12, status: "closed" });
  });

  it("a free play can win, and unsubmitted plays expire", async () => {
    const game = await freshGame();
    const [a, b] = [await newUser(), await newUser()];
    const w = await currentWindow(game);
    const free = await start(a, game, true);
    await backdatePlay(free.play_id, 10);
    await submit(free.play_id, a, true, 3);
    const abandoned = await start(b, game);
    const pot = await accountBalance(w.pot_account_id);
    await closeWindow(w.id);
    await q("select public.window_settle($1)", [w.id]);
    expect((await wallet(a)).winnings).toBe(pot);
    const [p] = await q<{ status: string }>("select status from public.plays where id = $1", [abandoned.play_id]);
    expect(p!.status).toBe("expired");
  });

  it("carries the pot over when there's no valid run", async () => {
    const game = await freshGame();
    const u = await newUser();
    const w = await currentWindow(game);
    const s = await start(u, game);
    await submit(s.play_id, u, false, 0);
    const pot = await accountBalance(w.pot_account_id);
    await closeWindow(w.id);
    const [r] = await q<{ r: { result: string } }>("select public.window_settle($1) as r", [w.id]);
    expect(r!.r.result).toBe("carried");
    const next = await currentWindow(game);
    expect(next.id).not.toBe(w.id);
    expect(await accountBalance(w.pot_account_id)).toBe(0);
    expect(await accountBalance(next.pot_account_id)).toBe(pot + Number(next.house_seed));
  });

  it("windows_tick opens every game's window and settles overdue ones in order", async () => {
    const game = await freshGame();
    const w1 = await currentWindow(game);
    await closeWindow(w1.id);
    const w2 = await currentWindow(game);
    await closeWindow(w2.id); // w2 closes after w1 (closeWindow offsets by id)
    const pot1 = await accountBalance(w1.pot_account_id);
    const pot2 = await accountBalance(w2.pot_account_id);
    await q("select public.windows_tick()");
    const statuses = await q<{ status: string }>("select status from public.windows where id in ($1, $2)", [w1.id, w2.id]);
    expect(statuses.every((s) => s.status === "closed")).toBe(true);
    // w1's pot flowed into w2 and on into the current window.
    const cur = await currentWindow(game);
    expect(await accountBalance(cur.pot_account_id)).toBe(pot1 + pot2 + Number(cur.house_seed));
    for (const g of ["snake", "piano", "stack", "wriggle"]) {
      const open = await q("select 1 from public.windows where game = $1 and starts_at <= now() and closes_at > now()", [g]);
      expect(open).toHaveLength(1);
    }
  });
});

describe("permissions", () => {
  it("anyone can read the board and leaderboard, but never seeds or other players' plays", async () => {
    const game = await freshGame();
    const a = await newUser();
    const b = await newUser();
    const s = await start(a, game);
    await backdatePlay(s.play_id, 10);
    await submit(s.play_id, a, true, 9);
    const board = await as<{ game: string }>(null, "select * from public.window_board where game = $1", [game]);
    expect(board).toHaveLength(1);
    expect(Object.keys(board[0]!)).not.toContain("seed");
    const lb = await as<{ is_me: boolean }>(a, "select * from public.leaderboard where game = $1", [game]);
    expect(lb.map((r) => r.is_me)).toEqual([true]);
    expect(Object.keys(lb[0]!)).not.toContain("user_id");
    expect(await asFails(null, "select seed from public.windows")).toMatch(/permission denied/);
    expect(await asFails(a, "select seed from public.windows")).toMatch(/permission denied/);
    expect(await as(b, "select * from public.plays where user_id = $1", [a])).toEqual([]);
    expect(await as(a, "select id from public.plays where id = $1", [s.play_id])).toHaveLength(1);
  });

  it("players cannot call the play or window functions", async () => {
    const a = await newUser();
    for (const sql of [
      "select public.play_start($1, 'snake', true, 'x')",
      "select public.play_submit(gen_random_uuid(), $1, true, 1, 1, 0, '[]', null)",
    ]) {
      expect(await asFails(a, sql, [a])).toMatch(/permission denied/);
    }
    for (const sql of [
      "select public.window_current('snake')",
      "select public.window_settle(1)",
      "select public.windows_tick()",
      "select public.player_spend_to(gen_random_uuid(), 1, '[]', 'x', 'y')",
    ]) {
      expect(await asFails(a, sql)).toMatch(/permission denied/);
    }
    expect(await asFails(a, "update public.plays set score = 999")).toMatch(/permission denied/);
  });

  it("the server role can read every table and view the API routes use", async () => {
    const c = await ref.pool.connect();
    try {
      await c.query("begin");
      await c.query("set local role service_role");
      for (const t of ["plays", "windows", "deposits", "profiles", "ledger_accounts", "wallets", "window_board", "leaderboard"]) {
        await c.query(`select * from public.${t} limit 1`);
      }
    } finally {
      await c.query("rollback");
      c.release();
    }
  });

  it("keeps the foreign-key name the submit route embeds by (windows!plays_window_id_fkey)", async () => {
    const fk = await q("select 1 from pg_constraint where conname = 'plays_window_id_fkey' and conrelid = 'public.plays'::regclass");
    expect(fk).toHaveLength(1);
  });

  it("the ledger still balances to zero", async () => {
    void ref;
    const [{ total }] = (await q<{ total: string }>("select sum(balance)::bigint as total from public.ledger_accounts")) as [
      { total: string },
    ];
    expect(Number(total)).toBe(0);
  });
});
