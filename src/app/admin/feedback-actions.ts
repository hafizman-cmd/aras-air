"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { hasAdminSession } from "@/lib/admin-session";
import { feedbackStatuses, FEEDBACK_NOTE_LIMIT, type FeedbackStatus } from "@/lib/feedback";
import type { Message } from "@/lib/language";
import { getRepository } from "@/lib/repo";

export type FeedbackReviewResult = { message: Message; saved: boolean } | null;

const reviewSchema = z.object({
  id: z.string().uuid(),
  version: z.coerce.number().int().positive().safe(),
  status: z.custom<FeedbackStatus>((value) => typeof value === "string" && Object.hasOwn(feedbackStatuses, value)),
  adminNote: z.string().trim().max(FEEDBACK_NOTE_LIMIT).refine((value) => !value.includes("\0")),
});

export async function saveFeedbackReview(_previous: FeedbackReviewResult, form: FormData): Promise<FeedbackReviewResult> {
  if (!await hasAdminSession()) return { message: "Your admin session has expired. Sign in again to review feedback.", saved: false };
  const parsed = reviewSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { message: "Could not save the feedback review. Check your changes and try again.", saved: false };

  try {
    if (!await getRepository().reviewFeedback(parsed.data)) {
      return { message: "This feedback changed while you were editing. Refresh the inbox and try again.", saved: false };
    }
  } catch (error) {
    console.error("Unable to review app feedback", error);
    return { message: "Could not save the feedback review. Check your changes and try again.", saved: false };
  }
  revalidatePath("/admin");
  return { message: "Feedback review saved.", saved: true };
}
