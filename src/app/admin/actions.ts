"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { adminIsConfigured, endAdminSession, hasAdminSession, startAdminSession, verifyAdminPassword } from "@/lib/admin-session";
import { checkRateLimit } from "@/lib/guardrails/rate-limit";
import { createZoneSchema } from "@/lib/guardrails/validation";
import { getRepository } from "@/lib/repo";

const suggestionIdSchema = z.string().min(1).max(100);
const publicationSchema = z.object({
  zone: createZoneSchema,
  suggestionId: suggestionIdSchema.nullable(),
  reportIds: z.array(z.string().min(1).max(100)).max(500),
});

export async function signInAdmin(_previous: string, formData: FormData): Promise<string> {
  if (!adminIsConfigured()) return "Admin sign-in is unavailable. Contact the site operator.";
  const password = z.string().min(1).max(1024).safeParse(formData.get("password"));
  if (!password.success) return "Enter the admin password.";
  const limit = checkRateLimit("admin_login", "operator");
  if (!limit.allowed) return `Too many sign-in attempts. Try again in ${Math.ceil(limit.retryAfterSec / 60)} minutes.`;
  if (!verifyAdminPassword(password.data)) return "The admin password is incorrect.";
  await startAdminSession();
  redirect("/admin");
}

export async function signOutAdmin() {
  await endAdminSession();
  redirect("/admin");
}

function reviewError(error: unknown, fallback: string) {
  if (error instanceof Error) {
    if (error.message === "SUGGESTION_REVIEWED") return "This suggestion has already been reviewed. Return to zone suggestions to refresh the list.";
    if (error.message === "SUGGESTION_NOT_FOUND") return "This suggestion is no longer available.";
    if (error.message.startsWith("ZONE_EXISTS:")) return "A zone with that name already exists. Choose another name.";
  }
  return fallback;
}

export async function publishAdminZone(input: unknown): Promise<{ error: string } | { slug: string; assignedCount: number }> {
  if (!await hasAdminSession()) return { error: "Your admin session has expired. Sign in again to publish a zone." };
  const parsed = publicationSchema.safeParse(input);
  if (!parsed.success) return { error: "Check the zone name, state, and map coverage." };

  const { zone, suggestionId, reportIds } = parsed.data;
  let assignedCount: number;
  try {
    const repo = getRepository();
    const result = suggestionId
      ? await repo.publishZoneSuggestion(suggestionId, zone, reportIds)
      : await repo.publishZoneFromReports(zone, reportIds);
    assignedCount = result.assignedCount;
  } catch (error) {
    const fallback = "Could not save the zone. Try again.";
    const message = reviewError(error, fallback);
    if (message === fallback) console.error("Admin zone publication failed", error);
    return { error: message };
  }
  revalidatePath("/admin");
  revalidatePath("/");
  return { slug: zone.slug, assignedCount };
}

export async function dismissAdminSuggestion(_previous: string, formData: FormData): Promise<string> {
  if (!await hasAdminSession()) return "Your admin session has expired. Sign in again to dismiss a suggestion.";
  const id = suggestionIdSchema.safeParse(formData.get("suggestionId"));
  if (!id.success) return "This suggestion is no longer available.";
  try {
    await getRepository().dismissZoneSuggestion(id.data);
  } catch (error) {
    return reviewError(error, "Could not dismiss the suggestion. Try again.");
  }
  revalidatePath("/admin");
  redirect("/admin");
}
