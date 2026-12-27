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
