-- TikTok Social MCP tokens are isolated from TikTok organic API credentials.
-- OAuth state/PKCE transactions reuse the existing chatb2k_tiktok_mcp_oauth_pending table.
create table if not exists public.chatb2k_tiktok_mcp_social_connections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  provider text not null default 'social' check (provider = 'social'),
  provider_account_id text,
  account_label text not null default 'TikTok Social account',
  scopes text[] not null default '{}',
  client_id text not null,
  resource text not null,
  token_ciphertext text not null,
  token_iv text not null,
  token_tag text not null,
  token_expires_at timestamptz not null,
  refresh_token_expires_at timestamptz not null,
  refresh_lock_until timestamptz,
  connection_status text not null default 'connected'
    check (connection_status in ('connected', 'reauthorization_required', 'revoked', 'error')),
  last_verified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists chatb2k_tiktok_mcp_social_connections_user_idx
  on public.chatb2k_tiktok_mcp_social_connections (user_id, connection_status, created_at desc);
create unique index if not exists chatb2k_tiktok_mcp_social_connections_provider_account_idx
  on public.chatb2k_tiktok_mcp_social_connections (user_id, provider_account_id)
  where provider_account_id is not null;
alter table public.chatb2k_tiktok_mcp_social_connections enable row level security;
revoke all on public.chatb2k_tiktok_mcp_social_connections from public, anon, authenticated;
grant all on public.chatb2k_tiktok_mcp_social_connections to service_role;
comment on table public.chatb2k_tiktok_mcp_social_connections is
  'Server-only encrypted TikTok Social MCP OAuth tokens. Separate from TikTok organic API credentials.';
