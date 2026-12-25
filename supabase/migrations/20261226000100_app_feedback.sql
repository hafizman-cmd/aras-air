begin;

create table public.app_feedback (
  id uuid primary key,
  kind text not null check (kind in ('problem', 'suggestion', 'praise', 'other')),
  category text check (category in ('broken', 'slow', 'navigation', 'language', 'map', 'reports', 'offline', 'other')),
  issue text check (issue in ('error', 'button', 'save')),
  screen text not null check (screen in ('map', 'overview', 'feed', 'nearby', 'detail', 'report', 'zones', 'emergency')),
  message text not null check (char_length(message) <= 1500),
  created_at timestamptz not null default now(),
  status text not null default 'new' check (status in ('new', 'reviewing', 'closed')),
  admin_note text not null default '' check (char_length(admin_note) <= 2000),
  version integer not null default 1,
  check (case kind
    when 'other' then category is null and issue is null and char_length(trim(message)) > 0
    when 'problem' then category is not null and category in ('broken', 'slow', 'navigation', 'language', 'offline', 'other')
      and (issue is null or category = 'broken')
    else category is not null and category in ('map', 'reports', 'navigation', 'language', 'offline', 'other') and issue is null
  end)
);

create index app_feedback_created_at_idx on public.app_feedback (created_at desc, id desc);
create index app_feedback_new_idx on public.app_feedback (id) where status = 'new';

alter table public.app_feedback enable row level security;
revoke all on public.app_feedback from public, anon, authenticated;
grant select, insert, update on public.app_feedback to service_role;

create function public.create_app_feedback(submission jsonb)
returns boolean
language plpgsql
set search_path = ''
as $$
begin
  insert into public.app_feedback (id, kind, category, issue, screen, message)
  values ((submission->>'id')::uuid, submission->>'kind', submission->>'category',
    submission->>'issue', submission->>'screen', submission->>'message')
  on conflict (id) do nothing;
  return found;
end;
$$;

create function public.count_new_app_feedback()
returns bigint
language sql stable
set search_path = ''
as $$
  select count(*) from public.app_feedback where status = 'new';
$$;

create function public.list_app_feedback(filters jsonb, page_size integer, summary_size integer)
returns jsonb
language sql stable
set search_path = ''
as $$
  with dated as (
    select * from public.app_feedback
    where ((filters->>'start') is null or created_at >= (filters->>'start')::timestamptz)
      and ((filters->>'end') is null or created_at < (filters->>'end')::timestamptz)
  ), matching as (
    select * from dated
    where ((filters->>'kind') is null or kind = filters->>'kind')
      and ((filters->>'category') is null or category = filters->>'category')
      and ((filters->>'screen') is null or screen = filters->>'screen')
      and ((filters->>'status') is null or status = filters->>'status')
      and strpos(lower(message), lower(coalesce(filters->>'query', ''))) > 0
  ), items as (
    select * from matching
    order by (status = 'new') desc, created_at desc, id desc
    limit page_size offset (((filters->>'page')::bigint - 1) * page_size)
  ), categories as (
    select category as value, count(*) as count from dated
    where kind = 'problem' and category is not null
    group by category order by count desc, value limit summary_size
  ), screens as (
    select screen as value, count(*) as count from dated where kind = 'problem'
    group by screen order by count desc, value limit summary_size
  )
  select jsonb_build_object(
    'total', (select count(*) from matching),
    'entries', coalesce((select jsonb_agg(jsonb_build_object(
      'id', id, 'kind', kind, 'category', category, 'issue', issue, 'screen', screen,
      'message', message, 'createdAt', created_at, 'status', status, 'adminNote', admin_note, 'version', version
    ) order by (status = 'new') desc, created_at desc, id desc) from items), '[]'::jsonb),
    'categories', coalesce((select jsonb_agg(to_jsonb(categories) order by count desc, value) from categories), '[]'::jsonb),
    'screens', coalesce((select jsonb_agg(to_jsonb(screens) order by count desc, value) from screens), '[]'::jsonb)
  );
$$;

create function public.review_app_feedback(review jsonb)
returns boolean
language plpgsql
set search_path = ''
as $$
begin
  update public.app_feedback
  set status = review->>'status', admin_note = review->>'adminNote', version = version + 1
  where id = (review->>'id')::uuid and version = (review->>'version')::integer;
  return found;
end;
$$;

revoke execute on function public.create_app_feedback(jsonb), public.count_new_app_feedback(),
  public.list_app_feedback(jsonb, integer, integer), public.review_app_feedback(jsonb) from public, anon, authenticated;
grant execute on function public.create_app_feedback(jsonb), public.count_new_app_feedback(),
  public.list_app_feedback(jsonb, integer, integer), public.review_app_feedback(jsonb) to service_role;

create or replace function public.consume_pin_rate_limit(p_key_hash text, p_bucket text)
returns integer
language plpgsql
set search_path = ''
as $$
declare
  max_events integer;
  window_size constant interval := interval '1 minute';
  checked_at timestamptz;
  event_count integer;
  oldest_event timestamptz;
begin
  max_events := case p_bucket
    when 'list_pins' then 120
    when 'create_pin' then 4
    when 'vote_pin' then 15
    when 'create_feedback' then 4
  end;
  if max_events is null or p_key_hash is null then
    raise exception 'Invalid rate-limit bucket or actor';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_bucket || ':' || p_key_hash, 0));
  checked_at := clock_timestamp();
  delete from public.rate_limit_events
    where key_hash = p_key_hash and bucket = p_bucket and created_at <= checked_at - window_size;

  select count(*), min(created_at) into event_count, oldest_event
    from public.rate_limit_events
    where key_hash = p_key_hash and bucket = p_bucket and created_at > checked_at - window_size;

  if event_count >= max_events then
    return greatest(1, ceil(extract(epoch from oldest_event + window_size - checked_at))::integer);
  end if;

  insert into public.rate_limit_events (key_hash, bucket, created_at) values (p_key_hash, p_bucket, checked_at);
  return 0;
end;
$$;

commit;
