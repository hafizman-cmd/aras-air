# Aras Air - Architecture & Schema Overview

Aras Air is a mobile-first Progressive Web App (PWA) for Malaysia designed as a zero-login civic flood dispatch board. Flash reports expire after 2, 3 or 4 hours. Monsoon reports expire after 3, 12, 18 or 24 hours. The modes share the same report types, with optional water depth and road access.

New road closure reports use the existing `road_closed` category. Supabase and the API also accept `road_cut_off` for existing pins and queued submissions. Both values use the same label, filter, and summary count.

## Folder Structure

```text
ArasAir/
  .env.example
  next.config.ts
  package.json
  postcss.config.mjs
  tsconfig.json
  docs/
    ARCHITECTURE.md
    FB_GROUP_TEST_CHECKLIST.md
  supabase/
    schema.sql
  public/
    manifest.webmanifest
    sw.js
    icons/
      icon-mark.svg
      icon-192.png
      icon-512.png
      icon-maskable-512.png
  src/
    app/
      globals.css
      layout.tsx
      page.tsx
      not-found.tsx
      zone/[slug]/page.tsx
      api/
        zones/route.ts
        zones/[slug]/route.ts
        pins/route.ts
        pins/[id]/vote/route.ts
        og/route.tsx
    components/
      ArasAirApp.tsx
      BottomSheet.tsx
      CorridorOfflineCard.tsx
      EmergencyPanel.tsx
      FloodMap.tsx
      OfflineBanner.tsx
      PinDetailPanel.tsx
      PinList.tsx
      PwaRegistrar.tsx
      ReportComposer.tsx
      TopBar.tsx
      ZoneManagerPanel.tsx
    lib/
      categories.ts
      constants.ts
      geo.ts
      seed.ts
      share.ts
      time.ts
      types.ts
      guardrails/
        rate-limit.ts
        validation.ts
      media/
        compress.ts
      offline/
        corridor-cache.ts
        db.ts
        sync-manager.ts
      repo/
        index.ts
        local-store.ts
        supabase-adapter.ts
        types.ts
```

## Offline & Sync Architecture

1. **Service Worker (`public/sw.js`)**:
   - `aras-air-shell-v1`: app shell, `/`, seeded `/zone/*` routes, icons, manifest, static JS/CSS.
   - `aras-air-api-v1`: network-first cache for JSON API routes. The field-photo endpoint bypasses it.
   - `aras-air-tiles-v1`: cache-first bucket for OpenStreetMap raster tiles, populated opportunistically while browsing and explicitly by **Save for Offline**.
   - `sync` event listener posts `ARAS_AIR_TRIGGER_SYNC` to open clients when Background Sync fires.

2. **IndexedDB (`src/lib/offline/db.ts`)**:
   - `pending_queue`: queued `create_pin` and `vote_pin` mutations indexed by `idempotencyKey` (unique) and `status`.
   - `cached_zones`: corridor snapshots containing `zone`, `pins`, `savedAt`, `tileCount`, and `approxBytes`.
   - `emergency_cache`: BOMBA 999, PDRM 999, APM/NADMA 03-8064 2400, and JPS Public InfoBanjir 1800-88-8884.

3. **Retry & Dedupe (`src/lib/offline/sync-manager.ts`)**:
   - Uses client-generated UUID `idempotencyKey` on every pin and vote.
   - Report retries reuse the original pin through its unique idempotency key. Votes deduplicate by pin and key, and by pin, voter, and action.
   - Network errors, 5xx responses, and 429 responses stay `pending`. Permanent 4xx validation errors are marked `failed`.

## Repository Pattern

UI and API routes depend only on `DataRepository` (`src/lib/repo/types.ts`).

- Default: `LocalRepository` (`src/lib/repo/local-store.ts`) persists to `.data/aras-air-store.json` (and keeps operating from memory if the filesystem is read-only).
- Production: `SupabaseRepository` (`src/lib/repo/supabase-adapter.ts`) matches `supabase/schema.sql`.

Field photos live in a private Supabase Storage bucket and are served through the report photo endpoint. Map and list queries omit the photo columns. The IndexedDB submission queue keeps the compressed photo until the report publishes. See [field-photo setup and retention](../README.md#field-photos).

## Production TODOs

1. **Database**: Apply `supabase/schema.sql` and the pin API migration for Supabase pin persistence and voting. Zone administration and suggestion workflows still need Supabase implementations.
2. **Distributed Rate Limiting**: The Supabase pin routes share a PostgreSQL rate limiter. Other routes that use the in-memory limiter need a shared backend for multi-instance deployments.
3. **Tile Hosting**: Replace `NEXT_PUBLIC_TILE_URL` (`tile.openstreetmap.org`) with a dedicated tile server or commercial raster provider (e.g. Protomaps/PMTiles, MapTiler, or Stadia) before viral FB group sharing to respect OSM tile usage policy.
4. **Cron Expiry**: Schedule `select public.expire_stale_pins();` every 5 minutes in Supabase `pg_cron` (UI already computes expiry live regardless).
5. **Canonical Domain**: Set `NEXT_PUBLIC_APP_URL` to your HTTPS production domain so `og:image`, `og:url`, and copied FB/WA summaries emit valid public links.
