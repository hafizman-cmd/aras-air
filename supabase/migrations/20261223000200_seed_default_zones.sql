-- The report UI needs a zone to open the map. Seed corridors without sample reports.
insert into public.zones (
  slug, name, state, mode, center_lat, center_lng, default_zoom,
  corridor_radius_km, description, is_seeded
)
values
  (
    'shah-alam-sri-muda', 'Taman Sri Muda, Shah Alam', 'Selangor', 'flash',
    3.0286, 101.5396, 15, 2.0,
    'Seksyen 25 urban flash-flood corridor covering Persiaran Budiman, Jalan Makmur, and Sungai Klang bund access.',
    true
  ),
  (
    'kelantan-pasir-mas', 'Pasir Mas / Rantau Panjang', 'Kelantan', 'monsoon',
    6.0285, 102.0495, 12, 8.0,
    'Sungai Golok monsoon basin covering FT3 corridor, Kg. Gual Tinggi, boat staging points, and PPS intake updates.',
    true
  )
on conflict (slug) do nothing;
