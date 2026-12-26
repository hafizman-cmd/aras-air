import { isAuthorizedCron } from "@/lib/cron-auth";
import { privacyStorageConfigured } from "@/lib/privacy-server";
import { supabaseAdmin, SupabaseError } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

const headers = { "Cache-Control": "private, no-store" };

export async function GET(request: Request) {
  if (!isAuthorizedCron(request)) return new Response(null, { status: 401, headers });
  if (!privacyStorageConfigured()) return new Response(null, { status: 204, headers });

  try {
    await supabaseAdmin("rpc/cleanup_privacy_data", { body: {}, signal: AbortSignal.timeout(15_000) });
    return new Response(null, { status: 204, headers });
  } catch (error) {
    // Deployments that have never configured privacy can apply its migration later.
    if (!process.env.ARAS_AIR_PRIVACY_OPERATOR?.trim() && error instanceof SupabaseError && error.code === "PGRST202") {
      return new Response(null, { status: 204, headers });
    }
    console.error("Unable to clean up privacy data");
    return new Response(null, { status: 503, headers });
  }
}
