import assert from "node:assert/strict";

const [base, slug = "shah-alam-sri-muda", tabCount = "40"] = process.argv.slice(2);
assert(base, "Usage: node scripts/measure-report-polling.mjs <disposable server URL> [slug] [tab count]");
const tabs = Number(tabCount);
assert(Number.isInteger(tabs) && tabs > 0 && tabs <= 100, "Use 1 to 100 tabs per burst.");

const zoneUrl = new URL(`/api/zones/${encodeURIComponent(slug)}?recent=1`, base);
const warmup = await fetch(zoneUrl);
assert(warmup.ok, `Cannot load zone: HTTP ${warmup.status}`);
const { zone } = await warmup.json();
const nearbyUrl = new URL("/api/pins", base);
nearbyUrl.search = new URLSearchParams({
  recent: "1", nearby: "1", lat: zone.centerLat.toString(), lng: zone.centerLng.toString(),
}).toString();

async function sample(url) {
  const start = performance.now();
  const response = await fetch(url, { signal: AbortSignal.timeout(20_000) });
  const body = await response.arrayBuffer();
  const measured = response.headers.get("server-timing")?.match(/\brepository;dur=([\d.]+)/);
  return {
    status: response.status,
    bytes: body.byteLength,
    milliseconds: performance.now() - start,
    repositoryMs: measured ? Number(measured[1]) : null,
  };
}

function percentile95(values) {
  if (!values.length) return null;
  return Number([...values].sort((a, b) => a - b)[Math.ceil(values.length * 0.95) - 1].toFixed(1));
}

function summarize(results) {
  const successful = results.filter(({ status }) => status === 200);
  return {
    requests: results.length,
    successful: successful.length,
    statusCodes: results.reduce((counts, { status }) => ({ ...counts, [status]: (counts[status] ?? 0) + 1 }), {}),
    totalResponseBytes: successful.reduce((bytes, result) => bytes + result.bytes, 0),
    p95ResponseMs: percentile95(successful.map((result) => result.milliseconds)),
    p95RepositoryMs: percentile95(successful.flatMap(({ repositoryMs }) => repositoryMs === null ? [] : [repositoryMs])),
  };
}

await sample(nearbyUrl);
const [zoneReads, nearbyReads] = await Promise.all([
  Promise.all(Array.from({ length: tabs }, () => sample(zoneUrl))),
  Promise.all(Array.from({ length: tabs }, () => sample(nearbyUrl))),
]);
const summary = { visibleTabs: tabs, zone: summarize(zoneReads), nearby: summarize(nearbyReads) };
console.log(JSON.stringify(summary, null, 2));
if (summary.zone.successful !== tabs || summary.nearby.successful !== tabs) process.exitCode = 1;
