-- VALOR//CLONE initial schema: 7 tables with Row Level Security, rate limiting, and anti-cheat guards.
-- Clients only ever use the publishable anon key; writes go through Edge Functions or RLS-checked own-row policies.

create extension if not exists pgcrypto;

-- 1) profiles
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default 'Player' check (char_length(display_name) between 1 and 24),
  rank_label text not null default 'GOLD I',
  xp integer not null default 0 check (xp >= 0 and xp <= 10000000),
  level integer not null default 1 check (level >= 1 and level <= 10000),
  mmr integer not null default 600 check (mmr >= 0 and mmr <= 3000),
  cosmetics jsonb not null default '{}'::jsonb,
  total_kills integer not null default 0 check (total_kills >= 0),
  total_deaths integer not null default 0 check (total_deaths >= 0),
  total_assists integer not null default 0 check (total_assists >= 0),
  matches_played integer not null default 0 check (matches_played >= 0),
  matches_won integer not null default 0 check (matches_won >= 0 and matches_won <= matches_played),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2) matches
create table if not exists public.matches (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  client_match_id text not null,
  mode text not null check (char_length(mode) between 1 and 32),
  map text not null check (char_length(map) between 1 and 32),
  agent text not null check (char_length(agent) between 1 and 32),
  difficulty smallint not null default 2 check (difficulty between 1 and 6),
  score_home smallint not null default 0 check (score_home between 0 and 63),
  score_away smallint not null default 0 check (score_away between 0 and 63),
  won boolean not null default false,
  kills smallint not null default 0 check (kills between 0 and 80),
  deaths smallint not null default 0 check (deaths between 0 and 80),
  assists smallint not null default 0 check (assists between 0 and 120),
  headshots smallint not null default 0 check (headshots between 0 and 80 and headshots <= kills),
  damage integer not null default 0 check (damage between 0 and 250000),
  plants smallint not null default 0 check (plants between 0 and 40),
  defuses smallint not null default 0 check (defuses between 0 and 40),
  duration_sec integer not null default 0 check (duration_sec between 0 and 14400),
  created_at timestamptz not null default now(),
  unique (user_id, client_match_id)
);
create index if not exists matches_user_created_idx on public.matches (user_id, created_at desc);
create index if not exists matches_created_idx on public.matches (created_at desc);

-- 3) match_players
create table if not exists public.match_players (
  id bigserial primary key,
  match_id uuid not null references public.matches(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  display_name text not null default 'Player' check (char_length(display_name) between 1 and 24),
  team text not null default 'home' check (team in ('home', 'away')),
  agent text not null default 'duelist',
  kills smallint not null default 0 check (kills between 0 and 80),
  deaths smallint not null default 0 check (deaths between 0 and 80),
  assists smallint not null default 0 check (assists between 0 and 120),
  headshots smallint not null default 0 check (headshots between 0 and 80),
  damage integer not null default 0 check (damage between 0 and 250000),
  created_at timestamptz not null default now()
);
create index if not exists match_players_user_idx on public.match_players (user_id, created_at desc);
create index if not exists match_players_match_idx on public.match_players (match_id);

-- 4) leaderboard
create table if not exists public.leaderboard (
  user_id uuid not null references auth.users(id) on delete cascade,
  mode text not null default 'unrated' check (char_length(mode) between 1 and 32),
  display_name text not null default 'Player' check (char_length(display_name) between 1 and 24),
  rating integer not null default 0 check (rating between 0 and 1000000),
  matches integer not null default 0 check (matches >= 0),
  wins integer not null default 0 check (wins >= 0 and wins <= matches),
  updated_at timestamptz not null default now(),
  primary key (user_id, mode)
);
create index if not exists leaderboard_mode_rating_idx on public.leaderboard (mode, rating desc, wins desc);

-- 5) achievements catalog
create table if not exists public.achievements (
  id text primary key check (char_length(id) between 1 and 64),
  title text not null check (char_length(title) between 1 and 96),
  description text not null default '',
  points integer not null default 10 check (points between 0 and 1000),
  requirement jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- 6) player_achievements
