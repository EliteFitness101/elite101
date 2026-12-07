create table if not exists public.elite_agency_authorizations (
  id uuid primary key default gen_random_uuid(),
  checkout_reference text not null unique references public.elite_media_checkouts(reference) on delete cascade,
  tokenization_reference text not null unique,
  user_id uuid not null references auth.users(id) on delete restrict,
  email text not null,
  offer_slug text not null check (offer_slug in ('agency-workspace','agency-production-retainer')),
  tokenization_amount_kobo integer not null check (tokenization_amount_kobo >= 5000),
  subscription_amount_ngn integer not null check (subscription_amount_ngn > 0),
  currency text not null default 'NGN' check (currency = 'NGN'),
  paystack_plan_code text not null,
  paystack_customer_code text,
  paystack_subscription_code text,
  refund_reference text,
  refund_status text not null default 'not_started',
  subscription_start_at timestamptz,
  status text not null default 'pending' check (status in ('pending','processing','refund_pending','scheduled','authorization_failed_refunded','refund_failed','failed','manual_review','cancelled','non_renewing','past_due')),
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists elite_agency_authorizations_user_created_idx
  on public.elite_agency_authorizations(user_id, created_at desc);
create index if not exists elite_agency_authorizations_subscription_idx
  on public.elite_agency_authorizations(paystack_subscription_code)
  where paystack_subscription_code is not null;
alter table public.elite_agency_authorizations enable row level security;
revoke all on table public.elite_agency_authorizations from anon, authenticated;
grant all on table public.elite_agency_authorizations to service_role;


-- Keep reusable authorization material only in the pre-existing encrypted ledger.
alter table public.elite_paystack_authorizations
  add column if not exists user_id uuid references auth.users(id) on delete restrict,
  add column if not exists offer_slug text,
  add column if not exists paystack_plan_code text,
  add column if not exists paystack_customer_code text,
  add column if not exists paystack_subscription_code text;
create index if not exists elite_paystack_authorizations_subscription_idx
  on public.elite_paystack_authorizations(paystack_subscription_code)
  where paystack_subscription_code is not null;
