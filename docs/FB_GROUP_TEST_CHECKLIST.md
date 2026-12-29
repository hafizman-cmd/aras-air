# Aras Air - FB Group & WhatsApp Pre-Post Test Checklist

Use English for the example labels and a disposable deployment for submissions. Complete these checks on a real mobile device (Android Chrome and/or iOS Safari) over HTTPS before posting `/zone/[slug]` links in Malaysian Facebook or WhatsApp groups.

## 1. Install & App Shell Offline Test
- [ ] Open `/zone/shah-alam-sri-muda` on mobile browser over normal data.
- [ ] Confirm map tiles load, bottom sheet renders active pins, and zero console errors appear.
- [ ] Open `DevTools -> Application -> Service Workers` (desktop) and confirm `/sw.js` is `activated and is running`.
- [ ] Add to Home Screen / Install PWA; launch from home screen and verify standalone full-viewport layout without horizontal scroll.

## 2. Corridor Snapshot & Map Fallback Test
- [ ] Open **Offline snapshot** in a seeded zone. Choose **Save reports** and check the saved time.
- [ ] With [offline tiles enabled](ARCHITECTURE.md#offline-and-sync), use **Save for offline** instead. Check progress, tile count and size. Verify partial saves identify missing tiles.
- [ ] Enable airplane mode and reload the saved zone. Confirm cached reports and emergency numbers remain available. Expect street maps only where tiles are available. Verify the fallback for missing tiles.

## 3. Airplane-Mode Queueing & Dedupe Sync Test
- [ ] Start with an empty queue and confirm the offline banner explains reconnection.
- [ ] Report knee-deep flooding. Confirm the pin location, enter a street name and attach a test image under **Additional details and photo**. Check the preview.
- [ ] Submit and check the pin appears locally, the detail shows **Queued for sync**, and the banner counts one queued item.
- [ ] On a different active, synced report with no prior vote from this actor, choose **Still active** or **Suggest clearing**. Verify two items are queued. A clearing suggestion needs moderator review.
- [ ] Turn **Airplane Mode OFF** (restore data/Wi-Fi).
- [ ] Verify auto-sync triggers within seconds (or tap `Sync now`):
  - Queue counter drops to `0`.
  - Reload the page and confirm the new pin persists **exactly once** (no duplicates).
  - Verify vote count incremented by **exactly 1**.

## 4. TTL Expiry & Spam Guardrail Test
- [ ] Use fresh local seeds or controlled test reports. Check a recently expired report in the recent reports list and confirm it is absent from the map.
- [ ] Check the remaining time and warning style for a report expiring within 30 minutes.
- [ ] Submit a report and immediately reopen the form. Confirm the submit button counts down from the 30-second cooldown.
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
- [ ] Tap `Copy FB/WA summary` inside the app, paste into a draft message, and verify plain-text formatting, MYT timestamp, emergency numbers, disclaimer, and canonical `/zone/[slug]` URL (zero emojis).

## 6. Operational Safety & Privacy Check
- [ ] Confirm no login wall, email, phone number, or IC field appears in the public reporting flow.
- [ ] Confirm uploaded photos have EXIF/GPS metadata stripped in the server-served image.
- [ ] Confirm disclaimer text referencing PDRM, BOMBA, NADMA, and JPS is visible in the bottom sheet footer, emergency panel, OG card, and copied summary.
