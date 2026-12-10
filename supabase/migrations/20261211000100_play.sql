-- Phases 3–4: games, payout windows, pots, plays, leaderboard and settlement.
-- Design: docs/money-plan.md. Still play money: 1 token = 1 cent.
--
-- Flow:
--   play_start   -> charges the play (85% pot, 15% rake) or uses the daily free
--                   play, and hands out the window's seed.
--   play_submit  -> records the result of the server's replay of the run.
--   windows_tick -> (cron) opens current windows and settles closed ones: the
--                   top verified score takes the pot; no valid runs = carryover.
-- Every balance change still goes through ledger_post().

-- ---------------------------------------------------------------------------
-- Config (must match apps/web/src/config/economy.ts; a test checks this).
insert into public.app_config (key, value) values
  ('play_price_base_tokens', 25),
  ('play_price_pot_permille', 5),      -- 0.5% of the pot
  ('play_price_cap_tokens', 500),
  ('pot_share_percent', 85),
  ('window_starting_pot_tokens', 1000),
  ('seeded_windows_per_game', 8),      -- seedPotsForWeeks (4) x closes per week (2)
  ('free_plays_per_day', 1),
  ('play_submit_window_minutes', 15),
  ('play_starts_per_minute', 10);

create function public.cfg(p_key text) returns bigint
language sql stable security definer set search_path = '' as $$
  select value from public.app_config where key = p_key
$$;

-- Calendar days and payout times are in this zone (economy.ts: timezone).
create function public.app_timezone() returns text
language sql immutable set search_path = '' as $$ select 'America/Vancouver' $$;

create table public.games (id text primary key);
insert into public.games (id) values ('snake'), ('piano'), ('stack'), ('wriggle');

-- Local close times (economy.ts: payoutCloses). 0 = Sunday.
create table public.payout_schedule (
  weekday int not null check (weekday between 0 and 6),
  hour int not null check (hour between 0 and 23),
  minute int not null check (minute between 0 and 59),
  primary key (weekday, hour, minute)
);
insert into public.payout_schedule values (3, 20, 0), (5, 20, 0);

-- First scheduled close strictly after p_at.
create function public.next_close(p_at timestamptz) returns timestamptz
language sql stable set search_path = '' as $$
  select min(c) from (
    select (d::date + make_time(s.hour, s.minute, 0)) at time zone public.app_timezone() as c
    from generate_series(
      (p_at at time zone public.app_timezone())::date - 1,
      (p_at at time zone public.app_timezone())::date + 8,
      interval '1 day') d
    join public.payout_schedule s on s.weekday = extract(dow from d)::int
  ) x where c > p_at
$$;

-- Last scheduled close at or before p_at.
create function public.prev_close(p_at timestamptz) returns timestamptz
language sql stable set search_path = '' as $$
  select max(c) from (
    select (d::date + make_time(s.hour, s.minute, 0)) at time zone public.app_timezone() as c
    from generate_series(
      (p_at at time zone public.app_timezone())::date - 8,
      (p_at at time zone public.app_timezone())::date + 1,
      interval '1 day') d
    join public.payout_schedule s on s.weekday = extract(dow from d)::int
  ) x where c <= p_at
$$;

-- A uint32 seed from the strong random source behind gen_random_uuid().
create function public.random_seed() returns bigint
language sql volatile set search_path = '' as $$
  select ('x' || lpad(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8), 16, '0'))::bit(64)::bigint
$$;

-- Play price for a pot: base + 0.5% of the pot (rounded up), capped.
-- Mirrors playPrice() in economy.ts.
create function public.play_price(p_pot bigint) returns bigint
language sql stable set search_path = '' as $$
  select least(
    public.cfg('play_price_cap_tokens'),
    public.cfg('play_price_base_tokens')
      + (greatest(p_pot, 0) * public.cfg('play_price_pot_permille') + 999) / 1000
  )
$$;

-- ---------------------------------------------------------------------------
alter table public.profiles
  add column display_name text generated always as ('player-' || left(replace(id::text, '-', ''), 6)) stored,
  add column locked_at timestamptz,
  add column lock_reason text;

create type public.window_status as enum ('open', 'closed');

create table public.windows (
  id bigint generated always as identity primary key,
  game text not null references public.games (id),
  starts_at timestamptz not null,
  closes_at timestamptz not null,
  -- Everyone in a window plays this seed. Handed out only by play_start.
  seed bigint not null check (seed between 0 and 4294967295),
  pot_account_id bigint not null unique references public.ledger_accounts (id),
  house_seed bigint not null default 0,
  status public.window_status not null default 'open',
  winner_play_id uuid,
  settled_pot bigint,  -- what was paid out or carried over at settlement
  settled_at timestamptz,
  created_at timestamptz not null default now(),
  unique (game, closes_at),
  check (closes_at > starts_at)
);

