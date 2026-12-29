# Aras Air architecture

## Reports

Initial expiry options in `src/lib/categories.ts` are 2, 3 or 4 hours for Flash and 3, 12, 18 or 24 hours for Monsoon. The modes share the same report types, with optional water depth and road access.

New road closure reports use the existing `road_closed` category. Supabase and the API also accept `road_cut_off` for existing pins and queued submissions. Both values use the same label, filter, and summary count.

Shared `/report/[id]` links resolve the public record by ID, including reports outside published zones. They preserve the recent-report window and show an expiry message for older links. Hidden reports and reports in archived zones are unavailable through these links.

## Persistence

Server pages and API handlers select a cached repository through `src/lib/repo/index.ts`. Check the `DataRepository` contract in `types.ts` alongside both adapters when changing behavior.

- `local-store.ts` seeds a missing store and defaults to `.data/aras-air-store.json` (override with `LOCAL_STORE_PATH`). Writes can fall back to memory.
- `supabase-adapter.ts` uses the [schema and migrations](SUPABASE.md). Both providers support publishing and [managing zones](ADMIN.md#zone-management). Automatic suggestions are local only.
- Map and list responses expose `hasPhoto`. Fetch private photos through the [photo endpoint](SUPABASE.md#field-photos). The offline queue retains the compressed photo until publication.

## Offline and sync

- `public/sw.js` precaches the shell and seeded corridors. API GETs generally use network first. Admin pages, pin photos, nearby queries and OG cards bypass worker caching. Find cache names in the worker.
- Public OpenStreetMap tiles use the browser HTTP cache. Explicit offline tile downloads require `NEXT_PUBLIC_OFFLINE_TILES=true` and a non-OSM host that permits downloads. Reports can be saved separately.
- `src/lib/offline/db.ts` stores emergency contacts, zone snapshots and a queue with unique idempotency keys. Background Sync signals open clients to replay the queue.
- `sync-manager.ts` reuses keys on retries. Votes also deduplicate by pin, voter and action. Vote 404/409 responses end replay for that item. Network failures, 5xx, 408 and 429 stay pending. Other HTTP 4xx errors mark items failed.

## Report refresh

Visible tabs refresh board data every 30 seconds. Hidden tabs stop polling and refresh when shown again. The zone and pins endpoints expose repository-read duration via `Server-Timing`. Use the [polling check](FB_GROUP_TEST_CHECKLIST.md#automated-checks) to measure request and response costs with representative report data.

## Deployment checks

- **Distributed Rate Limiting**: The Supabase pin routes share a PostgreSQL rate limiter. Other routes that use the in-memory limiter need a shared backend for multi-instance deployments.
- **Tile Hosting**: Replace `NEXT_PUBLIC_TILE_URL` (`tile.openstreetmap.org`) with a dedicated tile server or commercial raster provider (e.g. Protomaps/PMTiles, MapTiler, or Stadia) before viral FB group sharing to respect OSM tile usage policy.
- **Cron Expiry**: Schedule `select public.expire_stale_pins();` every 5 minutes in Supabase `pg_cron` (UI already computes expiry live regardless).
- **Canonical Domain**: Set `NEXT_PUBLIC_APP_URL` to your HTTPS production domain so `og:image`, `og:url`, and copied FB/WA summaries emit valid public links.
