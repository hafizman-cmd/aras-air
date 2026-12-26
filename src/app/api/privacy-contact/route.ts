import { z } from "zod";
import { PRIVACY_MESSAGE_LIMIT, PRIVACY_NOTICE_VERSION } from "@/lib/privacy";
import { checkPrivacySubmissionLimit, getPrivacyOperator, readPrivacySubmission } from "@/lib/privacy-server";
import { supabaseAdmin } from "@/lib/supabase/admin";

const privacyRequest = z.object({
  id: z.string().uuid(),
  message: z.string().trim().min(1).max(PRIVACY_MESSAGE_LIMIT).refine((value) => !value.includes("\0")),
  replyEmail: z.string().trim().max(254).email().or(z.literal("")),
  notice: z.literal(PRIVACY_NOTICE_VERSION),
  agreed: z.literal(true),
}).strict();

export async function POST(request: Request) {
  if (!getPrivacyOperator()) return new Response(null, { status: 404 });
  const parsed = privacyRequest.safeParse(await readPrivacySubmission(request));
  if (!parsed.success) return new Response(null, { status: 400 });

  try {
    const retryAfter = await checkPrivacySubmissionLimit(request, "contact");
    if (retryAfter) return new Response(null, { status: 429, headers: { "Retry-After": String(retryAfter) } });
    const { id, message, replyEmail, notice } = parsed.data;
    await supabaseAdmin("privacy_requests", {
      body: { id, message, reply_email: replyEmail || null, notice_version: notice },
      query: { on_conflict: "id", select: "id" },
      prefer: "resolution=ignore-duplicates,return=representation",
    });
    return new Response(null, { status: 204 });
  } catch {
    console.error("Unable to save privacy request");
    return new Response(null, { status: 503 });
  }
}
