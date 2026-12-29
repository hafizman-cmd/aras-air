import encodedPolygons from "./malaysia-boundary.json" with { type: "json" };

// geoBoundaries gbOpen MYS ADM0 (MYS-ADM0-2036411), © OpenStreetMap contributors.
// ODbL 1.0: https://www.openstreetmap.org/copyright
// Simplified with topology preservation at 2 m in a transverse Mercator
// projection centered on 110°E. Each ring uses Google's encoded polyline
// format (latitude first) at six decimal places to reduce the offline bundle.
// Source: https://www.geoboundaries.org/data/snapshots/1c423398df24ddf6e730b116567d2181c9782778d0459c3f3b76ca2f9f12b6bc/gbOpen/MYS/ADM0/geoBoundaries-MYS-ADM0.geojson

export const OUTSIDE_MALAYSIA = "OUTSIDE_MALAYSIA";
export const OUTSIDE_MALAYSIA_MESSAGE = "Reports can only be pinned in Malaysia. Choose a location inside Malaysia.";

export class OutsideMalaysiaError extends Error {
  constructor() {
    super(OUTSIDE_MALAYSIA_MESSAGE);
  }
}

const EDGE_TOLERANCE = 1e-10;
const POLYLINE_SCALE = 1_000_000;
type Ring = [lng: number, lat: number][];
let polygons: Ring[][] | undefined;

function decodeRing(encoded: string): Ring {
  let index = 0;
  let lat = 0;
  let lng = 0;
  const ring: Ring = [];

  function readDelta(): number {
    let value = 0;
    let shift = 0;
    let chunk: number;
    do {
      chunk = encoded.charCodeAt(index++) - 63;
      value |= (chunk & 31) << shift;
      shift += 5;
    } while (chunk >= 32);
    return value & 1 ? ~(value >> 1) : value >> 1;
  }

  while (index < encoded.length) {
    lat += readDelta();
    lng += readDelta();
    ring.push([lng / POLYLINE_SCALE, lat / POLYLINE_SCALE]);
  }
  return ring;
}

function ringContains(ring: Ring, lat: number, lng: number): boolean {
  let inside = false;
  for (let i = 1; i < ring.length; i += 1) {
    const [ax, ay] = ring[i - 1];
    const [bx, by] = ring[i];
    // Boundary segments belong to the reporting area.
    if (lng >= Math.min(ax, bx) - EDGE_TOLERANCE && lng <= Math.max(ax, bx) + EDGE_TOLERANCE &&
        lat >= Math.min(ay, by) - EDGE_TOLERANCE && lat <= Math.max(ay, by) + EDGE_TOLERANCE) {
      const cross = (lng - ax) * (by - ay) - (lat - ay) * (bx - ax);
      if (Math.abs(cross) <= EDGE_TOLERANCE * Math.max(Math.abs(bx - ax), Math.abs(by - ay))) return true;
    }
    // Count crossings along the eastward ray from the pin.
    if ((ay > lat) !== (by > lat) && lng < ax + (lat - ay) * (bx - ax) / (by - ay)) inside = !inside;
  }
  return inside;
}

export function isPointInMalaysia({ lat, lng }: { lat: number; lng: number }): boolean {
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < 0 || lat > 8 || lng < 98 || lng > 121) return false;
  polygons ??= encodedPolygons.map((polygon) => polygon.map(decodeRing));
  return polygons.some(([outer, ...holes]) =>
    ringContains(outer, lat, lng) && !holes.some((hole) => ringContains(hole, lat, lng))
  );
}
