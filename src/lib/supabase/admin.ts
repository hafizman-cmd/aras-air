import "server-only";

import { createHmac } from "node:crypto";
import { isIP } from "node:net";

export function getSupabaseUrl(): string | undefined {
  return process.env.SUPABASE_URL?.trim() || process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
}

export function getSupabaseAdminRequest(path: string) {
  const base = getSupabaseUrl();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!base) throw new Error("Missing SUPABASE_URL or NEXT_PUBLIC_SUPABASE_URL");
  if (!key) throw new Error("Missing SUPABASE_SERVICE_ROLE_KEY");

  const url = new URL(path, base);
  const headers = new Headers({ apikey: key });
  if (!key.startsWith("sb_secret_")) headers.set("Authorization", `Bearer ${key}`);
  return { url, headers };
}

export class SupabaseError extends Error {
  constructor(path: string, status: number, readonly code?: string) {
    super(`Supabase ${path} failed with HTTP ${status}${code ? ` (${code})` : ""}`);
  }
}

export async function supabaseAdmin<T>(path: string, options: {
  query?: Record<string, string>;
  body?: unknown;
  prefer?: string;
  signal?: AbortSignal;
} = {}): Promise<T> {
  const { url, headers } = getSupabaseAdminRequest(`/rest/v1/${path}`);
  url.search = new URLSearchParams(options.query).toString();
  headers.set("Accept-Profile", "public");
  if (options.prefer) headers.set("Prefer", options.prefer);
  if (options.body !== undefined) {
    headers.set("Content-Type", "application/json");
    headers.set("Content-Profile", "public");
  }

  const response = await fetch(url, {
    method: options.body === undefined ? "GET" : "POST",
    body: JSON.stringify(options.body),
    headers,
    cache: "no-store",
    redirect: "error",
    signal: options.signal,
  });
  if (!response.ok) {
    const result = await response.json().catch(() => null);
    const code = typeof result?.code === "string" && /^[A-Z0-9]{5,8}$/.test(result.code)
      ? result.code
      : undefined;
    throw new SupabaseError(path, response.status, code);
  }
  return response.json() as Promise<T>;
}

export function trustedClientAddress(headers: Pick<Headers, "get">, header = process.env.RATE_LIMIT_IP_HEADER?.trim()): string | null {
  // The ingress must overwrite this header and supply a single client address.
  const address = header ? headers.get(header)?.trim() ?? "" : "";
  const version = address.includes("%") ? 0 : isIP(address);
  return version === 6
    ? new URL(`http://[${address}]/`).hostname
    : version === 4 ? address : null;
}

export function hashActor(request: Request): string {
  const salt = process.env.RATE_LIMIT_SALT;
  if (!salt?.trim()) throw new Error("Missing RATE_LIMIT_SALT");

  return createHmac("sha256", salt).update(trustedClientAddress(request.headers) ?? "shared").digest("hex");
}
