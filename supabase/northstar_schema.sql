-- Northstar Advent schema.
-- This file intentionally does not contain any credential hash or secret.
-- The live chief credential is initialized separately and must never be committed.

create table if not exists public.northstar_admin_credentials (
  id smallint primary key default 1 check (id = 1),
  key_salt text not null,
  key_hash text not null,
  iterations integer not null default 310000 check (iterations between 100000 and 2000000),
  updated_at timestamptz not null default now()
);

create table if not exists public.northstar_staff (
  id uuid primary key default gen_random_uuid(),
  nickname text not null check (char_length(btrim(nickname)) between 2 and 40),
  nickname_normalized text not null unique check (nickname_normalized = lower(btrim(nickname_normalized))),
  department text not null default '',
  key_salt text not null,
  key_hash text not null,
  key_iterations integer not null default 310000 check (key_iterations between 100000 and 2000000),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  last_login_at timestamptz
);

create table if not exists public.northstar_calendar_days (
  day_number smallint primary key check (day_number between 1 and 14),
  calendar_date date not null unique,
  title text not null default 'Сюрприз дня',
  prize_text text not null default '',
  updated_at timestamptz not null default now()
);

create table if not exists public.northstar_claims (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references public.northstar_staff(id) on delete restrict,
  day_number smallint not null references public.northstar_calendar_days(day_number) on delete restrict,
  prize_code text not null unique,
  prize_title_snapshot text not null,
  prize_text_snapshot text not null,
  claimed_at timestamptz not null default now(),
  unique (staff_id, day_number)
);

create index if not exists northstar_claims_claimed_at_idx
  on public.northstar_claims (claimed_at desc);
create index if not exists northstar_claims_staff_idx
  on public.northstar_claims (staff_id, day_number);

create table if not exists public.northstar_sessions (
  token_hash text primary key,
  actor_role text not null check (actor_role in ('chief', 'employee')),
  staff_id uuid references public.northstar_staff(id) on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  check (
    (actor_role = 'chief' and staff_id is null)
    or
    (actor_role = 'employee' and staff_id is not null)
  )
);

create index if not exists northstar_sessions_expiry_idx
  on public.northstar_sessions (expires_at);

create table if not exists public.northstar_login_attempts (
  identity_hash text primary key,
  attempts integer not null default 0 check (attempts >= 0),
  window_started_at timestamptz not null default now(),
  locked_until timestamptz
);

