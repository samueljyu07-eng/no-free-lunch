-- Deposits (TEST MODE ONLY until legal sign-off; see docs/money-plan.md §3).
--
--   deposit_create  -> checks eligibility, minimums and the weekly limit, and
--                      makes a pending deposit before the player is sent to the
--                      provider's hosted checkout page.
--   deposit_credit  -> called only from a verified provider webhook. Credits the
--                      player's deposit balance once (idempotent).
--   deposit_reverse -> chargeback/dispute: takes the money back and locks the
--                      account for review.
-- Money from a provider enters the ledger through clearing:<provider>.

insert into public.app_config (key, value) values
  ('min_deposit_interac_tokens', 500),
  ('min_deposit_card_tokens', 1000),
  ('weekly_deposit_limit_tokens', 25000),
  ('deposit_limit_raise_delay_hours', 24);

insert into public.ledger_accounts (code, kind, allow_negative) values
  ('clearing:fake', 'provider_clearing', true),
  ('clearing:stripe', 'provider_clearing', true);

alter table public.profiles
  add column province text,
  add column age_confirmed_at timestamptz,
  add column rules_accepted_at timestamptz,
  -- Personal weekly deposit limit (null = the default). Raises wait a delay.
  add column weekly_deposit_limit bigint check (weekly_deposit_limit >= 0),
  add column pending_deposit_limit bigint check (pending_deposit_limit >= 0),
  add column pending_deposit_limit_at timestamptz;

create type public.deposit_status as enum ('pending', 'credited', 'failed', 'reversed');
create type public.deposit_method as enum ('interac', 'card');

create table public.deposits (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id),
  provider text not null check (provider in ('fake', 'stripe')),
  method public.deposit_method not null,
  amount bigint not null check (amount > 0),
  status public.deposit_status not null default 'pending',
  checkout_ref text,   -- provider's checkout session id
  payment_ref text,    -- provider's payment id (disputes refer to this)
  reversed_amount bigint,
  created_at timestamptz not null default now(),
  credited_at timestamptz,
  updated_at timestamptz not null default now()
);
create unique index deposits_checkout_ref on public.deposits (provider, checkout_ref) where checkout_ref is not null;
create unique index deposits_payment_ref on public.deposits (provider, payment_ref) where payment_ref is not null;
create index deposits_user on public.deposits (user_id, created_at desc);

-- ---------------------------------------------------------------------------
-- Effective weekly limit, applying a pending raise once its delay has passed.
create function public.deposit_limit(p_user uuid) returns bigint
language sql stable security definer set search_path = '' as $$
  select coalesce(
    case when p.pending_deposit_limit is not null and p.pending_deposit_limit_at <= now()
         then p.pending_deposit_limit end,
    p.weekly_deposit_limit,
    public.cfg('weekly_deposit_limit_tokens'))
  from public.profiles p where p.id = p_user
$$;

