import crypto from "crypto";

interface RateBucketConfig {
  limit: number;
  windowMs: number;
}

const BUCKETS: Record<string, RateBucketConfig> = {
  list_pins: { limit: 120, windowMs: 60_000 },
  create_pin: { limit: 4, windowMs: 60_000 }, // max 4 pins / min per client hash
  create_feedback: { limit: 4, windowMs: 60_000 },
  vote_pin: { limit: 15, windowMs: 60_000 }, // max 15 votes / min
  create_zone: { limit: 3, windowMs: 10 * 60_000 }, // max 3 zones / 10 min
  location_name: { limit: 10, windowMs: 60_000 },
  place_search: { limit: 15, windowMs: 60_000 },
  admin_login: { limit: 8, windowMs: 10 * 60_000 },
};

const globalStore = globalThis as typeof globalThis & {
  __arasAirRateEvents?: Map<string, number[]>;
};

function getEventMap(): Map<string, number[]> {
  if (!globalStore.__arasAirRateEvents) {
    globalStore.__arasAirRateEvents = new Map<string, number[]>();
  }
  return globalStore.__arasAirRateEvents;
}

export function hashClientIdentifier(request: Request): string {
  const salt = process.env.RATE_LIMIT_SALT || "aras-air-local-dev-salt";
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "";
  const realIp = request.headers.get("x-real-ip")?.trim() || "";
  const clientHeader = request.headers.get("x-aras-client")?.trim() || "";
  const ua = request.headers.get("user-agent")?.slice(0, 64) || "";
  const raw = `${forwarded || realIp || "local"}|${clientHeader}|${ua}`;
  return crypto.createHash("sha256").update(`${salt}:${raw}`).digest("hex").slice(0, 24);
}

export function checkRateLimit(
  bucket: keyof typeof BUCKETS,
  clientHash: string
): { allowed: boolean; retryAfterSec: number; remaining: number } {
  const cfg = BUCKETS[bucket];
  const map = getEventMap();
  const key = `${bucket}:${clientHash}`;
  const now = Date.now();
  const cutoff = now - cfg.windowMs;

  const existing = (map.get(key) || []).filter((ts) => ts > cutoff);
  if (existing.length >= cfg.limit) {
    const oldest = existing[0] ?? now;
    const retryAfterSec = Math.max(1, Math.ceil((oldest + cfg.windowMs - now) / 1000));
    map.set(key, existing);
    return { allowed: false, retryAfterSec, remaining: 0 };
  }

  existing.push(now);
  map.set(key, existing);

  // Light opportunistic pruning to prevent unbounded growth in long-running processes.
  if (map.size > 5000) {
    for (const [k, list] of map.entries()) {
      const recent = list.filter((ts) => ts > now - 15 * 60_000);
      if (recent.length === 0) map.delete(k);
      else map.set(k, recent);
    }
  }

  return {
    allowed: true,
    retryAfterSec: 0,
    remaining: Math.max(0, cfg.limit - existing.length),
  };
}
