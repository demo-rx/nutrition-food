create table if not exists public.coaches (
  id text primary key,
  name text not null default '',
  title text default '',
  photo text default '',
  rating numeric,
  specialty text default '',
  style text default '',
  audience text default '',
  bio text default '',
  plan_file text default '',
  plan_name text default '',
  plan_price integer not null default 99000,
  videos jsonb not null default '[]'::jsonb,
  reviews jsonb not null default '[]'::jsonb,
  account_email text not null unique,
  athlete_count integer not null default 0,
  edit_key text not null,
  created_at timestamptz not null default now()
);

alter table public.coaches add column if not exists plan_price integer not null default 99000;

alter table public.coaches enable row level security;

grant select, insert, update on table public.coaches to anon, authenticated;

drop policy if exists coaches_read on public.coaches;
create policy coaches_read on public.coaches
  for select to anon, authenticated
  using (true);

drop policy if exists coaches_insert on public.coaches;
create policy coaches_insert on public.coaches
  for insert to anon, authenticated
  with check (
    char_length(id) > 6
    and char_length(account_email) > 3
    and char_length(edit_key) > 8
  );

drop policy if exists coaches_update on public.coaches;
create policy coaches_update on public.coaches
  for update to anon, authenticated
  using (
    edit_key = coalesce((current_setting('request.headers', true)::json ->> 'x-edit-key'), '')
  )
  with check (
    edit_key = coalesce((current_setting('request.headers', true)::json ->> 'x-edit-key'), '')
  );
