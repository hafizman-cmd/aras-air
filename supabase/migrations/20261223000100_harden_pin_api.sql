alter type public.vote_action add value if not exists 'flag';
alter type public.pin_status add value if not exists 'hidden';

alter table public.pins
  add column if not exists flag_count integer not null default 0 check (flag_count >= 0),
  alter column zone_id drop not null;

-- The old schema allowed repeat votes from one voter. Keep the earliest event.
with ranked as (
  select id, row_number() over (
    partition by pin_id, voter_hash, action order by created_at, id
  ) as position
  from public.pin_votes
)
delete from public.pin_votes as vote
using ranked
where vote.id = ranked.id and ranked.position > 1;

alter table public.pin_votes drop constraint if exists pin_votes_idempotency_key_key;
create unique index if not exists pin_votes_pin_idempotency_idx
  on public.pin_votes (pin_id, idempotency_key);
create unique index if not exists pin_votes_pin_voter_action_idx
  on public.pin_votes (pin_id, voter_hash, action);

with totals as (
  select pin_id,
    count(*) filter (where action = 'confirm') as confirms,
    count(*) filter (where action = 'clear') as clears
  from public.pin_votes
  group by pin_id
)
update public.pins as pin
set confirm_count = totals.confirms + (pin.category <> 'cleared')::integer,
    cleared_count = totals.clears + (pin.category = 'cleared')::integer
from totals
where pin.id = totals.pin_id
  and (pin.confirm_count, pin.cleared_count) is distinct from
    (totals.confirms + (pin.category <> 'cleared')::integer,
     totals.clears + (pin.category = 'cleared')::integer);

drop policy if exists "pins_public_read" on public.pins;
create policy "pins_public_read" on public.pins for select
  using (status = 'active' and expires_at > now());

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
  end;
  if max_events is null or p_key_hash is null then
    raise exception 'Invalid pin rate-limit bucket or actor';
  end if;

  -- Serialize decisions for the same actor and bucket across API instances.
  perform pg_advisory_xact_lock(hashtextextended(p_bucket || ':' || p_key_hash, 0));
  checked_at := clock_timestamp();
  delete from public.rate_limit_events
    where key_hash = p_key_hash and bucket = p_bucket
      and created_at <= checked_at - window_size;

  select count(*), min(created_at) into event_count, oldest_event
    from public.rate_limit_events
    where key_hash = p_key_hash and bucket = p_bucket
      and created_at > checked_at - window_size;

  if event_count >= max_events then
    return greatest(1, ceil(extract(epoch from oldest_event + window_size - checked_at))::integer);
  end if;

  insert into public.rate_limit_events (key_hash, bucket, created_at)
    values (p_key_hash, p_bucket, checked_at);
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
  confirms integer;
  clears integer;
  flags integer;
  confirmed_at timestamptz;
  deduplicated boolean;
begin
  select * into pin_row from public.pins where id = p_pin_id for update;
  if not found then return null; end if;

  select * into vote_row
    from public.pin_votes
    where pin_id = p_pin_id and
      (idempotency_key = p_idempotency_key or (voter_hash = p_voter_hash and action = p_action))
    order by (idempotency_key = p_idempotency_key) desc
    limit 1;
  deduplicated := found;

  if not deduplicated then
    if pin_row.status in ('hidden', 'expired') or pin_row.expires_at <= clock_timestamp() then
      return null;
    end if;

    insert into public.pin_votes (pin_id, action, idempotency_key, voter_hash, note)
      values (p_pin_id, p_action, p_idempotency_key, p_voter_hash, p_note)
      returning * into vote_row;

    select count(*) filter (where action = 'confirm'),
           count(*) filter (where action = 'clear'),
           count(*) filter (where action = 'flag'),
           max(created_at) filter (where action = 'confirm')
      into confirms, clears, flags, confirmed_at
      from public.pin_votes where pin_id = p_pin_id;

    -- The initial report itself contributes one confirm (or one clear).
    confirms := confirms + (pin_row.category <> 'cleared')::integer;
    clears := clears + (pin_row.category = 'cleared')::integer;
    update public.pins
      set confirm_count = confirms,
          cleared_count = clears,
          flag_count = flags,
          last_confirmed_at = coalesce(confirmed_at, pin_row.last_confirmed_at),
          status = case
            when flags >= 5 then 'hidden'::public.pin_status
            when clears >= 3 and clears >= ceil(confirms * 0.6) then 'cleared'::public.pin_status
            else pin_row.status
          end
      where id = p_pin_id
      returning * into pin_row;
  end if;

  return jsonb_build_object('pin', to_jsonb(pin_row) || jsonb_build_object(
    'zone', (select jsonb_build_object('slug', slug) from public.zones where id = pin_row.zone_id)
  ), 'vote', to_jsonb(vote_row), 'deduplicated', deduplicated);
end;
$$;

revoke execute on function public.consume_pin_rate_limit(text, text)
  from public, anon, authenticated;
revoke execute on function public.record_pin_vote(uuid, public.vote_action, text, text, text)
  from public, anon, authenticated;
grant execute on function public.consume_pin_rate_limit(text, text) to service_role;
grant execute on function public.record_pin_vote(uuid, public.vote_action, text, text, text) to service_role;

grant usage on schema public to service_role;
grant select on public.zones to service_role;
grant select, insert, update on public.pins to service_role;
grant select, insert on public.pin_votes to service_role;
grant select, insert, delete on public.rate_limit_events to service_role;
grant usage on sequence public.rate_limit_events_id_seq to service_role;
