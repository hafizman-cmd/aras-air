begin;

create table public.usage_consents (
  browser_id uuid primary key,
  notice_version smallint not null check (notice_version > 0),
  accepted_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);

create table public.app_opens (
  id uuid primary key,
  browser_id uuid not null references public.usage_consents(browser_id),
  opened_hour timestamptz not null
);

create index app_opens_hour_idx on public.app_opens (opened_hour, browser_id);
create index app_opens_browser_idx on public.app_opens (browser_id, opened_hour);

create table public.privacy_requests (
  id uuid primary key,
  message text not null check (char_length(btrim(message)) between 1 and 1500),
  reply_email text check (char_length(reply_email) <= 254),
  notice_version smallint not null check (notice_version > 0),
  created_at timestamptz not null default now(),
  reviewed_at timestamptz
);

create index privacy_requests_date_idx on public.privacy_requests (created_at desc, id desc);
create index privacy_requests_unreviewed_idx on public.privacy_requests (created_at desc, id desc) where reviewed_at is null;

alter table public.usage_consents enable row level security;
alter table public.app_opens enable row level security;
alter table public.privacy_requests enable row level security;
revoke all on public.usage_consents, public.app_opens, public.privacy_requests from public, anon, authenticated;
grant select, insert, update, delete on public.usage_consents to service_role;
grant select, insert, delete on public.app_opens to service_role;
grant select, insert, update, delete on public.privacy_requests to service_role;

create function public.record_app_open(p_id uuid, p_browser_id uuid, p_notice_version smallint)
returns boolean
language plpgsql
set search_path = ''
as $$
declare
  event_at timestamptz := clock_timestamp();
  event_hour timestamptz := date_trunc('hour', event_at, 'Asia/Kuala_Lumpur');
begin
  -- The consent row serializes opens from the same browser and protects it from cleanup mid-write.
  perform 1 from public.usage_consents
    where browser_id = p_browser_id and notice_version = p_notice_version for update;
  if not found then
    return false;
  end if;

  if (select count(*) from public.app_opens where browser_id = p_browser_id and opened_hour = event_hour) < 120 then
    insert into public.app_opens (id, browser_id, opened_hour)
      values (p_id, p_browser_id, event_hour) on conflict (id) do nothing;
    if found then
      update public.usage_consents set last_seen_at = greatest(last_seen_at, event_at) where browser_id = p_browser_id;
    end if;
  end if;
  return true;
end;
$$;

create function public.get_app_usage(p_day date)
returns jsonb
language sql stable
set search_path = ''
as $$
  with bounds as (
    select p_day::timestamp at time zone 'Asia/Kuala_Lumpur' as day_start,
      (now() at time zone 'Asia/Kuala_Lumpur')::date as today
  ), days as (
    select today, day_start, (today - 29)::timestamp at time zone 'Asia/Kuala_Lumpur' as since_30,
      (today - 6)::timestamp at time zone 'Asia/Kuala_Lumpur' as since_7
    from bounds
  ), totals as (
    select count(*) as opens_30, count(distinct browser_id) as browsers_30,
      count(*) filter (where opened_hour >= since_7) as opens_7,
      count(distinct browser_id) filter (where opened_hour >= since_7) as browsers_7,
      count(*) filter (where opened_hour >= day_start and opened_hour < day_start + interval '24 hours') as opens_day,
      count(distinct browser_id) filter (where opened_hour >= day_start and opened_hour < day_start + interval '24 hours') as browsers_day
    from public.app_opens cross join days where opened_hour >= since_30
  ), hourly as (
    select extract(hour from opened_hour at time zone 'Asia/Kuala_Lumpur')::int as hour,
      count(*) as opens, count(distinct browser_id) as browsers
    from public.app_opens cross join days
    where opened_hour >= greatest(day_start, since_30) and opened_hour < day_start + interval '24 hours'
    group by 1
  )
  select jsonb_build_object(
    'day', jsonb_build_object('opens', opens_day, 'browsers', browsers_day),
    'week', jsonb_build_object('opens', opens_7, 'browsers', browsers_7),
    'month', jsonb_build_object('opens', opens_30, 'browsers', browsers_30),
    'hourly', coalesce((select jsonb_agg(to_jsonb(hourly) order by hour) from hourly), '[]'::jsonb)
  ) from totals;
$$;

create function public.review_privacy_request(p_id uuid)
returns boolean
language sql
set search_path = ''
as $$
  with reviewed as (
    update public.privacy_requests set reviewed_at = now()
    where id = p_id and reviewed_at is null returning id
  ) select exists (select 1 from reviewed);
$$;

create function public.cleanup_privacy_data()
returns boolean
language sql
set search_path = ''
as $$
  delete from public.app_opens
    where opened_hour < (((now() at time zone 'Asia/Kuala_Lumpur')::date - 29)::timestamp at time zone 'Asia/Kuala_Lumpur');
  delete from public.usage_consents c where c.last_seen_at < now() - interval '30 days'
    and not exists (select 1 from public.app_opens o where o.browser_id = c.browser_id);
  delete from public.privacy_requests where created_at < now() - interval '90 days';
  delete from public.rate_limit_events where bucket = 'create_feedback'
    and (key_hash like 'privacy-contact:%' or key_hash like 'privacy-consent:%')
    and created_at < now() - interval '1 day';
  select true;
$$;

revoke all on function public.record_app_open(uuid, uuid, smallint), public.get_app_usage(date),
  public.review_privacy_request(uuid), public.cleanup_privacy_data() from public, anon, authenticated;
grant execute on function public.record_app_open(uuid, uuid, smallint), public.get_app_usage(date),
  public.review_privacy_request(uuid), public.cleanup_privacy_data() to service_role;

commit;
