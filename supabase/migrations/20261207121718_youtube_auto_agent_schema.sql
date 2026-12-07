create extension if not exists pgcrypto;
create table if not exists public.agent_automation_settings (
  id boolean primary key default true check (id),
  enabled boolean not null default false,
  language_mode text not null default 'alternating' check (language_mode in ('alternating','tr','en')),
  visibility text not null default 'unlisted' check (visibility in ('private','unlisted','public')),
  long_video_minutes integer not null default 5 check (long_video_minutes between 2 and 20),
  shorts_seconds integer not null default 45 check (shorts_seconds between 15 and 60),
  region_code text not null default 'TR',
  updated_at timestamptz not null default now()
);
insert into public.agent_automation_settings(id) values(true) on conflict(id) do nothing;
create table if not exists public.agent_youtube_connections (
  id uuid primary key default gen_random_uuid(),
  channel_id text,
  channel_title text,
  refresh_token_ciphertext text not null,
  token_iv text not null,
  token_tag text not null,
  scopes text[] not null default '{}',
  connected_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.agent_automation_jobs (
  id uuid primary key default gen_random_uuid(),
  job_date date not null,
  language text not null check (language in ('tr','en')),
  topic text not null,
  status text not null default 'prepared' check (status in ('prepared','rendering','uploaded','failed')),
  long_video_id text,
  short_video_id text,
  error_message text,
  script_json jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(job_date, language)
);
alter table public.agent_automation_settings enable row level security;
alter table public.agent_youtube_connections enable row level security;
alter table public.agent_automation_jobs enable row level security;
revoke all on public.agent_automation_settings, public.agent_youtube_connections, public.agent_automation_jobs from anon, authenticated;
grant all on public.agent_automation_settings, public.agent_youtube_connections, public.agent_automation_jobs to service_role;
