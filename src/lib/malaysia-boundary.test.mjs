// Run with Node 24+: node --test src/lib/malaysia-boundary.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { isPointInMalaysia } from "./malaysia-boundary.ts";

test("accepts points in Peninsular Malaysia, East Malaysia and Malaysian islands", () => {
  const locations = {
    "Kuala Lumpur": { lat: 3.139, lng: 101.6869 },
    "Bukit Kayu Hitam": { lat: 6.518, lng: 100.42 },
    "Johor Bahru": { lat: 1.4655, lng: 103.7578 },
    Kuching: { lat: 1.5496, lng: 110.3575 },
    "Kota Kinabalu": { lat: 5.9749, lng: 116.0724 },
    Langkawi: { lat: 6.3497, lng: 99.8036 },
    Labuan: { lat: 5.3024, lng: 115.2355 },
    "Sebatik, Sabah": { lat: 4.18, lng: 117.79 },
  };
  for (const [name, point] of Object.entries(locations)) {
    assert.equal(isPointInMalaysia(point), true, name);
  }
});

test("rejects neighboring countries and offshore points within Malaysia's bounding box", () => {
  const locations = {
    Singapore: { lat: 1.3521, lng: 103.8198 },
    "Woodlands, Singapore": { lat: 1.436, lng: 103.787 },
    "Sadao, Thailand": { lat: 6.6367, lng: 100.4233 },
    "North of Bukit Kayu Hitam": { lat: 6.521, lng: 100.4208 },
    "Bandar Seri Begawan, Brunei": { lat: 4.9031, lng: 114.9398 },
    "Temburong, Brunei": { lat: 4.708, lng: 115.072 },
    "Sebatik, Indonesia": { lat: 4.12, lng: 117.79 },
    "South China Sea": { lat: 4, lng: 106 },
  };
  for (const [name, point] of Object.entries(locations)) {
    assert.equal(isPointInMalaysia(point), false, name);
  }
});

test("includes points on a boundary segment and rejects invalid coordinates", () => {
  // Midpoint of a coastal segment near Tanjung Piai, Johor.
  assert.equal(isPointInMalaysia({
    lng: (103.426597 + 103.427144) / 2,
    lat: (1.309023 + 1.31002) / 2,
  }), true);
  assert.equal(isPointInMalaysia({ lat: NaN, lng: 101.7 }), false);
});
