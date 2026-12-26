begin;

revoke select (idempotency_key) on public.pins from public, anon, authenticated;

create or replace function public.consume_pin_rate_limit(p_key_hash text, p_bucket text)
returns integer
language plpgsql
set search_path = ''
as $$
declare
  max_events integer;
  window_size interval;
  checked_at timestamptz;
  event_count integer;
  oldest_event timestamptz;
begin
  max_events := case p_bucket
    when 'list_pins' then 120
    when 'create_pin' then 4
    when 'vote_pin' then 15
    when 'create_feedback' then 4
    when 'admin_login' then 8
  end;
  if max_events is null or p_key_hash is null then
    raise exception 'Invalid rate-limit bucket or actor';
  end if;
  window_size := case when p_bucket = 'admin_login' then interval '10 minutes' else interval '1 minute' end;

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

create or replace function public.record_pin_vote(
  p_pin_id uuid,
  p_action public.vote_action,
  p_idempotency_key text,
  p_voter_hash text,
  p_note text
)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  pin_row public.pins;
  vote_row public.pin_votes;
  zone_slug text;
  deduplicated boolean;
begin
  select * into pin_row from public.pins where id = p_pin_id for update;
  if not found or pin_row.status in ('hidden', 'expired') or pin_row.expires_at <= clock_timestamp() then
    return null;
  end if;
  if pin_row.zone_id is not null then
    select slug into zone_slug from public.zones where id = pin_row.zone_id and is_published;
    if not found then return null; end if;
  end if;

  select * into vote_row
    from public.pin_votes
    where pin_id = p_pin_id and
      (idempotency_key = p_idempotency_key or (voter_hash = p_voter_hash and action = p_action))
    order by (idempotency_key = p_idempotency_key) desc
    limit 1;
  deduplicated := found;

  if not deduplicated then
    insert into public.pin_votes (pin_id, action, idempotency_key, voter_hash, note)
      values (p_pin_id, p_action, p_idempotency_key, p_voter_hash, p_note)
      returning * into vote_row;

    -- Anonymous votes are evidence for moderators. They do not change report status.
    update public.pins
      set confirm_count = confirm_count + (p_action = 'confirm')::integer,
          cleared_count = cleared_count + (p_action = 'clear')::integer,
          flag_count = flag_count + (p_action = 'flag')::integer,
          last_confirmed_at = case when p_action = 'confirm' then vote_row.created_at else last_confirmed_at end
      where id = p_pin_id
      returning * into pin_row;
  end if;

  -- Keep the response compatible with the previous server build during deployment.
  return jsonb_build_object(
    'pin', (to_jsonb(pin_row) - array['source_hash', 'photo_url', 'status_before_admin_removal']) ||
      jsonb_build_object('zone', case when zone_slug is not null then jsonb_build_object('slug', zone_slug) end),
    'vote', case when vote_row.voter_hash = p_voter_hash then to_jsonb(vote_row) - 'voter_hash' else '{}'::jsonb end,
    'deduplicated', deduplicated
  );
end;
$$;

create function public.set_admin_report_cleared(p_pin_id uuid, p_cleared boolean)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
begin
  update public.pins
    set status = case when p_cleared then 'cleared'::public.pin_status else 'active'::public.pin_status end
    where id = p_pin_id and p_cleared is not null and category <> 'cleared'
      and status in ('active', 'cleared') and expires_at > clock_timestamp();
  return found;
end;
$$;

revoke execute on function public.set_admin_report_cleared(uuid, boolean) from public, anon, authenticated;
grant execute on function public.set_admin_report_cleared(uuid, boolean) to service_role;

-- Restore unexpired warnings suppressed by the former automatic rules.
update public.pins
set status = 'active'
where expires_at > now() and category <> 'cleared' and status_before_admin_removal is null
  and (status = 'cleared' or (status = 'hidden' and flag_count >= 5));

-- Preserve explicit removals and restore the warning if an admin later reverses one.
update public.pins
set status_before_admin_removal = 'active'
where expires_at > now() and category <> 'cleared' and status = 'hidden' and status_before_admin_removal = 'cleared';

commit;
