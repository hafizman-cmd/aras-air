import crypto from "crypto";
import fs from "fs";
import path from "path";
import { getReportCategory } from "../categories";
import { FEEDBACK_PAGE_SIZE, FEEDBACK_SUMMARY_SIZE, type FeedbackEntry, type FeedbackFilters, type FeedbackInbox, type FeedbackReview, type FeedbackSubmission } from "../feedback";
import { haversineMeters, isPointInZone } from "../geo";
import { checkRateLimit } from "../guardrails/rate-limit";
import { isPointInMalaysia, OutsideMalaysiaError } from "../malaysia-boundary";
import { PIN_PHOTO_MIME_TYPE, sanitizePinPhoto } from "../media/pin-photo";
import { buildSeedData } from "../seed";
import { computeZoneSummary } from "../share";
import { getEffectiveStatus, isCurrentPublicPin, isPinPhotoVisible, isRecentlyExpiredPin } from "../time";
import type {
  CreatePinInput,
  CreateZoneInput,
  HazardPin,
  PinVote,
  ReportCategory,
  VotePinInput,
  Zone,
  ZonePayload,
  ZoneSuggestion,
} from "../types";
import type { AdminReport, CreatePinResult, DataRepository } from "./types";

type LocalPin = HazardPin & { idempotencyKey?: string; statusBeforeAdminRemoval?: HazardPin["status"]; viewCount?: number };

interface LocalPinVote extends PinVote {
  voterHash?: string;
}

interface LocalStoreState {
  version: number;
  zones: Zone[];
  pins: LocalPin[];
  votes: LocalPinVote[];
  zoneSuggestions: ZoneSuggestion[];
  feedback: FeedbackEntry[];
  recentOutsideReportClients: Record<string, { client: string; createdAt: string }>;
}

const SUGGESTION_WINDOW_MS = 24 * 60 * 60 * 1000;
const SUGGESTION_RADIUS_KM = 1;
const SUGGESTION_MIN_CLIENTS = 3;
const SUGGESTION_CATEGORIES = new Set<ReportCategory>(["flood_ankle", "flood_knee", "flood_deep", "road_closed", "boat_access", "supply_sos"]);

const STORE_FILE = path.resolve(
  process.cwd(),
  process.env.LOCAL_STORE_PATH || ".data/aras-air-store.json"
);

const globalForStore = globalThis as typeof globalThis & {
  __arasAirLocalStore?: LocalStoreState;
};

function loadInitialState(): LocalStoreState {
  if (globalForStore.__arasAirLocalStore) {
    return globalForStore.__arasAirLocalStore;
  }

  try {
    if (fs.existsSync(STORE_FILE)) {
      const raw = fs.readFileSync(STORE_FILE, "utf8");
      const parsed = JSON.parse(raw) as LocalStoreState;
      if (parsed && Array.isArray(parsed.zones) && Array.isArray(parsed.pins)) {
        globalForStore.__arasAirLocalStore = {
          version: 2,
          zones: parsed.zones,
          pins: parsed.pins,
          votes: Array.isArray(parsed.votes) ? parsed.votes : [],
          zoneSuggestions: parsed.zoneSuggestions ?? [],
          feedback: parsed.feedback ?? [],
          recentOutsideReportClients: parsed.recentOutsideReportClients ?? {},
        };
        if ((parsed.version ?? 1) < 2) {
          const now = Date.now();
          for (const pin of parsed.pins) {
            if (Date.parse(pin.expiresAt) <= now || pin.category === "cleared") continue;
            if (pin.statusBeforeAdminRemoval === "cleared") pin.statusBeforeAdminRemoval = "active";
            if (pin.status === "cleared" || (pin.status === "hidden" && !pin.statusBeforeAdminRemoval && (pin.flagCount ?? 0) >= 5)) {
              pin.status = "active";
            }
          }
          persistState(globalForStore.__arasAirLocalStore);
        }
        return globalForStore.__arasAirLocalStore;
      }
    }
  } catch {
    // Fall back to fresh seeded state when store file is absent or unreadable.
  }

  const seed = buildSeedData();
  const initial: LocalStoreState = {
    version: 2,
    zones: seed.zones,
    pins: seed.pins,
    votes: [],
    zoneSuggestions: [],
    feedback: [],
    recentOutsideReportClients: {},
  };
  globalForStore.__arasAirLocalStore = initial;
  persistState(initial);
  return initial;
}

