# Aras Air - FB Group & WhatsApp Pre-Post Test Checklist

Complete these checks on a real mobile device (Android Chrome and/or iOS Safari) over HTTPS before posting `/zone/[slug]` links in Malaysian Facebook or WhatsApp groups.

## 1. Install & App Shell Offline Test
- [ ] Open `/zone/shah-alam-sri-muda` on mobile browser over normal data.
- [ ] Confirm map tiles load, bottom sheet renders active pins, and zero console errors appear.
- [ ] Open `DevTools -> Application -> Service Workers` (desktop) and confirm `/sw.js` is `activated and is running`.
- [ ] Add to Home Screen / Install PWA; launch from home screen and verify standalone full-viewport layout without horizontal scroll.

## 2. Corridor Snapshot & Map Fallback Test
- [ ] Open `ZONES` tab inside the bottom sheet.
- [ ] Tap `SAVE FOR OFFLINE`.
- [ ] Confirm tile caching counter progresses and displays `SAVED`, `TILES`, and `SIZE`.
- [ ] Enable **Airplane Mode** on the phone.
- [ ] Reload `/zone/shah-alam-sri-muda` (and try `/zone/kelantan-pasir-mas` if previously visited).
- [ ] Confirm the app shell opens, cached pins display, emergency numbers (`999` tab) open cleanly, and uncached distant tiles show the muted grid fallback banner instead of broken image boxes.

## 3. Airplane-Mode Queueing & Dedupe Sync Test
- [ ] Keep **Airplane Mode ON**.
- [ ] Confirm the red hairline banner reads `OFFLINE MODE`.
- [ ] Tap `REPORT`, tap the map to set a crosshair coordinate, pick `Flood (Knee)`, fill Street + Headline, attach a phone photo, and verify compression readout (`MB -> KB`).
- [ ] Submit the report. Verify:
  - Toast confirms it queued in IndexedDB.
  - Pin appears immediately on the map with a dashed border (`FLD-K*`) and `QUEUED` badge in the list.
  - Top banner increments to `1 QUEUED`.
- [ ] Tap an existing server-synced pin and tap `STILL ACTIVE` or `MARK CLEARED`. Verify banner increments to `2 QUEUED`.
- [ ] Turn **Airplane Mode OFF** (restore data/Wi-Fi).
- [ ] Verify auto-sync triggers within seconds (or tap `SYNC NOW`):
  - Queue counter drops to `0`.
  - Reload the page and confirm the new pin persists **exactly once** (no duplicates).
  - Verify vote count incremented by **exactly 1**.

## 4. TTL Expiry & Spam Guardrail Test
- [ ] On `/zone/shah-alam-sri-muda`, verify the seeded expired sample (`Jalan Bersatu 25/9`) renders with dashed border, muted ink, and `EXPIRED` badge.
- [ ] Confirm the expiring-soon sample (`Jalan Ria 25/62`) displays remaining time in hazard red (`EXP <30M`).
- [ ] Submit a new pin and immediately tap `REPORT` again. Verify the client cooldown button displays `COOLDOWN (30S)`.
- [ ] Attempt to drop a second pin within 40m of an active pin of the same category. Verify the duplicate proximity warning appears.

## 5. Meta (Facebook) & WhatsApp Link Preview Test
- [ ] Confirm `NEXT_PUBLIC_APP_URL` is set to your public `https://` production URL (localhost URLs cannot be scraped by Meta or WhatsApp).
- [ ] Verify `/api/og?slug=shah-alam-sri-muda` returns HTTP 200 with `Content-Type: image/png` and dimensions `1200x630`.
- [ ] Verify `/api/og?slug=kelantan-pasir-mas` renders `MONSOON MODE`, active counts, and disclaimer footer with zero emojis.
- [ ] Open the Meta Sharing Debugger (`https://developers.facebook.com/tools/debug/`), paste `https://<your-domain>/zone/shah-alam-sri-muda`, and tap **Scrape Again**.
- [ ] Verify:
  - `og:title` reads `[FLASH] Taman Sri Muda, Shah Alam (Selangor) - Flood Board`
  - `og:description` includes `Active`, `High-risk`, `Cleared`, MYT timestamp, and safety disclaimer
  - `og:image` displays the crisp dispatch board card without cropping
- [ ] Paste the link into a private WhatsApp chat ("Message Yourself") and verify title, description, and thumbnail appear before sharing to public groups.
- [ ] Tap `COPY WA/FB` inside the app, paste into a draft message, and verify plain-text formatting, MYT timestamp, emergency numbers, disclaimer, and canonical `/zone/[slug]` URL (zero emojis).

## 6. Operational Safety & Privacy Check
- [ ] Confirm no login wall, email, phone number, or IC field appears anywhere in the UI.
- [ ] Confirm uploaded photos have EXIF/GPS metadata stripped after canvas re-encoding.
- [ ] Confirm disclaimer text referencing PDRM, BOMBA, NADMA, and JPS is visible in the bottom sheet footer, emergency panel, OG card, and copied summary.
