import type { FeedbackFilters, FeedbackInbox, FeedbackReview, FeedbackSubmission } from "../feedback";
import type {
  CreatePinInput,
  CreateZoneInput,
  HazardPin,
  PinVote,
  VotePinInput,
  Zone,
  ZonePayload,
  ZoneSuggestion,
} from "../types";

export type AdminReport = HazardPin & { adminRemoved: boolean };

export interface DataRepository {
  createFeedback(input: FeedbackSubmission): Promise<boolean>;
  listFeedback(filters: FeedbackFilters): Promise<FeedbackInbox>;
  countNewFeedback(): Promise<number>;
  reviewFeedback(input: FeedbackReview): Promise<boolean>;
  listZones(): Promise<Zone[]>;
  getZoneBySlug(slug: string): Promise<Zone | null>;
  createZone(input: CreateZoneInput): Promise<Zone>;
  getZonePayload(slug: string): Promise<ZonePayload | null>;
  listPins(zoneSlug?: string | null): Promise<HazardPin[]>;
  listAdminReports(): Promise<AdminReport[]>;
  setAdminReportRemoved(id: string, removed: boolean): Promise<boolean>;
  getPinPhoto(id: string | null, actorHash: string): Promise<{ reference: string | null; retryAfter: number }>;
  listZoneSuggestions(): Promise<ZoneSuggestion[]>;
  publishZoneFromReports(input: CreateZoneInput, reportIds: string[]): Promise<{ zone: Zone; assignedCount: number }>;
  publishZoneSuggestion(id: string, input: CreateZoneInput, reportIds: string[]): Promise<{ zone: Zone; assignedCount: number }>;
  dismissZoneSuggestion(id: string): Promise<void>;
  assignUnzonedReports(zoneSlug: string, reportIds: string[]): Promise<HazardPin[]>;
  createPin(input: CreatePinInput, clientHash?: string): Promise<{ pin: HazardPin; deduplicated: boolean }>;
  votePin(input: VotePinInput, voterHash: string): Promise<{ pin: HazardPin; vote: PinVote; deduplicated: boolean }>;
}