create type public.play_kind as enum ('paid', 'free');
create type public.play_status as enum ('started', 'verified', 'rejected', 'expired');

create table public.plays (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id),
  window_id bigint not null references public.windows (id),
  game text not null references public.games (id),
  kind public.play_kind not null,
  price bigint not null default 0 check (price >= 0),
  -- Client-made id: retrying a start returns the same play, charged once.
  request_id text not null,
  play_day date not null,
  started_at timestamptz not null default now(),
  expires_at timestamptz not null,
  status public.play_status not null default 'started',
  submitted_at timestamptz,
  score int,
  end_tick int,
  inputs int,
  input_log jsonb,
  reject_reason text,
  unique (user_id, request_id)
);
create index plays_board on public.plays (window_id, score desc, submitted_at) where status = 'verified';
create index plays_user on public.plays (user_id, started_at desc);
alter table public.windows
  add constraint windows_winner_fk foreign key (winner_play_id) references public.plays (id);

-- ---------------------------------------------------------------------------
-- player_spend_to: like player_spend, but credits several accounts (e.g. pot +
-- rake). p_credits: [{"account_id": 1, "amount": 85}, ...] summing to p_amount.
create function public.player_spend_to(
  p_user uuid,
  p_amount bigint,
  p_credits jsonb,
  p_kind text,
  p_key text,
  p_memo text default null
) returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_dep_id bigint;
  v_win_id bigint;
  v_dep bigint;
  v_win bigint;
  v_from_dep bigint;
  v_from_win bigint;
  v_lines jsonb;
  v_existing bigint;
begin
  if p_amount <= 0 then
    raise exception 'amount must be positive';
  end if;
  if (select coalesce(sum((c->>'amount')::bigint), 0) from jsonb_array_elements(p_credits) c) <> p_amount then
    raise exception 'credits must sum to the amount';
  end if;
  select id into v_existing from public.ledger_transactions where idempotency_key = p_key;
  if v_existing is not null then
    return v_existing;
  end if;

  select id, balance into v_dep_id, v_dep from public.ledger_accounts
    where user_id = p_user and kind = 'player_deposit' for update;
  select id, balance into v_win_id, v_win from public.ledger_accounts
    where user_id = p_user and kind = 'player_winnings' for update;
  if v_dep_id is null or v_win_id is null then
    raise exception 'no wallet for user %', p_user;
  end if;
  if v_dep + v_win < p_amount then
    raise exception 'insufficient funds: has %, needs %', v_dep + v_win, p_amount
      using errcode = 'P0001', hint = 'insufficient_funds';
  end if;

  v_from_dep := least(v_dep, p_amount);
  v_from_win := p_amount - v_from_dep;
  select coalesce(jsonb_agg(c), '[]'::jsonb) into v_lines
    from jsonb_array_elements(p_credits) c where (c->>'amount')::bigint <> 0;
  if v_from_dep > 0 then
    v_lines := v_lines || jsonb_build_object('account_id', v_dep_id, 'amount', -v_from_dep);
  end if;
  if v_from_win > 0 then
    v_lines := v_lines || jsonb_build_object('account_id', v_win_id, 'amount', -v_from_win);
  end if;
  return public.ledger_post(p_kind, p_key, v_lines, p_memo);
end;
$$;

create or replace function public.player_spend(
  p_user uuid,
  p_amount bigint,
  p_to_account bigint,
  p_kind text,
  p_key text,
  p_memo text default null
) returns bigint
language plpgsql
security definer
set search_path = ''
as $$
begin
  return public.player_spend_to(
    p_user, p_amount,
    jsonb_build_array(jsonb_build_object('account_id', p_to_account, 'amount', p_amount)),
    p_kind, p_key, p_memo);
end;
$$;

-- ---------------------------------------------------------------------------
-- window_current: the game's open window right now, created (and house-seeded
-- for the first few windows) if it doesn't exist yet.
create function public.window_current(p_game text) returns public.windows
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := now();
  v_w public.windows;
  v_close timestamptz;
  v_acct bigint;
  v_seed_amt bigint := 0;
  v_house bigint;
