"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { adminIsConfigured, endAdminSession, hasAdminSession, startAdminSession, verifyAdminPassword } from "@/lib/admin-session";
import { limitAdminLogin } from "@/lib/guardrails/admin-login-rate-limit";
import { createZoneSchema } from "@/lib/guardrails/validation";
import type { Message } from "@/lib/language";
import { getRepository } from "@/lib/repo";
import { SupabaseRepository } from "@/lib/repo/supabase-adapter";
import { SupabaseError } from "@/lib/supabase/admin";

const suggestionIdSchema = z.string().min(1).max(100);
const publicationSchema = z.object({
  zone: createZoneSchema,
  suggestionId: suggestionIdSchema.nullable(),
  reportIds: z.array(z.string().min(1).max(100)).max(500),
});

const zoneIdSchema = z.guid();
const zoneMutationSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("edit"),
    id: zoneIdSchema,
    details: createZoneSchema.omit({ defaultZoom: true }).extend({ slug: createZoneSchema.shape.slug.optional() }),
  }),
  z.object({ action: z.literal("publication"), id: zoneIdSchema, isPublished: z.boolean() }),
  z.object({
    action: z.literal("delete"),
    id: zoneIdSchema,
    pinMode: z.enum(["unassign", "reassign", "delete_pins"]).default("unassign"),
    targetZoneId: zoneIdSchema.optional(),
    expectedPinCount: z.number().int().nonnegative().safe(),
    confirmed: z.literal(true),
    confirmSlug: z.string().trim().max(64).optional(),
  }),
]);

export type ZoneMutationInput = z.input<typeof zoneMutationSchema>;

const reportId = z.string().regex(/^[a-zA-Z0-9-]{1,100}$/);
const reportModerationSchema = z.union([
  z.object({ id: reportId, removed: z.boolean() }).strict(),
  z.object({ id: reportId, cleared: z.boolean() }).strict(),
]);

export async function moderateAdminReport(input: unknown): Promise<{ saved: true } | { error: Message }> {
  if (!await hasAdminSession()) return { error: "Your admin session has expired. Sign in again to manage reports." };
  const parsed = reportModerationSchema.safeParse(input);
  if (!parsed.success) return { error: "This report is no longer available." };
  const { id } = parsed.data;
  const repo = getRepository();
  if (repo instanceof SupabaseRepository && !zoneIdSchema.safeParse(id).success) {
    return { error: "This report is no longer available." };
  }
  try {
    const changed = "removed" in parsed.data
      ? await repo.setAdminReportRemoved(id, parsed.data.removed)
      : await repo.setAdminReportCleared(id, parsed.data.cleared);
    if (!changed) return { error: "This report is no longer available." };
  } catch (error) {
    console.error("Admin report moderation failed", error);
    return { error: "Could not update the report. Try again." };
  }
  revalidatePath("/admin");
  revalidatePath("/");
  revalidatePath("/zone/[slug]", "page");
  return { saved: true };
}

const zoneDeletionErrors = {
  ZONE_NOT_FOUND: "This zone is no longer available.",
  INVALID_TARGET: "Choose another existing zone for the reports.",
  PIN_COUNT_CHANGED: "The pin count changed. Review the updated count and confirm again.",
  CONFIRM_DELETE_PINS: "Enter the current zone slug to confirm permanent pin deletion.",
} as const satisfies Record<string, Message>;

type ZoneMutationResult = { error: Message; refresh?: boolean }
  | { saved: true }
  | { affectedCount: number; photoKeys: string[] };

export async function mutateAdminZone(input: unknown): Promise<ZoneMutationResult> {
  if (!await hasAdminSession()) return { error: "Your admin session has expired. Sign in again to manage zones." };
  const repo = getRepository();
  if (!(repo instanceof SupabaseRepository)) return { error: "Zone management requires Supabase." };
  const parsed = zoneMutationSchema.safeParse(input);
  if (!parsed.success) return { error: "Check the zone details and confirmation." };

  const change = parsed.data;
  let result: ZoneMutationResult;
  try {
    if (change.action === "delete") {
      const deleted = await repo.deleteZone(change);
      if ("error" in deleted) {
        return { error: zoneDeletionErrors[deleted.error], refresh: deleted.error !== "CONFIRM_DELETE_PINS" };
      }
      result = deleted;
    } else {
      const saved = change.action === "edit"
        ? await repo.updateZoneDetails(change.id, change.details)
        : await repo.setZonePublished(change.id, change.isPublished);
      if (!saved) return { error: "This zone is no longer available.", refresh: true };
      result = { saved: true };
    }
  } catch (error) {
    if (error instanceof SupabaseError && error.code === "23505") {
      return { error: "That zone slug is already in use." };
    }
    console.error("Admin zone management failed", error);
    return { error: "Could not apply the zone change. Try again." };
  }

  revalidatePath("/admin");
  revalidatePath("/");
  revalidatePath("/zone/[slug]", "page");
  return result;
}

export async function signInAdmin(_previous: string, formData: FormData): Promise<string> {
  if (!adminIsConfigured()) return "Admin sign-in is unavailable. Contact the site operator.";
  const password = z.string().min(1).max(1024).safeParse(formData.get("password"));
  if (!password.success) return "Enter the admin password.";
  const retryAfter = await limitAdminLogin().catch((error: unknown) => {
    console.error("Admin sign-in rate limit failed", error);
    return null;
  });
  if (retryAfter === null) return "Admin sign-in is unavailable. Contact the site operator.";
  if (retryAfter > 0) return `Too many sign-in attempts. Try again in ${Math.ceil(retryAfter / 60)} minutes.`;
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
  redirect("/admin?tab=review");
}
