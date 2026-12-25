import type { Message } from "./language";

export const feedbackKinds = {
  problem: "Report a problem",
  suggestion: "Suggest an improvement",
  praise: "Share what worked well",
  other: "Something else",
} as const satisfies Record<string, Message>;

export const feedbackCategories = {
  broken: "Something didn’t work",
  slow: "The app was slow",
  navigation: "Finding things",
  language: "Language or translation",
  map: "Map and zones",
  reports: "Flood reports",
  offline: "Offline access",
  other: "Other",
} as const satisfies Record<string, Message>;

export const categoriesByKind = {
  problem: ["broken", "slow", "navigation", "language", "offline", "other"],
  suggestion: ["map", "reports", "navigation", "language", "offline", "other"],
  praise: ["map", "reports", "navigation", "language", "offline", "other"],
  other: [],
} as const satisfies Record<FeedbackKind, readonly FeedbackCategory[]>;

export const feedbackIssues = {
  error: "An error appeared",
  button: "A button didn’t respond",
  save: "Changes didn’t save",
} as const satisfies Record<string, Message>;

export const feedbackScreens = {
  map: "Map",
  overview: "Zone overview",
  feed: "Reports",
  nearby: "Nearby reports",
  detail: "Report details",
  report: "New report",
  zones: "Flood zones",
  emergency: "Emergency contacts",
} as const satisfies Record<string, Message>;

export const feedbackStatuses = {
  new: "New",
  reviewing: "Reviewing",
  closed: "Closed",
} as const satisfies Record<string, Message>;

export type FeedbackKind = keyof typeof feedbackKinds;
export type FeedbackCategory = keyof typeof feedbackCategories;
export type FeedbackIssue = keyof typeof feedbackIssues;
export type FeedbackScreen = keyof typeof feedbackScreens;
export type FeedbackStatus = keyof typeof feedbackStatuses;

export const FEEDBACK_MESSAGE_LIMIT = 1500;
export const FEEDBACK_NOTE_LIMIT = 2000;
export const FEEDBACK_PAGE_SIZE = 25;
export const FEEDBACK_SUMMARY_SIZE = 5;

export interface FeedbackSubmission {
  id: string;
  kind: FeedbackKind;
  category: FeedbackCategory | null;
  issue: FeedbackIssue | null;
  screen: FeedbackScreen;
  message: string;
}

export interface FeedbackEntry extends FeedbackSubmission {
  createdAt: string;
  status: FeedbackStatus;
  adminNote: string;
  version: number;
}

export interface FeedbackReview {
  id: string;
  status: FeedbackStatus;
  adminNote: string;
  version: number;
}

export interface FeedbackFilters {
  kind: FeedbackKind | null;
  category: FeedbackCategory | null;
  screen: FeedbackScreen | null;
  status: FeedbackStatus | null;
  query: string;
  start: string | null;
  end: string | null;
  page: number;
}

export interface FeedbackInbox {
  entries: FeedbackEntry[];
  total: number;
  categories: { value: FeedbackCategory; count: number }[];
  screens: { value: FeedbackScreen; count: number }[];
}
