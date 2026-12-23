-- Publish the zone and attach eligible reports in one transaction.
create or replace function public.publish_zone(p_zone jsonb, p_report_ids uuid[])
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  zone_row public.zones;
  assigned_count integer;
begin
  insert into public.zones (
    slug, name, state, mode, center_lat, center_lng, default_zoom, corridor_radius_km, description
  )
  select slug, name, state, mode, center_lat, center_lng, default_zoom, corridor_radius_km, description
  from jsonb_populate_record(null::public.zones, p_zone)
  on conflict (slug) do nothing
  returning * into zone_row;

  if not found then return null; end if;

  -- Match the map's Haversine radius check, including its boundary tolerance.
  update public.pins as pin
  set zone_id = zone_row.id
  where pin.id = any(p_report_ids)
    and pin.zone_id is null
    and pin.status = 'active'
    and pin.expires_at > clock_timestamp()
    and 2 * 6371 * asin(sqrt(least(1.0,
      sin(radians(pin.lat - zone_row.center_lat) / 2) ^ 2
      + cos(radians(zone_row.center_lat)) * cos(radians(pin.lat))
        * sin(radians(pin.lng - zone_row.center_lng) / 2) ^ 2
    ))) <= zone_row.corridor_radius_km + 1e-9;
  get diagnostics assigned_count = row_count;

  return jsonb_build_object('zone', to_jsonb(zone_row), 'assignedCount', assigned_count);
end;
$$;

revoke execute on function public.publish_zone(jsonb, uuid[]) from public, anon, authenticated;
grant execute on function public.publish_zone(jsonb, uuid[]) to service_role;
grant insert on public.zones to service_role;