function persistState(state: LocalStoreState): void {
  try {
    const dir = path.dirname(STORE_FILE);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    fs.writeFileSync(STORE_FILE, JSON.stringify(state, null, 2), "utf8");
  } catch {
    // In read-only serverless environments, keep operating from in-memory state.
  }
}

function withNormalizedStatus(pin: LocalPin, nowMs: number = Date.now()): HazardPin {
  const normalized = {
    ...pin,
    hasPhoto: Boolean(pin.photoDataUrl),
    photoDataUrl: undefined,
    photoBytes: undefined,
    status: getEffectiveStatus(pin, nowMs),
  };
  delete normalized.statusBeforeAdminRemoval;
  delete normalized.idempotencyKey;
  delete normalized.viewCount;
  return normalized;
}

function writeStoreChanges(state: LocalStoreState) {
  const temporaryFile = `${STORE_FILE}.${crypto.randomUUID()}.tmp`;
  fs.mkdirSync(path.dirname(STORE_FILE), { recursive: true });
  try {
    fs.writeFileSync(temporaryFile, JSON.stringify(state, null, 2), { flag: "wx" });
    fs.renameSync(temporaryFile, STORE_FILE);
  } finally {
    fs.rmSync(temporaryFile, { force: true });
  }
  globalForStore.__arasAirLocalStore = state;
}

function buildZone(zones: Zone[], input: CreateZoneInput, now: string): Zone {
  if (zones.some((zone) => zone.slug === input.slug)) {
    throw new Error(`ZONE_EXISTS: A zone with slug "${input.slug}" already exists.`);
  }
  return {
    ...input,
    id: `zone-${crypto.randomUUID().slice(0, 8)}`,
    description: input.description || "",
    isSeeded: false,
    createdAt: now,
    updatedAt: now,
  };
}

function eligibleReports(pins: HazardPin[], zone: Zone, ids: Set<string>, nowMs: number) {
  return pins.filter((pin) => ids.has(pin.id) && pin.zoneSlug === null
    && getEffectiveStatus(pin, nowMs) === "active" && isPointInZone(pin, zone));
}

function pendingSuggestion(state: LocalStoreState, id: string) {
  const suggestion = state.zoneSuggestions.find((item) => item.id === id);
  if (!suggestion) throw new Error("SUGGESTION_NOT_FOUND");
  if (suggestion.review) throw new Error("SUGGESTION_REVIEWED");
  return suggestion;
}

function recordZoneSuggestion(state: LocalStoreState, pin: HazardPin, client: string, nowMs: number) {
  const cutoff = nowMs - SUGGESTION_WINDOW_MS;
  const recentClients = state.recentOutsideReportClients;
  for (const [id, report] of Object.entries(recentClients)) {
    if (Date.parse(report.createdAt) < cutoff) delete recentClients[id];
  }
  recentClients[pin.id] = { client, createdAt: pin.createdAt };

  const existing = state.zoneSuggestions.find((suggestion) =>
    !suggestion.review && isPointInZone(pin, { ...suggestion, corridorRadiusKm: suggestion.radiusKm })
    && !state.zones.some((zone) => isPointInZone({ lat: suggestion.centerLat, lng: suggestion.centerLng }, zone))
  );
  if (!existing && state.zoneSuggestions.some((suggestion) => suggestion.review
    && Date.parse(suggestion.review.reviewedAt) >= cutoff
    && isPointInZone(pin, { ...suggestion, corridorRadiusKm: suggestion.radiusKm }))) return;
  const centerLat = existing?.centerLat ?? pin.lat;
  const centerLng = existing?.centerLng ?? pin.lng;
  const supportingReports = new Map<string, string>();
  for (const candidate of state.pins) {
    const report = recentClients[candidate.id];
    if (candidate.zoneSlug !== null || !report || getEffectiveStatus(candidate, nowMs) === "cleared") continue;
    if (state.zones.some((zone) => isPointInZone(candidate, zone))) continue;
    if (haversineMeters(centerLat, centerLng, candidate.lat, candidate.lng) <= SUGGESTION_RADIUS_KM * 1000
      && !supportingReports.has(report.client)) {
      supportingReports.set(report.client, candidate.id);
    }
  }
  const reportIds = [...supportingReports.values()];
  if (reportIds.length < SUGGESTION_MIN_CLIENTS) return;

  if (existing) {
    existing.reportIds = reportIds;
    existing.updatedAt = pin.createdAt;
  } else {
    state.zoneSuggestions.push({
      id: `suggestion-${crypto.randomUUID()}`,
      centerLat,
      centerLng,
      radiusKm: SUGGESTION_RADIUS_KM,
      reportIds,
      createdAt: pin.createdAt,
      updatedAt: pin.createdAt,
    });
  }
}

