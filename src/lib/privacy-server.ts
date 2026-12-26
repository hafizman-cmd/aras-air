import "server-only";

import { adminIsConfigured } from "@/lib/admin-session";
import { usesSupabase } from "@/lib/repo";
import { getSupabaseUrl, hashActor, supabaseAdmin } from "@/lib/supabase/admin";

export function privacyStorageConfigured() {
  return Boolean(usesSupabase() && getSupabaseUrl() && process.env.SUPABASE_SERVICE_ROLE_KEY?.trim());
}

export function getPrivacyOperator() {
  const operator = process.env.ARAS_AIR_PRIVACY_OPERATOR?.trim();
  if (process.env.ARAS_AIR_PRIVACY_ENABLED !== "true" || !operator || !process.env.CRON_SECRET?.trim()
    || !process.env.RATE_LIMIT_SALT?.trim() || !privacyStorageConfigured() || !adminIsConfigured()) return null;
  return operator;
}

export async function readPrivacySubmission(request: Request): Promise<unknown> {
  if (request.headers.get("sec-fetch-site") === "cross-site"
    || request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") return null;

  const reader = request.body?.getReader();
  if (!reader) return null;
  let size = 0;
  const chunks: Uint8Array[] = [];
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return JSON.parse(Buffer.concat(chunks, size).toString("utf8"));
      size += value.byteLength;
      if (size > 12_000) {
        void reader.cancel().catch(() => undefined);
        return null;
      }
      chunks.push(value);
    }
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}

export async function checkPrivacySubmissionLimit(request: Request, kind: "contact" | "consent") {
  // Use separate actor namespaces so privacy requests, consent and general feedback have independent limits.
  return supabaseAdmin<number>("rpc/consume_pin_rate_limit", {
    body: { p_key_hash: `privacy-${kind}:${hashActor(request)}`, p_bucket: "create_feedback" },
  });
}
