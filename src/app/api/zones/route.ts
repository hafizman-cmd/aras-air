import { NextResponse } from "next/server";
import { hasAdminSession } from "@/lib/admin-session";
import { checkRateLimit, hashClientIdentifier } from "@/lib/guardrails/rate-limit";
import { createZoneSchema } from "@/lib/guardrails/validation";
import { getRepository } from "@/lib/repo";
import { computeZoneSummary } from "@/lib/share";

export const dynamic = "force-dynamic";

export async function GET() {
  const repo = getRepository();
  const [zones, allPins] = await Promise.all([repo.listZones(), repo.listPins()]);
  const nowMs = Date.now();

  const items = zones.map((zone) => {
    const zonePins = allPins.filter((p) => p.zoneSlug === zone.slug);
    return {
      zone,
      summary: computeZoneSummary(zonePins, nowMs),
    };
  });

  return NextResponse.json({
    zones: items,
    generatedAt: new Date(nowMs).toISOString(),
  });
}

export async function POST(request: Request) {
  if (!await hasAdminSession()) {
    return NextResponse.json({ error: "UNAUTHORIZED", message: "Admin sign-in is required." }, { status: 401 });
  }
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    return NextResponse.json({ error: "UNSUPPORTED_MEDIA_TYPE", message: "Use application/json." }, { status: 415 });
  }
  const clientHash = hashClientIdentifier(request);
  const limit = checkRateLimit("create_zone", clientHash);
  if (!limit.allowed) {
    return NextResponse.json(
      {
        error: "RATE_LIMITED",
        message: `Too many zone creations. Try again in ${limit.retryAfterSec}s.`,
      },
      {
        status: 429,
        headers: { "Retry-After": String(limit.retryAfterSec) },
      }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "INVALID_JSON", message: "Request body must be valid JSON." },
      { status: 400 }
    );
  }

  const parsed = createZoneSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "VALIDATION_ERROR",
        message: parsed.error.issues[0]?.message || "Invalid zone details.",
        issues: parsed.error.issues,
      },
      { status: 400 }
    );
  }

  try {
    const repo = getRepository();
    const zone = await repo.createZone(parsed.data);
    return NextResponse.json({ zone }, { status: 201 });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unable to create zone.";
    if (message.startsWith("ZONE_EXISTS")) {
      return NextResponse.json(
        { error: "ZONE_EXISTS", message: message.replace("ZONE_EXISTS: ", "") },
        { status: 409 }
      );
    }
    console.error("Zone API creation failed", err);
    return NextResponse.json({ error: "SERVER_ERROR", message: "Unable to create zone." }, { status: 500 });
  }
}