export class LocalRepository implements DataRepository {
  private getState(): LocalStoreState {
    return loadInitialState();
  }

  async createFeedback(input: FeedbackSubmission): Promise<boolean> {
    const state = this.getState();
    if (state.feedback.some(({ id }) => id === input.id)) return false;
    const entry: FeedbackEntry = { ...input, status: "new", adminNote: "", createdAt: new Date().toISOString(), version: 1 };
    writeStoreChanges({ ...state, feedback: [...state.feedback, entry] });
    return true;
  }

  async countNewFeedback(): Promise<number> {
    return this.getState().feedback.filter(({ status }) => status === "new").length;
  }

  async listFeedback(filters: FeedbackFilters): Promise<FeedbackInbox> {
    const dated = this.getState().feedback.filter(({ createdAt }) =>
      (!filters.start || createdAt >= filters.start) && (!filters.end || createdAt < filters.end));
    const query = filters.query.toLowerCase();
    const matching = dated.filter((entry) =>
      (!filters.kind || entry.kind === filters.kind) &&
      (!filters.category || entry.category === filters.category) &&
      (!filters.screen || entry.screen === filters.screen) &&
      (!filters.status || entry.status === filters.status) && entry.message.toLowerCase().includes(query));
    matching.sort((a, b) => Number(b.status === "new") - Number(a.status === "new") ||
      b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));
    const offset = (filters.page - 1) * FEEDBACK_PAGE_SIZE;

    function countValues<Value extends string>(values: (Value | null)[]) {
      const counts = new Map<Value, number>();
      for (const value of values) {
        if (value !== null) counts.set(value, (counts.get(value) ?? 0) + 1);
      }
      return Array.from(counts, ([value, count]) => ({ value, count }))
        .sort((a, b) => b.count - a.count || a.value.localeCompare(b.value)).slice(0, FEEDBACK_SUMMARY_SIZE);
    }

