# Aras Air

Mobile-first Progressive Web App (PWA) for street-level flood updates, *lorong* detour notes, and offline survival across Malaysia. Designed for zero-login link sharing (`/zone/[slug]`) in Facebook and WhatsApp groups.

## Local Development

Use Node.js 20.9 or later for server-side photo processing.

```bash
cp -n .env.example .env.local  # Bash, keep existing settings
pnpm install
pnpm dev
```

Open `http://localhost:3000`. For isolated development set `DATA_PROVIDER=local` in `.env.local` before starting. A Supabase URL or service key can otherwise select Supabase automatically.

## Verification Commands

```bash
pnpm typecheck
pnpm lint
pnpm build
pnpm start  # serve the production build
```

## Key Routes

- `/` - Malaysia overview, or use `/?zone=<slug>` for a published zone
- `/zone/shah-alam-sri-muda` - Seeded Flash mode corridor (Selangor)
- `/zone/kelantan-pasir-mas` - Seeded Monsoon mode corridor (Kelantan)
- `/zone/[slug]` - Shareable SSR route with Open Graph metadata
- `/report/[id]` - Shareable link that opens a report and shows its current status
- `/admin` - Password-protected zone administration
- `/api/og?slug=[slug]` - Dynamic `1200x630` dispatch board OG card image
- `/api/zones` & `/api/zones/[slug]` - Zone directory and payload endpoints
- `/api/pins` & `/api/pins/[id]/vote` - Idempotent reports and confirm, clear, and flag votes
- `/api/pins/[id]/photo` - Field photo for a visible report

## Documentation

- [Architecture and offline sync](docs/ARCHITECTURE.md)
- [Admin access, moderation and zone management](docs/ADMIN.md)
- [Supabase setup](docs/SUPABASE.md), [feedback](docs/SUPABASE.md#app-feedback), [field photos](docs/SUPABASE.md#field-photos), [retention](docs/SUPABASE.md#photo-retention) and [disposable smoke test](docs/SUPABASE.md#curl-smoke-test)
- [Database schema](supabase/schema.sql) and [migrations](supabase/migrations)
- [Offline replay and polling checks](docs/FB_GROUP_TEST_CHECKLIST.md#automated-checks)
- [Mobile, Facebook and WhatsApp checks](docs/FB_GROUP_TEST_CHECKLIST.md)
