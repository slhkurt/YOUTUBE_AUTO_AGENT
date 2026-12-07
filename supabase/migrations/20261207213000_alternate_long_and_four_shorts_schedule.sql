alter table public.agent_automation_settings
  add column if not exists schedule_start_date date not null default current_date,
  add column if not exists shorts_per_cycle integer not null default 4 check (shorts_per_cycle between 3 and 4);
alter table public.agent_automation_jobs
  add column if not exists content_type text not null default 'long' check (content_type in ('long','shorts')),
  add column if not exists short_video_ids text[] not null default '{}',
  add column if not exists source_long_video_id text,
  add column if not exists cycle_day integer not null default 0;
alter table public.agent_automation_jobs drop constraint if exists agent_automation_jobs_status_check;
alter table public.agent_automation_jobs add constraint agent_automation_jobs_status_check
  check (status in ('prepared','rendering','uploaded','awaiting_approval','publishing','published','rejected','failed'));
create index if not exists agent_automation_jobs_content_date_idx
  on public.agent_automation_jobs(content_type, job_date desc);
