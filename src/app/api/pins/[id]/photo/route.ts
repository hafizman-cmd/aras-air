import { z } from "zod";
import { hashClientIdentifier } from "@/lib/guardrails/rate-limit";
import { PIN_PHOTO_MIME_TYPE, sanitizePinPhoto } from "@/lib/media/pin-photo";
import { getRepository, usesSupabase } from "@/lib/repo";
import { hashActor } from "@/lib/supabase/admin";
import { downloadPinPhoto } from "@/lib/supabase/pin-photos";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const noStore = { "Cache-Control": "private, no-store" };

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const supabase = usesSupabase();
    const pinId = supabase && !z.string().uuid().safeParse(id).success ? null : id;
    const actorHash = supabase ? hashActor(request) : hashClientIdentifier(request);
    const lookupStart = performance.now();
    const { reference, retryAfter } = await getRepository().getPinPhoto(pinId, actorHash);
    const lookupMs = performance.now() - lookupStart;
    if (retryAfter > 0) {
      return Response.json(
        { error: "RATE_LIMITED", message: `Too many requests. Try again in ${retryAfter}s.` },
        { status: 429, headers: { ...noStore, "Retry-After": String(retryAfter) } }
      );
    }

    if (!reference) return missingPhoto();
    const sourceStart = performance.now();
    const isInline = reference.startsWith("data:");
    const photo = isInline
      ? await sanitizePinPhoto(reference, { legacy: true })
      : await downloadPinPhoto(reference);
    if (!photo) return missingPhoto();

    const sourceMs = performance.now() - sourceStart;
    return new Response(photo, {
      headers: {
        ...noStore,
        "Content-Type": PIN_PHOTO_MIME_TYPE,
        "Server-Timing": `lookup;dur=${lookupMs.toFixed(1)}, ${isInline ? "inline_encode" : "storage_headers"};dur=${sourceMs.toFixed(1)}`,
      },
    });
  } catch (error) {
    console.error("Unable to load field photo", error);
    return Response.json({ message: "Could not load the field photo." }, { status: 500, headers: noStore });
  }
}

function missingPhoto() {
  return new Response(null, { status: 404, headers: noStore });
}
