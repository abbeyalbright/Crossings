-- Crossings backend, step 2: themes and the daily schedule live in the database.
-- The repo (data/themes.json + data/schedule.json) stays the source of truth;
-- `node tools/db-seed.mjs` turns them into supabase/seed/*.sql to load or refresh.
--
-- Nobody can read these tables directly. The game asks for one day's theme through
-- theme_for(), which only answers for today or earlier (so future themes stay secret).
--
-- Run once in Supabase: Dashboard → SQL Editor → New query → paste → Run.

create table if not exists public.themes (
  key         text primary key check (key ~ '^[a-z0-9]{2,30}$'),
  name        text not null,
  strong      text[] not null,
  related     text[] not null default '{}',
  rare        text[] not null default '{}',
  updated_at  timestamptz not null default now()
);

create table if not exists public.schedule (
  day    date primary key,
  theme  text not null references public.themes (key) on update cascade
);

alter table public.themes enable row level security;
alter table public.schedule enable row level security;
-- (no policies and no grants: only theme_for() below and the dashboard can read them)

-- One day's theme. Allows up to one day ahead of UTC, so every time zone can get
-- "today". Returns null for later dates or days with nothing scheduled.
create or replace function public.theme_for(d date)
returns json
language sql stable security definer set search_path = public as $$
  select json_build_object('key', t.key, 'name', t.name, 'strong', t.strong, 'related', t.related, 'rare', t.rare)
  from public.schedule s join public.themes t on t.key = s.theme
  where s.day = d and d <= (now() at time zone 'utc')::date + 1;
$$;
revoke all on function public.theme_for(date) from public;
grant execute on function public.theme_for(date) to anon, authenticated;
