 # Aras Air

Mobile-first Progressive Web App (PWA) for street-level flood updates, *lorong* detour notes, and offline survival across Malaysia. Designed for zero-login link sharing (`/zone/[slug]`) in Facebook and WhatsApp groups.

## Local Development

Use Node.js 20.9 or later for server-side photo processing.

```bash
cp .env.example .env.local
pnpm install
pnpm dev
```

Open `http://localhost:3000` (defaults to `shah-alam-sri-muda` in Flash mode). Switch to Monsoon mode to open `kelantan-pasir-mas`.

## Admin access

Set `ADMIN_PASSWORD` to a unique password of at least 16 characters. In production, also set the server-only `ADMIN_SESSION_SECRET` to 64 hexadecimal characters generated with `openssl rand -hex 32`. Use the same secret across all instances serving the deployment. Production admin access requires HTTPS and a valid signing secret. Local development can leave the secret blank to use the admin password for signing. A malformed secret disables admin access in any environment.

Restart or redeploy after changing either setting, then open `/admin` and sign in again. Signed sessions last eight hours across instances and restarts. Changing either credential invalidates existing sessions. Signing out clears the cookie in the current browser.

Use **Zone suggestions** to review the pins behind a suggestion, or choose **Start zone** under **Reports outside zones** to begin from any report. Adjust the area, choose which active reports to include, and publish the zone. **New zone** publishes an area directly. Dismissing a suggestion keeps its reports on the public map.

For Supabase, apply the [zone publishing migration](supabase/migrations/20261223000400_publish_zone.sql) after the pin API migration and before deploying the app. It enables **New zone**, **Start zone**, and `POST /api/zones`. Automatic suggestions are available with the local data provider.

Apply the [zone management migration](supabase/migrations/20261223000500_manage_zones.sql) after the previous migrations and before deploying this version with Supabase. **Manage zones** lets signed-in admins edit details, change the slug explicitly, archive or republish, and see pin counts across all statuses. Archiving keeps report assignments and removes the zone from the public map directory and new-report routing.

Zone deletion defaults to unassigning pins. It can move them to another zone or permanently delete them and their votes. Permanent pin deletion requires typing the zone slug. The database checks the confirmed pin count and applies all row changes in one transaction. The result lists unreferenced `pin-photos` keys, which are eligible for daily cleanup once the objects are over 24 hours old.

## Verification Commands

```bash
pnpm typecheck
pnpm lint
pnpm build
pnpm start
```

## Key Routes

- `/` - Default map-first dispatch board (`shah-alam-sri-muda`)
- `/zone/shah-alam-sri-muda` - Seeded Flash mode corridor (Selangor)
- `/zone/kelantan-pasir-mas` - Seeded Monsoon mode corridor (Kelantan)
- `/zone/[slug]` - Shareable SSR route with Open Graph metadata
- `/admin` - Password-protected zone administration
- `/api/og?slug=[slug]` - Dynamic `1200x630` dispatch board OG card image
- `/api/zones` & `/api/zones/[slug]` - Zone directory and payload endpoints
- `/api/pins` & `/api/pins/[id]/vote` - Idempotent reports and confirm, clear, and flag votes
- `/api/pins/[id]/photo` - Field photo for a visible report

## Privacy contact and usage analytics

The public header links to `/privacy`, where visitors can opt in to usage analytics, turn it off, or send a privacy request. The signed-in dashboard has **Analytics** at `/admin?tab=usage` and **Privacy requests** at `/admin?tab=privacy`. The privacy inbox supports review and displays a reply address when the visitor supplies one. Replies are sent manually by the operator.

A new online map open from a consenting browser contributes one open. A page reload, history restore, or navigation within the same loaded app does not add to that count. The hourly chart uses Malaysia time. Daily, seven-day, and thirty-day totals deduplicate by browser profile across the entire period. Different browsers and profiles can count separately. The dashboard covers recorded opens by opted-in browsers from the day collection starts.

