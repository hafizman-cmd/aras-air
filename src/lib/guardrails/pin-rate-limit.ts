import "server-only";

import { NextResponse } from "next/server";
import { usesSupabase } from "../repo";
import { hashActor, supabaseAdmin } from "../supabase/admin";
import { checkRateLimit, hashClientIdentifier } from "./rate-limit";

export async function limitPinRequest(request: Request, bucket: "list_pins" | "create_pin" | "vote_pin") {
  const supabase = usesSupabase();
  const actorHash = supabase ? hashActor(request) : hashClientIdentifier(request);
  const retryAfter = supabase
    ? await supabaseAdmin<number>("rpc/consume_pin_rate_limit", {
      body: { p_key_hash: actorHash, p_bucket: bucket },
    })
    : checkRateLimit(bucket, actorHash).retryAfterSec;

  return {
    actorHash,
    rejection: retryAfter > 0 ? NextResponse.json(
      { error: "RATE_LIMITED", message: `Too many requests. Try again in ${retryAfter}s.` },
      { status: 429, headers: { "Retry-After": String(retryAfter) } }
    ) : null,
  };
}
