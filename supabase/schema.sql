-- Aras Air - PostgreSQL / Supabase Schema
-- PDPA-conscious by design: no email, phone, IC, or raw IP addresses stored.
-- Switch DATA_PROVIDER=supabase and configure SUPABASE_URL / keys to activate.

create extension if not exists pgcrypto;

-- 1. Enumerated domain types
do $$
begin
  if not exists (select 1 from pg_type where typname = 'flood_mode') then
    create type flood_mode as enum ('flash', 'monsoon');
  end if;

  if not exists (select 1 from pg_type where typname = 'pin_category') then
    create type pin_category as enum (
      'flood_ankle',
      'flood_knee',
      'flood_deep',
      'fallen_tree',
      'road_closed',
      'lorong_detour',
      'road_cut_off',
      'boat_access',
      'pps_update',
      'supply_sos',
      'cleared'
    );
  end if;

  if not exists (select 1 from pg_type where typname = 'pin_status') then
    create type pin_status as enum ('active', 'cleared', 'expired');
  end if;

  if not exists (select 1 from pg_type where typname = 'vote_action') then
    create type vote_action as enum ('confirm', 'clear');
  end if;
end $$;

-- 2. Zones table (shareable at /zone/[slug])
create table if not exists public.zones (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$' and char_length(slug) between 3 and 64),
  name text not null check (char_length(name) between 3 and 80),
  state text not null check (char_length(state) between 2 and 40),
  mode flood_mode not null default 'flash',
  center_lat double precision not null check (center_lat between -90 and 90),
  center_lng double precision not null check (center_lng between -180 and 180),
  default_zoom smallint not null default 14 check (default_zoom between 6 and 18),
  corridor_radius_km double precision not null default 2.5 check (corridor_radius_km between 0.5 and 30),
  description text not null default '' check (char_length(description) <= 240),
  is_seeded boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_zones_mode on public.zones (mode);
create index if not exists idx_zones_updated_at on public.zones (updated_at desc);

-- 3. Hazard & detour pins table
create table if not exists public.pins (
  id uuid primary key default gen_random_uuid(),
  zone_id uuid not null references public.zones(id) on delete cascade,
  mode flood_mode not null,
  category pin_category not null,
  title text not null check (char_length(title) between 3 and 100),
  street_name text not null check (char_length(street_name) between 2 and 120),
  note text not null default '' check (char_length(note) <= 500),
  detour_note text not null default '' check (char_length(detour_note) <= 300),
  depth_cm smallint check (depth_cm is null or (depth_cm between 0 and 600)),
  passability text check (passability is null or passability in ('all_vehicles', 'high_clearance', 'boat_only', 'impassable')),
  lat double precision not null check (lat between -90 and 90),
  lng double precision not null check (lng between -180 and 180),
  reporter_label text not null default 'ANON' check (char_length(reporter_label) <= 24),
  photo_url text,
  photo_bytes integer,
  ttl_minutes integer not null check (ttl_minutes between 30 and 2880),
  expires_at timestamptz not null,
  status pin_status not null default 'active',
  confirm_count integer not null default 1 check (confirm_count >= 0),
  cleared_count integer not null default 0 check (cleared_count >= 0),
  last_confirmed_at timestamptz not null default now(),
  idempotency_key text not null unique,
  source_hash text, -- salted SHA-256 hash only; never raw IP/device ID
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_pins_zone_status on public.pins (zone_id, status, expires_at desc);
create index if not exists idx_pins_mode on public.pins (mode, created_at desc);
create index if not exists idx_pins_coords on public.pins (lat, lng);

-- 4. Pin vote events (deduplicated per salted client key + pin + action)
create table if not exists public.pin_votes (
  id uuid primary key default gen_random_uuid(),
  pin_id uuid not null references public.pins(id) on delete cascade,
  action vote_action not null,
  idempotency_key text not null unique,
  voter_hash text not null,
  note text not null default '' check (char_length(note) <= 200),
  created_at timestamptz not null default now()
);

create index if not exists idx_pin_votes_pin on public.pin_votes (pin_id, created_at desc);
create index if not exists idx_pin_votes_voter_window on public.pin_votes (voter_hash, pin_id, action, created_at desc);

-- 5. Rate-limit events (ephemeral rolling window, pruned periodically)
create table if not exists public.rate_limit_events (
  id bigserial primary key,
  key_hash text not null,
  bucket text not null,
  created_at timestamptz not null default now()
);

create index if not exists idx_rate_limit_lookup on public.rate_limit_events (key_hash, bucket, created_at desc);

-- 6. Auto-update updated_at trigger
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_zones_updated_at on public.zones;
create trigger trg_zones_updated_at
  before update on public.zones
  for each row execute function public.set_updated_at();

drop trigger if exists trg_pins_updated_at on public.pins;
create trigger trg_pins_updated_at
  before update on public.pins
  for each row execute function public.set_updated_at();

-- 7. Expiry helper (call via pg_cron or scheduled Edge Function every 5 minutes)
create or replace function public.expire_stale_pins()
returns integer
language plpgsql
as $$
declare
  affected integer;
begin
  update public.pins
  set status = 'expired'
  where status = 'active'
    and expires_at <= now();
  get diagnostics affected = row_count;
  return affected;
end;
$$;

-- 8. Row Level Security (public zero-login reads; writes mediated via API service role)
alter table public.zones enable row level security;
alter table public.pins enable row level security;
alter table public.pin_votes enable row level security;
alter table public.rate_limit_events enable row level security;

drop policy if exists "zones_public_read" on public.zones;
create policy "zones_public_read" on public.zones for select using (true);

drop policy if exists "pins_public_read" on public.pins;
create policy "pins_public_read" on public.pins for select using (true);

-- Inserts/updates intentionally routed through Next.js API handlers with
-- server-side validation, idempotency checks, and rate limiting.
