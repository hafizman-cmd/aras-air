import { z } from "zod";
import { getRepository, usesSupabase } from "@/lib/repo";

const noStore = { "Cache-Control": "no-store" };

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const fetchSite = request.headers.get("Sec-Fetch-Site");
  if (fetchSite && fetchSite !== "same-origin") {
    return new Response(null, { status: 403, headers: noStore });
  }

  try {
    const { id } = await context.params;
    const isGuid = z.guid().safeParse(id).success;
    if (isGuid || (!usesSupabase() && /^pin-[a-z0-9-]{1,64}$/i.test(id))) {
      await getRepository().recordPinView(id);
    }
    return new Response(null, { status: 204, headers: noStore });
  } catch (error) {
    console.error("Unable to record report view", error);
    return new Response(null, { status: 500, headers: noStore });
  }
}