create table if not exists public.northstar_audit_events (
  id bigint generated always as identity primary key,
  actor_role text not null check (actor_role in ('chief', 'employee', 'system')),
  actor_staff_id uuid references public.northstar_staff(id) on delete set null,
  event_type text not null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

insert into public.northstar_calendar_days (day_number, calendar_date, title, prize_text)
select n::smallint, date '2026-12-28' + (n - 1), 'Сюрприз дня', ''
from generate_series(1, 14) as n
on conflict (day_number) do nothing;

alter table public.northstar_admin_credentials enable row level security;
alter table public.northstar_staff enable row level security;
alter table public.northstar_calendar_days enable row level security;
alter table public.northstar_claims enable row level security;
alter table public.northstar_sessions enable row level security;
alter table public.northstar_login_attempts enable row level security;
alter table public.northstar_audit_events enable row level security;

alter table public.northstar_admin_credentials force row level security;
alter table public.northstar_staff force row level security;
alter table public.northstar_calendar_days force row level security;
alter table public.northstar_claims force row level security;
alter table public.northstar_sessions force row level security;
alter table public.northstar_login_attempts force row level security;
alter table public.northstar_audit_events force row level security;

revoke all on table
  public.northstar_admin_credentials,
  public.northstar_staff,
  public.northstar_calendar_days,
  public.northstar_claims,
  public.northstar_sessions,
  public.northstar_login_attempts,
  public.northstar_audit_events
from public, anon, authenticated;

grant select, insert, update, delete on table
  public.northstar_admin_credentials,
  public.northstar_staff,
  public.northstar_calendar_days,
  public.northstar_claims,
  public.northstar_sessions,
  public.northstar_login_attempts,
  public.northstar_audit_events
to service_role;

grant usage on schema public to service_role;


-- Prize inventory: every item belongs to one calendar date and can be claimed once.
create table if not exists public.northstar_prize_bank (
  id uuid primary key default gen_random_uuid(),
  day_number smallint not null references public.northstar_calendar_days(day_number) on delete restrict,
  title text not null check (char_length(btrim(title)) between 1 and 100),
  prize_text text not null check (char_length(btrim(prize_text)) between 1 and 1200),
  created_at timestamptz not null default now(),
  claimed_by uuid references public.northstar_staff(id) on delete restrict,
  claimed_at timestamptz,
  claimed_code text unique,
  constraint northstar_prize_bank_claim_state_check check (
    (claimed_by is null and claimed_at is null and claimed_code is null)
    or
    (claimed_by is not null and claimed_at is not null and claimed_code is not null)
  )
);

create index if not exists northstar_prize_bank_available_idx
  on public.northstar_prize_bank (day_number, created_at)
  where claimed_at is null;

alter table public.northstar_claims
  add column if not exists prize_bank_id uuid references public.northstar_prize_bank(id) on delete restrict;

create unique index if not exists northstar_claims_prize_bank_unique
  on public.northstar_claims (prize_bank_id)
  where prize_bank_id is not null;

alter table public.northstar_prize_bank enable row level security;
alter table public.northstar_prize_bank force row level security;
revoke all on table public.northstar_prize_bank from public, anon, authenticated;
grant select, insert, update, delete on table public.northstar_prize_bank to service_role;

-- Atomic randomized draw. The Edge Function calls this as service_role only.
create or replace function public.northstar_claim_random_prize(
  p_staff_id uuid,
  p_day_number integer,
  p_prize_code text
) returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_day_date date;
  v_staff_active boolean;
  v_prize public.northstar_prize_bank%rowtype;
  v_now timestamptz := clock_timestamp();
begin
  if p_staff_id is null or p_prize_code is null or char_length(p_prize_code) > 80 then
    return jsonb_build_object('status', 'INVALID_REQUEST');
  end if;
  if p_day_number is null or p_day_number < 1 or p_day_number > 14 then
    return jsonb_build_object('status', 'INVALID_DAY');
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_staff_id::text || ':' || p_day_number::text, 0));

  select s.is_active into v_staff_active
  from public.northstar_staff as s where s.id = p_staff_id;
  if v_staff_active is distinct from true then
    return jsonb_build_object('status', 'STAFF_INACTIVE');
  end if;

  select d.calendar_date into v_day_date
  from public.northstar_calendar_days as d where d.day_number = p_day_number;
  if v_day_date is null then return jsonb_build_object('status', 'DAY_NOT_FOUND'); end if;
  if v_day_date > (v_now at time zone 'Europe/Berlin')::date then
    return jsonb_build_object('status', 'DAY_NOT_OPEN_YET');
  end if;

  if exists (
    select 1 from public.northstar_claims as c
    where c.staff_id = p_staff_id and c.day_number = p_day_number
  ) then
    return jsonb_build_object('status', 'ALREADY_CLAIMED');
  end if;

  select p.* into v_prize
  from public.northstar_prize_bank as p
  where p.day_number = p_day_number and p.claimed_at is null
  order by random() limit 1 for update skip locked;
  if not found then return jsonb_build_object('status', 'NO_PRIZES_LEFT'); end if;

  update public.northstar_prize_bank
  set claimed_by = p_staff_id, claimed_at = v_now, claimed_code = p_prize_code
  where id = v_prize.id and claimed_at is null;
  if not found then return jsonb_build_object('status', 'NO_PRIZES_LEFT'); end if;

  insert into public.northstar_claims (
    staff_id, day_number, prize_code, prize_title_snapshot, prize_text_snapshot, prize_bank_id, claimed_at
  ) values (
    p_staff_id, p_day_number, p_prize_code, v_prize.title, v_prize.prize_text, v_prize.id, v_now
  );

  return jsonb_build_object(
    'status', 'CLAIMED', 'day_number', p_day_number, 'code', p_prize_code,
    'title', v_prize.title, 'text', v_prize.prize_text, 'prize_id', v_prize.id, 'claimed_at', v_now
  );
end;
$$;

revoke all on function public.northstar_claim_random_prize(uuid, integer, text) from public, anon, authenticated;
grant execute on function public.northstar_claim_random_prize(uuid, integer, text) to service_role;
