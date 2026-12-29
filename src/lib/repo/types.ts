import type { FeedbackFilters, FeedbackInbox, FeedbackReview, FeedbackSubmission } from "../feedback";
import type {
  CreatePinInput,
  CreateZoneInput,
  HazardPin,
  VotePinInput,
  Zone,
  ZonePayload,
  ZoneSuggestion,
} from "../types";

export type AdminReport = HazardPin & { adminRemoved: boolean; viewCount: number };
export type CreatePinResult = { pin: HazardPin; deduplicated: false } | { pin: null; deduplicated: true };

export interface DataRepository {
  createFeedback(input: FeedbackSubmission): Promise<boolean>;
  listFeedback(filters: FeedbackFilters): Promise<FeedbackInbox>;
  countNewFeedback(): Promise<number>;
  reviewFeedback(input: FeedbackReview): Promise<boolean>;
  listZones(): Promise<Zone[]>;
  getZoneBySlug(slug: string): Promise<Zone | null>;
  createZone(input: CreateZoneInput): Promise<Zone>;
  getZonePayload(slug: string, includeRecent?: boolean): Promise<ZonePayload | null>;
  getSharedPin(id: string): Promise<HazardPin | null>;
  listPins(zoneSlug?: string | null, includeRecent?: boolean): Promise<HazardPin[]>;
  listReportPublicationTimes(startMs: number, endMs: number): Promise<string[]>;
  listAdminReports(options?: { includeRecentlyExpiredAt?: number }): Promise<AdminReport[]>;
  recordPinView(id: string): Promise<void>;
  setAdminReportRemoved(id: string, removed: boolean): Promise<boolean>;
  setAdminReportCleared(id: string, cleared: boolean): Promise<boolean>;
  getPinPhoto(id: string | null, actorHash: string): Promise<{ reference: string | null; retryAfter: number }>;
  listZoneSuggestions(): Promise<ZoneSuggestion[]>;
  publishZoneFromReports(input: CreateZoneInput, reportIds: string[]): Promise<{ zone: Zone; assignedCount: number }>;
  publishZoneSuggestion(id: string, input: CreateZoneInput, reportIds: string[]): Promise<{ zone: Zone; assignedCount: number }>;
  dismissZoneSuggestion(id: string): Promise<void>;
  assignUnzonedReports(zoneSlug: string, reportIds: string[]): Promise<HazardPin[]>;
  createPin(input: CreatePinInput, clientHash?: string): Promise<CreatePinResult>;
  votePin(input: VotePinInput, voterHash: string): Promise<{ pin: HazardPin; deduplicated: boolean }>;
}
