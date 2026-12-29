import { OFFLINE_TILES_ENABLED, SHELL_CACHE_NAME, TILE_CACHE_NAME, TILE_URL_TEMPLATE } from "../constants";
import { computeCorridorTileUrls } from "../geo";
import type { CachedZoneSnapshot, HazardPin, Zone } from "../types";
import { deleteZoneSnapshot, saveZoneSnapshot } from "./db";

export interface CorridorCacheProgress {
  done: number;
  total: number;
  cachedTiles: number;
  failedTiles: number;
}

export async function saveCorridorForOffline(
  zone: Zone,
  pins: HazardPin[],
  reportsAt: string | null,
  onProgress?: (progress: CorridorCacheProgress) => void
): Promise<CachedZoneSnapshot> {
  const zooms =
    zone.mode === "monsoon"
      ? [zone.defaultZoom - 1, zone.defaultZoom, zone.defaultZoom + 1].map((z) =>
          Math.max(10, Math.min(15, z))
        )
      : [13, 14, 15];

  const uniqueZooms = Array.from(new Set(zooms));
  const tileUrls = OFFLINE_TILES_ENABLED ? computeCorridorTileUrls(
    zone.centerLat,
    zone.centerLng,
    zone.corridorRadiusKm,
    TILE_URL_TEMPLATE,
    uniqueZooms,
    72
  ) : [];

  let cachedTiles = 0;
  let failedTiles = 0;
  let approxBytes = new Blob([JSON.stringify({ zone, pins })]).size;

  const cache = tileUrls.length > 0 && typeof caches !== "undefined" ? await caches.open(TILE_CACHE_NAME) : null;

  // Limit simultaneous downloads for slow connections.
  const batchSize = 6;
  for (let i = 0; i < tileUrls.length; i += batchSize) {
    const slice = tileUrls.slice(i, i + batchSize);
    await Promise.all(
      slice.map(async (url) => {
        if (!cache) {
          failedTiles += 1;
          return;
        }
        try {
          const existing = await cache.match(url);
          const response = existing ?? await fetch(url, { mode: "cors", credentials: "omit" });
          if (!response.ok) {
            failedTiles += 1;
            return;
          }
          const blob = await response.clone().blob();
          if (!existing) await cache.put(url, response);
          approxBytes += blob.size;
          cachedTiles += 1;
        } catch {
          failedTiles += 1;
        }
      })
    );

    if (onProgress) {
      onProgress({
        done: Math.min(tileUrls.length, i + batchSize),
        total: tileUrls.length,
        cachedTiles,
        failedTiles,
      });
    }
  }

  const snapshot: CachedZoneSnapshot = {
    slug: zone.slug,
    zone,
    pins,
    savedAt: new Date().toISOString(),
    reportsAt,
    tileCount: cachedTiles,
    approxBytes,
    tileSource: OFFLINE_TILES_ENABLED ? TILE_URL_TEMPLATE : undefined,
    tileTargetCount: OFFLINE_TILES_ENABLED ? tileUrls.length : undefined,
  };

  if (typeof caches !== "undefined") {
    // Cache the exact zone document, including for zones reached through client navigation.
    const shell = await caches.open(SHELL_CACHE_NAME);
    await shell.add(`/zone/${encodeURIComponent(zone.slug)}`).catch(() => {});
  }
  await saveZoneSnapshot(snapshot);
  return snapshot;
}

export async function clearOfflineCorridor(slug: string): Promise<void> {
  await deleteZoneSnapshot(slug);
}

export function formatBytesCompact(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
