import type { CreatePinInput, HazardPin, PendingQueueItem, VotePinInput } from "../types";
import { OUTSIDE_MALAYSIA } from "../malaysia-boundary";
import {
  changePendingAction,
  enqueuePendingAction,
  getOrCreateClientToken,
  listPendingActions,
} from "./db";

export interface SyncResult {
  syncedPins: HazardPin[];
  syncedReports: { pendingId: string; pinId: string | null }[];
  syncedCount: number;
  remaining: PendingQueueItem[];
  reportError: string | null;
}

let activeSyncPromise: Promise<SyncResult> | null = null;

export function getRejectedReportLocationMessage(item: PendingQueueItem): string | null {
  if (item.type !== "create_pin" || item.status !== "failed") return null;
  const match = item.lastError?.match(/^(?:OUTSIDE_ZONE|OUTSIDE_MALAYSIA): (.+)$/);
  return match?.[1] ?? null;
}

export class SubmissionError extends Error {
  constructor(message: string, readonly status: number, readonly code?: string) {
    super(message);
  }
}

async function postJson(url: string, body: unknown): Promise<Response> {
  const clientToken = getOrCreateClientToken();
  return fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Aras-Client": clientToken,
    },
    body: JSON.stringify(body),
  });
}

async function readSubmissionError(response: Response): Promise<SubmissionError> {
  const body = await response.json().catch(() => null);
  const message = typeof body?.message === "string" && body.message
    ? body.message
    : response.status === 413
      ? "This report is too large to send. Try attaching a smaller photo."
      : `The server could not save your update (HTTP ${response.status}). Please try again.`;
  return new SubmissionError(message, response.status, body?.error);
}

export function pendingPinId(key: string): string {
  return `pending-${key}`;
}

export async function postCreatePin(input: CreatePinInput): Promise<HazardPin | null> {
  let response: Response;
  try {
    response = await postJson("/api/pins", input);
  } catch {
    throw new SubmissionError("Could not reach the server. Check your connection and try again.", 0);
  }
  if (!response.ok) throw await readSubmissionError(response);

  const result = await response.json().catch(() => null) as { pin?: HazardPin | null; deduplicated?: boolean } | null;
  if (result?.deduplicated === true) return null;
  if (typeof result?.pin?.id !== "string") {
    throw new SubmissionError("The server did not confirm your report. Please try again.", 502);
  }
  return result.pin;
}

export async function queueCreatePin(
  input: CreatePinInput,
  lastError: string | null = null,
  replaces?: PendingQueueItem,
): Promise<PendingQueueItem> {
  const item: PendingQueueItem = {
    id: `q-pin-${input.idempotencyKey}`,
    type: "create_pin",
    idempotencyKey: input.idempotencyKey,
    payload: input,
    createdAt: new Date().toISOString(),
    attempts: lastError === null ? 0 : 1,
    lastError,
    status: "pending",
  };
  if (replaces) {
    if (!getRejectedReportLocationMessage(replaces) || !await changePendingAction(replaces, item)) {
      throw new Error("This saved report has already changed. Open it again to continue.");
    }
  } else {
    await enqueuePendingAction(item);
  }
  void requestBackgroundSync();
  return item;
}

export async function retryFailedAction(item: PendingQueueItem): Promise<boolean> {
  if (item.status !== "failed" || getRejectedReportLocationMessage(item)) return false;
  const updated = await changePendingAction(item, { ...item, status: "pending", lastError: null });
  if (updated) void requestBackgroundSync();
  return updated;
}

export async function queueVotePin(input: VotePinInput): Promise<PendingQueueItem> {
  const item: PendingQueueItem = {
    id: `q-vote-${input.idempotencyKey}`,
    type: "vote_pin",
    idempotencyKey: input.idempotencyKey,
    payload: input,
    createdAt: new Date().toISOString(),
    attempts: 0,
    lastError: null,
    status: "pending",
  };
  await enqueuePendingAction(item);
  void requestBackgroundSync();
  return item;
}

async function requestBackgroundSync(): Promise<void> {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
  try {
    const reg = await navigator.serviceWorker.ready;
    const syncReg = reg as ServiceWorkerRegistration & {
      sync?: { register: (tag: string) => Promise<void> };
    };
    if (syncReg.sync) {
      await syncReg.sync.register("aras-air-pin-queue");
    }
  } catch {
    // Background Sync API is optional; online event listener handles retries cleanly.
  }
}

async function postPendingAction(item: PendingQueueItem): Promise<HazardPin | null> {
  if (item.type === "create_pin") return postCreatePin(item.payload as CreatePinInput);

  const vote = item.payload as VotePinInput;
  const response = await postJson(`/api/pins/${encodeURIComponent(vote.pinId)}/vote`, {
    action: vote.action,
    idempotencyKey: vote.idempotencyKey,
    note: vote.note || "",
  });
  if (response.status === 404 || response.status === 409) return null;
  if (!response.ok) throw await readSubmissionError(response);
  const result = (await response.json()) as { pin?: HazardPin };
  return result.pin ?? null;
}

export function flushPendingQueue(): Promise<SyncResult> {
  if (activeSyncPromise) return activeSyncPromise;

  activeSyncPromise = (async (): Promise<SyncResult> => {
    const items = await listPendingActions();
    const syncedPins = new Map<string, HazardPin>();
    const syncedReports: SyncResult["syncedReports"] = [];
    let syncedCount = 0;
    let reportError: string | null = null;

    if (typeof navigator !== "undefined" && !navigator.onLine) {
      return {
        syncedPins: [],
        syncedReports,
        syncedCount: 0,
        remaining: items,
        reportError,
      };
    }

    for (const item of items) {
      if (item.status === "failed") continue;
      const updated: PendingQueueItem = {
        ...item,
        status: "syncing",
        attempts: item.attempts + 1,
      };
      if (!await changePendingAction(item, updated)) continue;

      let pin: HazardPin | null;
      try {
        pin = await postPendingAction(item);
      } catch (error) {
        const failure = error instanceof SubmissionError ? error : null;
        const message = failure?.message ?? "Could not sync this update. Please try again.";
        const locationErrorCode = item.type === "create_pin" &&
          (failure?.code === "OUTSIDE_ZONE" || failure?.code === OUTSIDE_MALAYSIA) ? failure.code : null;
        const status = failure && failure.status >= 400 && failure.status < 500
          && failure.status !== 408 && failure.status !== 429 ? "failed" : "pending";
        if (item.type === "create_pin" && status === "pending") reportError ??= message;
        await changePendingAction(updated, {
          ...updated,
          status,
          lastError: locationErrorCode ? `${locationErrorCode}: ${message}` : message,
        });
        continue;
      }

      await changePendingAction(updated, null);
      if (pin) syncedPins.set(pin.id, pin);
      if (item.type === "create_pin") syncedReports.push({ pendingId: pendingPinId(item.idempotencyKey), pinId: pin?.id ?? null });
      syncedCount += 1;
    }

    const remaining = await listPendingActions();
    return {
      syncedPins: [...syncedPins.values()],
      syncedReports,
      syncedCount,
      remaining,
      reportError,
    };
  })().finally(() => {
    activeSyncPromise = null;
  });

  return activeSyncPromise;
}
