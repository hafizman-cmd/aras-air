-- Keep object reads and writes behind the app's service-role API.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('pin-photos', 'pin-photos', false, 1500000, array['image/webp'])
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- A restrictive policy also protects this bucket from permissive policies shared by other buckets.
drop policy if exists "pin_photos_server_only" on storage.objects;
create policy "pin_photos_server_only" on storage.objects
  as restrictive for all to anon, authenticated
  using (bucket_id <> 'pin-photos')
  with check (bucket_id <> 'pin-photos');

comment on column public.pins.photo_url is
  'Object path in the private pin-photos bucket. Legacy rows may contain an inline image data URL.';

-- Keep legacy originals behind the photo route so all downloads have metadata stripped.
-- Named non-photo columns retain the existing public row-level read policy.
revoke select on public.pins from public, anon, authenticated;
revoke select (photo_url) on public.pins from public, anon, authenticated;
grant select (
  id, zone_id, mode, category, title, street_name, note, detour_note, depth_cm, passability,
  lat, lng, reporter_label, photo_bytes, ttl_minutes, expires_at, status, confirm_count,
  cleared_count, flag_count, last_confirmed_at, idempotency_key, source_hash, created_at, updated_at
) on public.pins to anon, authenticated;
