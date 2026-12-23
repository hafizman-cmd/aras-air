import { NextResponse } from "next/server";
import { z } from "zod";
import { limitPinRequest } from "@/lib/guardrails/pin-rate-limit";
import { votePinSchema } from "@/lib/guardrails/validation";
import { getRepository, usesSupabase } from "@/lib/repo";

export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  try {
    const { actorHash, rejection } = await limitPinRequest(request, "vote_pin");
    if (rejection) return rejection;
    return await recordVote(request, id, actorHash);
  } catch (err) {
    const message = err instanceof Error ? err.message : "";
    if (message.startsWith("PIN_NOT_FOUND: ")) {
      return NextResponse.json(
        { error: "PIN_NOT_FOUND", message: message.slice("PIN_NOT_FOUND: ".length) },
        { status: 404 }
      );
    }
    console.error("Unable to record vote", err);
    return NextResponse.json({ error: "SERVER_ERROR", message: "Unable to record vote." }, { status: 500 });
  }
}

async function recordVote(request: Request, id: string, actorHash: string) {
  if (usesSupabase() && !z.string().uuid().safeParse(id).success) {
    return NextResponse.json(
      { error: "PIN_NOT_FOUND", message: "Target report not found." },
      { status: 404 }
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

  const parsed = votePinSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "VALIDATION_ERROR",
        message: parsed.error.issues[0]?.message || "Invalid vote payload.",
        issues: parsed.error.issues,
      },
      { status: 400 }
    );
  }

  const { pin, vote, deduplicated } = await getRepository().votePin({
    pinId: id,
    action: parsed.data.action,
    idempotencyKey: parsed.data.idempotencyKey,
    note: parsed.data.note,
  }, actorHash);
  return NextResponse.json({ pin, vote, deduplicated });
}
