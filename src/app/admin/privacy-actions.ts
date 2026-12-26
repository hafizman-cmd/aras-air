"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { hasAdminSession } from "@/lib/admin-session";
import { supabaseAdmin } from "@/lib/supabase/admin";

export async function markPrivacyRequestReviewed(form: FormData) {
  if (!await hasAdminSession()) redirect("/admin");
  const id = z.string().uuid().safeParse(form.get("id"));
  if (!id.success) redirect("/admin?tab=privacy&error=1");
  try {
    await supabaseAdmin("rpc/review_privacy_request", { body: { p_id: id.data } });
  } catch {
    redirect("/admin?tab=privacy&error=1");
  }
  revalidatePath("/admin");
  redirect("/admin?tab=privacy");
}
