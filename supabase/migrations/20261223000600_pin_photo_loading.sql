-- Derive presence for existing inline photos and stored objects without returning their references.
alter table public.pins
  add column if not exists has_photo boolean generated always as (nullif(photo_url, '') is not null) stored;

comment on column public.pins.has_photo is
  'Whether a photo reference exists. Photo reads still require the visibility and expiry checks.';

-- Run the existing rate limit and visibility gate in one service-role request.
create or replace function public.get_visible_pin_photo(p_pin_id uuid, p_actor_hash text)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  retry_after integer;
  photo_reference text;
begin
  retry_after := public.consume_pin_rate_limit(p_actor_hash, 'list_pins');
  if retry_after = 0 and p_pin_id is not null then
    select photo_url into photo_reference
    from public.pins
    where id = p_pin_id
      and status in ('active', 'cleared')
      and expires_at > clock_timestamp()
      and has_photo;
  end if;

  return jsonb_build_object('reference', photo_reference, 'retryAfter', retry_after);
end;
$$;

revoke execute on function public.get_visible_pin_photo(uuid, text) from public, anon, authenticated;
grant execute on function public.get_visible_pin_photo(uuid, text) to service_role;
