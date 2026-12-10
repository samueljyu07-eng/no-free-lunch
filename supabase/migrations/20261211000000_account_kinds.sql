-- New ledger account kind for money arriving from (or returning to) a payment
-- provider. Kept in its own migration: Postgres can't use a new enum value in
-- the same transaction that adds it.
alter type public.account_kind add value if not exists 'provider_clearing';
