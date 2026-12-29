import { FEEDBACK_PAGE_SIZE, FEEDBACK_SUMMARY_SIZE, type FeedbackFilters, type FeedbackInbox, type FeedbackReview, type FeedbackSubmission } from "../feedback";
import { isPointInZone } from "../geo";
import { isPointInMalaysia, OutsideMalaysiaError } from "../malaysia-boundary";
import { sanitizePinPhoto } from "../media/pin-photo";
import { computeZoneSummary } from "../share";
import { supabaseAdmin } from "../supabase/admin";
import { uploadPinPhoto } from "../supabase/pin-photos";
import { isCurrentPublicPin, isRecentlyExpiredPin, recentReportCutoff } from "../time";
import type {
  AdminZone,
  CreatePinInput,
  CreateZoneInput,
  HazardPin,
  VotePinInput,
  Zone,
  ZonePayload,
  ZonePinHandling,
  ZoneSuggestion,
} from "../types";
import type { AdminReport, CreatePinResult, DataRepository } from "./types";

interface ZoneRow {
  id: string;
  slug: string;
  name: string;
  state: string;
  mode: Zone["mode"];
  center_lat: number;
  center_lng: number;
  default_zoom: number;
  corridor_radius_km: number;
  description: string;
  is_seeded: boolean;
  is_published: boolean;
  created_at: string;
  updated_at: string;
}

type ZoneDetails = Omit<CreateZoneInput, "slug" | "defaultZoom"> & { slug?: string };
type DeleteZoneResult = {
  error: "ZONE_NOT_FOUND" | "INVALID_TARGET" | "PIN_COUNT_CHANGED" | "CONFIRM_DELETE_PINS";
} | { affectedCount: number; photoKeys: string[] };

interface PinRow {
  id: string;
  zone_id: string | null;
  zone: { slug: string } | null;
  mode: HazardPin["mode"];
  category: HazardPin["category"];
  title: string;
  street_name: string;
  note: string;
  detour_note: string;
  depth_cm: number | null;
  passability: HazardPin["passability"];
  lat: number;
  lng: number;
  reporter_label: string;
  has_photo: boolean;
  ttl_minutes: number;
  expires_at: string;
  status: HazardPin["status"];
  admin_cleared_at: string | null;
  confirm_count: number;
  cleared_count: number;
  flag_count: number;
  last_confirmed_at: string;
  created_at: string;
  updated_at: string;
}

const PIN_SELECT = [
  "id", "zone_id", "zone:zones(slug)", "mode", "category", "title", "street_name",
  "note", "detour_note", "depth_cm", "passability", "lat", "lng", "reporter_label",
  "has_photo", "ttl_minutes", "expires_at", "status", "confirm_count",
  "cleared_count", "flag_count", "last_confirmed_at", "created_at", "updated_at", "admin_cleared_at",
].join(",");

