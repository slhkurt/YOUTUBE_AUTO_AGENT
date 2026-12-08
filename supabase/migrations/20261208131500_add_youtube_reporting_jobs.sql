create table if not exists public.agent_youtube_reporting_jobs (
  id uuid primary key default gen_random_uuid(),
  channel_id text not null,
  report_type_id text not null,
  job_id text not null,
  created_at timestamptz not null default now(),
  last_synced_at timestamptz,
  last_report_end_time timestamptz,
  unique(channel_id, report_type_id),
  unique(job_id)
);
alter table public.agent_youtube_reporting_jobs enable row level security;
revoke all on public.agent_youtube_reporting_jobs from anon, authenticated;
grant all on public.agent_youtube_reporting_jobs to service_role;
