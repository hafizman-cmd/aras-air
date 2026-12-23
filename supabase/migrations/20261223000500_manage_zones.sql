begin;

alter table public.zones add column if not exists is_published boolean not null default true;

drop policy if exists "zones_public_read" on public.zones;
create policy "zones_public_read" on public.zones for select using (is_published);

-- A direct zone delete must fail while pins still reference it.
alter table public.pins
  drop constraint pins_zone_id_fkey,
  add constraint pins_zone_id_fkey foreign key (zone_id) references public.zones(id) on delete restrict;

create or replace function public.require_published_pin_zone()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- Serialize new assignments with archiving and deletion, including in-flight reports.
  if new.zone_id is not null then
    perform 1 from public.zones where id = new.zone_id and is_published for share;
    if not found then
      raise exception 'The reporting zone is unavailable' using errcode = 'PZ001';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_pins_require_published_zone on public.pins;
create trigger trg_pins_require_published_zone before insert on public.pins
  for each row execute function public.require_published_pin_zone();

create or replace function public.list_admin_zones()
returns jsonb
language sql
stable
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'zone', to_jsonb(zone),
    'pinCount', (select count(*) from public.pins as pin where pin.zone_id = zone.id)
  ) order by zone.is_published desc, zone.name, zone.id), '[]'::jsonb)
  from public.zones as zone;
$$;

create or replace function public.update_admin_zone(p_zone_id uuid, p_changes jsonb)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  zone_row public.zones;
begin
  select * into zone_row from public.zones where id = p_zone_id for update;
  if not found then return null; end if;

  zone_row := jsonb_populate_record(zone_row, p_changes);
  update public.zones
  set slug = zone_row.slug, name = zone_row.name, state = zone_row.state, mode = zone_row.mode,
      center_lat = zone_row.center_lat, center_lng = zone_row.center_lng,
      corridor_radius_km = zone_row.corridor_radius_km, description = zone_row.description,
      is_published = zone_row.is_published
  where id = p_zone_id
  returning * into zone_row;

  return to_jsonb(zone_row);
end;
$$;

create or replace function public.delete_admin_zone(
  p_zone_id uuid,
  p_pin_mode text default 'unassign',
  p_target_zone_id uuid default null,
  p_expected_pin_count bigint default null,
  p_confirm_slug text default null
)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  zone_slug text;
  pin_count bigint;
  affected_count bigint;
  photo_keys text[] := array[]::text[];
begin
  if p_pin_mode is null or p_pin_mode not in ('unassign', 'reassign', 'delete_pins') then
    raise exception 'Invalid pin handling mode' using errcode = '22023';
  end if;

  -- Lock both zones in the same order for concurrent reassignments.
  perform id from public.zones
  where id = p_zone_id or (p_pin_mode = 'reassign' and id = p_target_zone_id)
  order by id for update;

  select slug into zone_slug from public.zones where id = p_zone_id;
  if not found then return jsonb_build_object('error', 'ZONE_NOT_FOUND'); end if;

  if p_pin_mode = 'reassign' and (p_target_zone_id = p_zone_id or not exists (
    select 1 from public.zones where id = p_target_zone_id
  )) then
    return jsonb_build_object('error', 'INVALID_TARGET');
  end if;

  select count(*) into pin_count from public.pins where zone_id = p_zone_id;
  if p_expected_pin_count is not null and pin_count <> p_expected_pin_count then
    return jsonb_build_object('error', 'PIN_COUNT_CHANGED');
  end if;

  if p_pin_mode = 'delete_pins' then
    if p_confirm_slug is distinct from zone_slug or p_expected_pin_count is null then
      return jsonb_build_object('error', 'CONFIRM_DELETE_PINS');
    end if;

    -- pin_votes are removed by their ON DELETE CASCADE foreign key.
    with removed as (
      delete from public.pins where zone_id = p_zone_id returning photo_url
    )
    select count(*), coalesce(array_agg(distinct photo_url order by photo_url)
      filter (where photo_url ~ '^[0-9a-f]{64}[.]webp$'), array[]::text[])
    into affected_count, photo_keys from removed;

    -- Legacy inline photos are gone with the rows. Return only unreferenced bucket keys.
    photo_keys := array(select key from unnest(photo_keys) as keys(key)
      where not exists (select 1 from public.pins where photo_url = key));
  else
    update public.pins set zone_id = case when p_pin_mode = 'reassign' then p_target_zone_id end
    where zone_id = p_zone_id;
    get diagnostics affected_count = row_count;
  end if;

  delete from public.zones where id = p_zone_id;
  return jsonb_build_object('affectedCount', affected_count, 'photoKeys', photo_keys);
end;
$$;

revoke execute on function public.require_published_pin_zone(), public.list_admin_zones(),
  public.update_admin_zone(uuid, jsonb), public.delete_admin_zone(uuid, text, uuid, bigint, text)
  from public, anon, authenticated;
grant execute on function public.list_admin_zones(), public.update_admin_zone(uuid, jsonb),
  public.delete_admin_zone(uuid, text, uuid, bigint, text) to service_role;
grant update, delete on public.zones to service_role;
grant delete on public.pins to service_role;

commit;
