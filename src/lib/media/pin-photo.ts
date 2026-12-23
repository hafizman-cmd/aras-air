import "server-only";

import sharp from "sharp";
import { MAX_UPLOAD_BYTES } from "../constants";

export const PIN_PHOTO_MIME_TYPE = "image/webp";

export class PinPhotoError extends Error {
  constructor(
    readonly code: "INVALID_PHOTO" | "PHOTO_TOO_LARGE" | "PHOTO_UPLOAD_FAILED",
    readonly status: 400 | 413 | 503,
    message: string
  ) {
    super(message);
  }
}

function tooLarge() {
  return new PinPhotoError("PHOTO_TOO_LARGE", 413, "The field photo exceeds 1.5 MB. Choose a smaller photo.");
}

export async function sanitizePinPhoto(dataUrl: string, options?: { legacy: boolean }): Promise<Uint8Array<ArrayBuffer>> {
  const invalid = () => new PinPhotoError("INVALID_PHOTO", 400, "The field photo could not be read. Attach a valid JPEG or WebP photo.");
  const separator = dataUrl.indexOf(",");
  const header = dataUrl.slice(0, separator);
  if (header !== "data:image/jpeg;base64" && header !== "data:image/webp;base64") throw invalid();

  // Older rows could use up to 2,100,000 characters of base64 data and header.
  const inputLimit = options?.legacy ? 1_575_000 : MAX_UPLOAD_BYTES;
  const encoded = dataUrl.slice(separator + 1);
  if (encoded.length > 4 * Math.ceil(inputLimit / 3)) throw tooLarge();
  const input = Buffer.from(encoded, "base64");
  if (input.byteLength > inputLimit) throw tooLarge();
  if (input.toString("base64") !== encoded) throw invalid();

  const matchesMime = header === "data:image/jpeg;base64"
    ? input[0] === 0xff && input[1] === 0xd8 && input[2] === 0xff
    : input.toString("latin1", 0, 4) === "RIFF" && input.toString("latin1", 8, 12) === "WEBP";
  if (!matchesMime) throw invalid();

  let output: Uint8Array;
  try {
    // Orient the pixels before encoding a still image. Sharp drops source metadata by default.
    output = (await sharp(input, { autoOrient: true, failOn: "warning", limitInputPixels: 16_000_000 })
      .resize({ width: 960, height: 960, fit: "inside", withoutEnlargement: true })
      .webp({ quality: 82 })
      .toUint8Array()).data;
  } catch {
    throw invalid();
  }
  if (output.byteLength > MAX_UPLOAD_BYTES) throw tooLarge();
  return output.slice();
}
