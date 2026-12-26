import "server-only";

import { createHash } from "node:crypto";
import { PIN_PHOTO_MIME_TYPE, PinPhotoError } from "../media/pin-photo";
import { getSupabaseAdminRequest } from "./admin";

const BUCKET = "pin-photos";

export async function uploadPinPhoto(idempotencyKey: string, bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  // Only reuse objects from the current hour, well inside the 24-hour orphan grace period.
  const uploadHour = Math.floor(Date.now() / 3_600_000);
  const digest = createHash("sha256").update(JSON.stringify([idempotencyKey, uploadHour])).update(bytes).digest("hex");
  const path = `${digest}.webp`;
  try {
    const { url, headers } = getSupabaseAdminRequest(`/storage/v1/object/${BUCKET}/${path}`);
    headers.set("Content-Type", PIN_PHOTO_MIME_TYPE);
    headers.set("x-upsert", "false");
    const response = await fetch(url, { method: "POST", headers, body: bytes, cache: "no-store", redirect: "error" });
    if (response.ok) return path;

    if (response.status === 400 || response.status === 409) {
      const error = await response.json().catch(() => null);
      // An interrupted or concurrent submission may already have stored these exact bytes.
      if (String(error?.statusCode) === "409" || error?.code === "KeyAlreadyExists" || error?.code === "ResourceAlreadyExists") return path;
    }
    throw new Error(`Storage returned HTTP ${response.status}`);
  } catch (error) {
    console.error("Unable to upload field photo", error);
    throw new PinPhotoError("PHOTO_UPLOAD_FAILED", 503, "The field photo could not be uploaded. Try syncing again shortly.");
  }
}

export async function deletePinPhotos(paths: string[], signal: AbortSignal): Promise<number> {
  const { url, headers } = getSupabaseAdminRequest(`/storage/v1/object/${BUCKET}`);
  headers.set("Content-Type", "application/json");
  const response = await fetch(url, {
    method: "DELETE",
    headers,
    body: JSON.stringify({ prefixes: paths }),
    cache: "no-store",
    redirect: "error",
    signal,
  });
  if (!response.ok) throw new Error(`Unable to delete field photos (HTTP ${response.status})`);
  const deleted = await response.json();
  if (!Array.isArray(deleted)) throw new Error("Unexpected Storage delete response");
  return deleted.length;
}

export async function downloadPinPhoto(path: string): Promise<ReadableStream<Uint8Array> | null> {
  if (!/^[0-9a-f]{64}\.webp$/.test(path)) return null;
  const { url, headers } = getSupabaseAdminRequest(`/storage/v1/object/authenticated/${BUCKET}/${path}`);
  const response = await fetch(url, { headers, cache: "no-store", redirect: "error" });
  if (response.status === 404) return null;
  if (!response.ok || !response.body) throw new Error(`Unable to download field photo (HTTP ${response.status})`);
  return response.body;
}
