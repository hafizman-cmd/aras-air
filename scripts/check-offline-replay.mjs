import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { chromium } from "playwright";
import sharp from "sharp";

const base = process.env.ARAS_TEST_BASE_URL;
assert(base, "Set ARAS_TEST_BASE_URL to a disposable Aras Air deployment.");
const slug = process.env.ARAS_TEST_ZONE ?? "shah-alam-sri-muda";
const zonePath = `/zone/${encodeURIComponent(slug)}`;
const zoneApi = `/api/zones/${encodeURIComponent(slug)}?recent=1`;
const origin = new URL(base).origin;
const label = randomUUID().slice(0, 8);

async function readJson(response) {
  if (!response.ok()) throw new Error(`HTTP ${response.status()} from ${response.url()}: ${(await response.text()).slice(0, 300)}`);
  return response.json();
}

function isBoardRequest(request) {
  const url = new URL(request.url());
  return request.method() === "GET" && (url.pathname === "/api/pins" || url.pathname === `/api/zones/${slug}`);
}

const browser = await chromium.launch({ channel: process.env.ARAS_TEST_BROWSER_CHANNEL || undefined });
try {
  const context = await browser.newContext({
    baseURL: base,
    serviceWorkers: "block",
    viewport: { width: 430, height: 900 },
    isMobile: true,
    hasTouch: true,
  });
  await context.addCookies([{ name: "aras-air-language", value: "en", url: origin }]);
  await context.route("**/*", (route) => {
    const url = new URL(route.request().url());
    return url.origin === origin ? route.continue() : route.abort();
  });
  await context.route("**/api/location-name", (route) => route.fulfill({ json: { name: "Jalan Replay" } }));
  await context.addInitScript(() => {
    Object.defineProperty(navigator, "share", { value: ({ url }) => { window.testSharedUrl = url; } });
  });

  const { zone } = await readJson(await context.request.get(zoneApi));
  const targetTitle = `Replay vote target ${label}`;
  const { pin: target } = await readJson(await context.request.post("/api/pins", {
    headers: { "X-Aras-Client": randomUUID() },
    data: {
      idempotencyKey: randomUUID(),
      zoneSlug: slug,
      mode: zone.mode,
      category: "fallen_tree",
      title: targetTitle,
      streetName: `Jalan Vote ${label}`,
      lat: zone.centerLat,
      lng: zone.centerLng,
      ttlMinutes: zone.mode === "flash" ? 120 : 180,
    },
  }));

  const page = await context.newPage();
  page.setDefaultTimeout(15_000);
  await page.clock.install();
  await page.goto(zonePath);
  await page.getByText("Reports updated at", { exact: false }).waitFor();
  await page.goto(`/report/${target.id}`);
  await page.getByRole("heading", { name: target.streetName }).waitFor();
  await page.getByRole("button", { name: "Share report" }).click();
  const sharedUrl = await page.evaluate(() => window.testSharedUrl);
  assert.equal(new URL(sharedUrl).pathname, `/report/${target.id}`);

  // Exercise the visibility pause without waiting a real polling interval.
  const setVisibility = (value) => page.evaluate((visibilityState) => {
    Object.defineProperty(document, "visibilityState", { configurable: true, value: visibilityState });
    document.dispatchEvent(new Event("visibilitychange"));
  }, value);
  let hiddenReads = 0;
  let hidden = false;
  page.on("request", (request) => { if (hidden && isBoardRequest(request)) hiddenReads++; });
  await setVisibility("hidden");
  hidden = true;
  await page.clock.fastForward(31_000);
  assert.equal(hiddenReads, 0, "The hidden tab polled report data");
  hidden = false;
  const zoneRefresh = page.waitForResponse((response) => response.url() === new URL(zoneApi, base).href && response.ok());
  const nearbyRefresh = page.waitForResponse((response) =>
    new URL(response.url()).pathname === "/api/pins" && isBoardRequest(response.request()) && response.ok()
  );
  await setVisibility("visible");
  await Promise.all([zoneRefresh, nearbyRefresh]);
  console.log("Shared report opened; both board reads paused while hidden and resumed on return.");

  // Queue a vote and a photo report through the normal UI while offline.
  await context.setOffline(true);
  await page.getByText("Offline", { exact: false }).first().waitFor();
  await page.getByRole("button", { name: `Still active (${target.confirmCount})` }).click();
  await page.getByRole("button", { name: "Report", exact: true }).click();
  await page.getByRole("button", { name: "Set on map", exact: true }).click();
  const map = page.locator(".leaflet-container").first();
  const mapBounds = await map.boundingBox();
  assert(mapBounds);
  await map.click({ position: { x: Math.round(mapBounds.width * 0.5), y: Math.round(mapBounds.height * 0.45) } });
  await page.getByRole("button", { name: "Use this location" }).click();
  await page.getByPlaceholder("e.g. Jalan Makmur 25/64").fill(`Jalan Replay ${label}`);
  const reportTitle = `Offline photo report ${label}`;
  await page.getByLabel("What happened?").fill(reportTitle);
  await page.getByText("Additional details and photo", { exact: true }).click();
  const photo = await sharp({ create: { width: 24, height: 24, channels: 3, background: "#39605e" } }).png().toBuffer();
  await page.locator('input[type="file"]:not([capture])').setInputFiles({
    name: "replay.png", mimeType: "image/png", buffer: photo,
  });
  await page.getByAltText("Attached photo").waitFor();
  await page.getByRole("button", { name: "Submit report", exact: true }).click();
  await page.getByText("Queued for sync", { exact: true }).waitFor();
  await page.locator(".connection-banner").getByText("2 queued", { exact: false }).waitFor();

  // Let both writes commit, then make their first replies fail at the browser boundary.
  const attempts = { report: [], vote: [] };
  const replayed = {};
  await page.route(/\/api\/pins(?:\/[^/]+\/vote)?$/, async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    const kind = route.request().url().endsWith("/vote") ? "vote" : "report";
    const keys = attempts[kind];
    keys.push(route.request().postDataJSON().idempotencyKey);
    const upstream = await route.fetch();
    const data = await upstream.json();
    if (!upstream.ok()) {
      return route.fulfill({ response: upstream, json: data });
    }
    if (keys.length === 1) {
      replayed[kind] = data.pin;
      return route.fulfill({ status: 503, json: { message: "Simulated loss of committed reply." } });
    }
    replayed[`${kind}Deduplicated`] = data.deduplicated;
    return route.fulfill({ response: upstream, json: data });
  });

  await context.setOffline(false);
  await page.getByRole("button", { name: "Sync now", exact: true }).waitFor();
  assert(replayed.report && replayed.vote, "Both first writes should commit before the retry");
  await page.getByRole("button", { name: "Sync now", exact: true }).click();
  await page.locator(".connection-banner").waitFor({ state: "hidden" });
  for (const [kind, keys] of Object.entries(attempts)) {
    assert.equal(keys.length, 2, `${kind} must be sent twice`);
    assert.equal(keys[0], keys[1], `${kind} must reuse the same key`);
    assert.equal(replayed[`${kind}Deduplicated`], true);
  }

  await page.reload();
  await page.locator(".connection-banner").waitFor({ state: "hidden" });
  const { pins } = await readJson(await context.request.get(zoneApi));
  assert.equal(pins.filter((pin) => pin.title === reportTitle).length, 1);
  assert.equal(pins.find((pin) => pin.id === target.id).confirmCount, target.confirmCount + 1);
  const image = await context.request.get(`/api/pins/${replayed.report.id}/photo`);
  assert(image.ok() && /^image\//.test(image.headers()["content-type"]), "Synced photo should be public");
  await page.goto(`/report/${replayed.report.id}`);
  await page.getByText(reportTitle, { exact: true }).waitFor();
  assert.equal(await page.getByText("Queued for sync", { exact: true }).count(), 0);
  console.log("Offline replay preserved the photo and committed exactly one report and one vote despite lost replies.");
} finally {
  await browser.close();
}
