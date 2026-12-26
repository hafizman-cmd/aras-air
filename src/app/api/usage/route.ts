import { z } from "zod";
import { PRIVACY_NOTICE_VERSION } from "@/lib/privacy";
import { checkPrivacySubmissionLimit, getPrivacyOperator, readPrivacySubmission } from "@/lib/privacy-server";
import { supabaseAdmin } from "@/lib/supabase/admin";

const notice = z.literal(PRIVACY_NOTICE_VERSION);
const usageSubmission = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("consent"), browserId: z.string().uuid(), notice, agreed: z.literal(true) }).strict(),
  z.object({ kind: z.literal("open"), browserId: z.string().uuid(), id: z.string().uuid(), notice }).strict(),
]);

export async function POST(request: Request) {
  if (!getPrivacyOperator()) return new Response(null, { status: 404 });
  const parsed = usageSubmission.safeParse(await readPrivacySubmission(request));
  if (!parsed.success) return new Response(null, { status: 400 });

  const { data } = parsed;
  try {
    if (data.kind === "consent") {
      const retryAfter = await checkPrivacySubmissionLimit(request, "consent");
      if (retryAfter) return new Response(null, { status: 429, headers: { "Retry-After": String(retryAfter) } });
      await supabaseAdmin("usage_consents", {
        body: { browser_id: data.browserId, notice_version: data.notice },
        query: { on_conflict: "browser_id", select: "browser_id" },
        prefer: "resolution=ignore-duplicates,return=representation",
      });
    } else {
      const recorded = await supabaseAdmin<boolean>("rpc/record_app_open", {
        body: { p_id: data.id, p_browser_id: data.browserId, p_notice_version: data.notice },
      });
      if (!recorded) return new Response(null, { status: 409 });
    }
    return new Response(null, { status: 204 });
  } catch {
    console.error("Unable to save app usage data");
    return new Response(null, { status: 503 });
  }
}
