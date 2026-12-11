# Money for Nothing

<img src="apps/web/public/brand/logo.png" alt="Money for Nothing" height="160">

A skill-challenge platform. Players spend tokens to play Snake, Piano Tiles,
Stack or Wriggle; paid plays build a shared pot per game; the top verified score in each
payout window wins that pot.

**Phases 1–4 are done, plus test-mode deposits.** Players sign in, top up their
wallet (simulated payments or Stripe test mode), pay for a play or use the daily free
play, and every run is re-simulated on the server for the official score. Each
game has a live pot and leaderboard per payout window, and the top score wins the
pot when the window closes. **No real money:** live payment keys are refused in code,
and there is no cash-out or KYC code. Neither will be added without legal sign-off
(see [docs/money-plan.md](docs/money-plan.md)).

## Setup

Requires Node 20+ (developed on Node 25) and npm.

```bash
npm install
npx playwright install chromium   # for the browser half of the test suite
npm run dev                        # http://localhost:3000
```

- `/` lists the games with their live pots; `/play/<game>` plays them; `/wallet` adds funds; `/rules` explains it.
- `/account` downloads a player's data as JSON or closes the account (anonymised tombstone; the ledger is kept).
- Server errors are logged as JSON lines; set `ALERT_WEBHOOK_URL` to also get a Slack/Discord alert for each.
- Without Supabase, the play pages fall back to practice mode on a fixed seed.
- Add `?seed=123` to a play URL to practise another seed. Same seed = same challenge.

### Tests

```bash
npm test             # engine, web and database tests in Node, then engine tests in headless Chromium
npm run test:db      # schema, ledger, plays, payouts, deposits and RLS tests on an embedded Postgres
npm run test:web     # payment adapters (Stripe signatures, event mapping) and economy maths
npm run test:node
npm run test:browser
npm run typecheck
```

### Supabase

The games run without Supabase. Sign-in and the wallet need a hosted project:

1. Create a project at supabase.com.
2. Apply the schema. Either paste `supabase/migrations/*.sql` into the SQL editor
   (in filename order), or use the CLI:
   ```bash
   npx supabase link --project-ref <your-project-ref>
   npx supabase db push
   ```
3. In **Authentication → URL Configuration**, set Site URL to `http://localhost:3000`
   and add `http://localhost:3000/auth/confirm` to the redirect URLs.
4. Create `apps/web/.env.local`:
   ```
   NEXT_PUBLIC_SUPABASE_URL=https://<ref>.supabase.co
   NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...   # or NEXT_PUBLIC_SUPABASE_ANON_KEY
   SUPABASE_SERVICE_ROLE_KEY=...                            # server only, never shipped to the browser
   ```
   (`apps/web/.env.example` lists every setting.)
5. Restart `npm run dev`, sign in at `/login`, and check `/wallet` (1,000 welcome tokens).

### Payout job

`GET /api/cron/windows` (with `Authorization: Bearer $CRON_SECRET`) opens every
game's current window and settles closed ones: the top verified score gets the
pot, and if nobody posted a valid run it carries over. It's idempotent. `vercel.json`
runs it daily at 03:05 UTC, just after the Wednesday and Friday 8 PM Vancouver
closes (Vercel's Hobby plan allows one run a day, sometime within that hour; on
Pro you can tighten it). Pages also run it lazily when a window is missing or
overdue, so payouts don't wait for the cron and local development needs none.

```bash
curl -H "Authorization: Bearer $CRON_SECRET" http://localhost:3000/api/cron/windows
```

### Payments (test mode only)

- **Simulated provider** (on by default in development, never in production):
  Wallet → Add funds opens a stand-in checkout page that sends a signed webhook
  through the same code path as a real provider. Supports Interac and card.
