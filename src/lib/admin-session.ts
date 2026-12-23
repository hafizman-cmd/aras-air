import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";

const COOKIE_NAME = "arasair_admin_session";
const SESSION_SECONDS = 8 * 60 * 60;
const runtime = globalThis as typeof globalThis & { __arasAirAdminSessions?: Map<string, number> };

function sessions() {
  return runtime.__arasAirAdminSessions ??= new Map();
}

function digest(value: string) {
  return createHash("sha256").update(value).digest();
}

export function adminIsConfigured() {
  return (process.env.ADMIN_PASSWORD?.length ?? 0) >= 16;
}

export function verifyAdminPassword(value: string) {
  const password = process.env.ADMIN_PASSWORD;
  return !!password && adminIsConfigured() && timingSafeEqual(digest(value), digest(password));
}

function sessionKey(token: string) {
  return digest(token).toString("hex");
}

export async function hasAdminSession() {
  if (!adminIsConfigured()) return false;
  const token = (await cookies()).get(COOKIE_NAME)?.value;
  return !!token && (sessions().get(sessionKey(token)) ?? 0) > Date.now();
}

const cookieOptions = {
  httpOnly: true,
  sameSite: "strict" as const,
  secure: process.env.NODE_ENV === "production",
  path: "/",
};

export async function startAdminSession() {
  const jar = await cookies();
  const current = jar.get(COOKIE_NAME)?.value;
  const activeSessions = sessions();
  if (current) activeSessions.delete(sessionKey(current));
  const now = Date.now();
  for (const [key, expiry] of activeSessions) {
    if (expiry <= now) activeSessions.delete(key);
  }
  const token = randomBytes(32).toString("base64url");
  activeSessions.set(sessionKey(token), now + SESSION_SECONDS * 1000);
  jar.set(COOKIE_NAME, token, { ...cookieOptions, maxAge: SESSION_SECONDS });
}

export async function endAdminSession() {
  const jar = await cookies();
  const token = jar.get(COOKIE_NAME)?.value;
  if (token) sessions().delete(sessionKey(token));
  jar.set(COOKIE_NAME, "", { ...cookieOptions, maxAge: 0 });
}
