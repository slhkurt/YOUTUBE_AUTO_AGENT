create table if not exists public.agent_channel_seo (
  id boolean primary key default true check (id),
  description_draft text not null default '',
  keywords text[] not null default '{}',
  content_pillars text[] not null default '{}',
  updated_at timestamptz not null default now()
);
insert into public.agent_channel_seo(id, description_draft, keywords, content_pillars)
values (
  true,
  'Merak Küresi TV; bilim, teknoloji, yapay zekâ, uzay, tarih, psikoloji ve gizem dünyasından merak uyandıran konuları keşfeder. Özgün araştırma, anlaşılır anlatım ve güçlü görsel hikâye anlatımıyla Türkçe ve İngilizce videolar sunar. Yeni keşifler ve şaşırtıcı bilgiler için kanala abone ol.',
  array['Merak Küresi TV','bilim','teknoloji','yapay zekâ','uzay','gizem','tarih','psikoloji','ilginç bilgiler','keşifler','science','technology','artificial intelligence','space','mystery','history','psychology','facts'],
  array['Bilim ve uzay','Yapay zekâ ve teknoloji','Tarih ve gizem','Psikoloji ve şaşırtıcı bilgiler']
)
on conflict (id) do nothing;
alter table public.agent_channel_seo enable row level security;
revoke all on public.agent_channel_seo from anon, authenticated;
grant all on public.agent_channel_seo to service_role;

create table if not exists public.agent_video_analytics (
  id uuid primary key default gen_random_uuid(),
  snapshot_date date not null,
  channel_id text not null,
  summary jsonb not null default '{}'::jsonb,
  top_videos jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  unique(snapshot_date, channel_id)
);
alter table public.agent_video_analytics enable row level security;
revoke all on public.agent_video_analytics from anon, authenticated;
grant all on public.agent_video_analytics to service_role;
