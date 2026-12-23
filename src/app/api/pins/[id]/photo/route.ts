import { z } from "zod";
import { limitPinRequest } from "@/lib/guardrails/pin-rate-limit";
import { PIN_PHOTO_MIME_TYPE, sanitizePinPhoto } from "@/lib/media/pin-photo";
import { getRepository, usesSupabase } from "@/lib/repo";
import { downloadPinPhoto } from "@/lib/supabase/pin-photos";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const noStore = { "Cache-Control": "private, no-store" };

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { rejection } = await limitPinRequest(request, "list_pins");
    if (rejection) return rejection;
    const { id } = await context.params;
    if (usesSupabase() && !z.string().uuid().safeParse(id).success) return missingPhoto();

    const reference = await getRepository().getPinPhoto(id);
    if (!reference) return missingPhoto();
    const photo = reference.startsWith("data:")
      ? await sanitizePinPhoto(reference, { legacy: true })
      : await downloadPinPhoto(reference);
    if (!photo) return missingPhoto();

    return new Response(photo, { headers: { ...noStore, "Content-Type": PIN_PHOTO_MIME_TYPE } });
  } catch (error) {
    console.error("Unable to load field photo", error);
    return Response.json({ message: "Could not load the field photo." }, { status: 500, headers: noStore });
  }
}

function missingPhoto() {
  return new Response(null, { status: 404, headers: noStore });
}
