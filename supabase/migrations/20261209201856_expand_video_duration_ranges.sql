alter table public.agent_automation_settings
  drop constraint if exists agent_automation_settings_long_video_minutes_check,
  drop constraint if exists agent_automation_settings_shorts_seconds_check;

alter table public.agent_automation_settings
  add constraint agent_automation_settings_long_video_minutes_check
    check (long_video_minutes >= 8 and long_video_minutes <= 12),
  add constraint agent_automation_settings_shorts_seconds_check
    check (shorts_seconds >= 45 and shorts_seconds <= 180);
