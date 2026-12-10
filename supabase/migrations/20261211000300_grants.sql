-- Explicit API-role privileges. Newer Supabase projects no longer grant the
-- API roles access to new tables in `public` by default, so every table and
-- view the app reads is granted here. RLS still decides which rows a player sees.

-- Server (service role): full access to app tables; it bypasses RLS.
grant select, insert, update, delete on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;

-- Signed-in players: read their own rows (RLS policies filter).
-- `windows` is deliberately not granted: seeds stay server-side.
grant select on
  public.app_config, public.games, public.payout_schedule,
  public.profiles, public.ledger_accounts, public.ledger_transactions, public.ledger_entries,
  public.plays, public.deposits,
  public.wallets, public.window_board, public.leaderboard
  to authenticated;

-- Signed-out visitors: only the public read models.
grant select on
  public.app_config, public.games, public.payout_schedule,
  public.window_board, public.leaderboard
  to anon;