begin
  select * into v_w from public.windows
    where game = p_game and starts_at <= v_now and closes_at > v_now;
  if found then
    return v_w;
  end if;
  if not exists (select 1 from public.games where id = p_game) then
    raise exception 'unknown game %', p_game using hint = 'unknown_game';
  end if;

  v_close := public.next_close(v_now);
  perform pg_advisory_xact_lock(hashtext('window:' || p_game));
  select * into v_w from public.windows where game = p_game and closes_at = v_close;
  if found then
    return v_w;
  end if;

  -- Named pot:<game>:<window id> once the window exists.
  insert into public.ledger_accounts (code, kind)
    values ('pot:new:' || gen_random_uuid(), 'pot')
    returning id into v_acct;
  if (select count(*) from public.windows where game = p_game) < coalesce(public.cfg('seeded_windows_per_game'), 0) then
    v_seed_amt := coalesce(public.cfg('window_starting_pot_tokens'), 0);
  end if;
  insert into public.windows (game, starts_at, closes_at, seed, pot_account_id, house_seed)
    values (p_game, public.prev_close(v_now), v_close, public.random_seed(), v_acct, v_seed_amt)
    returning * into v_w;
  update public.ledger_accounts set code = 'pot:' || p_game || ':' || v_w.id where id = v_acct;

  if v_seed_amt > 0 then
    select id into v_house from public.ledger_accounts where code = 'house:seed';
    perform public.ledger_post(
      'pot_seed',
      'seed:' || v_w.id,
      jsonb_build_array(
        jsonb_build_object('account_id', v_house, 'amount', -v_seed_amt),
        jsonb_build_object('account_id', v_acct, 'amount', v_seed_amt)
      ),
      'House-seeded starting pot'
    );
  end if;
  return v_w;
end;
$$;

