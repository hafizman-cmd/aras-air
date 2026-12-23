import { NextResponse } from "next/server";
import { z } from "zod";
import { checkRateLimit, hashClientIdentifier } from "@/lib/guardrails/rate-limit";

const coordinatesSchema = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
});

const photonSchema = z.object({
  features: z.array(z.object({
    properties: z.object({
      street: z.string().nullish(),
      name: z.string().nullish(),
    }),
  })),
});

export async function POST(request: Request) {
  const coordinates = coordinatesSchema.safeParse(await request.json().catch(() => null));
  if (!coordinates.success) {
    return NextResponse.json({ name: null }, { status: 400 });
  }

  const limit = checkRateLimit("location_name", hashClientIdentifier(request));
  if (!limit.allowed) {
    return NextResponse.json({ name: null }, {
      status: 429,
      headers: { "Retry-After": String(limit.retryAfterSec) },
    });
  }

  try {
    const url = new URL(process.env.PHOTON_REVERSE_URL || "https://photon.komoot.io/reverse");
    url.searchParams.set("lat", coordinates.data.lat.toFixed(5));
    url.searchParams.set("lon", coordinates.data.lng.toFixed(5));
    url.searchParams.set("radius", "0.15");
    url.searchParams.set("limit", "3");
    for (const layer of ["street", "house", "locality", "other"]) {
      url.searchParams.append("layer", layer);
    }

    const response = await fetch(url, {
      headers: { Accept: "application/json", "User-Agent": "ArasAir/0.1" },
      signal: AbortSignal.timeout(3500),
      cache: "no-store",
    });
    if (!response.ok) {
      return NextResponse.json({ name: null }, { status: 502 });
    }

    const result = photonSchema.safeParse(await response.json());
    if (!result.success) {
      return NextResponse.json({ name: null }, { status: 502 });
    }
    for (const { properties } of result.data.features) {
      const name = properties.street?.trim() || properties.name?.trim();
      if (name && name.length >= 2) {
        return NextResponse.json({ name: name.slice(0, 120).trimEnd() });
      }
    }
    return NextResponse.json({ name: null });
  } catch {
    return NextResponse.json({ name: null }, { status: 502 });
  }
}
