import type { HazardPin, PinStatus } from "./types";
import { translate, type Language } from "./language";

export const MYT_OFFSET_MS = 8 * 60 * 60 * 1000;
const RECENT_REPORT_WINDOW_MS = 24 * 60 * 60 * 1000;

export function recentReportCutoff(nowMs: number): number {
  return nowMs - RECENT_REPORT_WINDOW_MS;
}

export function isActivePublicPin(pin: HazardPin, nowMs: number): boolean {
  return pin.status === "active" && Date.parse(pin.expiresAt) > nowMs;
}

export function isAdminClearedPublicPin(pin: HazardPin, nowMs: number): boolean {
  return pin.status === "cleared" && pin.category !== "cleared" && Date.parse(pin.expiresAt) > nowMs;
}

export function isCurrentPublicPin(pin: HazardPin, nowMs: number): boolean {
  return isActivePublicPin(pin, nowMs) || isAdminClearedPublicPin(pin, nowMs);
}

export function isRecentlyExpiredPin(pin: HazardPin, nowMs: number): boolean {
  const expiry = Date.parse(pin.expiresAt);
  return !pin.isPendingSync && getEffectiveStatus(pin, nowMs) === "expired" &&
    expiry <= nowMs && expiry > recentReportCutoff(nowMs);
}

export function isPinPhotoVisible(pin: HazardPin, nowMs: number): boolean {
  return (pin.status === "active" || pin.status === "cleared") && Date.parse(pin.expiresAt) > nowMs;
}

export function getEffectiveStatus(pin: HazardPin, nowMs: number = Date.now()): PinStatus {
  if (pin.status === "hidden") return "hidden";
  if (pin.status === "cleared" || pin.category === "cleared") {
    return "cleared";
  }
  const expiresMs = Date.parse(pin.expiresAt);
  if (Number.isFinite(expiresMs) && expiresMs <= nowMs) {
    return "expired";
  }
  return pin.status;
}

export function getRemainingMs(expiresAt: string, nowMs: number = Date.now()): number {
  const expiresMs = Date.parse(expiresAt);
  if (!Number.isFinite(expiresMs)) return 0;
  return Math.max(0, expiresMs - nowMs);
}

export function formatTtlBadge(
  pin: HazardPin,
  nowMs: number = Date.now(),
  language: Language = "en"
): { label: string; isExpired: boolean; isExpiringSoon: boolean } {
  const status = getEffectiveStatus(pin, nowMs);
  if (status === "cleared") {
    return { label: translate(language, "Cleared"), isExpired: false, isExpiringSoon: false };
  }
  const remainingMs = getRemainingMs(pin.expiresAt, nowMs);
  if (remainingMs <= 0 || status === "expired") {
    return { label: translate(language, "Expired"), isExpired: true, isExpiringSoon: false };
  }
  const totalMinutes = Math.ceil(remainingMs / 60_000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  const label = hours > 0
    ? translate(language, "Expires in {0}h {1}m", hours, minutes)
    : translate(language, "Expires in {0}m", minutes);
  const isExpiringSoon = remainingMs <= 30 * 60_000;
  return { label, isExpired: false, isExpiringSoon };
}

export function formatAgeShort(isoString: string, nowMs: number = Date.now(), language: Language = "en"): string {
  const createdMs = Date.parse(isoString);
  if (!Number.isFinite(createdMs)) return translate(language, "Unknown");
  const diffMin = Math.max(0, Math.floor((nowMs - createdMs) / 60_000));
  if (diffMin < 1) return translate(language, "Just now");
  if (diffMin < 60) return translate(language, "{0} min ago", diffMin);
  const hours = Math.floor(diffMin / 60);
  if (hours < 24) return translate(language, hours === 1 ? "{0} hour ago" : "{0} hours ago", hours);
  const days = Math.floor(hours / 24);
  return translate(language, days === 1 ? "{0} day ago" : "{0} days ago", days);
}

export function formatMytClock(isoString: string): string {
  const ms = Date.parse(isoString);
  if (!Number.isFinite(ms)) return "--:-- MYT";
  const d = new Date(ms + MYT_OFFSET_MS);
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mm = String(d.getUTCMinutes()).padStart(2, "0");
  return `${hh}:${mm} MYT`;
}

export function formatMytStamp(isoString: string): string {
  const ms = Date.parse(isoString);
  if (!Number.isFinite(ms)) return "--";
  const d = new Date(ms + MYT_OFFSET_MS);
  const dd = String(d.getUTCDate()).padStart(2, "0");
  const mo = String(d.getUTCMonth() + 1).padStart(2, "0");
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mm = String(d.getUTCMinutes()).padStart(2, "0");
  return `${dd}/${mo} ${hh}:${mm} MYT`;
}
