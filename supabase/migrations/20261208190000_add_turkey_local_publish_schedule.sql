alter table public.agent_automation_jobs
  add column if not exists scheduled_publish_at timestamptz,
  add column if not exists short_scheduled_publish_at timestamptz[] not null default '{}';

alter table public.agent_automation_jobs
  drop constraint if exists agent_automation_jobs_status_check;

alter table public.agent_automation_jobs
  add constraint agent_automation_jobs_status_check
  check (status in ('prepared','rendering','uploaded','awaiting_approval','publishing','scheduled','published','rejected','failed'));

create index if not exists agent_automation_jobs_scheduled_publish_idx
  on public.agent_automation_jobs(status, scheduled_publish_at)
  where status = 'scheduled';