For the Tokyo Supabase deployment, apply the [privacy and usage migration](supabase/migrations/20261226000300_privacy_and_usage.sql) after the earlier migrations. Keep `ARAS_AIR_PRIVACY_ENABLED=false` while configuring the deployment. Set `ARAS_AIR_PRIVACY_OPERATOR` to the operator name for the public notice, configure admin access, the server-side Supabase key, `RATE_LIMIT_SALT`, the trusted `RATE_LIMIT_IP_HEADER`, and `CRON_SECRET`. Verify the Tokyo function configuration and the authenticated `/api/cron/cleanup-privacy` job before enabling collection in production. Vercel schedules cleanup daily at 16:00 UTC (00:00 Malaysia time). Set `ARAS_AIR_PRIVACY_ENABLED=true` and redeploy when ready.

Review the notice and confirm the hosting providers, transfer destinations and retention settings before launch. Keep the notice version and records of the processors and transfer basis for the deployment. Increment `PRIVACY_NOTICE_VERSION` for a material change in analytics processing so browsers are asked for fresh consent. The cleanup job removes opens outside the latest 30 Malaysian calendar days, inactive consent records without retained opens after 30 days, privacy requests after 90 days and expired privacy submission rate-limit records. Pausing new submissions leaves the inbox and cleanup available. [Malaysian cross-border transfer guidance](https://www.pdp.gov.my/en/akta/personal-data-protection-guidelines-on-cross-border-transfer-of-personal-data-cbpdt/)

## Supabase pin API

For a fresh database, apply `supabase/schema.sql` first. Then apply the [pin API migration](supabase/migrations/20261223000100_harden_pin_api.sql) before deploying the application. An empty zone table supports posting in Nearby reports. To enable the two default corridors, apply the [default-zone migration](supabase/migrations/20261223000200_seed_default_zones.sql) with a database role that can insert zones. It keeps any existing zones with the same slugs.

Set `DATA_PROVIDER=supabase`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, and a persistent random `RATE_LIMIT_SALT` in the server environment. The URL and server key must come from the project where the migrations were applied. The server accepts `NEXT_PUBLIC_SUPABASE_URL` when `SUPABASE_URL` is unset. When `DATA_PROVIDER` is unset, a configured Supabase URL or server key selects Supabase. Set `DATA_PROVIDER=local` to use the JSON store explicitly. Restart the server after changing the environment. [Supabase API key documentation](https://supabase.com/docs/guides/getting-started/api-keys)

Set `RATE_LIMIT_IP_HEADER` to a header your ingress overwrites with one client IP. Route all production requests through that ingress. Requests with a missing or invalid address share one actor. Clients behind the same IP share their vote identity and rate limits. The database stores only the keyed hash.

Flash pins expire after 3 hours and Monsoon pins after 18 hours. The rolling one-minute limits per actor are 120 reads, 4 creates, and 15 vote requests. Retries count against these limits. The RPC prunes expired events for the current actor and bucket. To also remove events from inactive actors, schedule `DELETE FROM public.rate_limit_events WHERE created_at < now() - interval '1 day';` as a database maintenance job.

### App feedback

Apply the [app feedback migration](supabase/migrations/20261226000100_app_feedback.sql) before deploying this version with Supabase. The Feedback button in the public header sends a category, the current screen name, and any written details to the signed-in admin dashboard at `/admin?tab=feedback`. Admins can filter submissions, review recurring problems, change status, and save a private note. Submissions and notes are restricted to the server-side service role. The existing ingress rate limit allows four feedback submissions per minute per actor in a separate bucket. For local development, submissions and reviews use the configured JSON store.

### Field photos

Apply the [photo storage migration](supabase/migrations/20261223000300_pin_photo_storage.sql) after the pin API migration. It creates the private `pin-photos` bucket with a 1,500,000-byte file limit, allows `image/webp`, and blocks direct `anon` and `authenticated` access to the bucket. The app uses the existing server-only `SUPABASE_SERVICE_ROLE_KEY` for uploads and downloads. Keep the project's global Storage limit at or above the bucket limit. Direct PostgREST readers of `public.pins` must select named non-photo columns. [Supabase Storage access control](https://supabase.com/docs/guides/storage/security/access-control) · [Supabase upload limits](https://supabase.com/docs/guides/storage/uploads/file-limits)

The browser compresses photos and submits them with `POST /api/pins`, including when it replays an existing IndexedDB entry. The server verifies base64, JPEG or WebP magic bytes, image decoding, and the 1.5 MB decoded size limit. It applies orientation and encodes a WebP image stripped of EXIF, GPS, and other source metadata. The database stores the private object path in `photo_url` and the stored size in `photo_bytes`. Identical retries reuse an already published report. Before the report is saved, identical uploads in the same UTC hour reuse the same object. Upload and transient post failures stay queued on the device with an error and can be retried using **Sync now**. [Sharp output options](https://sharp.pixelplumbing.com/api-output/)

Apply the [photo loading migration](supabase/migrations/20261223000600_pin_photo_loading.sql) before deploying this version of the app. It adds the generated photo presence flag and the service-role-only photo lookup. Map, list, and offline corridor payloads include `hasPhoto` for published reports and omit the photo reference and bytes. Report details load the photo on demand for pins with a photo or an unknown flag. Queued reports and the author's newly published report can show a local preview. The photo route sanitizes legacy inline photos when it serves them. Local development with `DATA_PROVIDER=local` keeps sanitized photos in the local JSON store.

### Photo retention

The photo route stops serving hidden or expired reports immediately. Apply the [photo cleanup migration](supabase/migrations/20261226000200_cleanup_pin_photos.sql), set a random `CRON_SECRET` in Vercel's Production environment, and deploy. Vercel calls `GET /api/cron/cleanup-photos` with that secret once daily during the 03:00 UTC hour on Hobby.

The job uses the Storage API to delete photos for reports that expired more than 14 days ago and unreferenced objects that were created more than 24 hours ago. It clears the expired report's photo fields after confirming the object is absent. Failed deletions can be retried on the next run. Legacy inline data URLs require a separate retention operation. Keep Storage object versioning disabled on `pin-photos` so deletion reclaims the underlying bytes. [Supabase Storage schema](https://supabase.com/docs/guides/storage/schema/design) · [Vercel cron jobs](https://vercel.com/docs/schedules/cron-jobs/manage-cron-jobs)

### Curl smoke test

Use Bash and `jq` against a disposable Supabase-backed instance. For this test, run Next.js locally with `RATE_LIMIT_IP_HEADER=x-aras-test-ip` to simulate different ingress addresses.

```bash
base=http://localhost:3000
key="pin-smoke-$(date +%s)"
pin=$(curl -fsS "$base/api/pins" -H 'Content-Type: application/json' \
  -H 'X-Aras-Test-IP: 192.0.2.100' \
  -d "{\"zoneSlug\":null,\"mode\":\"flash\",\"category\":\"flood_ankle\",\"title\":\"Smoke test flood\",\"streetName\":\"Smoke Test Road\",\"lat\":3,\"lng\":101,\"idempotencyKey\":\"$key\"}" \
  | jq -er '.pin.id')

vote() {
  curl -sS "$base/api/pins/$pin/vote" -H 'Content-Type: application/json' \
    -H "X-Aras-Test-IP: 192.0.2.$1" \
    -d "{\"action\":\"$2\",\"idempotencyKey\":\"$3\"}" "${@:4}"
}

# The replay and the new key from the same voter both deduplicate.
vote 100 confirm confirm-smoke | jq '{deduplicated, count: .pin.confirmCount}'
vote 100 confirm confirm-smoke | jq '{deduplicated, count: .pin.confirmCount}'
vote 100 confirm confirm-other | jq '{deduplicated, count: .pin.confirmCount}'

# A fresh actor receives 429 and Retry-After on request 16.
for i in {1..16}; do vote 101 confirm "burst-$i" -i; echo; done

# The fifth distinct flag reports hidden. The public feed no longer includes the pin.
for i in {1..5}; do vote "$i" flag "flag-$i" | jq '.pin | {status, flagCount}'; done
curl -fsS "$base/api/pins" -H 'X-Aras-Test-IP: 192.0.2.100' \
  | jq -e --arg pin "$pin" 'all(.pins[]; .id != $pin)'
```

## Documentation

- Architecture, folder tree, schema notes, and production TODOs: `docs/ARCHITECTURE.md`
- PostgreSQL / Supabase schema: `supabase/schema.sql`
- Pre-post mobile/FB/WhatsApp verification: `docs/FB_GROUP_TEST_CHECKLIST.md`