-- Lowering takes effect now; raising waits deposit_limit_raise_delay_hours.
create function public.deposit_limit_set(p_user uuid, p_limit bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_current bigint;
begin
  if p_limit is null or p_limit < 0 then
    raise exception 'limit must be zero or more' using hint = 'bad_limit';
  end if;
  perform 1 from public.profiles where id = p_user for update;
  v_current := public.deposit_limit(p_user);
  if p_limit <= v_current then
    update public.profiles set weekly_deposit_limit = p_limit,
      pending_deposit_limit = null, pending_deposit_limit_at = null
      where id = p_user;
    return jsonb_build_object('limit', p_limit, 'pending', null, 'pending_at', null);
  end if;
  update public.profiles set weekly_deposit_limit = v_current,
    pending_deposit_limit = p_limit,
    pending_deposit_limit_at = now() + make_interval(hours => public.cfg('deposit_limit_raise_delay_hours')::int)
    where id = p_user;
  return (select jsonb_build_object('limit', v_current, 'pending', pending_deposit_limit, 'pending_at', pending_deposit_limit_at)
          from public.profiles where id = p_user);
end;
$$;

-- Self-declared eligibility before the first deposit. The server checks the
-- province against the allowed list; identity checks (KYC) come before cash-out.
create function public.profile_confirm_eligibility(p_user uuid, p_province text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.profiles
    set province = p_province, age_confirmed_at = now(), rules_accepted_at = now()
    where id = p_user;
end;
$$;

-- ---------------------------------------------------------------------------
-- Errors carry a hint: account_locked, not_eligible, below_minimum, over_limit.
create function public.deposit_create(
  p_user uuid,
  p_provider text,
  p_method public.deposit_method,
  p_amount bigint
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_profile public.profiles;
  v_min bigint;
  v_used bigint;
  v_limit bigint;
  v_id uuid;
begin
  select * into v_profile from public.profiles where id = p_user for update;
  if not found or v_profile.locked_at is not null then
    raise exception 'account unavailable' using hint = 'account_locked';
  end if;
  if v_profile.age_confirmed_at is null or v_profile.rules_accepted_at is null or v_profile.province is null then
    raise exception 'confirm age, province and rules first' using hint = 'not_eligible';
  end if;
  v_min := public.cfg(case when p_method = 'interac' then 'min_deposit_interac_tokens' else 'min_deposit_card_tokens' end);
  if p_amount is null or p_amount < v_min then
    raise exception 'minimum deposit is % tokens', v_min using hint = 'below_minimum';
  end if;
  -- Credited deposits in the last 7 days, plus checkouts still open (last hour).
  select coalesce(sum(amount), 0) into v_used from public.deposits
    where user_id = p_user and (
      (status = 'credited' and credited_at > now() - interval '7 days') or
      (status = 'pending' and created_at > now() - interval '1 hour'));
  v_limit := public.deposit_limit(p_user);
  if v_used + p_amount > v_limit then
    raise exception 'weekly deposit limit: % of % tokens left', greatest(v_limit - v_used, 0), v_limit
      using hint = 'over_limit';
  end if;
  insert into public.deposits (user_id, provider, method, amount)
    values (p_user, p_provider, p_method, p_amount)
    returning id into v_id;
  return v_id;
end;
$$;

create function public.deposit_attach_checkout(p_deposit uuid, p_checkout_ref text) returns void
language sql security definer set search_path = '' as $$
  update public.deposits set checkout_ref = p_checkout_ref, updated_at = now()
    where id = p_deposit and status = 'pending'
$$;

-- Called only from a verified webhook. The amount must match the deposit.
create function public.deposit_credit(
  p_provider text,
  p_deposit uuid,
  p_amount bigint,
  p_payment_ref text
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_d public.deposits;
  v_clearing bigint;
  v_to bigint;
begin
  select * into v_d from public.deposits where id = p_deposit and provider = p_provider for update;
  if not found then
    raise exception 'no such deposit' using hint = 'not_found';
  end if;
  if v_d.status = 'credited' then
    return jsonb_build_object('status', 'credited', 'already', true);
  end if;
  if v_d.status <> 'pending' and v_d.status <> 'failed' then
    raise exception 'deposit is %', v_d.status using hint = 'bad_state';
  end if;
  if p_amount <> v_d.amount then
    raise exception 'paid % but deposit is %', p_amount, v_d.amount using hint = 'amount_mismatch';
  end if;

  select id into v_clearing from public.ledger_accounts where code = 'clearing:' || p_provider;
  select id into v_to from public.ledger_accounts where user_id = v_d.user_id and kind = 'player_deposit';
  perform public.ledger_post(
    'deposit', 'deposit:' || v_d.id,
    jsonb_build_array(
      jsonb_build_object('account_id', v_clearing, 'amount', -v_d.amount),
      jsonb_build_object('account_id', v_to, 'amount', v_d.amount)
    ),
    'Deposit (' || v_d.method || ', test mode)'
  );
  update public.deposits
    set status = 'credited', payment_ref = coalesce(p_payment_ref, payment_ref),
        credited_at = now(), updated_at = now()
    where id = v_d.id;
  return jsonb_build_object('status', 'credited', 'already', false);
end;
$$;

create function public.deposit_fail(p_provider text, p_deposit uuid) returns void
language sql security definer set search_path = '' as $$
  update public.deposits set status = 'failed', updated_at = now()
    where id = p_deposit and provider = p_provider and status = 'pending'
$$;

-- Chargeback/dispute: take back what the player still has (deposit balance
-- first, then winnings), up to the deposit, and lock the account for review.
create function public.deposit_reverse(p_provider text, p_payment_ref text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_d public.deposits;
  v_clearing bigint;
  v_have bigint;
  v_take bigint;
begin
  select * into v_d from public.deposits
    where provider = p_provider and payment_ref = p_payment_ref for update;
  if not found then
    raise exception 'no deposit for payment %', p_payment_ref using hint = 'not_found';
  end if;
  if v_d.status <> 'credited' then
    return jsonb_build_object('status', v_d.status, 'taken', 0);
  end if;

  perform 1 from public.ledger_accounts where user_id = v_d.user_id order by id for update;
  select coalesce(sum(balance), 0) into v_have from public.ledger_accounts where user_id = v_d.user_id;
  v_take := least(v_have, v_d.amount);
  if v_take > 0 then
    select id into v_clearing from public.ledger_accounts where code = 'clearing:' || p_provider;
    perform public.player_spend_to(
      v_d.user_id, v_take,
      jsonb_build_array(jsonb_build_object('account_id', v_clearing, 'amount', v_take)),
      'deposit_reversal', 'reversal:' || v_d.id, 'Payment disputed: deposit reversed'
    );
  end if;
  update public.deposits set status = 'reversed', reversed_amount = v_take, updated_at = now() where id = v_d.id;
  update public.profiles set locked_at = coalesce(locked_at, now()), lock_reason = 'chargeback'
    where id = v_d.user_id;
  return jsonb_build_object('status', 'reversed', 'taken', v_take, 'shortfall', v_d.amount - v_take);
end;
$$;

-- ---------------------------------------------------------------------------
alter table public.deposits enable row level security;
create policy "read own deposits" on public.deposits
  for select to authenticated using (user_id = (select auth.uid()));
revoke insert, update, delete, truncate on public.deposits from anon, authenticated;
revoke all on public.deposits from anon;

revoke execute on function public.deposit_limit(uuid) from public, anon, authenticated;
revoke execute on function public.deposit_limit_set(uuid, bigint) from public, anon, authenticated;
revoke execute on function public.profile_confirm_eligibility(uuid, text) from public, anon, authenticated;
revoke execute on function public.deposit_create(uuid, text, public.deposit_method, bigint) from public, anon, authenticated;
revoke execute on function public.deposit_attach_checkout(uuid, text) from public, anon, authenticated;
revoke execute on function public.deposit_credit(text, uuid, bigint, text) from public, anon, authenticated;
revoke execute on function public.deposit_fail(text, uuid) from public, anon, authenticated;
revoke execute on function public.deposit_reverse(text, text) from public, anon, authenticated;
grant execute on function public.deposit_limit(uuid) to service_role;
grant execute on function public.deposit_limit_set(uuid, bigint) to service_role;
grant execute on function public.profile_confirm_eligibility(uuid, text) to service_role;
grant execute on function public.deposit_create(uuid, text, public.deposit_method, bigint) to service_role;
grant execute on function public.deposit_attach_checkout(uuid, text) to service_role;
grant execute on function public.deposit_credit(text, uuid, bigint, text) to service_role;
grant execute on function public.deposit_fail(text, uuid) to service_role;
grant execute on function public.deposit_reverse(text, text) to service_role;
