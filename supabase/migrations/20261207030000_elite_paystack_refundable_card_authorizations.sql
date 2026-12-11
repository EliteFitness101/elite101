-- Elite NG refundable card verification: authorization credentials are encrypted by the Edge Function.
-- Plaintext Paystack authorization codes must never be stored in checkout metadata or exposed to clients.
create table if not exists public.elite_paystack_authorizations (
  id uuid primary key default gen_random_uuid(),
  checkout_reference text not null unique references public.elite_media_checkouts(reference) on delete restrict,
  customer_email text not null,
  authorization_ciphertext text not null,
  authorization_iv text not null,
  encryption_key_version text not null default 'v1',
  reusable boolean not null check (reusable),
  card_type text,
  last4 text,
  exp_month text,
  exp_year text,
  bank text,
  country_code text,
  signature_hash text,
  verification_transaction_reference text not null unique,
  refund_reference text unique,
  refund_status text not null default 'pending'
    check (refund_status in ('pending','processing','processed','failed')),
  subscription_code text unique,
  subscription_status text not null default 'pending'
    check (subscription_status in ('pending','active','failed')),
  recurring_consent_at timestamptz not null,
  recurring_consent_version text not null,
  verified_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists elite_paystack_authorizations_email_idx
  on public.elite_paystack_authorizations(customer_email, created_at desc);
alter table public.elite_paystack_authorizations enable row level security;
revoke all on public.elite_paystack_authorizations from public, anon, authenticated;
grant select, insert, update on public.elite_paystack_authorizations to service_role;

-- Only the service-role Edge Functions may retrieve this dedicated Vault key.
create or replace function public.chatb2k_get_runtime_secret(p_name text)
returns text language plpgsql security definer set search_path = '' as $$
declare v_secret text;
begin
  if p_name is null or p_name not in (
    'GEMINI_API_KEY','GEMINI_API_KEY1','R2_WRITE_TOKEN',
    'FIRECRAWL_API_KEY','OPENAI_API_KEY','OPENAI_MODEL','GEMINI_MODEL',
    'WHATSAPP_ACCESS_TOKEN','WHATSAPP_PHONE_NUMBER_ID','WHATSAPP_WELCOME_TEMPLATE_NAME','WHATSAPP_TEMPLATE_LANGUAGE',
    'telegram_bot_01_token','telegram_bot_02_mealplan_token','telegram_bot_03_resonancefitness_token',
    'telegram_bot_04_resoflex_body_token','telegram_bot_05_resoflex_personalized_token','telegram_bot_06_resoFlex_Command_token',
    'telegram_bot_07_martial_redzone_recruittoken','buffer_cron_secret','CHATB2K_MASTER_TOKEN',
    'TELEGRAM_MASTER_WEBHOOK_SECRET','BUFFER_PUBLISH_DISPATCH_SECRET','CHATB2K_MCP_SIGNING_SECRET',
    'CHATB2K_GITHUB_BRIDGE_SECRET','CHATB2K_GEMINI_WEBHOOK_SECRET','RESEND_API_KEY','TIKTOK_PIXEL_ID',
    'PAYSTACK_AUTH_ENCRYPTION_KEY'
  ) and p_name !~ '^telegram_managed_bot_[0-9]+_(token|webhook_secret)$' then
    return null;
  end if;
  select s.decrypted_secret into v_secret
  from vault.decrypted_secrets s where s.name=p_name limit 1;
  return v_secret;
end;
$$;
revoke all on function public.chatb2k_get_runtime_secret(text) from public, anon, authenticated;
grant execute on function public.chatb2k_get_runtime_secret(text) to service_role;
