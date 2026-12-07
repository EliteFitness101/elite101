create table if not exists public.shopify_order_events (
  id uuid primary key default gen_random_uuid(),
  shopify_order_id text not null unique,
  shopify_webhook_id text,
  shop_domain text not null,
  topic text not null,
  order_name text,
  customer_email text,
  financial_status text not null,
  currency text not null,
  total_price numeric not null default 0,
  line_items jsonb not null default '[]'::jsonb,
  payload jsonb not null default '{}'::jsonb,
  processing_status text not null default 'received',
  mapped_line_item_count integer not null default 0,
  unmapped_line_item_count integer not null default 0,
  last_error text,
  processed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists shopify_order_events_webhook_id_idx
  on public.shopify_order_events(shopify_webhook_id) where shopify_webhook_id is not null;
create index if not exists shopify_order_events_status_idx
  on public.shopify_order_events(processing_status, updated_at desc);
alter table public.shopify_order_events enable row level security;
revoke all on public.shopify_order_events from anon, authenticated;
grant all on public.shopify_order_events to service_role;