import { NextResponse } from "next/server";
import { getRepository } from "@/lib/repo";

export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  context: { params: Promise<{ slug: string }> }
) {
  const { slug } = await context.params;
  const repo = getRepository();
  const payload = await repo.getZonePayload(slug);

  if (!payload) {
    return NextResponse.json(
      { error: "ZONE_NOT_FOUND", message: `Zone "${slug}" not found.` },
      { status: 404 }
    );
  }

  return NextResponse.json(payload);
}
