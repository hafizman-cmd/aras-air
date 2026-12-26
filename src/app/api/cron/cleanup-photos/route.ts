import { isAuthorizedCron } from "@/lib/cron-auth";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { deletePinPhotos } from "@/lib/supabase/pin-photos";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

const BATCH_SIZE = 100;
const responseHeaders = { "Cache-Control": "private, no-store" };

export async function GET(request: Request) {
  if (!isAuthorizedCron(request)) {
    return Response.json({ error: "Unauthorized" }, { status: 401, headers: responseHeaders });
  }

  const signal = AbortSignal.timeout(50_000);
  const startedAt = new Date().toISOString();
  const result = { deletedObjects: 0, clearedReports: 0, unconfirmedKeys: 0, failedBatches: 0 };
  let after = "";

  try {
    for (;;) {
      const candidates = await supabaseAdmin<{ object_key: string }[]>("rpc/list_pin_photo_cleanup_keys", {
        body: { p_started_at: startedAt, p_after: after, p_limit: BATCH_SIZE },
        signal,
      });
      if (candidates.length === 0) break;

      const keys = candidates.map(({ object_key }) => object_key);
      after = keys[keys.length - 1];
      try {
        result.deletedObjects += await deletePinPhotos(keys, signal);
        const batch = await supabaseAdmin<{ clearedReports: number; unconfirmedKeys: number }>(
          "rpc/finish_pin_photo_cleanup",
          { body: { p_started_at: startedAt, p_keys: keys }, signal },
        );
        result.clearedReports += batch.clearedReports;
        result.unconfirmedKeys += batch.unconfirmedKeys;
      } catch (error) {
        if (signal.aborted) throw error;
        console.error("Field photo cleanup batch failed", error);
        result.failedBatches += 1;
      }
      if (candidates.length < BATCH_SIZE) break;
    }
  } catch (error) {
    console.error("Field photo cleanup stopped", error);
    return Response.json({ ...result, error: "Cleanup interrupted" }, { status: 500, headers: responseHeaders });
  }

  const status = result.failedBatches || result.unconfirmedKeys ? 500 : 200;
  return Response.json(result, { status, headers: responseHeaders });
}