- **Stripe test mode** (cards): set `STRIPE_SECRET_KEY=sk_test_...`, then forward
  webhooks with the Stripe CLI and copy the `whsec_...` it prints into
  `STRIPE_WEBHOOK_SECRET`:
  ```bash
  stripe listen --forward-to localhost:3000/api/payments/webhook/stripe
  ```
  Pay with card `4242 4242 4242 4242`, any future date, any CVC. `sk_live_` keys
  and live-mode events are refused.

The balance is credited only by a verified webhook (`deposit_credit`, idempotent).
Before a first deposit, players confirm their province, that they're 19+, and the
rules. Minimums ($5 Interac, $10 card) and the $250 weekly limit (lowering it is
instant, raising it waits 24 h) are enforced in the database. A dispute
(`charge.dispute.created`) reverses the deposit and locks the account.

`npm run test:db` checks the schema against a throwaway local Postgres 17
(`embedded-postgres`, no Docker): double-entry balance, no overdraws under 60
concurrent spends, idempotent retries, append-only ledger, and Row Level Security.

## Layout

```
packages/engine/      Shared, deterministic game engines (browser + Node)
  src/prng.ts         mulberry32 as pure functions over a uint32 state
  src/games/*.ts      snake, piano, stack, wriggle: createGame / step / getScore / isOver
  src/replay.ts       verifyRun(): log checks + full re-simulation = official score
  src/recorder.ts     Live-run driver: one input per tick, records the log
  test/               determinism, tampered logs, game rules
supabase/migrations/  Schema: ledger, RLS, money functions; windows/plays/payouts; deposits
supabase/tests/       Database tests (embedded Postgres + a stand-in for Supabase's auth schema)
docs/money-plan.md    Approved design for real money (not built)
apps/web/             Next.js 16 (App Router) + Tailwind 4
  src/components/GameStage.tsx   fixed-timestep loop, input, overlays
  src/games/render/*  canvas renderers (read state, never change it)
  src/config/economy.ts          every economy number in one place (mirrored in the DB; a test checks)
  src/app/api/plays/*            start (charge) and submit (server replay) a play
  src/app/api/cron/windows       payout job
  src/app/api/payments/*         checkout, eligibility, limit, provider webhooks
  src/lib/payments/              provider interface: fake (dev) and Stripe (test mode)
```

## How determinism works

- The simulation runs at a fixed 60 ticks/s, separate from rendering. The loop
  accumulates real time and steps whole ticks; rendering only reads state.
- All game logic is integer arithmetic. No `Math.random`, no clocks: the tests
  make `Math.random`, `Date.now` and `performance.now` throw while games run.
- Every "random" choice (Snake food, Piano lanes, Stack starting side, Wriggle
  pellets and rival worms) comes from
  a mulberry32 stream derived from the window's seed. The PRNG position is part
  of the game state.
- A run is fully described by `seed + [{tick, action}]`. The client records that
  log; the server replays it with the same engine for the official score.
- A golden test pins a fingerprint of every state in a reference run per game.
  Node and Chromium must both reproduce it exactly.
- Runs are capped at 14 minutes of ticks, so every run can be submitted inside
  the 15-minute play window and server replay cost is bounded.

### Anti-cheat already in the engine (`verifyRun`)

Rejects: non-array logs, malformed entries or extra fields, non-integer or
out-of-range ticks, unknown actions, more than one action per tick, out-of-order
ticks, inputs after game over, more than N actions in any one-second window
(Snake 15, Piano 20, Stack 10, Wriggle 30), and logs over 20,000 inputs. The live recorder
drops presses past the same rate limit, so honest players never produce a
rejected log.

On the server (`/api/plays/submit` + `play_submit`): one submission per playId,
15-minute expiry, a play-start rate limit (10 a minute), and a wall-clock check
that a run's tick count fits in the time since the play started. The client
never sends a score. Rejected logs are kept for review.

## Game rules and difficulty ramps

