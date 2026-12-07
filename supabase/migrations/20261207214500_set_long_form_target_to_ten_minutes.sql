alter table public.agent_automation_settings alter column long_video_minutes set default 10;
update public.agent_automation_settings set long_video_minutes=10 where id=true and long_video_minutes=5;
