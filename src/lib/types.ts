export type FloodMode = "flash" | "monsoon";

export const REPORT_CATEGORIES = [
  "flood_ankle",
  "flood_knee",
  "flood_deep",
  "road_closed",
  "fallen_tree",
  "boat_access",
  "pps_update",
  "supply_sos",
  "lorong_detour",
  "cleared",
] as const;

// Existing pins and queued reports can still use road_cut_off.
export const PIN_CATEGORIES = [...REPORT_CATEGORIES, "road_cut_off"] as const;

export type ReportCategory = (typeof REPORT_CATEGORIES)[number];
export type PinCategory = (typeof PIN_CATEGORIES)[number];

export type PinStatus = "active" | "cleared" | "expired" | "hidden";

export type Passability =
  | "all_vehicles"
  | "high_clearance"
  | "boat_only"
  | "impassable";

export type VoteAction = "confirm" | "clear" | "flag";

export interface Zone {
  id: string;
  slug: string;
  name: string;
  state: string;
  mode: FloodMode;
  centerLat: number;
  centerLng: number;
  defaultZoom: number;
  corridorRadiusKm: number;
  description: string;
  isSeeded: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AdminZone extends Zone {
  isPublished: boolean;
  pinCount: number;
}

export type ZonePinHandling = "unassign" | "reassign" | "delete_pins";

export interface HazardPin {
  id: string;
  zoneId: string | null;
  zoneSlug: string | null;
  mode: FloodMode;
  category: PinCategory;
  title: string;
  streetName: string;
  note: string;
  detourNote: string;
  depthCm: number | null;
  passability: Passability | null;
  lat: number;
  lng: number;
  reporterLabel: string;
  /** Absent on older cached pin payloads. */
  hasPhoto?: boolean;
  photoDataUrl?: string | null;
  photoBytes?: number | null;
  ttlMinutes: number;
  expiresAt: string;
  status: PinStatus;
  adminClearedAt?: string;
  confirmCount: number;
  clearedCount: number;
  flagCount?: number;
  lastConfirmedAt: string;
  createdAt: string;
  updatedAt: string;
  /** Client-only flag indicating this pin is queued locally awaiting sync */
  isPendingSync?: boolean;
}

export interface PinVote {
  id: string;
  pinId: string;
  action: VoteAction;
  idempotencyKey: string;
  note: string;
  createdAt: string;
}

export interface CreateZoneInput {
  slug: string;
  name: string;
  state: string;
  mode: FloodMode;
  centerLat: number;
  centerLng: number;
  defaultZoom: number;
  corridorRadiusKm: number;
  description?: string;
}

export interface PlaceSearchResult {
  name: string;
  locality: string;
  state: string;
  lat: number;
  lng: number;
}

export interface CreatePinInput {
  zoneSlug: string | null;
  mode: FloodMode;
  category: PinCategory;
  title: string;
  streetName: string;
  note?: string;
  detourNote?: string;
  depthCm?: number | null;
  passability?: Passability | null;
  lat: number;
  lng: number;
  reporterLabel?: string;
  photoDataUrl?: string | null;
  photoBytes?: number | null;
  ttlMinutes: number;
  idempotencyKey: string;
}

export interface ZoneSuggestion {
  id: string;
  centerLat: number;
  centerLng: number;
  radiusKm: number;
  reportIds: string[];
  createdAt: string;
  updatedAt: string;
  review?: { status: "dismissed"; reviewedAt: string }
    | { status: "published"; reviewedAt: string; zoneSlug: string; assignedCount: number };
}

export interface VotePinInput {
  pinId: string;
  action: VoteAction;
  idempotencyKey: string;
  note?: string;
}

export interface ZoneSummaryCounts {
  active: number;
  hazard: number;
  cleared: number;
  expired: number;
  total: number;
  byCategory: Record<string, number>;
}

export interface ZonePayload {
  zone: Zone;
  pins: HazardPin[];
  summary: ZoneSummaryCounts;
  generatedAt: string;
}

export interface PendingQueueItem {
  id: string;
  type: "create_pin" | "vote_pin";
  idempotencyKey: string;
  payload: CreatePinInput | VotePinInput;
  createdAt: string;
  attempts: number;
  lastError: string | null;
  status: "pending" | "syncing" | "failed";
}

export interface CachedZoneSnapshot {
  slug: string;
  zone: Zone;
  pins: HazardPin[];
  savedAt: string;
  reportsAt?: string | null;
  tileCount: number;
  approxBytes: number;
  tileSource?: string;
  tileTargetCount?: number;
}

export interface EmergencyContact {
  id: string;
  code: string;
  name: string;
  number: string;
  channel: string;
  notes: string;
  url?: string;
}