| Game | Score | Ends on | Ramp |
|---|---|---|---|
| Snake (20×20) | food eaten | wall, self, full board | 10 ticks/cell, −1 every 5 food, floor 4 |
| Piano Tiles (4 lanes) | tiles hit | wrong lane, tile scrolls off | 30 units/tick, +2 every 5 tiles, cap 150 (scroll starts on first hit) |
| Stack | slabs stacked | complete miss | 22 units/tick, +1 every 2 slabs, cap 60; ±25 units snaps to perfect |
| Wriggle (round arena) | pellet value eaten | arena edge, hitting another worm | 4 rival worms, +1 every 30 s, up to 9 |

All numbers are constants at the top of each engine file.

**Wriggle** is an original game: steer with the mouse (the worm turns toward the
pointer), or hold ←/→ or A/D; hold Space or the mouse button to boost, which
burns length. Rival worms run a deterministic AI from the window seed; one that
hits your body dies and leaves pellets. Mouse steering is sent as one of 64
headings at most 15 times a second, so it fits the same input-log format as the
other games. Directions come from an integer lookup table and the engine has no
floating-point maths. A full 14-minute run replays in about 0.3 s.

## Roadmap

- [x] 1. Shared engine, four games playable locally, determinism tests
- [x] 2. Supabase schema, auth (magic link), wallet + double-entry ledger (sign-in not yet tried against a live project)
- [x] 3. Play flow: start (charge or free play) → play → submit → server verify → leaderboard
- [x] 4. Windows, pots (house-seeded starting pot), payout job (cron, idempotent)
- [x] Test-mode deposits: provider interface, simulated provider, Stripe test mode, limits, chargebacks
- [ ] 5. Replay viewer for other players' runs, past winners page (practice mode is done)
- [ ] 6. Polish: sound, screen shake, keyboard shortcuts

## Before real money goes live

None of this exists yet, and nothing here is legal advice. Every item needs to be
done (and most need a lawyer) before tokens can be bought with or cashed out for
real money.

**Legal structure**
- [ ] Legal review of the skill-game structure in every launch jurisdiction:
      whether skill predominates over chance, entry-fee + prize-pool rules, and
      whether a house rake makes it gambling or a contest under local law.
- [ ] Review whether the house-seeded starting pot and carryover change that analysis.
- [ ] Terms of service, official contest rules, privacy policy, refund policy.
      Drafts are at `/terms`, `/rules` and `/privacy` (placeholders in
      `apps/web/src/config/legal.ts`); they need a lawyer, and a refund policy.
- [ ] Decide what happens to the pot on disputes, cheating findings, or outages.

**Geo-restrictions**
- [ ] Block or allow by jurisdiction (country, US state, Canadian province),
      with IP geolocation plus a declared address, and VPN detection.
- [ ] Enforce at sign-up, at purchase, at play start and at cash-out.

**Identity and age**
- [ ] KYC provider for identity verification before cash-out (and on thresholds).
- [ ] Age verification (18+ or local age of majority, which is 19 in BC).
- [ ] One account per person; duplicate-account and collusion detection.
- [ ] Sanctions / PEP screening.

**Payments and payouts**
- [ ] Payment processor that permits skill-gaming (Stripe's restricted-business
      rules may need explicit approval). Stripe Checkout for token purchases.
- [ ] Payout rails for cash-out, with fraud holds and chargeback handling.
- [ ] Separate player funds from operating funds; reconcile the ledger daily.
- [x] Purchase and deposit limits (weekly limit, delayed raises). Still to do:
      self-exclusion and other responsible-play tools.

**Tax and finance**
- [ ] Prize tax reporting (e.g. US 1099-MISC thresholds; Canadian treatment of prizes).
- [ ] Sales tax / GST/PST treatment of token sales and the rake.
- [ ] Accounting treatment of unredeemed tokens and pot liabilities.

**Integrity and security**
- [ ] Security review of the ledger, Postgres functions and RLS policies.
- [ ] Anti-cheat review beyond replay verification (bots that play humanly,
      input-timing analysis, account sharing).
- [ ] Audit log of every money movement and admin action; incident runbook.
