import "server-only";

import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";

const COOKIE_NAME = "arasair_admin_session";
const SESSION_SECONDS = 8 * 60 * 60;

function digest(value: string) {
  return createHash("sha256").update(value).digest();
}

function getAdminConfig() {
  const password = process.env.ADMIN_PASSWORD;
  if (!password || password.length < 16) return null;

  const secret = process.env.ADMIN_SESSION_SECRET?.trim();
  if (secret && /^[a-f0-9]{64}$/i.test(secret)) {
    return { password, key: Buffer.from(secret, "hex") };
  }
  if (secret || process.env.NODE_ENV === "production") return null;
  return { password, key: digest(password) };
}

export function adminIsConfigured() {
  return getAdminConfig() !== null;
}

export function verifyAdminPassword(value: string) {
  const config = getAdminConfig();
  return !!config && timingSafeEqual(digest(value), digest(config.password));
}

function signSession(payload: string, config: NonNullable<ReturnType<typeof getAdminConfig>>) {
  // Bind sessions to the password so rotating either credential invalidates them.
  return createHmac("sha256", config.key)
    .update("arasair/admin-session/v1\0")
    .update(digest(config.password))
    .update(payload)
    .digest("hex");
}

export async function hasAdminSession() {
  const config = getAdminConfig();
  if (!config) return false;

  const token = (await cookies()).get(COOKIE_NAME)?.value ?? "";
  const match = /^(v1\.(\d{1,12})\.[a-f0-9]{32})\.([a-f0-9]{64})$/.exec(token);
  if (!match) return false;

  const [, payload, expiresAt, signature] = match;
  return Number(expiresAt) > Math.floor(Date.now() / 1000)
    && timingSafeEqual(Buffer.from(signature, "hex"), Buffer.from(signSession(payload, config), "hex"));
}

const cookieOptions = {
  httpOnly: true,
  sameSite: "strict" as const,
  secure: process.env.NODE_ENV === "production",
  path: "/",
};

export async function startAdminSession() {
  const config = getAdminConfig();
  if (!config) throw new Error("Admin session is not configured.");

  const expiresAt = Math.floor(Date.now() / 1000) + SESSION_SECONDS;
  const payload = `v1.${expiresAt}.${randomBytes(16).toString("hex")}`;
  const token = `${payload}.${signSession(payload, config)}`;
  (await cookies()).set(COOKIE_NAME, token, { ...cookieOptions, maxAge: SESSION_SECONDS });
}

export async function endAdminSession() {
  (await cookies()).set(COOKIE_NAME, "", { ...cookieOptions, maxAge: 0 });
}
