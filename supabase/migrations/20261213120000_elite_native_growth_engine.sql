-- Elite NG native growth engine. Additive only: existing tables and records are untouched.
create table if not exists public.elite_growth_campaigns (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(trim(title)) between 3 and 120),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  audience text not null check (audience in ('host','supporter')),
  status text not null default 'draft' check (status in ('draft','active','paused','completed')),
  headline text not null check (char_length(trim(headline)) between 3 and 180),
  description text not null default '' check (char_length(description) <= 2000),
  cta_label text not null default 'Learn more' check (char_length(cta_label) <= 60),
  utm_campaign text not null,
  starts_at timestamptz,
  ends_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at is null or starts_at is null or ends_at > starts_at)
);

create table if not exists public.elite_supporter_leads (
  id uuid primary key default gen_random_uuid(),
  reference_code text not null unique,
  full_name text not null,
  email text,
  phone text,
  country text not null default 'Nigeria',
  interest text not null,
  preferred_contact text not null check (preferred_contact in ('email','phone','whatsapp','telegram')),
  campaign_id uuid references public.elite_growth_campaigns(id) on delete set null,
  source text not null default 'elite.resofit.fit',
  utm_source text,
  utm_medium text,
  utm_campaign text,
  utm_content text,
  utm_term text,
  referral_code text,
  privacy_consent boolean not null default false,
  privacy_consent_at timestamptz,
  marketing_consent boolean not null default false,
  marketing_consent_at timestamptz,
  age_confirmed boolean not null default false,
  ip_hash text,
  user_agent text,
  status text not null default 'new' check (status in ('new','qualified','engaged','converted','closed','opted_out')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (email is not null or phone is not null),
  check (privacy_consent = true),
  check (age_confirmed = true)
);

create table if not exists public.elite_growth_events (
  id bigint generated always as identity primary key,
  campaign_id uuid references public.elite_growth_campaigns(id) on delete set null,
  event_type text not null check (event_type in ('landing_view','cta_click','form_started','form_submitted')),
  audience text not null check (audience in ('host','supporter')),
  session_id text,
  source text,
  utm_source text,
  utm_medium text,
  utm_campaign text,
  utm_content text,
  referral_code text,
  ip_hash text,
  created_at timestamptz not null default now()
);

create table if not exists public.elite_growth_tasks (
  id uuid primary key default gen_random_uuid(),
  audience text not null check (audience in ('host','supporter')),
  source_record_id uuid not null,
  task_type text not null,
  status text not null default 'pending' check (status in ('pending','ready','in_progress','completed','cancelled')),
  due_at timestamptz not null default now(),
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  processed_at timestamptz,
  completed_at timestamptz,
  unique (audience, source_record_id, task_type)
);

create index if not exists elite_growth_campaigns_status_idx on public.elite_growth_campaigns(status, audience, created_at desc);
create index if not exists elite_supporter_leads_created_idx on public.elite_supporter_leads(created_at desc);
create index if not exists elite_supporter_leads_ip_created_idx on public.elite_supporter_leads(ip_hash, created_at desc);
create index if not exists elite_growth_events_campaign_created_idx on public.elite_growth_events(campaign_id, created_at desc);
create index if not exists elite_growth_tasks_status_due_idx on public.elite_growth_tasks(status, due_at);

alter table public.elite_growth_campaigns enable row level security;
alter table public.elite_supporter_leads enable row level security;
alter table public.elite_growth_events enable row level security;
alter table public.elite_growth_tasks enable row level security;

drop policy if exists elite_growth_campaigns_public_active_select on public.elite_growth_campaigns;
create policy elite_growth_campaigns_public_active_select on public.elite_growth_campaigns
  for select to anon, authenticated using (
    status = 'active' and (starts_at is null or starts_at <= now()) and (ends_at is null or ends_at > now())
  );
drop policy if exists elite_growth_campaigns_admin_all on public.elite_growth_campaigns;
create policy elite_growth_campaigns_admin_all on public.elite_growth_campaigns
  for all to authenticated using (has_role(auth.uid(), 'admin'::app_role))
  with check (has_role(auth.uid(), 'admin'::app_role));

drop policy if exists elite_supporter_leads_admin_select on public.elite_supporter_leads;
create policy elite_supporter_leads_admin_select on public.elite_supporter_leads
  for select to authenticated using (has_role(auth.uid(), 'admin'::app_role));
drop policy if exists elite_growth_events_admin_select on public.elite_growth_events;
create policy elite_growth_events_admin_select on public.elite_growth_events
  for select to authenticated using (has_role(auth.uid(), 'admin'::app_role));
drop policy if exists elite_growth_tasks_admin_select on public.elite_growth_tasks;
create policy elite_growth_tasks_admin_select on public.elite_growth_tasks
  for select to authenticated using (has_role(auth.uid(), 'admin'::app_role));
drop policy if exists elite_growth_tasks_admin_update on public.elite_growth_tasks;
create policy elite_growth_tasks_admin_update on public.elite_growth_tasks
  for update to authenticated using (has_role(auth.uid(), 'admin'::app_role))
  with check (has_role(auth.uid(), 'admin'::app_role));

drop policy if exists elite_growth_campaigns_service_all on public.elite_growth_campaigns;
create policy elite_growth_campaigns_service_all on public.elite_growth_campaigns
  for all to service_role using (true) with check (true);
drop policy if exists elite_supporter_leads_service_all on public.elite_supporter_leads;
create policy elite_supporter_leads_service_all on public.elite_supporter_leads
  for all to service_role using (true) with check (true);
drop policy if exists elite_growth_events_service_all on public.elite_growth_events;
create policy elite_growth_events_service_all on public.elite_growth_events
  for all to service_role using (true) with check (true);
drop policy if exists elite_growth_tasks_service_all on public.elite_growth_tasks;
create policy elite_growth_tasks_service_all on public.elite_growth_tasks
  for all to service_role using (true) with check (true);

create or replace function public.enqueue_elite_growth_task()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.elite_growth_tasks(audience, source_record_id, task_type, due_at, payload)
  values (
    case when tg_table_name = 'elite_supporter_leads' then 'supporter' else 'host' end,
    new.id,
    case when tg_table_name = 'elite_supporter_leads' then 'review_supporter_interest' else 'review_host_application' end,
    now(),
    jsonb_build_object('origin_table', tg_table_name)
  )
  on conflict (audience, source_record_id, task_type) do nothing;
  return new;
end;
$$;

drop trigger if exists elite_supporter_lead_enqueue_task on public.elite_supporter_leads;
create trigger elite_supporter_lead_enqueue_task after insert on public.elite_supporter_leads
for each row execute function public.enqueue_elite_growth_task();
drop trigger if exists elite_host_application_enqueue_growth_task on public.elite_host_applications;
create trigger elite_host_application_enqueue_growth_task after insert on public.elite_host_applications
for each row execute function public.enqueue_elite_growth_task();

create or replace function public.dispatch_elite_growth_tasks()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare affected integer;
begin
  update public.elite_growth_tasks
     set status = 'ready', processed_at = now()
   where status = 'pending' and due_at <= now();
  get diagnostics affected = row_count;
  return affected;
end;
$$;

revoke all on function public.dispatch_elite_growth_tasks() from public, anon, authenticated;
revoke all on function public.enqueue_elite_growth_task() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'cron') then
    if not exists (select 1 from cron.job where jobname = 'elite-growth-task-dispatch') then
      perform cron.schedule('elite-growth-task-dispatch', '* * * * *', 'select public.dispatch_elite_growth_tasks();');
    end if;
  end if;
end;
$$;