-- ---------------------------------------------------------------------------
-- play_start: begin a paid or free play in the game's current window.
-- Returns {play_id, window_id, seed, price, kind, expires_at, closes_at}.
-- Errors carry a hint: account_locked, rate_limited, free_play_used,
-- insufficient_funds, unknown_game.
create function public.play_start(p_user uuid, p_game text, p_free boolean, p_request_id text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_w public.windows;
  v_play public.plays;
  v_price bigint := 0;
  v_pot bigint;
  v_pot_share bigint;
  v_rake bigint;
  v_day date := (now() at time zone public.app_timezone())::date;
begin
  if p_request_id is null or length(p_request_id) not between 1 and 100 then
    raise exception 'request id required';
  end if;
  -- One start at a time per player, so the checks below can't race.
  perform 1 from public.profiles where id = p_user and locked_at is null for update;
  if not found then
    raise exception 'account unavailable' using hint = 'account_locked';
  end if;

  select * into v_play from public.plays where user_id = p_user and request_id = p_request_id;
  if found then
    select * into v_w from public.windows where id = v_play.window_id;
  else
    if (select count(*) from public.plays where user_id = p_user and started_at > now() - interval '1 minute')
        >= public.cfg('play_starts_per_minute') then
      raise exception 'too many play starts, wait a minute' using hint = 'rate_limited';
    end if;

    v_w := public.window_current(p_game);
    -- Plays on one game are priced one at a time against the live pot.
    perform 1 from public.windows where id = v_w.id for update;

    if p_free then
      if (select count(*) from public.plays where user_id = p_user and kind = 'free' and play_day = v_day)
          >= public.cfg('free_plays_per_day') then
        raise exception 'free play already used today' using hint = 'free_play_used';
      end if;
    else
      select balance into v_pot from public.ledger_accounts where id = v_w.pot_account_id;
      v_price := public.play_price(v_pot);
    end if;

    insert into public.plays (user_id, window_id, game, kind, price, request_id, play_day, expires_at)
      values (
        p_user, v_w.id, p_game,
        (case when p_free then 'free' else 'paid' end)::public.play_kind,
        v_price, p_request_id, v_day,
        now() + make_interval(mins => public.cfg('play_submit_window_minutes')::int)
      )
      returning * into v_play;

    if v_price > 0 then
      v_pot_share := v_price * public.cfg('pot_share_percent') / 100;
      select id into v_rake from public.ledger_accounts where code = 'house:rake';
      perform public.player_spend_to(
        p_user, v_price,
        jsonb_build_array(
          jsonb_build_object('account_id', v_w.pot_account_id, 'amount', v_pot_share),
          jsonb_build_object('account_id', v_rake, 'amount', v_price - v_pot_share)
        ),
        'play', 'play:' || v_play.id, initcap(p_game) || ' play'
      );
    end if;
  end if;

  return jsonb_build_object(
    'play_id', v_play.id,
    'window_id', v_w.id,
    'seed', v_w.seed,
    'price', v_play.price,
    'kind', v_play.kind,
    'expires_at', v_play.expires_at,
    'closes_at', v_w.closes_at
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- play_submit: record the server's verdict on a run (the server replays the
-- log with the engine; this function never trusts a client score). Adds the
-- wall-clock check: the run can't be longer than the time since the start.
-- Returns {status, score, reason}. Errors: not_found, already_submitted.
create function public.play_submit(
  p_play uuid,
  p_user uuid,
  p_ok boolean,
  p_score int,
  p_end_tick int,
  p_inputs int,
  p_log jsonb,
  p_reason text
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_play public.plays;
  v_status public.play_status;
  v_reason text := p_reason;
begin
  select * into v_play from public.plays where id = p_play and user_id = p_user for update;
  if not found then
    raise exception 'no such play' using hint = 'not_found';
  end if;
  if v_play.status <> 'started' then
    raise exception 'this play was already submitted' using hint = 'already_submitted';
  end if;
  if now() > v_play.expires_at then
    update public.plays set status = 'expired' where id = p_play;
    return jsonb_build_object('status', 'expired', 'score', null, 'reason', 'submitted after the play window');
  end if;
  -- 60 ticks per second, plus 2 s of slack for clock jitter.
  if p_ok and p_end_tick::numeric * 1000 / 60 > extract(epoch from now() - v_play.started_at) * 1000 + 2000 then
    p_ok := false;
    v_reason := 'run is longer than the time since the play started';
  end if;

  v_status := (case when p_ok then 'verified' else 'rejected' end)::public.play_status;
  update public.plays set
    status = v_status,
    submitted_at = clock_timestamp(),
    score = case when p_ok then p_score end,
    end_tick = p_end_tick,
    inputs = p_inputs,
    input_log = p_log,
    reject_reason = case when p_ok then null else v_reason end
  where id = p_play;
  return jsonb_build_object(
    'status', v_status,
    'score', case when p_ok then p_score end,
    'reason', case when p_ok then null else v_reason end
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- window_settle: after a window closes and its last plays can no longer be
-- submitted, pay the pot to the best verified run (earliest wins a tie), or
-- carry it to the game's next window if there's no valid run. Idempotent.
create function public.window_settle(p_window bigint) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_w public.windows;
  v_winner public.plays;
  v_pot bigint;
  v_to bigint;
  v_next public.windows;
  v_result text;
begin
  select * into v_w from public.windows where id = p_window for update;
  if not found then
    raise exception 'no such window %', p_window;
  end if;
  if v_w.status = 'closed' then
    return jsonb_build_object('window_id', p_window, 'result', 'already_closed');
  end if;
  if now() < v_w.closes_at + make_interval(mins => public.cfg('play_submit_window_minutes')::int) then
    raise exception 'window % is still taking submissions', p_window using hint = 'too_early';
  end if;

  update public.plays set status = 'expired' where window_id = p_window and status = 'started';
  select * into v_winner from public.plays
    where window_id = p_window and status = 'verified'
    order by score desc, submitted_at asc, id
    limit 1;
  select balance into v_pot from public.ledger_accounts where id = v_w.pot_account_id;

  if v_winner.id is not null then
    v_result := 'paid';
    if v_pot > 0 then
      select id into v_to from public.ledger_accounts
        where user_id = v_winner.user_id and kind = 'player_winnings';
      perform public.ledger_post(
        'payout', 'payout:' || p_window,
        jsonb_build_array(
          jsonb_build_object('account_id', v_w.pot_account_id, 'amount', -v_pot),
          jsonb_build_object('account_id', v_to, 'amount', v_pot)
        ),
        'Won the ' || v_w.game || ' pot'
      );
    end if;
  else
    v_result := 'carried';
    if v_pot > 0 then
      select * into v_next from public.windows
        where game = v_w.game and starts_at >= v_w.closes_at
        order by starts_at limit 1;
      if not found then
        v_next := public.window_current(v_w.game);
      end if;
      perform public.ledger_post(
        'pot_carryover', 'carry:' || p_window,
        jsonb_build_array(
          jsonb_build_object('account_id', v_w.pot_account_id, 'amount', -v_pot),
          jsonb_build_object('account_id', v_next.pot_account_id, 'amount', v_pot)
        ),
        'No valid runs: pot carried to the next window'
      );
    end if;
  end if;

  update public.windows
    set status = 'closed', winner_play_id = v_winner.id, settled_pot = v_pot, settled_at = now()
    where id = p_window;
  return jsonb_build_object(
    'window_id', p_window, 'game', v_w.game, 'result', v_result,
    'pot', v_pot, 'winner_play_id', v_winner.id
  );
end;
$$;

-- windows_tick: the cron job. Opens every game's current window, then settles
-- every window that is past its last submission, oldest first (so carryovers
-- flow forward). Safe to run as often as you like.
create function public.windows_tick() returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_game record;
  v_w record;
  v_settled jsonb := '[]'::jsonb;
begin
  for v_game in select id from public.games order by id loop
    perform public.window_current(v_game.id);
  end loop;
  for v_w in
    select id from public.windows
    where status = 'open'
      and closes_at + make_interval(mins => public.cfg('play_submit_window_minutes')::int) <= now()
    order by closes_at, id
  loop
    v_settled := v_settled || public.window_settle(v_w.id);
  end loop;
  return jsonb_build_object('settled', v_settled);
end;
$$;

-- ---------------------------------------------------------------------------
-- Public read models. These views run as their owner, so they can show pots
-- and scores without exposing seeds, user ids or other players' rows.
create view public.window_board as
select
  w.id as window_id,
  w.game,
  w.starts_at,
  w.closes_at,
  w.status,
  a.balance as pot,
  public.play_price(a.balance) as play_price,
  (select count(*) from public.plays p where p.window_id = w.id)::int as plays,
  (select max(p.score) from public.plays p where p.window_id = w.id and p.status = 'verified') as top_score,
  w.settled_pot,
  wp.score as winning_score,
  wpr.display_name as winner
from public.windows w
join public.ledger_accounts a on a.id = w.pot_account_id
left join public.plays wp on wp.id = w.winner_play_id
left join public.profiles wpr on wpr.id = wp.user_id;

-- Each player's best verified run per window, ranked (ties: earliest first).
create view public.leaderboard as
select
  b.window_id,
  b.game,
  (row_number() over (partition by b.window_id order by b.score desc, b.submitted_at asc))::int as rank,
  b.display_name,
  b.score,
  b.submitted_at,
  (b.user_id = (select auth.uid())) as is_me
from (
  select distinct on (p.window_id, p.user_id)
    p.window_id, p.game, p.user_id, pr.display_name, p.score, p.submitted_at
  from public.plays p
  join public.profiles pr on pr.id = p.user_id
  where p.status = 'verified'
  order by p.window_id, p.user_id, p.score desc, p.submitted_at asc
) b;

-- ---------------------------------------------------------------------------
-- Row Level Security.
alter table public.games enable row level security;
alter table public.payout_schedule enable row level security;
alter table public.windows enable row level security;
alter table public.plays enable row level security;

create policy "games are public" on public.games for select using (true);
create policy "schedule is public" on public.payout_schedule for select using (true);
-- windows: no client policy at all (the seed stays server-side until play_start).
create policy "read own plays" on public.plays
  for select to authenticated using (user_id = (select auth.uid()));

revoke insert, update, delete, truncate on
  public.games, public.payout_schedule, public.windows, public.plays
  from anon, authenticated;
revoke all on public.windows from anon, authenticated;
revoke all on public.plays from anon;
grant select on public.window_board, public.leaderboard to anon, authenticated;
revoke insert, update, delete, truncate on public.window_board, public.leaderboard from anon, authenticated;

-- Money and window functions: server (service role) only.
revoke execute on function public.player_spend_to(uuid, bigint, jsonb, text, text, text) from public, anon, authenticated;
revoke execute on function public.window_current(text) from public, anon, authenticated;
revoke execute on function public.play_start(uuid, text, boolean, text) from public, anon, authenticated;
revoke execute on function public.play_submit(uuid, uuid, boolean, int, int, int, jsonb, text) from public, anon, authenticated;
revoke execute on function public.window_settle(bigint) from public, anon, authenticated;
revoke execute on function public.windows_tick() from public, anon, authenticated;
revoke execute on function public.random_seed() from public, anon, authenticated;
grant execute on function public.player_spend_to(uuid, bigint, jsonb, text, text, text) to service_role;
grant execute on function public.window_current(text) to service_role;
grant execute on function public.play_start(uuid, text, boolean, text) to service_role;
grant execute on function public.play_submit(uuid, uuid, boolean, int, int, int, jsonb, text) to service_role;
grant execute on function public.window_settle(bigint) to service_role;
grant execute on function public.windows_tick() to service_role;
