alter table public.elite_paystack_authorizations
  drop constraint if exists elite_paystack_authorizations_subscription_status_check;
alter table public.elite_paystack_authorizations
  add constraint elite_paystack_authorizations_subscription_status_check
  check (subscription_status in ('pending','creating','active','failed'));
alter table public.elite_paystack_authorizations
  add column if not exists trial_started_at timestamptz,
  add column if not exists trial_ends_at timestamptz,
  add column if not exists first_charge_at timestamptz;
create index if not exists elite_paystack_authorizations_refund_status_idx
  on public.elite_paystack_authorizations(refund_status, subscription_status)
  where refund_status = 'processed' and subscription_status in ('pending','creating');