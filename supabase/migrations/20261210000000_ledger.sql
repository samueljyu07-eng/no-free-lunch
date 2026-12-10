-- Phase 2: profiles, wallets and a double-entry ledger.
-- Design: docs/money-plan.md. PLAY MONEY ONLY: 1 token = 1 cent.
--
-- Rules this schema enforces:
--   * A balance only changes through ledger_post(), which writes one balanced
--     transaction (lines sum to zero) and its entries in the same DB transaction.
--   * Accounts are locked (SELECT ... FOR UPDATE, in id order) before they
--     change, so concurrent spends cannot overdraw a wallet.
--   * Player accounts can never go negative (CHECK constraint, plus an explicit
--     insufficient_funds error).
--   * Every transaction has a unique idempotency key: retrying a call is safe.
--   * Clients can only READ their own rows (RLS). All writes go through
--     SECURITY DEFINER functions callable only by the service role.

-- ---------------------------------------------------------------------------
-- Config: numbers the database needs. Must match apps/web/src/config/economy.ts
-- (a test checks this).
create table public.app_config (
  key text primary key,
  value bigint not null
);
insert into public.app_config (key, value) values
  ('signup_bonus_tokens', 1000);

-- ---------------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text,
  created_at timestamptz not null default now()
);

create type public.account_kind as enum (
  'player_deposit',     -- deposited money: play only
  'player_winnings',    -- prizes: play or withdraw
  'pot',                -- one game's pot in one window
  'house_rake',         -- the house's cut of paid plays
  'house_seed',         -- house money added to pots
  'house_promo',        -- play-money grants (signup bonus); may go negative
  'withdrawal_pending'  -- withdrawals on their way out (real money, later)
);

create table public.ledger_accounts (
  id bigint generated always as identity primary key,
  code text not null unique,
  kind public.account_kind not null,
  user_id uuid references public.profiles (id) on delete restrict,
  balance bigint not null default 0,
  allow_negative boolean not null default false,
  created_at timestamptz not null default now(),
  constraint balance_non_negative check (allow_negative or balance >= 0),
  constraint player_accounts_have_user check (
    (kind in ('player_deposit', 'player_winnings')) = (user_id is not null)
  )
);
create unique index ledger_accounts_one_per_kind
  on public.ledger_accounts (user_id, kind) where user_id is not null;

create table public.ledger_transactions (
  id bigint generated always as identity primary key,
  kind text not null,
  idempotency_key text not null unique,
  memo text,
  created_at timestamptz not null default now()
);

create table public.ledger_entries (
  id bigint generated always as identity primary key,
  transaction_id bigint not null references public.ledger_transactions (id),
  account_id bigint not null references public.ledger_accounts (id),
  amount bigint not null check (amount <> 0),
  balance_after bigint not null,
  created_at timestamptz not null default now()
);
create index ledger_entries_account on public.ledger_entries (account_id, id desc);
create index ledger_entries_tx on public.ledger_entries (transaction_id);

-- House accounts. Promo may go negative: it is where play money comes from.
insert into public.ledger_accounts (code, kind, allow_negative) values
  ('house:rake', 'house_rake', false),
  ('house:seed', 'house_seed', true),
  ('house:promo', 'house_promo', true),
  ('withdrawal:pending', 'withdrawal_pending', false);

-- A wallet is a player's two accounts, side by side.
create view public.wallets with (security_invoker = true) as
select
  p.id as user_id,
  coalesce(max(a.balance) filter (where a.kind = 'player_deposit'), 0) as deposit,
  coalesce(max(a.balance) filter (where a.kind = 'player_winnings'), 0) as winnings,
  coalesce(sum(a.balance), 0)::bigint as total
from public.profiles p
left join public.ledger_accounts a on a.user_id = p.id
group by p.id;

-- ---------------------------------------------------------------------------
-- Append-only: ledger rows can never be edited or deleted, by anyone.
create function public.ledger_forbid_change() returns trigger
language plpgsql as $$
begin
  raise exception 'ledger rows are append-only (% on %)', tg_op, tg_table_name;
end;
$$;
create trigger ledger_entries_append_only before update or delete on public.ledger_entries
  for each row execute function public.ledger_forbid_change();
create trigger ledger_transactions_append_only before update or delete on public.ledger_transactions
  for each row execute function public.ledger_forbid_change();

-- ---------------------------------------------------------------------------
-- ledger_post: the ONLY way balances change.
--   p_lines: [{"account_id": 1, "amount": -500}, {"account_id": 7, "amount": 500}]
-- Returns the transaction id. Calling again with the same key returns the
-- original id and changes nothing.
create function public.ledger_post(
  p_kind text,
  p_key text,
  p_lines jsonb,
  p_memo text default null
) returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tx bigint;
  v_sum bigint;
  v_count int;
  v_line record;
  v_balance bigint;
  v_allow_neg boolean;
