-- Read Storage metadata here. Object deletion must go through the Storage API.
create or replace function public.list_pin_photo_cleanup_keys(
  p_started_at timestamptz, p_after text, p_limit integer
) returns table (object_key text)
language sql stable security definer set search_path = ''
as $$
  with candidates as (
    select distinct pin.photo_url as object_key
    from public.pins pin
    where pin.expires_at < p_started_at - interval '14 days'
      and pin.photo_url > p_after
      and pin.photo_url ~ '^[0-9a-f]{64}[.]webp$'
      and not exists (
        select 1 from public.pins other
        where other.photo_url = pin.photo_url
          and other.expires_at >= p_started_at - interval '14 days'
      )
    union
    select obj.name
    from storage.objects obj
    where obj.bucket_id = 'pin-photos'
      and obj.created_at < p_started_at - interval '24 hours'
      and obj.name > p_after
      and not exists (select 1 from public.pins pin where pin.photo_url = obj.name)
  )
  select object_key from candidates
  order by object_key
  limit least(p_limit, 100);
$$;

create or replace function public.finish_pin_photo_cleanup(p_started_at timestamptz, p_keys text[])
returns jsonb
language sql security definer set search_path = ''
as $$
  with remaining as materialized (
    select distinct name
    from storage.objects
    where bucket_id = 'pin-photos' and name = any(p_keys)
  ), cleared as (
    update public.pins pin
    set photo_url = null, photo_bytes = null
    where pin.expires_at < p_started_at - interval '14 days'
      and pin.photo_url = any(p_keys)
      and pin.photo_url ~ '^[0-9a-f]{64}[.]webp$'
      and not exists (select 1 from remaining where name = pin.photo_url)
    returning 1
  )
  select jsonb_build_object(
    'clearedReports', (select count(*) from cleared),
    'unconfirmedKeys', (select count(*) from remaining)
  );
$$;

revoke execute on function public.list_pin_photo_cleanup_keys(timestamptz, text, integer),
  public.finish_pin_photo_cleanup(timestamptz, text[]) from public, anon, authenticated;
grant execute on function public.list_pin_photo_cleanup_keys(timestamptz, text, integer),
  public.finish_pin_photo_cleanup(timestamptz, text[]) to service_role;
