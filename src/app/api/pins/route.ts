import { NextResponse } from "next/server";
import { MODE_DEFAULT_TTL, MODE_TTL_OPTIONS } from "@/lib/categories";
import { MAX_UPLOAD_BYTES, NEARBY_REPORT_RADIUS_KM } from "@/lib/constants";
import { haversineMeters } from "@/lib/geo";
import { limitPinRequest } from "@/lib/guardrails/pin-rate-limit";
import { createPinSchema } from "@/lib/guardrails/validation";
import { OUTSIDE_MALAYSIA, OutsideMalaysiaError } from "@/lib/malaysia-boundary";
import { PinPhotoError } from "@/lib/media/pin-photo";
import { getRepository } from "@/lib/repo";
import { SupabaseError } from "@/lib/supabase/admin";
import { isActivePublicPin, isAdminClearedPublicPin, isCurrentPublicPin, isRecentlyExpiredPin } from "@/lib/time";
import type { HazardPin } from "@/lib/types";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const MAX_REPORT_BODY_BYTES = 4 * Math.ceil(MAX_UPLOAD_BYTES / 3) + 16_384;

export async function GET(request: Request) {
  try {
    const { rejection } = await limitPinRequest(request, "list_pins");
    if (rejection) return rejection;
    return await readPins(request);
  } catch (error) {
    console.error("Unable to list reports", error);
    return NextResponse.json({ error: "SERVER_ERROR", message: "Unable to list reports." }, { status: 500 });
  }
}

async function readPins(request: Request) {
  const url = new URL(request.url);
  const zoneSlug = url.searchParams.get("zone") || undefined;
  const repo = getRepository();
  const now = Date.now();
  const generatedAt = new Date(now).toISOString();
  const includeRecent = url.searchParams.get("recent") === "1";
  const isVisible = (pin: HazardPin) =>
    isCurrentPublicPin(pin, now) || (includeRecent && isRecentlyExpiredPin(pin, now));
  if (url.searchParams.get("nearby") === "1") {
    const latitude = url.searchParams.get("lat")?.trim();
    const longitude = url.searchParams.get("lng")?.trim();
    const lat = Number(latitude);
    const lng = Number(longitude);
    if (!latitude || !longitude || !Number.isFinite(lat) || !Number.isFinite(lng)
      || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
      return NextResponse.json({ message: "Provide a valid map centre." }, { status: 400 });
    }
    const readStarted = performance.now();
    const pins = await repo.listPins(null, includeRecent);
    const readMs = performance.now() - readStarted;
    const visiblePins = pins.filter(isVisible);
    const nearbyPins = visiblePins
      .map((pin) => ({ pin, distance: haversineMeters(lat, lng, pin.lat, pin.lng) }))
      .filter(({ distance }) => distance <= NEARBY_REPORT_RADIUS_KM * 1000)
      .sort((a, b) => a.distance - b.distance);
    const active = nearbyPins.filter(({ pin }) => isActivePublicPin(pin, now)).slice(0, 50);
    const cleared = nearbyPins.filter(({ pin }) => isAdminClearedPublicPin(pin, now)).slice(0, 50);
    const recent = nearbyPins.filter(({ pin }) => isRecentlyExpiredPin(pin, now)).slice(0, 50);
    const selectedId = url.searchParams.get("selected");
    const selectedPin = selectedId ? visiblePins.find((pin) => pin.id === selectedId) : undefined;
    return NextResponse.json(
      { pins: [...active, ...cleared, ...recent].map(({ pin }) => pin), selectedPin, generatedAt },
      { headers: { "Server-Timing": `repository;dur=${readMs.toFixed(2)}` } },
    );
  }

  const readStarted = performance.now();
  const [pins, zones] = await Promise.all([repo.listPins(zoneSlug, includeRecent), zoneSlug ? [] : repo.listZones()]);
  const readMs = performance.now() - readStarted;
  const publishedSlugs = new Set(zones.map(({ slug }) => slug));
  return NextResponse.json(
    { pins: pins.filter((pin) => isVisible(pin) && (zoneSlug || pin.zoneSlug === null || publishedSlugs.has(pin.zoneSlug))), generatedAt },
    { headers: { "Server-Timing": `repository;dur=${readMs.toFixed(2)}` } },
  );
}

export async function POST(request: Request) {
  try {
    const { actorHash, rejection } = await limitPinRequest(request, "create_pin");
    if (rejection) return rejection;
    return await createPin(request, actorHash);
  } catch (err) {
    if (err instanceof OutsideMalaysiaError) {
      return NextResponse.json({ error: OUTSIDE_MALAYSIA, message: err.message }, { status: 422 });
    }
    if (err instanceof PinPhotoError) {
      return NextResponse.json({ error: err.code, message: err.message }, { status: err.status });
    }
    if (err instanceof SupabaseError && err.code === "PZ001") {
      return NextResponse.json({ error: "ZONE_NOT_FOUND", message: "The reporting zone is unavailable." }, { status: 404 });
    }
    const message = err instanceof Error ? err.message : "";
    if (message.startsWith("ZONE_NOT_FOUND: ")) {
      return NextResponse.json(
        { error: "ZONE_NOT_FOUND", message: message.slice("ZONE_NOT_FOUND: ".length) },
        { status: 404 }
      );
    }
    if (message.startsWith("OUTSIDE_ZONE: ")) {
      return NextResponse.json(
        { error: "OUTSIDE_ZONE", message: message.slice("OUTSIDE_ZONE: ".length) },
        { status: 422 }
      );
    }
    console.error("Unable to save report", err);
    return NextResponse.json(
      { error: "SERVER_ERROR", message: "The server could not save your report. Please try again." },
      { status: 500 }
    );
  }
}

async function createPin(request: Request, actorHash: string) {
  let body: unknown;
  try {
    const reader = request.body?.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    if (reader) {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > MAX_REPORT_BODY_BYTES) {
          void reader.cancel().catch(() => undefined);
          return NextResponse.json(
            { error: "REPORT_TOO_LARGE", message: "This report is too large to send. Try attaching a smaller photo." },
            { status: 413 }
          );
        }
        chunks.push(value);
      }
    }
    body = JSON.parse(Buffer.concat(chunks, size).toString("utf8"));
  } catch {
    return NextResponse.json(
      { error: "INVALID_JSON", message: "Request body must be valid JSON." },
      { status: 400 }
    );
  }

  const parsed = createPinSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "VALIDATION_ERROR",
        message: parsed.error.issues[0]?.message || "Invalid report fields.",
        issues: parsed.error.issues,
      },
      { status: 400 }
    );
  }

  const { mode, ttlMinutes: requestedTtl } = parsed.data;
  if (requestedTtl !== undefined && !MODE_TTL_OPTIONS[mode].some(({ minutes }) => minutes === requestedTtl)) {
    return NextResponse.json(
      { error: "VALIDATION_ERROR", message: "Choose an available report duration for this flood mode." },
      { status: 400 }
    );
  }
  const ttlMinutes = requestedTtl ?? MODE_DEFAULT_TTL[mode];
  const { pin, deduplicated } = await getRepository().createPin({ ...parsed.data, ttlMinutes }, actorHash);
  return NextResponse.json({ pin, deduplicated }, { status: deduplicated ? 200 : 201 });
}
