import { getCategoryMeta, getReportCategory, getReportPresentation, MODE_LABELS } from "./categories";
import { JPS_INFOBANJIR_NUMBER, SAFETY_DISCLAIMER_SHORT } from "./constants";
import { translate, type Language } from "./language";
import { formatMytStamp, getEffectiveStatus } from "./time";
import type { HazardPin, Zone, ZoneSummaryCounts } from "./types";

export function computeZoneSummary(pins: HazardPin[], nowMs: number = Date.now()): ZoneSummaryCounts {
  const byCategory: Record<string, number> = {};
  let active = 0;
  let hazard = 0;
  let cleared = 0;
  let expired = 0;

  for (const pin of pins) {
    const status = getEffectiveStatus(pin, nowMs);
    if (status === "cleared") {
      cleared += 1;
      byCategory.cleared = (byCategory.cleared || 0) + 1;
      continue;
    }
    if (status === "expired") {
      expired += 1;
      continue;
    }
    active += 1;
    const meta = getCategoryMeta(pin.category);
    if (meta.isHazard) hazard += 1;
    const category = getReportCategory(pin.category);
    byCategory[category] = (byCategory[category] || 0) + 1;
  }

  return {
    active,
    hazard,
    cleared,
    expired,
    total: pins.length,
    byCategory,
  };
}

function shareBaseUrl(baseUrl?: string): string {
  const rawBase =
    baseUrl ||
    process.env.NEXT_PUBLIC_APP_URL ||
    (typeof window !== "undefined" ? window.location.origin : "") ||
    "http://localhost:3000";
  return rawBase.replace(/\/+$/, "");
}

export function buildZoneShareUrl(slug: string, baseUrl?: string): string {
  return `${shareBaseUrl(baseUrl)}/zone/${slug}`;
}

export function buildReportShareUrl(id: string, baseUrl?: string): string {
  return `${shareBaseUrl(baseUrl)}/report/${encodeURIComponent(id)}`;
}

export function buildPlainTextSummary(
  zone: Zone,
  pins: HazardPin[],
  shareUrl: string,
  nowMs: number = Date.now(),
  language: Language = "en"
): string {
  const summary = computeZoneSummary(pins, nowMs);
  const stamp = formatMytStamp(new Date(nowMs).toISOString());
  const mode = language === "ms"
    ? translate(language, zone.mode === "flash" ? "Flash" : "Monsoon").toUpperCase()
    : MODE_LABELS[zone.mode].code;

  const activePins = pins
    .filter((p) => getEffectiveStatus(p, nowMs) === "active")
    .sort((a, b) => {
      const aHaz = getCategoryMeta(a.category).isHazard ? 1 : 0;
      const bHaz = getCategoryMeta(b.category).isHazard ? 1 : 0;
      if (aHaz !== bHaz) return bHaz - aHaz;
      return b.confirmCount - a.confirmCount;
    })
    .slice(0, 5);

  const lines: string[] = [
    `[ARAS AIR - ${mode}] ${zone.name} (${zone.state})`,
    translate(language, "Updated: {0}", stamp),
    translate(language, "Active: {0} | High-risk: {1} | Cleared: {2} | Expired: {3}", summary.active, summary.hazard, summary.cleared, summary.expired),
    "",
  ];

  if (activePins.length > 0) {
    lines.push(translate(language, "TOP ACTIVE REPORTS:"));
    for (const pin of activePins) {
      const { label } = getReportPresentation(pin.category, "active", language);
      const depthStr = pin.depthCm !== null && pin.depthCm > 0 ? ` (~${pin.depthCm}cm)` : "";
      lines.push(`- ${label} · ${pin.streetName}${depthStr} | ${pin.title}`);
      if (pin.detourNote.trim()) {
        lines.push(translate(language, "  Detour: {0}", pin.detourNote.trim()));
      }
    }
    lines.push("");
  } else {
    lines.push(translate(language, "No active hazard reports inside TTL window."));
    lines.push("");
  }

  lines.push(translate(language, "EMERGENCY: BOMBA/PDRM 999 | APM/NADMA 03-8064 2400 | JPS InfoBanjir {0}", JPS_INFOBANJIR_NUMBER));
  lines.push(translate(language, "Note: {0}", translate(language, SAFETY_DISCLAIMER_SHORT)));
  lines.push(translate(language, "Live map & offline snapshot: {0}", shareUrl));

  return lines.join("\n");
}