function toZone(row: ZoneRow): Zone {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    state: row.state,
    mode: row.mode,
    centerLat: row.center_lat,
    centerLng: row.center_lng,
    defaultZoom: row.default_zoom,
    corridorRadiusKm: row.corridor_radius_km,
    description: row.description,
    isSeeded: row.is_seeded,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toPin(row: PinRow): HazardPin {
  return {
    id: row.id,
    zoneId: row.zone_id,
    zoneSlug: row.zone?.slug ?? null,
    mode: row.mode,
    category: row.category,
    title: row.title,
    streetName: row.street_name,
    note: row.note,
    detourNote: row.detour_note,
    depthCm: row.depth_cm,
    passability: row.passability,
    lat: row.lat,
    lng: row.lng,
    reporterLabel: row.reporter_label,
    hasPhoto: row.has_photo,
    ttlMinutes: row.ttl_minutes,
    expiresAt: row.expires_at,
    status: row.status,
    adminClearedAt: row.status === "cleared" ? row.admin_cleared_at ?? undefined : undefined,
    confirmCount: row.confirm_count,
    clearedCount: row.cleared_count,
    flagCount: row.flag_count,
    lastConfirmedAt: row.last_confirmed_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function pinAlreadySubmitted(key: string) {
  const rows = await supabaseAdmin<{ id: string }[]>("pins", {
    query: { select: "id", idempotency_key: `eq.${key}`, limit: "1" },
  });
  return rows.length > 0;
}

async function listVisiblePins(zoneFilter: string | undefined, includeRecent: boolean): Promise<HazardPin[]> {
  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  const conditions = [
    `and(status.eq.active,expires_at.gt.${nowIso})`,
    `and(status.eq.cleared,category.neq.cleared,expires_at.gt.${nowIso})`,
  ];
  if (includeRecent) {
    const cutoff = new Date(recentReportCutoff(now)).toISOString();
    conditions.push(`and(status.in.(active,expired),category.neq.cleared,expires_at.gt.${cutoff},expires_at.lte.${nowIso})`);
  }
  const query: Record<string, string> = {
    select: PIN_SELECT,
    or: `(${conditions.join(",")})`,
    order: "updated_at.desc,id.asc",
  };
  if (zoneFilter) query.zone_id = zoneFilter;
  if (zoneFilter && !includeRecent) {
    const rows = await supabaseAdmin<PinRow[]>("pins", { query });
    return rows.map(toPin);
  }

  const pins = (await listPinRows<PinRow>(query)).map(toPin);
  if (!includeRecent) return pins;
  return pins.flatMap((pin): HazardPin[] => {
    if (isRecentlyExpiredPin(pin, now)) return [{ ...pin, status: "expired" }];
    return isCurrentPublicPin(pin, now) ? [pin] : [];
  });
}

async function listPinRows<T extends Pick<PinRow, "id">>(query: Record<string, string>): Promise<T[]> {
  const pageSize = 500;
  const pins = new Map<string, T>();
  for (let offset = 0; ; offset += pageSize) {
    const rows = await supabaseAdmin<T[]>("pins", {
      query: { ...query, limit: String(pageSize), offset: String(offset) },
    });
    for (const row of rows) pins.set(row.id, row);
    if (rows.length < pageSize) return [...pins.values()];
  }
}

export class SupabaseRepository implements DataRepository {
  createFeedback(input: FeedbackSubmission): Promise<boolean> {
    return supabaseAdmin<boolean>("rpc/create_app_feedback", { body: { submission: input } });
  }

  listFeedback(filters: FeedbackFilters): Promise<FeedbackInbox> {
    return supabaseAdmin<FeedbackInbox>("rpc/list_app_feedback", {
      body: { filters, page_size: FEEDBACK_PAGE_SIZE, summary_size: FEEDBACK_SUMMARY_SIZE },
    });
  }

  countNewFeedback(): Promise<number> {
    return supabaseAdmin<number>("rpc/count_new_app_feedback");
  }

  reviewFeedback(input: FeedbackReview): Promise<boolean> {
    return supabaseAdmin<boolean>("rpc/review_app_feedback", { body: { review: input } });
  }

  async listZones(): Promise<Zone[]> {
    const rows = await supabaseAdmin<ZoneRow[]>("zones", {
      query: { is_published: "eq.true", order: "updated_at.desc,id.asc" },
    });
    return rows.map(toZone);
  }

  async getZoneBySlug(slug: string): Promise<Zone | null> {
    const [row] = await supabaseAdmin<ZoneRow[]>("zones", { query: { slug: `eq.${slug}`, is_published: "eq.true" } });
    return row ? toZone(row) : null;
  }

  async listAdminZones(): Promise<AdminZone[]> {
    const rows = await supabaseAdmin<{ zone: ZoneRow; pinCount: number }[]>("rpc/list_admin_zones");
    return rows.map(({ zone, pinCount }) => ({ ...toZone(zone), isPublished: zone.is_published, pinCount }));
  }

  async updateZoneDetails(id: string, details: ZoneDetails): Promise<boolean> {
    const row = await supabaseAdmin<ZoneRow | null>("rpc/update_admin_zone", {
      body: { p_zone_id: id, p_changes: {
        slug: details.slug,
        name: details.name,
        state: details.state,
        mode: details.mode,
        center_lat: details.centerLat,
        center_lng: details.centerLng,
        corridor_radius_km: details.corridorRadiusKm,
        description: details.description,
      } },
    });
    return row !== null;
  }

  async setZonePublished(id: string, isPublished: boolean): Promise<boolean> {
    const row = await supabaseAdmin<ZoneRow | null>("rpc/update_admin_zone", {
      body: { p_zone_id: id, p_changes: { is_published: isPublished } },
    });
    return row !== null;
  }

  async deleteZone(input: {
    id: string;
    pinMode: ZonePinHandling;
    targetZoneId?: string;
    expectedPinCount: number;
    confirmSlug?: string;
  }): Promise<DeleteZoneResult> {
    return supabaseAdmin<DeleteZoneResult>("rpc/delete_admin_zone", {
      body: {
        p_zone_id: input.id,
        p_pin_mode: input.pinMode,
        p_target_zone_id: input.targetZoneId ?? null,
        p_expected_pin_count: input.expectedPinCount,
        p_confirm_slug: input.confirmSlug ?? null,
      },
    });
  }

  async createZone(input: CreateZoneInput): Promise<Zone> {
    return (await this.publishZoneFromReports(input, [])).zone;
  }

  async getZonePayload(slug: string, includeRecent = false): Promise<ZonePayload | null> {
    const zone = await this.getZoneBySlug(slug);
    if (!zone) return null;
    const pins = await listVisiblePins(`eq.${zone.id}`, includeRecent);
    return { zone, pins, summary: computeZoneSummary(pins), generatedAt: new Date().toISOString() };
  }

  async getSharedPin(id: string): Promise<HazardPin | null> {
    if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) return null;
    const [row] = await supabaseAdmin<PinRow[]>("pins", {
      query: { select: PIN_SELECT, id: `eq.${id}`, status: "neq.hidden", limit: "1" },
    });
    return row ? toPin(row) : null;
  }

  async listPins(zoneSlug?: string | null, includeRecent = false): Promise<HazardPin[]> {
    if (zoneSlug === undefined) return listVisiblePins(undefined, includeRecent);
    if (zoneSlug === null) return listVisiblePins("is.null", includeRecent);
    const zone = await this.getZoneBySlug(zoneSlug);
    return zone ? listVisiblePins(`eq.${zone.id}`, includeRecent) : [];
  }

  async listReportPublicationTimes(startMs: number, endMs: number): Promise<string[]> {
    const start = new Date(startMs).toISOString();
    const end = new Date(endMs).toISOString();
    const rows = await listPinRows<Pick<PinRow, "id" | "created_at">>({
      select: "id,created_at",
      and: `(created_at.gte.${start},created_at.lt.${end})`,
      status: "neq.hidden",
      order: "created_at.asc,id.asc",
    });
    return rows.map((row) => row.created_at);
  }

  async listAdminReports({ includeRecentlyExpiredAt }: { includeRecentlyExpiredAt?: number } = {}): Promise<AdminReport[]> {
    const now = includeRecentlyExpiredAt === undefined ? "now" : new Date(includeRecentlyExpiredAt).toISOString();
    const conditions = [`and(status.in.(active,cleared),expires_at.gt.${now})`, "status_before_admin_removal.not.is.null"];
    if (includeRecentlyExpiredAt !== undefined) {
      const cutoff = new Date(recentReportCutoff(includeRecentlyExpiredAt)).toISOString();
      conditions.push(`and(status.in.(active,expired),category.neq.cleared,expires_at.gt.${cutoff},expires_at.lte.${now})`);
    }
    const rows = await listPinRows<PinRow & {
      status_before_admin_removal: PinRow["status"] | null;
      pin_report_views: { view_count: number } | null;
    }>({
      select: `${PIN_SELECT},status_before_admin_removal,pin_report_views(view_count)`,
      or: `(${conditions.join(",")})`,
      order: "created_at.desc,id.asc",
    });
    return rows.map((row) => ({
      ...toPin(row),
      adminRemoved: row.status_before_admin_removal !== null,
      viewCount: row.pin_report_views?.view_count ?? 0,
    }));
  }

  async recordPinView(id: string): Promise<void> {
    await supabaseAdmin<boolean>("rpc/record_pin_view", { body: { p_pin_id: id } });
  }

  async setAdminReportRemoved(id: string, removed: boolean): Promise<boolean> {
    return supabaseAdmin<boolean>("rpc/set_admin_report_removed", {
      body: { p_pin_id: id, p_removed: removed },
    });
  }

  async setAdminReportCleared(id: string, cleared: boolean): Promise<boolean> {
    return supabaseAdmin<boolean>("rpc/set_admin_report_cleared", {
      body: { p_pin_id: id, p_cleared: cleared },
    });
  }

  async getPinPhoto(id: string | null, actorHash: string) {
    return supabaseAdmin<{ reference: string | null; retryAfter: number }>("rpc/get_visible_pin_photo", {
      body: { p_pin_id: id, p_actor_hash: actorHash },
    });
  }

  async listZoneSuggestions(): Promise<ZoneSuggestion[]> {
    // Supabase stores published zones, while suggestion records live in the local store.
    return [];
  }

  async publishZoneSuggestion(): Promise<{ zone: Zone; assignedCount: number }> {
    throw new Error("SUGGESTION_NOT_FOUND");
  }

  async publishZoneFromReports(input: CreateZoneInput, reportIds: string[]): Promise<{ zone: Zone; assignedCount: number }> {
    const result = await supabaseAdmin<{ zone: ZoneRow; assignedCount: number } | null>("rpc/publish_zone", {
      body: {
        p_zone: {
          slug: input.slug,
          name: input.name,
          state: input.state,
          mode: input.mode,
          center_lat: input.centerLat,
          center_lng: input.centerLng,
          default_zoom: input.defaultZoom,
          corridor_radius_km: input.corridorRadiusKm,
          description: input.description ?? "",
        },
        p_report_ids: reportIds.filter((id) => /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id)),
      },
    });
    if (!result) throw new Error(`ZONE_EXISTS: A zone with slug "${input.slug}" already exists.`);
    return { zone: toZone(result.zone), assignedCount: result.assignedCount };
  }

  async dismissZoneSuggestion(): Promise<void> {
    throw new Error("SUGGESTION_NOT_FOUND");
  }

  async assignUnzonedReports(): Promise<HazardPin[]> {
    throw new Error("NOT_IMPLEMENTED: Implement assignUnzonedReports for Supabase.");
  }

  async createPin(input: CreatePinInput, clientHash?: string): Promise<CreatePinResult> {
    if (await pinAlreadySubmitted(input.idempotencyKey)) return { pin: null, deduplicated: true };

    if (!isPointInMalaysia(input)) throw new OutsideMalaysiaError();
    const zone = input.zoneSlug === null
      ? (await this.listZones()).filter((candidate) => isPointInZone(input, candidate))
        .sort((a, b) => a.corridorRadiusKm - b.corridorRadiusKm || a.slug.localeCompare(b.slug))[0]
      : await this.getZoneBySlug(input.zoneSlug);
    if (input.zoneSlug !== null && !zone) {
      throw new Error(`ZONE_NOT_FOUND: Unknown zone "${input.zoneSlug}".`);
    }
    if (zone && !isPointInZone(input, zone)) {
      throw new Error(`OUTSIDE_ZONE: This location is outside ${zone.name}. Adjust the pin or choose a zone that covers it.`);
    }

    const photo = input.photoDataUrl == null ? null : await sanitizePinPhoto(input.photoDataUrl);
    const photoPath = photo ? await uploadPinPhoto(input.idempotencyKey, photo) : null;

    const cleared = input.category === "cleared";
    const [inserted] = await supabaseAdmin<PinRow[]>("pins", {
      query: { on_conflict: "idempotency_key", select: PIN_SELECT },
      prefer: "resolution=ignore-duplicates,return=representation",
      body: {
        zone_id: zone?.id ?? null,
        mode: input.mode,
        category: input.category,
        title: input.title,
        street_name: input.streetName,
        note: input.note ?? "",
        detour_note: input.detourNote ?? "",
        depth_cm: input.depthCm ?? null,
        passability: input.passability ?? null,
        lat: input.lat,
        lng: input.lng,
        reporter_label: input.reporterLabel || "ANON",
        photo_url: photoPath,
        photo_bytes: photo?.byteLength ?? null,
        ttl_minutes: input.ttlMinutes,
        expires_at: new Date(Date.now() + input.ttlMinutes * 60_000).toISOString(),
        status: cleared ? "cleared" : "active",
        confirm_count: cleared ? 0 : 1,
        cleared_count: cleared ? 1 : 0,
        idempotency_key: input.idempotencyKey,
        source_hash: clientHash ?? null,
      },
    });
    return inserted ? { pin: toPin(inserted), deduplicated: false } : { pin: null, deduplicated: true };
  }

  async votePin(
    input: VotePinInput,
    voterHash: string
  ): Promise<{ pin: HazardPin; deduplicated: boolean }> {
    const result = await supabaseAdmin<{ pin: PinRow; deduplicated: boolean } | null>("rpc/record_pin_vote", {
      body: {
        p_pin_id: input.pinId,
        p_action: input.action,
        p_idempotency_key: input.idempotencyKey,
        p_voter_hash: voterHash,
        p_note: input.note ?? "",
      },
    });
    if (!result) throw new Error("PIN_NOT_FOUND: No available report for this vote.");

    return { pin: toPin(result.pin), deduplicated: result.deduplicated };
  }
}
