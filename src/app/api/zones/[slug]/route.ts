import { NextResponse } from "next/server";
import { getRepository } from "@/lib/repo";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ slug: string }> }
) {
  const { slug } = await context.params;
  const repo = getRepository();
  const includeRecent = new URL(request.url).searchParams.get("recent") === "1";
  const readStarted = performance.now();
  const payload = await repo.getZonePayload(slug, includeRecent);
  const readMs = performance.now() - readStarted;

  if (!payload) {
    return NextResponse.json(
      { error: "ZONE_NOT_FOUND", message: `Zone "${slug}" not found.` },
      { status: 404 }
    );
  }

  return NextResponse.json(payload, { headers: { "Server-Timing": `repository;dur=${readMs.toFixed(2)}` } });
}
