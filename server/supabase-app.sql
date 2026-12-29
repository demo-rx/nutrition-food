-- Shared app data for GitHub Pages now, and the main Node server later.
-- Run this once in the Supabase SQL editor. Do not put the service role key in the frontend.

create extension if not exists pgcrypto;

create table if not exists public.app_users (
  id text primary key,
  email text not null unique,
  phone text not null default '',
  name text not null default '',
  role text not null default 'athlete',
  pass_salt text not null,
  pass_hash text not null,
  admin boolean not null default false,
  coach_id text,
  coach_desk_id text,
  coach_request jsonb,
  owned_sport jsonb not null default '{}'::jsonb,
  owned_diet jsonb not null default '{}'::jsonb,
  profile jsonb not null default '{}'::jsonb,
  diet_requests jsonb not null default '{}'::jsonb,
  athlete_plans jsonb not null default '{}'::jsonb,
  specialized_diet jsonb not null default '{}'::jsonb,
  premium boolean not null default false,
  subscription_until bigint,
  plan_taken boolean not null default false,
  updated_at timestamptz not null default now()
);

create table if not exists public.app_sessions (
  token text primary key,
  email text not null references public.app_users(email) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.coach_capacity (
  coach_id text primary key,
  student_capacity integer not null default 0,
  updated_at timestamptz not null default now()
);

create index if not exists app_users_coach_id_idx on public.app_users (coach_id);
create index if not exists app_users_request_idx on public.app_users ((coach_request->>'coachId'), (coach_request->>'status'));
create index if not exists app_sessions_email_idx on public.app_sessions (email);

alter table public.app_users enable row level security;
alter table public.app_sessions enable row level security;
alter table public.coach_capacity enable row level security;

revoke all on table public.app_users from anon, authenticated;
revoke all on table public.app_sessions from anon, authenticated;
revoke all on table public.coach_capacity from anon, authenticated;

create or replace function public.hnp_is_admin_email(p_email text)
returns boolean
language sql
immutable
as $$
  select lower(trim(coalesce(p_email, ''))) = 'roxanasa99@gmail.com';
$$;

create or replace function public.hnp_public_user(p_user public.app_users)
returns jsonb
language sql
stable
as $$
  select jsonb_build_object(
    'id', p_user.id,
    'email', p_user.email,
    'phone', p_user.phone,
    'name', p_user.name,
    'role', p_user.role,
    'admin', p_user.admin or public.hnp_is_admin_email(p_user.email),
    'coachId', p_user.coach_id,
    'coachDeskId', p_user.coach_desk_id,
    'coachRequest', p_user.coach_request,
    'ownedSport', coalesce(p_user.owned_sport, '{}'::jsonb),
    'ownedDiet', coalesce(p_user.owned_diet, '{}'::jsonb),
    'profile', coalesce(p_user.profile, '{}'::jsonb),
    'dietRequests', coalesce(p_user.diet_requests, '{}'::jsonb),
    'athletePlans', coalesce(p_user.athlete_plans, '{}'::jsonb),
    'specializedDiet', coalesce(p_user.specialized_diet, '{}'::jsonb),
    'premium', p_user.premium,
    'subscriptionUntil', p_user.subscription_until,
    'planTaken', p_user.plan_taken
  );
$$;

create or replace function public.hnp_user_by_token(p_token text)
returns public.app_users
language plpgsql
stable
security definer
set search_path = public, extensions
as $$
declare
  rec public.app_users;
begin
  select u.* into rec
  from public.app_sessions s
  join public.app_users u on u.email = s.email
  where s.token = p_token;
  return rec;
end;
$$;

create or replace function public.hnp_issue_session(p_email text)
returns text
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  tok text;
begin
  tok := encode(gen_random_bytes(24), 'hex');
  insert into public.app_sessions(token, email) values (tok, p_email);
  return tok;
end;
$$;

create or replace function public.hnp_capacity_of(p_coach_id text)
returns integer
language sql
stable
as $$
  select coalesce((select student_capacity from public.coach_capacity where coach_id = p_coach_id), 0);
$$;

create or replace function public.hnp_connected_count(p_coach_id text)
returns integer
language sql
stable
as $$
  select count(*)::integer
  from public.app_users
  where role <> 'coach'
    and coach_id = p_coach_id;
$$;

create or replace function public.hnp_register(
  p_email text,
  p_password text,
  p_name text,
  p_phone text,
  p_role text
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_email text := lower(trim(coalesce(p_email, '')));
  v_phone text := trim(coalesce(p_phone, ''));
  v_role text := case when p_role = 'coach' then 'coach' else 'athlete' end;
  v_name text := trim(coalesce(p_name, ''));
  rec public.app_users;
  tok text;
begin
  if v_email = '' or position('@' in v_email) = 0 then
    raise exception 'ایمیل را بنویس';
  end if;
  if length(coalesce(p_password, '')) < 4 then
    raise exception 'رمز حداقل ۴ کاراکتر';
  end if;
  if exists(select 1 from public.app_users where email = v_email) then
    raise exception 'این ایمیل قبلاً ثبت شده';
  end if;
  if v_phone <> '' and exists(select 1 from public.app_users where phone = v_phone) then
    raise exception 'این شماره قبلاً ثبت شده';
  end if;
  if v_name = '' then
    v_name := split_part(v_email, '@', 1);
  end if;
  insert into public.app_users(
    id, email, phone, name, role, pass_salt, pass_hash, admin, premium, subscription_until
  ) values (
    'u-' || replace(gen_random_uuid()::text, '-', ''),
    v_email,
    v_phone,
    v_name,
    case when public.hnp_is_admin_email(v_email) then 'athlete' else v_role end,
    gen_salt('bf'),
    '',
    public.hnp_is_admin_email(v_email),
    public.hnp_is_admin_email(v_email),
    case when public.hnp_is_admin_email(v_email) then 1795768200000 else null end
  )
  returning * into rec;
  update public.app_users
    set pass_hash = crypt(p_password, pass_salt)
    where email = v_email
    returning * into rec;
  tok := public.hnp_issue_session(v_email);
  return jsonb_build_object('token', tok, 'user', public.hnp_public_user(rec), 'created', true);
end;
$$;

create or replace function public.hnp_login(
  p_email text,
  p_password text,
  p_phone text
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_email text := lower(trim(coalesce(p_email, '')));
  v_phone text := trim(coalesce(p_phone, ''));
  rec public.app_users;
  tok text;
begin
  if v_phone <> '' then
    select * into rec from public.app_users where phone = v_phone;
  end if;
  if rec.email is null and v_email <> '' then
    select * into rec from public.app_users where email = v_email;
  end if;
  if rec.email is null or rec.pass_hash <> crypt(coalesce(p_password, ''), rec.pass_salt) then
    raise exception 'شماره، ایمیل یا رمز اشتباه است';
  end if;
  tok := public.hnp_issue_session(rec.email);
  return jsonb_build_object('token', tok, 'user', public.hnp_public_user(rec), 'created', false);
end;
$$;

create or replace function public.hnp_me(p_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, extensions
as $$
declare
  rec public.app_users;
begin
  rec := public.hnp_user_by_token(p_token);
  if rec.email is null then
    raise exception 'وارد شو';
  end if;
  return public.hnp_public_user(rec);
end;
$$;

create or replace function public.hnp_logout(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  delete from public.app_sessions where token = p_token;
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.hnp_set_coach_desk(p_token text, p_desk_id text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  rec public.app_users;
begin
  rec := public.hnp_user_by_token(p_token);
  if rec.email is null then
    raise exception 'وارد شو';
  end if;
  update public.app_users
    set coach_desk_id = nullif(trim(coalesce(p_desk_id, '')), ''),
        role = case when rec.role = 'coach' or nullif(trim(coalesce(p_desk_id, '')), '') is not null then rec.role else rec.role end,
        updated_at = now()
    where email = rec.email
    returning * into rec;
  return public.hnp_public_user(rec);
end;
$$;

create or replace function public.hnp_request_coach(p_token text, p_coach_id text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  rec public.app_users;
  v_coach text := trim(coalesce(p_coach_id, ''));
  cap integer;
begin
  rec := public.hnp_user_by_token(p_token);
  if rec.email is null then
    raise exception 'وارد شو';
  end if;
  if rec.role = 'coach' then
    raise exception 'انتخاب مربی فقط برای ورزشکار است';
  end if;
  if rec.admin or public.hnp_is_admin_email(rec.email) then
    raise exception 'انتخاب مربی فقط برای ورزشکار است';
  end if;
  if v_coach = '' then
    raise exception 'مربی مشخص نیست';
  end if;
  if rec.coach_id is not null and rec.coach_id <> '' then
    raise exception 'فقط یک مربی می‌توانی انتخاب کنی';
  end if;
  if rec.coach_request ->> 'status' = 'pending' and rec.coach_request ->> 'coachId' = v_coach then
    return public.hnp_public_user(rec);
  end if;
  if rec.coach_request ->> 'status' = 'pending' then
    raise exception 'یک درخواست اتصال باز داری. اول همان را لغو کن';
  end if;
  cap := public.hnp_capacity_of(v_coach);
  if cap > 0 and public.hnp_connected_count(v_coach) >= cap then
    raise exception 'ظرفیت پذیرش شاگرد این مربی پر است';
  end if;
  update public.app_users
    set coach_id = null,
        coach_request = jsonb_build_object(
          'coachId', v_coach,
          'status', 'pending',
          'at', (extract(epoch from now()) * 1000)::bigint,
          'reason', ''
        ),
        updated_at = now()
    where email = rec.email
    returning * into rec;
  return public.hnp_public_user(rec);
end;
$$;

create or replace function public.hnp_clear_coach(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  rec public.app_users;
  prev text;
  req jsonb;
  diet jsonb;
  current_req jsonb;
begin
  rec := public.hnp_user_by_token(p_token);
  if rec.email is null then
    raise exception 'وارد شو';
  end if;
  prev := coalesce(rec.coach_id, '');
  req := coalesce(rec.coach_request, '{}'::jsonb);
  diet := coalesce(rec.diet_requests, '{}'::jsonb);
  if req ->> 'status' in ('pending', 'rejected') then
    req := null;
  elsif prev <> '' then
    req := jsonb_build_object(
      'coachId', prev,
      'status', 'ended',
      'at', coalesce(req -> 'at', req -> 'acceptedAt'),
      'acceptedAt', req -> 'acceptedAt',
      'endedAt', (extract(epoch from now()) * 1000)::bigint,
      'reason', ''
    );
    current_req := diet -> prev;
    if current_req ->> 'status' in ('requested', 'seen', 'preparing', 'sent', 'ready', 'paid') then
      diet := jsonb_set(
        diet,
        array[prev],
        current_req || jsonb_build_object(
          'status', 'declined',
          'declinedBy', 'athlete',
          'declinedAt', (extract(epoch from now()) * 1000)::bigint
        ),
        true
      );
    end if;
  else
    req := null;
  end if;
  update public.app_users
    set coach_id = null,
        coach_request = req,
        diet_requests = diet,
        updated_at = now()
    where email = rec.email
    returning * into rec;
  return public.hnp_public_user(rec);
end;
$$;

create or replace function public.hnp_coach_desk(p_token text, p_coach_ids text[])
returns jsonb
language plpgsql
stable
security definer
set search_path = public, extensions
as $$
declare
  rec public.app_users;
  ids text[] := coalesce(p_coach_ids, array[]::text[]);
  athletes jsonb;
  requests jsonb;
  cap integer := 0;
  connected integer := 0;
  desk text;
begin
  rec := public.hnp_user_by_token(p_token);
  if rec.email is null then
    raise exception 'وارد شو';
  end if;
  if not (rec.admin or public.hnp_is_admin_email(rec.email) or rec.role = 'coach' or coalesce(rec.coach_desk_id, '') <> '') then
    raise exception 'این صفحه فقط برای مربی یا ادمین است';
  end if;
  if array_length(ids, 1) is null then
    ids := array[coalesce(rec.coach_desk_id, '')];
  end if;
  desk := ids[1];
  cap := public.hnp_capacity_of(desk);
  select coalesce(jsonb_agg(public.hnp_public_user(u) order by u.name), '[]'::jsonb)
    into athletes
  from public.app_users u
  where u.role <> 'coach'
    and u.coach_id = any(ids);
  select coalesce(jsonb_agg(public.hnp_public_user(u) order by (u.coach_request->>'at') desc), '[]'::jsonb)
    into requests
  from public.app_users u
  where u.role <> 'coach'
    and coalesce(u.coach_id, '') = ''
    and u.coach_request ->> 'status' = 'pending'
    and u.coach_request ->> 'coachId' = any(ids);
  connected := public.hnp_connected_count(desk);
  return jsonb_build_object(
    'athletes', athletes,
    'connectionRequests', requests,
    'studentCapacity', cap,
    'connectedCount', connected,
    'acceptingStudents', cap <= 0 or connected < cap
  );
end;
$$;

create or replace function public.hnp_accept_request(p_token text, p_athlete_id text, p_coach_ids text[])
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  coach public.app_users;
  athlete public.app_users;
  ids text[] := coalesce(p_coach_ids, array[]::text[]);
  pending_coach text;
  cap integer;
begin
  coach := public.hnp_user_by_token(p_token);
  if coach.email is null then
    raise exception 'وارد شو';
  end if;
  select * into athlete
  from public.app_users
  where role <> 'coach'
    and (id = p_athlete_id or email = p_athlete_id);
  if athlete.email is null then
    raise exception 'ورزشکار پیدا نشد';
  end if;
  pending_coach := athlete.coach_request ->> 'coachId';
  if athlete.coach_request ->> 'status' <> 'pending' or pending_coach is null or not (pending_coach = any(ids) or coach.admin or public.hnp_is_admin_email(coach.email)) then
    raise exception 'این درخواست مال تو نیست';
  end if;
  if coalesce(athlete.coach_id, '') <> '' then
    raise exception 'این ورزشکار الان مربی دیگری دارد';
  end if;
  cap := public.hnp_capacity_of(pending_coach);
  if cap > 0 and public.hnp_connected_count(pending_coach) >= cap then
    raise exception 'ظرفیت پذیرش شاگرد پر است. اول ظرفیت را بیشتر کن';
  end if;
  update public.app_users
    set coach_id = pending_coach,
        owned_sport = coalesce(owned_sport, '{}'::jsonb) || jsonb_build_object(pending_coach, true),
        coach_request = jsonb_build_object(
          'coachId', pending_coach,
          'status', 'accepted',
          'at', coalesce(athlete.coach_request -> 'at', to_jsonb((extract(epoch from now()) * 1000)::bigint)),
          'acceptedAt', (extract(epoch from now()) * 1000)::bigint,
          'reason', ''
        ),
        updated_at = now()
    where email = athlete.email;
  return jsonb_build_object(
    'ok', true,
    'connectedCount', public.hnp_connected_count(pending_coach),
    'studentCapacity', public.hnp_capacity_of(pending_coach)
  );
end;
$$;

create or replace function public.hnp_reject_request(p_token text, p_athlete_id text, p_coach_ids text[], p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  coach public.app_users;
  athlete public.app_users;
  ids text[] := coalesce(p_coach_ids, array[]::text[]);
  pending_coach text;
  reason text := trim(regexp_replace(coalesce(p_reason, ''), '\s+', ' ', 'g'));
begin
  coach := public.hnp_user_by_token(p_token);
  if coach.email is null then
    raise exception 'وارد شو';
  end if;
  if length(reason) < 3 then
    raise exception 'دلیل رد درخواست را بنویس';
  end if;
  select * into athlete
  from public.app_users
  where role <> 'coach'
    and (id = p_athlete_id or email = p_athlete_id);
  if athlete.email is null then
    raise exception 'ورزشکار پیدا نشد';
  end if;
  pending_coach := athlete.coach_request ->> 'coachId';
  if athlete.coach_request ->> 'status' <> 'pending' or pending_coach is null or not (pending_coach = any(ids) or coach.admin or public.hnp_is_admin_email(coach.email)) then
    raise exception 'این درخواست مال تو نیست';
  end if;
  update public.app_users
    set coach_id = null,
        coach_request = jsonb_build_object(
          'coachId', pending_coach,
          'status', 'rejected',
          'at', coalesce(athlete.coach_request -> 'at', to_jsonb((extract(epoch from now()) * 1000)::bigint)),
          'rejectedAt', (extract(epoch from now()) * 1000)::bigint,
          'reason', left(reason, 400)
        ),
        updated_at = now()
    where email = athlete.email;
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.hnp_set_capacity(p_token text, p_coach_id text, p_capacity integer)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  rec public.app_users;
  v_coach text := trim(coalesce(p_coach_id, ''));
  cap integer := 0;
  connected integer;
begin
  rec := public.hnp_user_by_token(p_token);
  if rec.email is null then
    raise exception 'وارد شو';
  end if;
  if v_coach = '' then
    raise exception 'مربی مشخص نیست';
  end if;
  if not (rec.admin or public.hnp_is_admin_email(rec.email) or rec.role = 'coach' or rec.coach_desk_id = v_coach) then
    raise exception 'این صفحه فقط برای مربی یا ادمین است';
  end if;
  connected := public.hnp_connected_count(v_coach);
  if p_capacity is null or p_capacity = 0 then
    cap := 0;
  elsif p_capacity < 1 or p_capacity > 500 then
    raise exception 'ظرفیت را عدد بین ۱ تا ۵۰۰ بنویس، یا خالی بگذار تا سقف نداشته باشد';
  else
    cap := p_capacity;
    if cap < connected then
      raise exception 'ظرفیت نمی‌تواند از تعداد شاگرد فعلی کمتر باشد';
    end if;
  end if;
  insert into public.coach_capacity(coach_id, student_capacity, updated_at)
  values (v_coach, cap, now())
  on conflict (coach_id) do update
    set student_capacity = excluded.student_capacity,
        updated_at = now();
  return jsonb_build_object(
    'ok', true,
    'studentCapacity', cap,
    'connectedCount', connected,
    'acceptingStudents', cap <= 0 or connected < cap
  );
end;
$$;

create or replace function public.hnp_capacity(p_coach_id text)
returns jsonb
language sql
stable
security definer
set search_path = public, extensions
as $$
  select jsonb_build_object(
    'studentCapacity', public.hnp_capacity_of(p_coach_id),
    'connectedCount', public.hnp_connected_count(p_coach_id),
    'acceptingStudents', public.hnp_capacity_of(p_coach_id) <= 0
      or public.hnp_connected_count(p_coach_id) < public.hnp_capacity_of(p_coach_id)
  );
$$;

grant execute on function public.hnp_register(text, text, text, text, text) to anon, authenticated;
grant execute on function public.hnp_login(text, text, text) to anon, authenticated;
grant execute on function public.hnp_me(text) to anon, authenticated;
grant execute on function public.hnp_logout(text) to anon, authenticated;
grant execute on function public.hnp_set_coach_desk(text, text) to anon, authenticated;
grant execute on function public.hnp_request_coach(text, text) to anon, authenticated;
grant execute on function public.hnp_clear_coach(text) to anon, authenticated;
grant execute on function public.hnp_coach_desk(text, text[]) to anon, authenticated;
grant execute on function public.hnp_accept_request(text, text, text[]) to anon, authenticated;
grant execute on function public.hnp_reject_request(text, text, text[], text) to anon, authenticated;
grant execute on function public.hnp_set_capacity(text, text, integer) to anon, authenticated;
grant execute on function public.hnp_capacity(text) to anon, authenticated;

create or replace function public.hnp_sync_subscription(
  p_token text,
  p_premium boolean,
  p_until bigint
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  rec public.app_users;
begin
  rec := public.hnp_user_by_token(p_token);
  if rec.email is null then
    raise exception 'وارد شو';
  end if;
  update public.app_users
    set premium = coalesce(p_premium, false) or (p_until is not null and p_until > (extract(epoch from now()) * 1000)::bigint),
        subscription_until = coalesce(p_until, subscription_until),
        updated_at = now()
    where email = rec.email
    returning * into rec;
  return public.hnp_public_user(rec);
end;
$$;

grant execute on function public.hnp_sync_subscription(text, boolean, bigint) to anon, authenticated;

create or replace function public.hnp_save_profile(
  p_token text,
  p_profile jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  rec public.app_users;
  v_profile jsonb := coalesce(p_profile, '{}'::jsonb);
  v_name text;
begin
  rec := public.hnp_user_by_token(p_token);
  if rec.email is null then
    raise exception 'وارد شو';
  end if;
  v_name := trim(concat_ws(' ', nullif(trim(v_profile->>'firstName'), ''), nullif(trim(v_profile->>'lastName'), '')));
  update public.app_users
    set profile = v_profile,
        name = case when v_name <> '' then left(v_name, 80) else name end,
        phone = coalesce(nullif(trim(v_profile->>'phone'), ''), phone),
        updated_at = now()
    where email = rec.email
    returning * into rec;
  return public.hnp_public_user(rec);
end;
$$;

grant execute on function public.hnp_save_profile(text, jsonb) to anon, authenticated;

alter table public.app_users add column if not exists diet_requests jsonb not null default '{}'::jsonb;
alter table public.app_users add column if not exists athlete_plans jsonb not null default '{}'::jsonb;
alter table public.app_users add column if not exists specialized_diet jsonb not null default '{}'::jsonb;

create or replace function public.hnp_public_user(p_user public.app_users)
returns jsonb
language sql
stable
as $$
  select jsonb_build_object(
    'id', p_user.id,
    'email', p_user.email,
    'phone', p_user.phone,
    'name', p_user.name,
    'role', p_user.role,
    'admin', p_user.admin or public.hnp_is_admin_email(p_user.email),
    'coachId', p_user.coach_id,
    'coachDeskId', p_user.coach_desk_id,
    'coachRequest', p_user.coach_request,
    'ownedSport', coalesce(p_user.owned_sport, '{}'::jsonb),
    'ownedDiet', coalesce(p_user.owned_diet, '{}'::jsonb),
    'profile', coalesce(p_user.profile, '{}'::jsonb),
    'dietRequests', coalesce(p_user.diet_requests, '{}'::jsonb),
    'athletePlans', coalesce(p_user.athlete_plans, '{}'::jsonb),
    'specializedDiet', coalesce(p_user.specialized_diet, '{}'::jsonb),
    'premium', p_user.premium,
    'subscriptionUntil', p_user.subscription_until,
    'planTaken', p_user.plan_taken
  );
$$;

create or replace function public.hnp_save_my_diet(
  p_token text,
  p_diet_requests jsonb,
  p_athlete_plans jsonb,
  p_specialized_diet jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  rec public.app_users;
begin
  rec := public.hnp_user_by_token(p_token);
  if rec.email is null then
    raise exception 'وارد شو';
  end if;
  if rec.role = 'coach' then
    raise exception 'رژیم تخصصی فقط برای ورزشکار است';
  end if;
  update public.app_users
    set diet_requests = coalesce(p_diet_requests, '{}'::jsonb),
        athlete_plans = coalesce(p_athlete_plans, '{}'::jsonb),
        specialized_diet = coalesce(p_specialized_diet, '{}'::jsonb),
        plan_taken = plan_taken or (coalesce(p_specialized_diet, '{}'::jsonb) <> '{}'::jsonb),
        updated_at = now()
    where email = rec.email
    returning * into rec;
  return public.hnp_public_user(rec);
end;
$$;

create or replace function public.hnp_coach_save_athlete_diet(
  p_token text,
  p_athlete_id text,
  p_coach_ids text[],
  p_diet_requests jsonb,
  p_athlete_plans jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  rec public.app_users;
  athlete public.app_users;
  ids text[] := coalesce(p_coach_ids, array[]::text[]);
begin
  rec := public.hnp_user_by_token(p_token);
  if rec.email is null then
    raise exception 'وارد شو';
  end if;
  if not (rec.admin or public.hnp_is_admin_email(rec.email) or rec.role = 'coach' or coalesce(rec.coach_desk_id, '') <> '') then
    raise exception 'این صفحه فقط برای مربی یا ادمین است';
  end if;
  if array_length(ids, 1) is null then
    ids := array[coalesce(rec.coach_desk_id, '')];
  end if;
  select * into athlete
  from public.app_users
  where role <> 'coach'
    and (id = p_athlete_id or email = lower(trim(coalesce(p_athlete_id, ''))))
  limit 1;
  if athlete.email is null then
    raise exception 'ورزشکار پیدا نشد';
  end if;
  if coalesce(athlete.coach_id, '') = '' or not (athlete.coach_id = any(ids)) then
    if not (rec.admin or public.hnp_is_admin_email(rec.email)) then
      raise exception 'این ورزشکار مال تو نیست';
    end if;
  end if;
  update public.app_users
    set diet_requests = coalesce(p_diet_requests, diet_requests),
        athlete_plans = coalesce(p_athlete_plans, athlete_plans),
        updated_at = now()
    where email = athlete.email
    returning * into athlete;
  return public.hnp_public_user(athlete);
end;
$$;

grant execute on function public.hnp_save_my_diet(text, jsonb, jsonb, jsonb) to anon, authenticated;
grant execute on function public.hnp_coach_save_athlete_diet(text, text, text[], jsonb, jsonb) to anon, authenticated;
