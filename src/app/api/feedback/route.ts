import { NextResponse } from "next/server";
import { z } from "zod";
import { categoriesByKind, feedbackCategories, feedbackIssues, feedbackKinds, feedbackScreens, FEEDBACK_MESSAGE_LIMIT, type FeedbackCategory, type FeedbackIssue, type FeedbackKind, type FeedbackScreen } from "@/lib/feedback";
import { checkRateLimit, hashClientIdentifier } from "@/lib/guardrails/rate-limit";
import { getRepository, usesSupabase } from "@/lib/repo";
import { hashActor, supabaseAdmin } from "@/lib/supabase/admin";

const MAX_BODY_BYTES = 12_000;

const feedbackSchema = z.object({
  id: z.string().uuid(),
  kind: z.custom<FeedbackKind>((value) => typeof value === "string" && Object.hasOwn(feedbackKinds, value)),
  category: z.custom<FeedbackCategory>((value) => typeof value === "string" && Object.hasOwn(feedbackCategories, value)).nullable(),
  issue: z.custom<FeedbackIssue>((value) => typeof value === "string" && Object.hasOwn(feedbackIssues, value)).nullable(),
  screen: z.custom<FeedbackScreen>((value) => typeof value === "string" && Object.hasOwn(feedbackScreens, value)),
  message: z.string().trim().max(FEEDBACK_MESSAGE_LIMIT).refine((value) => !value.includes("\0")),
}).refine(({ kind, category, issue, message }) => {
  if (kind === "other") return category === null && issue === null && message.length > 0;
  const categories: readonly FeedbackCategory[] = categoriesByKind[kind];
  return category !== null && categories.includes(category) && (issue === null || category === "broken");
});

export async function POST(request: Request) {
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    return NextResponse.json({ error: "INVALID_FEEDBACK" }, { status: 415 });
  }

  const reader = request.body?.getReader();
  if (!reader) return NextResponse.json({ error: "INVALID_FEEDBACK" }, { status: 400 });

  let body: unknown;
  try {
    let size = 0;
    const chunks: Uint8Array[] = [];
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BODY_BYTES) {
        void reader.cancel().catch(() => undefined);
        return NextResponse.json({ error: "FEEDBACK_TOO_LARGE" }, { status: 413 });
      }
      chunks.push(value);
    }
    body = JSON.parse(Buffer.concat(chunks, size).toString("utf8"));
  } catch {
    return NextResponse.json({ error: "INVALID_FEEDBACK" }, { status: 400 });
  }

  const parsed = feedbackSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "INVALID_FEEDBACK" }, { status: 400 });

  try {
    const retryAfter = usesSupabase()
      ? await supabaseAdmin<number>("rpc/consume_pin_rate_limit", {
        body: { p_key_hash: hashActor(request), p_bucket: "create_feedback" },
      })
      : checkRateLimit("create_feedback", hashClientIdentifier(request)).retryAfterSec;
    if (retryAfter > 0) {
      return NextResponse.json({ error: "RATE_LIMITED" }, { status: 429, headers: { "Retry-After": String(retryAfter) } });
    }
    const created = await getRepository().createFeedback(parsed.data);
    return NextResponse.json({ saved: true }, { status: created ? 201 : 200 });
  } catch (error) {
    console.error("Unable to save app feedback", error);
    return NextResponse.json({ error: "SERVER_ERROR" }, { status: 500 });
  }
}
