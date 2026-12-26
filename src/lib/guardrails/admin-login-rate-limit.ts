import "server-only";

import { createHmac } from "node:crypto";
import { headers } from "next/headers";
import { usesSupabase } from "../repo";
import { supabaseAdmin, trustedClientAddress } from "../supabase/admin";
import { checkRateLimit } from "./rate-limit";

export async function limitAdminLogin(): Promise<number | null> {
  const production = process.env.NODE_ENV === "production";
  const useSharedLimiter = usesSupabase();
  const header = process.env.RATE_LIMIT_IP_HEADER?.trim() ||
    (process.env.VERCEL === "1" ? "x-vercel-forwarded-for" : undefined);
  const address = trustedClientAddress(await headers(), header);

  if (!production && !useSharedLimiter) return checkRateLimit("admin_login", address ?? "local").retryAfterSec;

  const salt = process.env.RATE_LIMIT_SALT;
  if (!useSharedLimiter || !address || !salt?.trim()) return null;

  const actor = createHmac("sha256", salt).update(`admin_login:${address}`).digest("hex");
  const retryAfter = await supabaseAdmin<number>("rpc/consume_pin_rate_limit", {
    body: { p_key_hash: actor, p_bucket: "admin_login" },
    signal: AbortSignal.timeout(3000),
  });
  return Number.isInteger(retryAfter) && retryAfter >= 0 ? retryAfter : null;
}
