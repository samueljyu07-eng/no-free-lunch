-- Account closure (PIPEDA deletion requests).
--
-- The ledger is append-only and plays/deposits are financial and contest
-- records, so a closed account is not deleted: it becomes an anonymous
-- tombstone. profile_close() clears the personal fields, forfeits the play-money
-- balance, withdraws runs from windows that are still open (so a closed account
-- can never win), and locks the profile. The server then deletes the auth user,
-- which removes the email and sign-in data.
--
-- Before real money: deposited money must be refunded to the original payment
-- method instead of forfeited (docs/money-plan.md, section 4).

-- Deleting an auth user used to cascade to profiles, which the ledger blocks
-- (ledger_accounts.user_id is ON DELETE RESTRICT). Drop the link so the
-- tombstone profile outlives its auth user. New sign-ups still create a
-- profile through the on_auth_user_created trigger.
alter table public.profiles drop constraint if exists profiles_id_fkey;

alter table public.profiles add column closed_at timestamptz;

-- Close a player's account. Idempotent: closing a closed account is a no-op.
-- Errors carry a hint: not_found, deposit_pending.
create function public.profile_close(p_user uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_profile public.profiles;
  v_promo bigint;
  v_lines jsonb := '[]'::jsonb;
  v_total bigint := 0;
  v_acct record;
  v_withdrawn int;
begin
  select * into v_profile from public.profiles where id = p_user for update;
  if not found then
    raise exception 'no such profile' using hint = 'not_found';
  end if;
  if v_profile.closed_at is not null then
    return jsonb_build_object('status', 'closed', 'already', true);
  end if;

  -- A checkout started in the last day could still be paid and credited.
  if exists (
    select 1 from public.deposits
    where user_id = p_user and status = 'pending' and created_at > now() - interval '24 hours'
  ) then
    raise exception 'a deposit is still in progress' using hint = 'deposit_pending';
  end if;

  -- Forfeit the balance (play money) back to house:promo, where it came from.
  select id into v_promo from public.ledger_accounts where code = 'house:promo';
  for v_acct in
    select id, balance from public.ledger_accounts
    where user_id = p_user and balance <> 0
    order by id
    for update
  loop
    v_lines := v_lines || jsonb_build_object('account_id', v_acct.id, 'amount', -v_acct.balance);
    v_total := v_total + v_acct.balance;
  end loop;
  if v_total <> 0 then
    v_lines := v_lines || jsonb_build_object('account_id', v_promo, 'amount', v_total);
    perform public.ledger_post(
      'account_close', 'close:' || p_user, v_lines,
      'Account closed: play-money balance forfeited'
    );
  end if;

  -- Runs in windows that haven't been settled can no longer win.
  update public.plays p
    set status = 'rejected', reject_reason = 'account_closed'
    from public.windows w
    where p.window_id = w.id and w.status = 'open'
      and p.user_id = p_user and p.status in ('started', 'verified');
  get diagnostics v_withdrawn = row_count;

  update public.profiles set
    email = null,
    province = null,
    age_confirmed_at = null,
    rules_accepted_at = null,
    weekly_deposit_limit = null,
    pending_deposit_limit = null,
    pending_deposit_limit_at = null,
    locked_at = coalesce(locked_at, now()),
    lock_reason = coalesce(lock_reason, 'closed'),
    closed_at = now()
  where id = p_user;

  return jsonb_build_object(
    'status', 'closed', 'already', false,
    'forfeited', v_total, 'runs_withdrawn', v_withdrawn
  );
end;
$$;

revoke execute on function public.profile_close(uuid) from public, anon, authenticated;
grant execute on function public.profile_close(uuid) to service_role;
