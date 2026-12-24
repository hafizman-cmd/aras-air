import type { FloodMode, Passability, PinCategory, PinStatus, ReportCategory } from "./types";
import { translateLabel, type Language } from "./language";

interface CategoryMeta {
  code: string;
  label: string;
  isHazard: boolean;
  defaultTtlMinutes: number;
}

const CATEGORIES: Record<ReportCategory, CategoryMeta> = {
  flood_ankle: {
    code: "FLD-A",
    label: "Ankle-deep flood",
    isHazard: false,
    defaultTtlMinutes: 120,
  },
  flood_knee: {
    code: "FLD-K",
    label: "Knee-deep flood",
    isHazard: true,
    defaultTtlMinutes: 180,
  },
  flood_deep: {
    code: "FLD-D",
    label: "Deep flood",
    isHazard: true,
    defaultTtlMinutes: 240,
  },
  road_closed: {
    code: "CLS",
    label: "Road cut off / closed",
    isHazard: true,
    defaultTtlMinutes: 240,
  },
  fallen_tree: {
    code: "TRE",
    label: "Fallen tree",
    isHazard: false,
    defaultTtlMinutes: 180,
  },
  boat_access: {
    code: "BOT",
    label: "Boat access",
    isHazard: false,
    defaultTtlMinutes: 720,
  },
  pps_update: {
    code: "PPS",
    label: "Evacuation shelter (PPS)",
    isHazard: false,
    defaultTtlMinutes: 1080,
  },
  supply_sos: {
    code: "SOS",
    label: "Urgent help request",
    isHazard: true,
    defaultTtlMinutes: 720,
  },
  lorong_detour: {
    code: "DTR",
    label: "Clear detour",
    isHazard: false,
    defaultTtlMinutes: 180,
  },
  cleared: {
    code: "CLR",
    label: "Cleared",
    isHazard: false,
    defaultTtlMinutes: 180,
  },
};

export const MODE_TTL_OPTIONS: Record<FloodMode, Array<{ minutes: number; label: string }>> = {
  flash: [
    { minutes: 120, label: "2H" },
    { minutes: 180, label: "3H" },
    { minutes: 240, label: "4H" },
  ],
  monsoon: [
    { minutes: 180, label: "3H" },
    { minutes: 720, label: "12H" },
    { minutes: 1080, label: "18H" },
    { minutes: 1440, label: "24H" },
  ],
};

export const MODE_DEFAULT_TTL: Record<FloodMode, number> = { flash: 180, monsoon: 1080 };

export const MODE_LABELS: Record<FloodMode, { name: string; code: string }> = {
  flash: {
    name: "Flash",
    code: "FLASH",
  },
  monsoon: {
    name: "Monsoon",
    code: "MONSOON",
  },
};

export const PASSABILITY_LABELS: Record<Passability, string> = {
  all_vehicles: "All vehicles (caution)",
  high_clearance: "4x4 / lorry only",
  boat_only: "Boat access only",
  impassable: "Impassable",
};

export function getReportCategory(category: PinCategory): ReportCategory {
  return category === "road_cut_off" ? "road_closed" : category;
}

export function getCategoryMeta(category: PinCategory): CategoryMeta {
  return CATEGORIES[getReportCategory(category)];
}

export function getReportPresentation(category: PinCategory, status: PinStatus, language: Language = "en") {
  const meta = getCategoryMeta(category);
  const label = translateLabel(language, status === "cleared" ? "Cleared" : meta.label);
  if (status === "expired") return { label, tone: "expired" } as const;
  if (status === "cleared" || category === "lorong_detour") {
    return { label, tone: "clear" } as const;
  }
  if (meta.isHazard) return { label, tone: "danger" } as const;
  if (category === "fallen_tree" || category === "flood_ankle") return { label, tone: "caution" } as const;
  return { label, tone: "info" } as const;
}