create table if not exists public.player_achievements (
  user_id uuid not null references auth.users(id) on delete cascade,
  achievement_id text not null references public.achievements(id) on delete cascade,
  claimed_at timestamptz not null default now(),
  primary key (user_id, achievement_id)
);

-- 7) settings
create table if not exists public.settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  payload jsonb not null default '{}'::jsonb check (pg_column_size(payload) <= 65536),
  updated_at timestamptz not null default now()
);

-- Rate limiting helper (max 6 match submissions per rolling 60 seconds)
create or replace function public.check_match_rate_limit(p_user_id uuid)
returns boolean language sql security definer set search_path = public as $$
  select count(*) < 6 from public.matches
  where user_id = p_user_id and created_at > now() - interval '60 seconds';
$$;

create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end; $$;

drop trigger if exists profiles_touch_updated_at on public.profiles;
create trigger profiles_touch_updated_at before update on public.profiles for each row execute function public.touch_updated_at();
drop trigger if exists settings_touch_updated_at on public.settings;
create trigger settings_touch_updated_at before update on public.settings for each row execute function public.touch_updated_at();

-- Row Level Security on all 7 tables
alter table public.profiles enable row level security;
alter table public.matches enable row level security;
alter table public.match_players enable row level security;
alter table public.leaderboard enable row level security;
alter table public.achievements enable row level security;
alter table public.player_achievements enable row level security;
alter table public.settings enable row level security;

drop policy if exists profiles_select_authenticated on public.profiles;
create policy profiles_select_authenticated on public.profiles for select to authenticated using (true);
drop policy if exists profiles_insert_own on public.profiles;
create policy profiles_insert_own on public.profiles for insert to authenticated with check (auth.uid() = id);
drop policy if exists profiles_update_own on public.profiles;
create policy profiles_update_own on public.profiles for update to authenticated using (auth.uid() = id) with check (auth.uid() = id);

drop policy if exists matches_select_own on public.matches;
create policy matches_select_own on public.matches for select to authenticated using (auth.uid() = user_id);
drop policy if exists matches_insert_own on public.matches;
create policy matches_insert_own on public.matches for insert to authenticated with check (auth.uid() = user_id);
drop policy if exists matches_delete_own on public.matches;
create policy matches_delete_own on public.matches for delete to authenticated using (auth.uid() = user_id);

drop policy if exists match_players_select_own on public.match_players;
create policy match_players_select_own on public.match_players for select to authenticated using (auth.uid() = user_id);
drop policy if exists match_players_insert_own on public.match_players;
create policy match_players_insert_own on public.match_players for insert to authenticated with check (auth.uid() = user_id);

drop policy if exists leaderboard_select_all on public.leaderboard;
create policy leaderboard_select_all on public.leaderboard for select to authenticated using (true);
drop policy if exists leaderboard_insert_own on public.leaderboard;
create policy leaderboard_insert_own on public.leaderboard for insert to authenticated with check (auth.uid() = user_id);
drop policy if exists leaderboard_update_own on public.leaderboard;
create policy leaderboard_update_own on public.leaderboard for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists achievements_select_all on public.achievements;
create policy achievements_select_all on public.achievements for select to authenticated using (true);

drop policy if exists player_achievements_select_own on public.player_achievements;
create policy player_achievements_select_own on public.player_achievements for select to authenticated using (auth.uid() = user_id);
drop policy if exists player_achievements_insert_own on public.player_achievements;
create policy player_achievements_insert_own on public.player_achievements for insert to authenticated with check (auth.uid() = user_id);

drop policy if exists settings_select_own on public.settings;
create policy settings_select_own on public.settings for select to authenticated using (auth.uid() = user_id);
drop policy if exists settings_insert_own on public.settings;
create policy settings_insert_own on public.settings for insert to authenticated with check (auth.uid() = user_id);
drop policy if exists settings_update_own on public.settings;
create policy settings_update_own on public.settings for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

revoke all on public.profiles, public.matches, public.match_players, public.leaderboard, public.achievements, public.player_achievements, public.settings from anon;
grant select, insert, update, delete on public.profiles, public.matches, public.leaderboard, public.player_achievements, public.settings to authenticated;
grant select, insert on public.match_players to authenticated;
grant select on public.achievements to authenticated;
grant usage, select on all sequences in schema public to authenticated;
