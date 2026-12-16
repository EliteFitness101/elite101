-- TikTok Social MCP OAuth: isolated client registration and encrypted per-user tokens.
create table if not exists public.elite_tiktok_social_oauth_clients (
  singleton boolean primary key default true check (singleton),
  client_id text not null,
  redirect_uri text not null,
  registered_at timestamptz not null default now()
);
alter table public.elite_tiktok_social_oauth_clients enable row level security;
revoke all on public.elite_tiktok_social_oauth_clients from public, anon, authenticated;
grant all on public.elite_tiktok_social_oauth_clients to service_role;

create table if not exists public.elite_tiktok_social_token_vault (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  connection_id uuid not null unique references public.elite_social_connections(id) on delete cascade,
  token_ciphertext text not null,
  token_iv text not null,
  token_tag text not null,
  refresh_expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.elite_tiktok_social_token_vault enable row level security;
revoke all on public.elite_tiktok_social_token_vault from public, anon, authenticated;
grant all on public.elite_tiktok_social_token_vault to service_role;
