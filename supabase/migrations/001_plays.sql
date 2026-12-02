-- Crossings backend, step 1: anonymous daily plays.
-- Each finished daily game records the words it used, so "rare" can become
-- "played by under 5% of players that day". No accounts and no personal data:
-- client_id is a random id the browser makes up and keeps in localStorage.
--
-- Run once in Supabase: Dashboard → SQL Editor → New query → paste → Run.

create table if not exists public.plays (
  id          bigint generated always as identity primary key,
  day         date        not null,
  theme       text        not null check (theme ~ '^[a-z0-9_-]{1,40}$'),
  client_id   uuid        not null,
  words       text[]      not null default '{}',
  score       int         not null check (score between 0 and 2000),
  hints       int         not null default 0 check (hints between 0 and 3),
  created_at  timestamptz not null default now(),
  unique (day, client_id)                          -- one daily game per device per day
);

-- Only sane rows: up to 5 lowercase words of 2-12 letters, and a date near today
-- (±1 day covers every time zone).
alter table public.plays add constraint plays_words_ok check (
  cardinality(words) <= 5
  and array_to_string(words, ',') ~ '^([a-z]{2,12}(,[a-z]{2,12})*)?$'
);
alter table public.plays add constraint plays_day_ok check (
  day between (created_at at time zone 'utc')::date - 1 and (created_at at time zone 'utc')::date + 1
);

create index if not exists plays_day_theme on public.plays (day, theme);

-- Row-level security: the game may add a play, nobody can read, change or delete
-- rows through the API. (Reads go through word_shares below, which only returns totals.)
alter table public.plays enable row level security;
drop policy if exists "anyone can add a play" on public.plays;
create policy "anyone can add a play" on public.plays for insert to anon, authenticated with check (true);
grant insert on public.plays to anon, authenticated;

-- How many of the day's players used each word (plural -s/-es folded into the base
-- word happens in the game, which sends the words as played).
create or replace function public.word_shares(d date, t text)
returns table (word text, players bigint, total bigint)
language sql stable security definer set search_path = public as $$
  with p as (select words from public.plays where day = d and theme = t),
       n as (select count(*) as total from p)
  select w as word, count(*) as players, (select total from n) as total
  from p, unnest(p.words) as w
  group by w
  order by players desc;
$$;
revoke all on function public.word_shares(date, text) from public;
grant execute on function public.word_shares(date, text) to anon, authenticated;
