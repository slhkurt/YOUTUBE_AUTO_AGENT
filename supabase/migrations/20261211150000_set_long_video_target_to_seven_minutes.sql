alter table public.agent_automation_settings
  drop constraint if exists agent_automation_settings_long_video_minutes_check;

alter table public.agent_automation_settings
  add constraint agent_automation_settings_long_video_minutes_check
    check (long_video_minutes >= 5 and long_video_minutes <= 9);

update public.agent_automation_settings
set long_video_minutes = 7, updated_at = now()
where id = true;