begin
  if p_key is null or length(p_key) = 0 then
    raise exception 'idempotency key required';
  end if;

  select count(*), coalesce(sum((l->>'amount')::bigint), 0)
    into v_count, v_sum
    from jsonb_array_elements(p_lines) l;
  if v_count < 2 then
    raise exception 'a transaction needs at least two lines';
  end if;
  if v_sum <> 0 then
    raise exception 'unbalanced transaction: lines sum to %', v_sum;
  end if;

  insert into public.ledger_transactions (kind, idempotency_key, memo)
    values (p_kind, p_key, p_memo)
    on conflict (idempotency_key) do nothing
    returning id into v_tx;
  if v_tx is null then
    -- Already posted (possibly by a concurrent call that just committed).
    select id into v_tx from public.ledger_transactions where idempotency_key = p_key;
    return v_tx;
  end if;

  -- Lock every account involved, always in id order (no deadlocks).
  perform 1 from public.ledger_accounts
    where id in (select (l->>'account_id')::bigint from jsonb_array_elements(p_lines) l)
    order by id
    for update;

  for v_line in
    select (l->>'account_id')::bigint as account_id, (l->>'amount')::bigint as amount
      from jsonb_array_elements(p_lines) l
  loop
    if v_line.amount = 0 then
      raise exception 'zero-amount line';
    end if;
    select balance + v_line.amount, allow_negative into v_balance, v_allow_neg
      from public.ledger_accounts where id = v_line.account_id;
    if not found then
      raise exception 'unknown account %', v_line.account_id;
    end if;
    if v_balance < 0 and not v_allow_neg then
      raise exception 'insufficient funds in account %', v_line.account_id
        using errcode = 'P0001', hint = 'insufficient_funds';
    end if;
    -- (The balance_non_negative CHECK is the backstop for this test.)
    update public.ledger_accounts set balance = v_balance where id = v_line.account_id;
    insert into public.ledger_entries (transaction_id, account_id, amount, balance_after)
      values (v_tx, v_line.account_id, v_line.amount, v_balance);
  end loop;

  return v_tx;
end;
$$;

-- ---------------------------------------------------------------------------
-- player_spend: take p_amount from a player (deposit balance first, then
-- winnings) and credit p_to_account. Used for paid plays.
-- Raises insufficient_funds if the two balances together are short.
create function public.player_spend(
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
  select id into v_existing from public.ledger_transactions where idempotency_key = p_key;
  if v_existing is not null then
    return v_existing;
  end if;

  -- Lock the player's accounts first so the split below can't go stale.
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
  v_lines := jsonb_build_array(jsonb_build_object('account_id', p_to_account, 'amount', p_amount));
  if v_from_dep > 0 then
    v_lines := v_lines || jsonb_build_object('account_id', v_dep_id, 'amount', -v_from_dep);
  end if;
  if v_from_win > 0 then
    v_lines := v_lines || jsonb_build_object('account_id', v_win_id, 'amount', -v_from_win);
  end if;
  return public.ledger_post(p_kind, p_key, v_lines, p_memo);
end;
$$;

-- ---------------------------------------------------------------------------
-- New user: profile, two accounts, signup bonus (play money from house:promo).
create function public.handle_new_user() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_dep bigint;
  v_promo bigint;
  v_bonus bigint;
begin
  insert into public.profiles (id, email) values (new.id, new.email);
  insert into public.ledger_accounts (code, kind, user_id)
    values ('player:' || new.id || ':deposit', 'player_deposit', new.id)
    returning id into v_dep;
  insert into public.ledger_accounts (code, kind, user_id)
    values ('player:' || new.id || ':winnings', 'player_winnings', new.id);

  select value into v_bonus from public.app_config where key = 'signup_bonus_tokens';
  select id into v_promo from public.ledger_accounts where code = 'house:promo';
  if coalesce(v_bonus, 0) > 0 then
    perform public.ledger_post(
      'signup_bonus',
      'signup:' || new.id,
      jsonb_build_array(
        jsonb_build_object('account_id', v_promo, 'amount', -v_bonus),
        jsonb_build_object('account_id', v_dep, 'amount', v_bonus)
      ),
      'Welcome tokens (play money)'
    );
  end if;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- Row Level Security: players read their own rows; nobody writes directly.
alter table public.app_config enable row level security;
alter table public.profiles enable row level security;
alter table public.ledger_accounts enable row level security;
alter table public.ledger_transactions enable row level security;
alter table public.ledger_entries enable row level security;

create policy "config is public" on public.app_config
  for select using (true);
create policy "read own profile" on public.profiles
  for select to authenticated using (id = (select auth.uid()));
create policy "read own accounts" on public.ledger_accounts
  for select to authenticated using (user_id = (select auth.uid()));
create policy "read own entries" on public.ledger_entries
  for select to authenticated using (
    account_id in (select id from public.ledger_accounts where user_id = (select auth.uid()))
  );
create policy "read own transactions" on public.ledger_transactions
  for select to authenticated using (
    id in (
      select e.transaction_id from public.ledger_entries e
      join public.ledger_accounts a on a.id = e.account_id
      where a.user_id = (select auth.uid())
    )
  );

-- Belt and braces: no direct writes from client roles, even if a policy is added by mistake.
revoke insert, update, delete, truncate on
  public.app_config, public.profiles, public.ledger_accounts,
  public.ledger_transactions, public.ledger_entries
  from anon, authenticated;
revoke all on public.ledger_accounts, public.ledger_transactions, public.ledger_entries,
  public.profiles from anon;
grant select on public.wallets to authenticated;
revoke all on public.wallets from anon;

-- Money functions: server (service role) only.
revoke execute on function public.ledger_post(text, text, jsonb, text) from public, anon, authenticated;
revoke execute on function public.player_spend(uuid, bigint, bigint, text, text, text) from public, anon, authenticated;
revoke execute on function public.handle_new_user() from public, anon, authenticated;
grant execute on function public.ledger_post(text, text, jsonb, text) to service_role;
grant execute on function public.player_spend(uuid, bigint, bigint, text, text, text) to service_role;
