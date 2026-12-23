import type { FloodMode, Passability, PinCategory, PinStatus } from "./types";
import { translateLabel, type Language } from "./language";

export interface CategoryMeta {
  id: PinCategory;
  code: string;
  label: string;
  shortLabel: string;
  modes: FloodMode[];
  isHazard: boolean;
  isCleared: boolean;
  defaultTtlMinutes: number;
  defaultPassability: Passability;
  defaultDepthCm: number | null;
  hint: string;
}

export const CATEGORIES: Record<PinCategory, CategoryMeta> = {
  flood_ankle: {
    id: "flood_ankle",
    code: "FLD-A",
    label: "Ankle-deep flood",
    shortLabel: "Ankle",
    modes: ["flash"],
    isHazard: false,
    isCleared: false,
    defaultTtlMinutes: 120,
    defaultPassability: "all_vehicles",
    defaultDepthCm: 15,
    hint: "Shallow standing water (~10-20 cm). Slow passage; watch stall risk for low cars.",
  },
  flood_knee: {
    id: "flood_knee",
    code: "FLD-K",
    label: "Knee-deep flood",
    shortLabel: "Knee",
    modes: ["flash"],
    isHazard: true,
    isCleared: false,
    defaultTtlMinutes: 180,
    defaultPassability: "high_clearance",
    defaultDepthCm: 45,
    hint: "Knee-deep water (~35-55 cm). Impassable for sedans and motorcycles.",
  },
  flood_deep: {
    id: "flood_deep",
    code: "FLD-D",
    label: "Deep flood",
    shortLabel: "Deep",
    modes: ["flash"],
    isHazard: true,
    isCleared: false,
    defaultTtlMinutes: 240,
    defaultPassability: "impassable",
    defaultDepthCm: 90,
    hint: "Waist-deep or higher (>70 cm). Do not enter on foot or by vehicle.",
  },
  fallen_tree: {
    id: "fallen_tree",
    code: "TRE",
    label: "Fallen tree",
    shortLabel: "Tree",
    modes: ["flash"],
    isHazard: false,
    isCleared: false,
    defaultTtlMinutes: 180,
    defaultPassability: "impassable",
    defaultDepthCm: null,
    hint: "Downed tree or debris obstructing one or more lanes.",
  },
  road_closed: {
    id: "road_closed",
    code: "CLS",
    label: "Road closed",
    shortLabel: "Closed",
    modes: ["flash"],
    isHazard: true,
    isCleared: false,
    defaultTtlMinutes: 240,
    defaultPassability: "impassable",
    defaultDepthCm: null,
    hint: "Road blocked or cordoned by PDRM/PBT/APM. Use noted detour.",
  },
  lorong_detour: {
    id: "lorong_detour",
    code: "DTR",
    label: "Clear detour",
    shortLabel: "Detour",
    modes: ["flash"],
    isHazard: false,
    isCleared: false,
    defaultTtlMinutes: 180,
    defaultPassability: "all_vehicles",
    defaultDepthCm: null,
    hint: "Passable back-lane or alternative lorong route around blockage.",
  },
  road_cut_off: {
    id: "road_cut_off",
    code: "CUT",
    label: "Road cut off",
    shortLabel: "Cut Off",
    modes: ["monsoon"],
    isHazard: true,
    isCleared: false,
    defaultTtlMinutes: 720,
    defaultPassability: "impassable",
    defaultDepthCm: 100,
    hint: "Main corridor submerged or severed. No road access.",
  },
  boat_access: {
    id: "boat_access",
    code: "BOT",
    label: "Boat access",
    shortLabel: "Boat",
    modes: ["monsoon"],
    isHazard: false,
    isCleared: false,
    defaultTtlMinutes: 720,
    defaultPassability: "boat_only",
    defaultDepthCm: null,
    hint: "Active jetty, boat staging point, or water-only crossing.",
  },
  pps_update: {
    id: "pps_update",
    code: "PPS",
    label: "Evacuation shelter (PPS)",
    shortLabel: "PPS",
    modes: ["monsoon"],
    isHazard: false,
    isCleared: false,
    defaultTtlMinutes: 1080,
    defaultPassability: "all_vehicles",
    defaultDepthCm: null,
    hint: "Pusat Pemindahan Sementara capacity, registration, or intake status.",
  },
  supply_sos: {
    id: "supply_sos",
    code: "SOS",
    label: "Urgent help request",
    shortLabel: "SOS",
    modes: ["monsoon"],
    isHazard: true,
    isCleared: false,
    defaultTtlMinutes: 720,
    defaultPassability: "boat_only",
    defaultDepthCm: null,
    hint: "Community report of urgent supplies or evacuation need. Also call 999.",
  },
  cleared: {
    id: "cleared",
    code: "CLR",
    label: "Cleared",
    shortLabel: "Cleared",
    modes: ["flash", "monsoon"],
    isHazard: false,
    isCleared: true,
    defaultTtlMinutes: 180,
    defaultPassability: "all_vehicles",
    defaultDepthCm: 0,
    hint: "Water receded or obstruction cleared. Passable with caution.",
  },
};

export const MODE_CATEGORIES: Record<FloodMode, PinCategory[]> = {
  flash: [
    "flood_ankle",
    "flood_knee",
    "flood_deep",
    "fallen_tree",
    "road_closed",
    "lorong_detour",
    "cleared",
  ],
  monsoon: [
    "road_cut_off",
    "boat_access",
    "pps_update",
    "supply_sos",
    "cleared",
  ],
};

export const MODE_TTL_OPTIONS: Record<FloodMode, Array<{ minutes: number; label: string }>> = {
  flash: [
    { minutes: 120, label: "2H" },
    { minutes: 180, label: "3H" },
    { minutes: 240, label: "4H" },
  ],
  monsoon: [
    { minutes: 720, label: "12H" },
    { minutes: 1080, label: "18H" },
    { minutes: 1440, label: "24H" },
  ],
};

export const MODE_LABELS: Record<FloodMode, { name: string; code: string; summary: string }> = {
  flash: {
    name: "Flash",
    code: "FLASH",
    summary: "Urban flash flood & street detours (2-4h TTL)",
  },
  monsoon: {
    name: "Monsoon",
    code: "MONSOON",
    summary: "Regional access, boat, PPS & SOS (12-24h TTL)",
  },
};

export const PASSABILITY_LABELS: Record<Passability, string> = {
  all_vehicles: "All vehicles (caution)",
  high_clearance: "4x4 / lorry only",
  boat_only: "Boat access only",
  impassable: "Impassable",
};

export function getCategoryMeta(category: PinCategory): CategoryMeta {
  return CATEGORIES[category];
}

export function getReportPresentation(category: PinCategory, status: PinStatus, language: Language = "en") {
  const label = translateLabel(language, status === "cleared" ? "Cleared" : getCategoryMeta(category).label);
  if (status === "expired") return { label, tone: "expired" } as const;
  if (status === "cleared" || category === "lorong_detour") {
    return { label, tone: "clear" } as const;
  }
  if (getCategoryMeta(category).isHazard) return { label, tone: "danger" } as const;
  if (category === "fallen_tree" || category === "flood_ankle") return { label, tone: "caution" } as const;
  return { label, tone: "info" } as const;
}

export function getCategoriesForMode(mode: FloodMode): CategoryMeta[] {
  return MODE_CATEGORIES[mode].map((id) => CATEGORIES[id]);
}

export function isCategoryValidForMode(category: PinCategory, mode: FloodMode): boolean {
  return CATEGORIES[category].modes.includes(mode);
}
