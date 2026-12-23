import { MAX_UPLOAD_BYTES } from "../constants";

export interface CompressedPhoto {
  dataUrl: string;
  originalBytes: number;
  compressedBytes: number;
  width: number;
  height: number;
  mimeType: "image/webp" | "image/jpeg";
}

function estimateDataUrlBytes(dataUrl: string): number {
  const base64Index = dataUrl.indexOf(",");
  if (base64Index === -1) return dataUrl.length;
  const base64Len = dataUrl.length - base64Index - 1;
  const padding = dataUrl.endsWith("==") ? 2 : dataUrl.endsWith("=") ? 1 : 0;
  return Math.floor((base64Len * 3) / 4) - padding;
}

/**
 * Compresses an uploaded image client-side via <canvas> and strips EXIF/GPS metadata
 * automatically before storage or offline queuing (PDPA privacy safeguard).
 */
export async function compressPhotoClient(
  file: File,
  maxDimension: number = 960,
  quality: number = 0.72
): Promise<CompressedPhoto> {
  if (!file.type.startsWith("image/")) {
    throw new Error("Select a valid image file (JPEG, PNG, or WebP).");
  }

  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error("Could not open this photo. Choose a JPEG, PNG, or WebP image.");
  });
  const scale = Math.min(1, maxDimension / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    bitmap.close();
    throw new Error("Canvas context unavailable for image compression.");
  }

  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();

  // Prefer WebP for smaller payloads on flaky telco links; fall back to JPEG if unsupported.
  let mimeType: "image/webp" | "image/jpeg" = "image/webp";
  let dataUrl = canvas.toDataURL("image/webp", quality);
  if (!dataUrl.startsWith("data:image/webp;base64,")) {
    mimeType = "image/jpeg";
    dataUrl = canvas.toDataURL("image/jpeg", quality);
  }

  let compressedBytes = estimateDataUrlBytes(dataUrl);

  // If still above ~350 KB, step down quality once for faster offline sync.
  if (compressedBytes > 360_000) {
    dataUrl = canvas.toDataURL(mimeType, 0.56);
    compressedBytes = estimateDataUrlBytes(dataUrl);
  }

  if (!dataUrl.startsWith(`data:${mimeType};base64,`) || compressedBytes <= 0) {
    throw new Error("Could not prepare this photo. Choose another image.");
  }
  if (compressedBytes > MAX_UPLOAD_BYTES) {
    throw new Error("The compressed photo is too large. Choose a smaller image.");
  }

  return {
    dataUrl,
    originalBytes: file.size,
    compressedBytes,
    width,
    height,
    mimeType,
  };
}