    const problems = dated.filter(({ kind }) => kind === "problem");
    return {
      total: matching.length,
      entries: matching.slice(offset, offset + FEEDBACK_PAGE_SIZE),
      categories: countValues(problems.map(({ category }) => category)),
      screens: countValues(problems.map(({ screen }) => screen)),
    };
  }

  async reviewFeedback({ id, status, adminNote, version }: FeedbackReview): Promise<boolean> {
    const state = this.getState();
    const existing = state.feedback.find((entry) => entry.id === id);
    if (!existing || existing.version !== version) return false;
    const feedback = state.feedback.map((entry) => entry.id === id ? { ...entry, status, adminNote, version: version + 1 } : entry);
    writeStoreChanges({ ...state, feedback });
    return true;
  }

  async listZones(): Promise<Zone[]> {
    const state = this.getState();
    return [...state.zones].sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
  }

  async getZoneBySlug(slug: string): Promise<Zone | null> {
    const state = this.getState();
    return state.zones.find((z) => z.slug === slug) ?? null;
  }

  async createZone(input: CreateZoneInput): Promise<Zone> {
    return (await this.publishZoneFromReports(input, [])).zone;
  }

  async getZonePayload(slug: string, includeRecent = false): Promise<ZonePayload | null> {
    const state = this.getState();
    const zone = state.zones.find((z) => z.slug === slug);
    if (!zone) return null;

    const nowMs = Date.now();
    const pins = state.pins
      .filter((p) => p.zoneSlug === slug && p.status !== "hidden")
      .map((p) => withNormalizedStatus(p, nowMs))
      .filter((p) => p.status !== "cleared" || Date.parse(p.expiresAt) > nowMs)
      .filter((p) => !includeRecent || p.status !== "expired" || isRecentlyExpiredPin(p, nowMs))
      .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));

    return {
      zone,
      pins,
      summary: computeZoneSummary(pins, nowMs),
      generatedAt: new Date(nowMs).toISOString(),
    };
  }

  async getSharedPin(id: string): Promise<HazardPin | null> {
    const pin = this.getState().pins.find((candidate) => candidate.id === id && candidate.status !== "hidden");
    return pin ? withNormalizedStatus(pin) : null;
  }

  async listPins(zoneSlug?: string | null, includeRecent = false): Promise<HazardPin[]> {
    const state = this.getState();
    const nowMs = Date.now();
    return state.pins
      .filter((p) => zoneSlug === undefined || p.zoneSlug === zoneSlug)
      .filter((p) => !includeRecent || isCurrentPublicPin(p, nowMs) || isRecentlyExpiredPin(p, nowMs))
      .map((p) => withNormalizedStatus(p, nowMs))
      .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
  }

  async listReportPublicationTimes(startMs: number, endMs: number): Promise<string[]> {
    return this.getState().pins
      .filter((pin) => {
        // The starter store uses these IDs for sample reports.
        if (pin.status === "hidden" || pin.isPendingSync || /^pin-(sm|pm)-\d+$/.test(pin.id)) return false;
        const publishedAt = Date.parse(pin.createdAt);
        return publishedAt >= startMs && publishedAt < endMs;
      })
      .map((pin) => pin.createdAt);
  }

  async listAdminReports({ includeRecentlyExpiredAt }: { includeRecentlyExpiredAt?: number } = {}): Promise<AdminReport[]> {
    const nowMs = includeRecentlyExpiredAt ?? Date.now();
    return this.getState().pins
      .filter((pin) => {
        if (pin.statusBeforeAdminRemoval !== undefined) return true;
        return isPinPhotoVisible(pin, nowMs) ||
          (includeRecentlyExpiredAt !== undefined && isRecentlyExpiredPin(pin, nowMs));
      })
      .map((pin) => ({
        ...withNormalizedStatus(pin, nowMs),
        adminRemoved: pin.statusBeforeAdminRemoval !== undefined,
        viewCount: pin.viewCount ?? 0,
      }))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async recordPinView(id: string): Promise<void> {
    const state = this.getState();
    const pin = state.pins.find((item) => item.id === id);
    const nowMs = Date.now();
    if (!pin || pin.statusBeforeAdminRemoval || (!isPinPhotoVisible(pin, nowMs) && !isRecentlyExpiredPin(pin, nowMs))) return;

    const updated = { ...pin, viewCount: (pin.viewCount ?? 0) + 1 };
    writeStoreChanges({ ...state, pins: state.pins.map((item) => item.id === id ? updated : item) });
  }

  async setAdminReportRemoved(id: string, removed: boolean): Promise<boolean> {
    const state = this.getState();
    const pin = state.pins.find((item) => item.id === id);
    if (!pin || (pin.status === "hidden" && !pin.statusBeforeAdminRemoval)) return false;
    if (removed === Boolean(pin.statusBeforeAdminRemoval)) return true;

    const updated = {
      ...pin,
      status: removed ? "hidden" as const : pin.statusBeforeAdminRemoval ?? pin.status,
      statusBeforeAdminRemoval: removed ? pin.status : undefined,
      updatedAt: new Date().toISOString(),
    };
    writeStoreChanges({ ...state, pins: state.pins.map((item) => item.id === id ? updated : item) });
    return true;
  }

  async setAdminReportCleared(id: string, cleared: boolean): Promise<boolean> {
    const state = this.getState();
    const pin = state.pins.find((item) => item.id === id);
    if (!pin || pin.category === "cleared" || !isPinPhotoVisible(pin, Date.now())) return false;
    const status = cleared ? "cleared" : "active";
    if (pin.status === status && (!cleared || pin.adminClearedAt)) return true;

    const now = new Date().toISOString();
    const updated = { ...pin, status, adminClearedAt: cleared ? now : undefined, updatedAt: now } satisfies LocalPin;
    writeStoreChanges({ ...state, pins: state.pins.map((item) => item.id === id ? updated : item) });
    return true;
  }

  async getPinPhoto(id: string | null, actorHash: string) {
    const { retryAfterSec: retryAfter } = checkRateLimit("list_pins", actorHash);
    if (retryAfter > 0 || !id) return { reference: null, retryAfter };
    const pin = this.getState().pins.find((item) => item.id === id);
    return { reference: pin && isPinPhotoVisible(pin, Date.now()) ? pin.photoDataUrl ?? null : null, retryAfter };
  }

  async listZoneSuggestions(): Promise<ZoneSuggestion[]> {
    return [...this.getState().zoneSuggestions].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async publishZoneSuggestion(id: string, input: CreateZoneInput, reportIds: string[]) {
    return this.publishZoneFromReports(input, reportIds, id);
  }

  async publishZoneFromReports(input: CreateZoneInput, reportIds: string[], suggestionId?: string) {
    const state = this.getState();
    const suggestion = suggestionId ? pendingSuggestion(state, suggestionId) : null;
    const nowMs = Date.now();
    const reviewedAt = new Date(nowMs).toISOString();
    const zone = buildZone(state.zones, input, reviewedAt);
    const ids = new Set(suggestion ? reportIds.filter((reportId) => suggestion.reportIds.includes(reportId)) : reportIds);
    const assigned = new Set(eligibleReports(state.pins, zone, ids, nowMs).map((pin) => pin.id));
    const review = { status: "published" as const, reviewedAt, zoneSlug: zone.slug, assignedCount: assigned.size };
    writeStoreChanges({
      ...state,
      zones: [zone, ...state.zones],
      pins: state.pins.map((pin) => assigned.has(pin.id) ? { ...pin, zoneId: zone.id, zoneSlug: zone.slug } : pin),
      zoneSuggestions: suggestion ? state.zoneSuggestions.map((item) => item.id === suggestion.id ? { ...item, review } : item) : state.zoneSuggestions,
    });
    return { zone, assignedCount: assigned.size };
  }

  async dismissZoneSuggestion(id: string) {
    const state = this.getState();
    pendingSuggestion(state, id);
    const review = { status: "dismissed" as const, reviewedAt: new Date().toISOString() };
    writeStoreChanges({ ...state, zoneSuggestions: state.zoneSuggestions.map((item) => item.id === id ? { ...item, review } : item) });
  }

  async assignUnzonedReports(zoneSlug: string, reportIds: string[]): Promise<HazardPin[]> {
    const state = this.getState();
    const zone = state.zones.find((candidate) => candidate.slug === zoneSlug);
    if (!zone) throw new Error(`ZONE_NOT_FOUND: Unknown zone "${zoneSlug}".`);

    const nowMs = Date.now();
    const assigned = eligibleReports(state.pins, zone, new Set(reportIds), nowMs);
    if (assigned.length === 0) return [];

    for (const pin of assigned) {
      pin.zoneId = zone.id;
      pin.zoneSlug = zone.slug;
    }
    zone.updatedAt = new Date(nowMs).toISOString();
    persistState(state);
    return assigned.map((pin) => withNormalizedStatus(pin, nowMs));
  }

  async createPin(input: CreatePinInput, clientHash?: string): Promise<CreatePinResult> {
    if (this.getState().pins.some((pin) => pin.idempotencyKey === input.idempotencyKey)) {
      return { pin: null, deduplicated: true };
    }
    if (!isPointInMalaysia(input)) throw new OutsideMalaysiaError();
    const photo = input.photoDataUrl == null ? null : await sanitizePinPhoto(input.photoDataUrl);
    const state = this.getState();

    // Another submission can complete while the photo is being processed.
    if (photo && state.pins.some((pin) => pin.idempotencyKey === input.idempotencyKey)) {
      return { pin: null, deduplicated: true };
    }

    const zone = input.zoneSlug === null
      ? state.zones.filter((candidate) => isPointInZone(input, candidate))
        .sort((a, b) => a.corridorRadiusKm - b.corridorRadiusKm || a.slug.localeCompare(b.slug))[0]
      : state.zones.find((candidate) => candidate.slug === input.zoneSlug);
    if (input.zoneSlug !== null && !zone) {
      throw new Error(`ZONE_NOT_FOUND: Unknown zone "${input.zoneSlug}".`);
    }
    if (zone && !isPointInZone(input, zone)) {
      throw new Error(`OUTSIDE_ZONE: This location is outside ${zone.name}. Adjust the pin or choose a zone that covers it.`);
    }

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const expiresIso = new Date(nowMs + input.ttlMinutes * 60_000).toISOString();
    const isCleared = input.category === "cleared";

    const pin: LocalPin = {
      id: `pin-${crypto.randomUUID().slice(0, 8)}`,
      zoneId: zone?.id ?? null,
      zoneSlug: zone?.slug ?? null,
      mode: input.mode,
      category: input.category,
      title: input.title,
      streetName: input.streetName,
      note: input.note || "",
      detourNote: input.detourNote || "",
      depthCm: input.depthCm ?? null,
      passability: input.passability ?? null,
      lat: input.lat,
      lng: input.lng,
      reporterLabel: (input.reporterLabel || "ANON").toUpperCase(),
      photoDataUrl: photo ? `data:${PIN_PHOTO_MIME_TYPE};base64,${Buffer.from(photo).toString("base64")}` : null,
      photoBytes: photo?.byteLength ?? null,
      ttlMinutes: input.ttlMinutes,
      expiresAt: expiresIso,
      status: isCleared ? "cleared" : "active",
      confirmCount: isCleared ? 0 : 1,
      clearedCount: isCleared ? 1 : 0,
      lastConfirmedAt: nowIso,
      idempotencyKey: input.idempotencyKey,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    state.pins.unshift(pin);
    if (zone) zone.updatedAt = nowIso;
    if (!zone && clientHash && SUGGESTION_CATEGORIES.has(getReportCategory(pin.category))) {
      recordZoneSuggestion(state, pin, clientHash, nowMs);
    }
    persistState(state);

    return { pin: withNormalizedStatus(pin), deduplicated: false };
  }

  async votePin(
    input: VotePinInput,
    voterHash: string
  ): Promise<{ pin: HazardPin; deduplicated: boolean }> {
    const state = this.getState();

    const pin = state.pins.find((p) => p.id === input.pinId);
    const nowMs = Date.now();
    if (!pin || !isPinPhotoVisible(pin, nowMs)) {
      throw new Error("PIN_NOT_FOUND: Target report not found.");
    }

    const existingVote = state.votes.find((v) => v.pinId === pin.id && v.idempotencyKey === input.idempotencyKey)
      ?? state.votes.find((v) => v.pinId === pin.id && v.voterHash === voterHash && v.action === input.action);
    if (existingVote) {
      return { pin: withNormalizedStatus(pin, nowMs), deduplicated: true };
    }
    const nowIso = new Date(nowMs).toISOString();

    const vote: PinVote = {
      id: `vote-${crypto.randomUUID().slice(0, 8)}`,
      pinId: pin.id,
      action: input.action,
      idempotencyKey: input.idempotencyKey,
      note: input.note || "",
      createdAt: nowIso,
    };

    if (input.action === "confirm") {
      pin.confirmCount += 1;
      pin.lastConfirmedAt = nowIso;
      // Extend TTL lightly when confirmed still active (at least +60m up to original TTL).
      const extended = nowMs + Math.min(pin.ttlMinutes, 120) * 60_000;
      if (pin.status === "active" && Date.parse(pin.expiresAt) < extended) {
        pin.expiresAt = new Date(extended).toISOString();
      }
    } else if (input.action === "clear") {
      pin.clearedCount += 1;
    } else {
      pin.flagCount = (pin.flagCount ?? 0) + 1;
    }

    pin.updatedAt = nowIso;
    const zone = state.zones.find((z) => z.id === pin.zoneId);
    if (zone) zone.updatedAt = nowIso;

    state.votes.push({ ...vote, voterHash });
    persistState(state);

    return { pin: withNormalizedStatus(pin, nowMs), deduplicated: false };
  }
}
