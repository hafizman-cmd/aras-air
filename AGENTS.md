# Aras Air

- Next.js App Router. Run `pnpm dev`, check with `pnpm typecheck` and `pnpm lint`, then `pnpm build` for production changes. No test script. See [README](README.md#documentation) for task-specific checks.
- For isolated work set `DATA_PROVIDER=local`. Supabase credentials can select a remote store automatically.
- Map state lives in `src/components/ArasAirApp.tsx`, Leaflet rendering in `FloodMap.tsx`. Search by symbol or UI text within `src` before opening large files. Check `src/lib/malay-messages.ts` for copy changes.
- For pin or vote changes check `src/app/api/pins`, both adapters in `src/lib/repo` and [offline replay](docs/ARCHITECTURE.md#offline-and-sync). Preserve idempotency across retries.
