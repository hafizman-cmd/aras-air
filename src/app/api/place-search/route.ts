import { NextResponse } from "next/server";
import { z } from "zod";
import { MALAYSIAN_STATES } from "@/lib/constants";
import { checkRateLimit, hashClientIdentifier } from "@/lib/guardrails/rate-limit";
import type { PlaceSearchResult } from "@/lib/types";

const querySchema = z.object({ query: z.string().trim().min(3).max(100) });
const responseSchema = z.object({ features: z.array(z.unknown()) });
const featureSchema = z.object({
  geometry: z.object({
    type: z.literal("Point"),
    coordinates: z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)]),
  }),
  properties: z.object({
    name: z.string().nullish(),
    street: z.string().nullish(),
    city: z.string().nullish(),
    county: z.string().nullish(),
    district: z.string().nullish(),
    state: z.string().nullish(),
    countrycode: z.literal("MY"),
  }),
});

function getStateName(state: string, locality: string): string {
  const stateName = state.toLowerCase().replace(/^(?:wilayah persekutuan|federal territory of|w\.?p\.?)\s+/i, "");
  if (stateName === "penang") return "Pulau Pinang";
  if (stateName === "malacca") return "Melaka";
  const normalize = (name: string) => name.replace(/^WP /, "").toLowerCase();
  return MALAYSIAN_STATES.find((name) => normalize(name) === stateName)
    || MALAYSIAN_STATES.find((name) => name.startsWith("WP ") && normalize(name) === locality.toLowerCase())
    || state;
}

export async function POST(request: Request) {
  const parsed = querySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ message: "Enter a place name with 3 to 100 characters." }, { status: 400 });
  }

  const limit = checkRateLimit("place_search", hashClientIdentifier(request));
  if (!limit.allowed) {
    return NextResponse.json({ message: "Search limit reached. Try again shortly or choose a point on the map." }, {
      status: 429,
      headers: { "Retry-After": String(limit.retryAfterSec) },
    });
  }

  try {
    const url = new URL(process.env.PHOTON_SEARCH_URL || "https://photon.komoot.io/api");
    url.searchParams.set("q", parsed.data.query);
    url.searchParams.set("countrycode", "MY");
    url.searchParams.set("limit", "6");
    const response = await fetch(url, {
      headers: { Accept: "application/json", "User-Agent": "ArasAir/0.1" },
      signal: AbortSignal.timeout(4000),
      cache: "no-store",
    });
    if (!response.ok) throw new Error("Place search provider unavailable");

    const { features } = responseSchema.parse(await response.json());
    const places: PlaceSearchResult[] = [];
    for (const raw of features) {
      const feature = featureSchema.safeParse(raw);
      if (!feature.success) continue;
      const { geometry, properties } = feature.data;
      const name = properties.name?.trim() || properties.street?.trim();
      if (!name) continue;

      const [lng, lat] = geometry.coordinates;
      const locality = [properties.city, properties.district, properties.county]
        .map((value) => value?.trim())
        .find((value) => value && value !== name) || "";
      const state = getStateName(properties.state?.trim() || "", locality || name);
      if (places.some((place) => place.name === name && place.lat === lat && place.lng === lng)) continue;
      places.push({ name: name.slice(0, 80), locality, state, lat, lng });
      if (places.length === 6) break;
    }
    return NextResponse.json({ places });
  } catch {
    return NextResponse.json({ message: "Place search is unavailable. You can still choose a point on the map." }, { status: 502 });
  }
}
