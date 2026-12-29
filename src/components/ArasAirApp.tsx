"use client";

import { Localized, useLanguage } from "@/components/LanguageProvider";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { Phone } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useOptimistic, useRef, useState, useTransition } from "react";
import { GUIDE_DISMISSAL_KEY, readLocalPreference, writeLocalPreference } from "@/lib/browser-storage";
import { CLIENT_COOLDOWN_MS, MALAYSIA_EMERGENCY_CONTACTS, MALAYSIA_OVERVIEW, NEARBY_REPORT_RADIUS_KM } from "@/lib/constants";
import { getReportCategory, getReportPresentation } from "@/lib/categories";
import { haversineMeters, isPointInZone } from "@/lib/geo";
import { isPointInMalaysia, OUTSIDE_MALAYSIA_MESSAGE, OutsideMalaysiaError } from "@/lib/malaysia-boundary";
import {
  clearOfflineCorridor,
  saveCorridorForOffline,
  type CorridorCacheProgress,
} from "@/lib/offline/corridor-cache";
import {
  changePendingAction,
  getCachedEmergencyContacts,
  getOrCreateClientToken,
  getZoneSnapshot,
  listPendingActions,
  listZoneSnapshots,
} from "@/lib/offline/db";
import { flushPendingQueue, pendingPinId, postCreatePin, queueCreatePin, queueVotePin, retryFailedAction, SubmissionError } from "@/lib/offline/sync-manager";
import { buildPlainTextSummary, buildReportShareUrl, buildZoneShareUrl, computeZoneSummary } from "@/lib/share";
import { getEffectiveStatus, isPinPhotoVisible, isRecentlyExpiredPin } from "@/lib/time";
import type {
  CachedZoneSnapshot,
  CreatePinInput,
  EmergencyContact,
  FloodMode,
  HazardPin,
  PendingQueueItem,
  PinStatus,
  ReportCategory,
  VoteAction,
  Zone,
} from "@/lib/types";
import { BottomSheet, type ReportDataState, type SheetTab } from "./BottomSheet";
import { CorridorOfflineCard } from "./CorridorOfflineCard";
import { EmergencyPanel } from "./EmergencyPanel";
import { FirstVisitGuide } from "./FirstVisitGuide";
import { OfflineBanner } from "./OfflineBanner";
import { PinDetailPanel } from "./PinDetailPanel";
import { PinList, PinRows } from "./PinList";
import { SavedReports } from "./SavedReports";
import { ReportComposer } from "./ReportComposer";
import { TopBar } from "./TopBar";
import { ZoneActions } from "./ZoneActions";
import { ZoneManagerPanel } from "./ZoneManagerPanel";

const DETAIL_BACK_LABELS = {
  overview: "Back to overview",
  feed: "Back to reports",
  nearby: "Nearby reports",
  group: "Reports at this spot",
  report: "Back to draft",
  outbox: "Reports on this device",
  zones: "Back to zones",
  emergency: "Emergency contacts",
} as const;

const FloodMap = dynamic(() => import("./FloodMap"), {
  ssr: false,
  loading: () => (
    <div className="aras-map-container map-loading" role="status">
      <Localized message="Loading street map…" />
    </div>
  ),
});

interface ArasAirAppProps {
  initialZone: Zone;
  initialZones: Zone[];
  initialPins: HazardPin[];
  initialReportsAt: string;
  initialSharedPin?: HazardPin;
  isHome?: boolean;
}

type MapView = { lat: number; lng: number; zoom: number };
const NO_PINS: HazardPin[] = [];
const viewedReportsWithoutStorage = new Set<string>();

async function fetchReportData(url: string, signal?: AbortSignal) {
  const request = new AbortController();
  const abort = () => request.abort();
  signal?.addEventListener("abort", abort, { once: true });
  const timeout = window.setTimeout(abort, 12_000);
  try {
    const response = await fetch(url, { cache: "no-store", signal: request.signal });
    if (!response.ok) throw new Error("Report refresh failed");
    const data = await response.json() as { pins: HazardPin[]; selectedPin?: HazardPin; zone?: Zone; generatedAt: string };
    if (!Array.isArray(data.pins) || !Number.isFinite(Date.parse(data.generatedAt))) throw new Error("Invalid report data");
    return { ...data, cached: response.headers.has("X-Aras-Report-Cache") };
  } finally {
    window.clearTimeout(timeout);
    signal?.removeEventListener("abort", abort);
  }
}

function pollVisibleReports(start: () => void, refresh?: () => void, delay = 0) {
  let startTimer: number | undefined;
  let pollTimer: number | undefined;
  const stop = () => {
    window.clearTimeout(startTimer);
    window.clearInterval(pollTimer);
  };
  const startIfVisible = () => {
    stop();
    if (document.visibilityState === "hidden") return;
    if (delay) startTimer = window.setTimeout(start, delay);
    else start();
    if (refresh) pollTimer = window.setInterval(refresh, 30_000);
  };

  startIfVisible();
  document.addEventListener("visibilitychange", startIfVisible);
  return () => {
    stop();
    document.removeEventListener("visibilitychange", startIfVisible);
  };
}

async function shareUrl(title: string, url: string): Promise<boolean> {
  if (typeof navigator.share !== "function") return false;
  try {
    await navigator.share({ title, url });
    return true;
  } catch (error) {
    return error instanceof DOMException && error.name === "AbortError";
  }
}

async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const area = document.createElement("textarea");
    area.value = text;
    area.style.position = "fixed";
    area.style.opacity = "0";
    const focused = document.activeElement;
    document.body.appendChild(area);
    area.select();
    try {
      if (!document.execCommand("copy")) throw new Error("Clipboard unavailable");
    } finally {
      area.remove();
      if (focused instanceof HTMLElement) focused.focus();
    }
  }
}

function recordReportView(pinId: string) {
  const key = `arasair_report_view:${pinId}`;
  try {
    if (window.sessionStorage.getItem(key)) return;
    window.sessionStorage.setItem(key, "1");
  } catch {
    if (viewedReportsWithoutStorage.has(pinId)) return;
    viewedReportsWithoutStorage.add(pinId);
  }

  void fetch(`/api/pins/${encodeURIComponent(pinId)}/view`, {
    method: "POST",
    credentials: "omit",
    keepalive: true,
  }).catch(() => {});
}

export function ArasAirApp({ initialZone, initialZones, initialPins, initialReportsAt, initialSharedPin, isHome = false }: ArasAirAppProps) {
  const { language, t } = useLanguage();
  const router = useRouter();

  const [zone, setZone] = useState<Zone>(initialZone);
  const [displayZone, previewZone] = useOptimistic(zone);
  const [, startZoneNavigation] = useTransition();
  const loadingZone = displayZone.slug !== zone.slug;
  const [zones, setZones] = useState<Zone[]>(initialZones);
  const [boardData, setBoardData] = useState<ReportDataState & { slug: string }>({
    slug: initialZone.slug, at: initialReportsAt, source: "checking",
  });
  const [nearbyData, setNearbyData] = useState<ReportDataState>({ at: null, source: "checking" });
  const [pins, setPins] = useState<HazardPin[]>(initialPins);
  const hasActiveZone = !!zone.slug;
  const [guideOpen, setGuideOpen] = useState<"first-visit" | "reopened" | null>(null);
  const guideButtonRef = useRef<HTMLButtonElement>(null);
  const [locatedView, setLocatedView] = useState<MapView>();

  const [expanded, setExpanded] = useState(Boolean(initialSharedPin));
  const [activeTab, setActiveTab] = useState<SheetTab>(initialSharedPin ? "detail" : "overview");
  const [detailOrigin, setDetailOrigin] = useState<{
    tab: Exclude<SheetTab, "detail">;
    expanded: boolean;
    scrollTop: number;
  }>({ tab: initialSharedPin ? "overview" : "feed", expanded: !initialSharedPin, scrollTop: 0 });
  const sheetContentRef = useRef<HTMLDivElement>(null);
  const nextSheetScrollTop = useRef(0);
  const [reportGroup, setReportGroup] = useState<{ ids: Set<string>; nearby: boolean }>();
  const [pickingLocation, setPickingLocation] = useState(false);
  const [selectedPinId, setSelectedPinId] = useState<string | null>(initialSharedPin?.id ?? null);
  const [reportFit, setReportFit] = useState<{ id: number; zoneSlug: string; refreshed: boolean }>();
  const reportFitId = reportFit?.zoneSlug === zone.slug ? reportFit.id : 0;
  const [submittedPhoto, setSubmittedPhoto] = useState<{ pinId: string; url: string } | null>(null);

  const [categoryFilter, setCategoryFilter] = useState<ReportCategory | "all">("all");
  const [statusFilter, setStatusFilter] = useState<PinStatus | "all">("all");
  const [searchQuery, setSearchQuery] = useState("");

  const [isOnline, setIsOnline] = useState<boolean>(true);
  const [pendingCount, setPendingCount] = useState<number>(0);
  const [failedActions, setFailedActions] = useState<PendingQueueItem[]>([]);
  const [editingReport, setEditingReport] = useState<PendingQueueItem | null>(null);
  const [isUpdatingQueue, setIsUpdatingQueue] = useState(false);
  const [isSyncing, setIsSyncing] = useState<boolean>(false);
  const [reportSyncError, setReportSyncError] = useState<string | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);

  const [snapshot, setSnapshot] = useState<CachedZoneSnapshot | null>(null);
  const [cacheProgress, setCacheProgress] = useState<CorridorCacheProgress | null>(null);
  const [isCachingCorridor, setIsCachingCorridor] = useState<boolean>(false);
  const [emergencyContacts, setEmergencyContacts] = useState<EmergencyContact[]>(
    MALAYSIA_EMERGENCY_CONTACTS
  );

  const [currentMapCenter, setCurrentMapCenter] = useState<MapView>({
    lat: initialZone.centerLat,
    lng: initialZone.centerLng,
    zoom: initialZone.defaultZoom,
  });
  const [pickedCoords, setPickedCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [confirmedCoords, setConfirmedCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [reportLocationRejected, setReportLocationRejected] = useState(false);
  const [hasReportDraft, setHasReportDraft] = useState(false);
  const [reportZoneSlug, setReportZoneSlug] = useState<string | null>(null);
  const savedReport = editingReport ? editingReport.payload as CreatePinInput : undefined;
  const reportZone = zones.find((candidate) => candidate.slug === reportZoneSlug) ?? zone;
  const reportZones = useMemo(() => reportZone.slug ? [reportZone] : zones, [reportZone, zones]);
  const pickedZone = pickedCoords && (reportZone.slug ? reportZone : zones.find((candidate) => isPointInZone(pickedCoords, candidate)));
  const canBrowseNearby = hasActiveZone || currentMapCenter.zoom >= 10;

  const [isSubmittingPin, setIsSubmittingPin] = useState(false);
  const [votingAction, setVotingAction] = useState<VoteAction | null>(null);
  const [cooldownUntilMs, setCooldownUntilMs] = useState<number>(0);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [copied, setCopied] = useState<"link" | "summary" | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const noticeTimerRef = useRef<number | null>(null);
  const activeZoneRef = useRef(zone.slug);
  const pinMutationVersion = useRef(0);
  activeZoneRef.current = zone.slug;

  const markReportFitRefreshed = useCallback((id: number) => {
    setReportFit((current) => current?.id === id && !current.refreshed
      ? { ...current, refreshed: true }
      : current);
  }, []);

  const showNotice = useCallback((msg: string) => {
    setNotice(msg);
    if (noticeTimerRef.current) window.clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = window.setTimeout(() => setNotice(null), 3200);
  }, []);

  // Sync props when route changes between /zone/[slug] pages.
  useEffect(() => {
    setZone(initialZone);
    setZones(initialZones);
    setPins(initialPins);
    setBoardData({ slug: initialZone.slug, at: initialReportsAt, source: "checking" });
    setNearbyData({ at: null, source: "checking" });
    setLocatedView(undefined);
    setSelectedPinId(initialSharedPin?.id ?? null);
    setCategoryFilter("all");
    setStatusFilter("all");
    setSearchQuery("");
  }, [initialZone, initialZones, initialPins, initialReportsAt, initialSharedPin]);

  useEffect(() => {
    const firstVisit = isHome && window.location.pathname === "/" && readLocalPreference(GUIDE_DISMISSAL_KEY) !== "dismissed";
    setGuideOpen(firstVisit ? "first-visit" : null);
  }, [isHome]);

  useEffect(() => {
    if (initialZone.slug || !isHome) return;

    // The service worker can serve the cached home shell for an uncached URL.
    const { pathname, search } = window.location;
    const routeSlug = pathname.match(/^\/zone\/([a-z0-9-]+)\/?$/)?.[1];
    const querySlugs = new URLSearchParams(search).getAll("zone");
    const explicitSlug = routeSlug ?? (querySlugs.length === 1 ? querySlugs[0] : undefined);
    const explicitZone = initialZones.find((candidate) => candidate.slug === explicitSlug);
    if (explicitZone) setZone(explicitZone);
  }, [isHome, initialZone, initialZones]);

  const entryZoneSlug = zone.slug !== initialZone.slug ? zone.slug : "";
  const activeSlug = zone.slug;
  const zoneFitId = activeSlug ? reportFitId : 0;
  useEffect(() => {
    if (!activeSlug || (!isOnline && !entryZoneSlug)) return;
    const controller = new AbortController();
    let loading = false;
    const load = async (fitId = 0) => {
      if (loading) return;
      loading = true;
      const version = pinMutationVersion.current;
      const isCurrent = () => !controller.signal.aborted && activeZoneRef.current === activeSlug
        && version === pinMutationVersion.current;
      try {
        const data = await fetchReportData(`/api/zones/${encodeURIComponent(activeSlug)}?recent=1`, controller.signal);
        if (!isCurrent()) return;
        if (data.cached && !entryZoneSlug) {
          setBoardData((prev) => ({ ...prev, source: "unavailable" }));
          return;
        }
        setBoardData({ slug: activeSlug, at: data.generatedAt, source: data.cached ? "saved" : "live" });
        setPins((prev) => {
          const retained = prev.filter((pin) => !isOnline || pin.zoneSlug !== activeSlug || pin.isPendingSync);
          const ids = new Set(retained.map((pin) => pin.id));
          return [...retained, ...data.pins.filter((pin) => !ids.has(pin.id))];
        });
        if (fitId) markReportFitRefreshed(fitId);
      } catch {
        if (!isCurrent()) return;
        setBoardData((prev) => ({
          slug: activeSlug,
          at: prev.slug === activeSlug ? prev.at : null,
          source: "unavailable",
        }));
      } finally {
        loading = false;
      }
    };
    const stopPolling = pollVisibleReports(() => void load(zoneFitId), isOnline ? () => void load() : undefined);
    return () => {
      stopPolling();
      controller.abort();
    };
  }, [activeSlug, entryZoneSlug, isOnline, zoneFitId, markReportFitRefreshed]);

  useEffect(() => {
    setActiveTab(initialSharedPin ? "detail" : "overview");
    setExpanded(Boolean(initialSharedPin));
    setPickingLocation(false);
    setConfirmedCoords(null);
    setHasReportDraft(false);
    setEditingReport(null);
    setReportZoneSlug(null);
    setCopied(null);
  }, [initialZone.slug, initialSharedPin]);

  const updateQueueStatus = useCallback((items: PendingQueueItem[]) => {
    const failed = items.filter((item) => item.status === "failed");
    setPendingCount(items.length - failed.length);
    setFailedActions(failed);
    const rejected = new Set(failed.filter((item) => item.type === "create_pin")
      .map((item) => pendingPinId(item.idempotencyKey)));
    if (rejected.size) setPins((prev) => prev.filter((pin) => !rejected.has(pin.id)));
  }, []);

  useEffect(() => {
    if (activeTab !== "detail" || !failedActions.some((item) =>
      item.type === "create_pin" && pendingPinId(item.idempotencyKey) === selectedPinId
    )) return;

    setSelectedPinId(null);
    setActiveTab("outbox");
    setExpanded(true);
  }, [activeTab, failedActions, selectedPinId]);

  // Refresh queue counters and merge any locally queued pins into view.
  const refreshOfflineState = useCallback(async (activeSlug: string) => {
    const [pending, savedSnap, cachedContacts, savedZones] = await Promise.all([
      listPendingActions(),
      activeSlug ? getZoneSnapshot(activeSlug) : null,
      getCachedEmergencyContacts(),
      !activeSlug && !navigator.onLine ? listZoneSnapshots() : [],
    ]);

    if (activeZoneRef.current !== activeSlug) return;
    updateQueueStatus(pending);
    const delayedReport = pending.find((item) => item.type === "create_pin" && item.status !== "failed" && item.lastError);
    setReportSyncError(delayedReport?.lastError ?? null);
    setSnapshot(savedSnap);
    setEmergencyContacts(cachedContacts);
    if (savedSnap && !navigator.onLine) {
      setPins((prev) => [...savedSnap.pins.filter((pin) => !pin.isPendingSync), ...prev.filter((pin) => pin.isPendingSync)]);
      setBoardData({ slug: activeSlug, at: savedSnap.reportsAt ?? null, source: "saved" });
    }
    if (savedZones.length && !navigator.onLine) {
      setPins((prev) => {
        const reports = new Map(prev.map((pin) => [pin.id, pin]));
        for (const { pins } of savedZones) {
          for (const pin of pins) {
            if (pin.isPendingSync) continue;
            const current = reports.get(pin.id);
            if (!current || current.updatedAt < pin.updatedAt) reports.set(pin.id, pin);
          }
        }
        return [...reports.values()];
      });
    }

    // If we have queued create_pin items for this zone, keep them visible optimistically.
    const queuedCreates = pending.filter((item) => {
      if (item.type !== "create_pin" || item.status === "failed") return false;
      const input = item.payload as CreatePinInput;
      return !activeSlug || input.zoneSlug === activeSlug || input.zoneSlug === null;
    });

    if (queuedCreates.length > 0) {
      setPins((prev) => {
        const existingIds = new Set(prev.map((p) => p.id));
        const missing: HazardPin[] = [];
        for (const item of queuedCreates) {
          const q = item.payload as CreatePinInput;
          const id = pendingPinId(q.idempotencyKey);
          if (existingIds.has(id)) continue;
          const nowIso = item.createdAt;
          missing.push({
            id,
            zoneId: zones.find((candidate) => candidate.slug === q.zoneSlug)?.id ?? null,
            zoneSlug: q.zoneSlug,
            mode: q.mode,
            category: q.category,
            title: q.title,
            streetName: q.streetName,
            note: q.note || "",
            detourNote: q.detourNote || "",
            depthCm: q.depthCm ?? null,
            passability: q.passability ?? null,
            lat: q.lat,
            lng: q.lng,
            reporterLabel: (q.reporterLabel || "ANON").toUpperCase(),
            hasPhoto: Boolean(q.photoDataUrl),
            photoDataUrl: q.photoDataUrl ?? null,
            photoBytes: q.photoBytes ?? null,
            ttlMinutes: q.ttlMinutes,
            expiresAt: new Date(Date.parse(nowIso) + q.ttlMinutes * 60_000).toISOString(),
            status: q.category === "cleared" ? "cleared" : "active",
            confirmCount: q.category === "cleared" ? 0 : 1,
            clearedCount: q.category === "cleared" ? 1 : 0,
            lastConfirmedAt: nowIso,
            createdAt: nowIso,
            updatedAt: nowIso,
            isPendingSync: true,
          });
        }
        return missing.length > 0 ? [...missing, ...prev] : prev;
      });
    }
  }, [zones, updateQueueStatus]);

  // Trigger queue sync to server with retry/dedupe.
  const runQueueSync = useCallback(async () => {
    setIsSyncing(true);
    try {
      const result = await flushPendingQueue();
      updateQueueStatus(result.remaining);
      setReportSyncError(result.reportError);
      if (result.syncedCount > 0) {
        pinMutationVersion.current += 1;
        const completed = new Map(result.syncedReports.map(({ pendingId, pinId }) => [pendingId, pinId]));
        const syncedIds = new Set(result.syncedPins.map((pin) => pin.id));
        setPins((prev) => [
          ...result.syncedPins.filter((pin) => !activeZoneRef.current || pin.zoneSlug === null || pin.zoneSlug === activeZoneRef.current),
          ...prev.filter((pin) => !completed.has(pin.id) && !syncedIds.has(pin.id)),
        ]);
        setSelectedPinId((id) => {
          return id !== null && completed.has(id) ? completed.get(id) ?? null : id;
        });
        setLastSyncedAt(new Date().toISOString());
        showNotice(`Synced ${result.syncedCount} queued update(s).`);
        // Fetch fresh zone data to reconcile server IDs, votes, and timestamps.
        if (!zone.slug) return;
        try {
          const version = pinMutationVersion.current;
          const data = await fetchReportData(`/api/zones/${encodeURIComponent(zone.slug)}?recent=1`);
          if (!data.cached && activeZoneRef.current === zone.slug && version === pinMutationVersion.current) {
            if (data.zone) setZone(data.zone);
            setBoardData({ slug: zone.slug, at: data.generatedAt, source: "live" });
            setPins((prev) => {
              const ids = new Set(data.pins.map((pin) => pin.id));
              return [...data.pins, ...prev.filter((pin) => (pin.zoneSlug === null || pin.isPendingSync) && !ids.has(pin.id))];
            });
          }
        } catch {
          // Keep current state if refetch momentarily fails.
        }
      }
    } catch {
      setReportSyncError("Could not sync updates saved on this device. Please try again.");
    } finally {
      setIsSyncing(false);
    }
  }, [zone.slug, showNotice, updateQueueStatus]);

  // Monitor connectivity, Service Worker sync bridge, and TTL clock tick.
  useEffect(() => {
    if (typeof window === "undefined") return;
    setIsOnline(navigator.onLine);
    void refreshOfflineState(zone.slug).then(() => {
      if (activeZoneRef.current === zone.slug && navigator.onLine) return runQueueSync();
    });

    const onOnline = () => {
      setIsOnline(true);
      showNotice("Back online. Syncing queued updates...");
      void runQueueSync();
    };
    const onOffline = () => {
      setIsOnline(false);
      void refreshOfflineState(zone.slug);
      showNotice("Offline mode active. Reports will queue locally.");
    };

    const onSwMessage = (event: MessageEvent) => {
      if (event.data && event.data.type === "ARAS_AIR_TRIGGER_SYNC") {
        void runQueueSync();
      }
    };

    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.addEventListener("message", onSwMessage);
    }

    const tick = window.setInterval(() => setNowMs(Date.now()), 15_000);

    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      if ("serviceWorker" in navigator) {
        navigator.serviceWorker.removeEventListener("message", onSwMessage);
      }
      window.clearInterval(tick);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zone.slug]);

  const cooldownRemainingSec = Math.max(0, Math.ceil((cooldownUntilMs - nowMs) / 1000));

  const pinsUrl = hasActiveZone
    ? `/api/pins?recent=1&nearby=1&lat=${currentMapCenter.lat.toFixed(5)}&lng=${currentMapCenter.lng.toFixed(5)}${selectedPinId && !selectedPinId.startsWith("pending-") ? `&selected=${encodeURIComponent(selectedPinId)}` : ""}`
    : "/api/pins?recent=1";
  const overviewFitId = hasActiveZone ? 0 : reportFitId;
  useEffect(() => {
    if (!isOnline) return;
    const controller = new AbortController();
    let loading = false;
    const refresh = async (fitId = 0) => {
      if (loading) return;
      loading = true;
      const version = pinMutationVersion.current;
      const isCurrent = () => !controller.signal.aborted && version === pinMutationVersion.current;
      const markUnavailable = () => {
        if (!isCurrent()) return;
        if (hasActiveZone) setNearbyData((prev) => ({ ...prev, source: "unavailable" }));
        else setBoardData((prev) => ({ ...prev, source: "unavailable" }));
      };
      try {
        const data = await fetchReportData(pinsUrl, controller.signal);
        if (!isCurrent()) return;
        if (data.cached) return markUnavailable();
        const reportData = { at: data.generatedAt, source: "live" as const };
        if (hasActiveZone) setNearbyData(reportData);
        else setBoardData({ ...reportData, slug: "" });
        const ids = new Set(data.pins.map((pin) => pin.id));
        const report = data.selectedPin;
        if (report && !ids.has(report.id)) {
          data.pins.push(report);
          ids.add(report.id);
        }
        setPins((prev) => [...data.pins, ...prev.filter((pin) => !ids.has(pin.id) &&
          (pin.isPendingSync || (hasActiveZone && pin.zoneSlug !== null)))]);
        if (fitId) markReportFitRefreshed(fitId);
      } catch {
        markUnavailable();
      } finally {
        loading = false;
      }
    };
    const stopPolling = pollVisibleReports(() => void refresh(overviewFitId), () => void refresh(), overviewFitId ? 0 : 300);
    return () => {
      stopPolling();
      controller.abort();
    };
  }, [pinsUrl, hasActiveZone, isOnline, overviewFitId, markReportFitRefreshed]);

  const visiblePins = useMemo(() => pins.filter((pin) => {
    const status = getEffectiveStatus(pin, nowMs);
    if (status === "cleared") return Date.parse(pin.expiresAt) > nowMs;
    return status !== "hidden" && (status !== "expired" || isRecentlyExpiredPin(pin, nowMs));
  }), [pins, nowMs]);
  const zonePins = useMemo(() => visiblePins.filter((pin) => pin.zoneSlug === zone.slug), [visiblePins, zone.slug]);
  const nearbyPins = useMemo(() => visiblePins.filter((pin) => pin.zoneSlug === null && (
    pin.id === selectedPinId || haversineMeters(currentMapCenter.lat, currentMapCenter.lng, pin.lat, pin.lng) <= NEARBY_REPORT_RADIUS_KM * 1000
  )), [visiblePins, currentMapCenter, selectedPinId]);
  const overviewPins = hasActiveZone ? zonePins : visiblePins;
  const summary = useMemo(() => computeZoneSummary(overviewPins, nowMs), [overviewPins, nowMs]);
  const topHazard = useMemo(() => overviewPins
    .map((pin) => ({ pin, tone: getReportPresentation(pin.category, getEffectiveStatus(pin, nowMs)).tone }))
    .filter(({ tone }) => tone === "danger" || tone === "caution")
    .sort((a, b) => Number(b.tone === "danger") - Number(a.tone === "danger")
      || b.pin.confirmCount - a.pin.confirmCount
      || Date.parse(b.pin.updatedAt) - Date.parse(a.pin.updatedAt))[0]?.pin,
  [overviewPins, nowMs]);

  const reportTab = activeTab === "detail" ? detailOrigin.tab : activeTab;
  const showingNearby = reportTab === "nearby" || (reportTab === "group" && reportGroup?.nearby === true);
  const reportScopePins = showingNearby ? nearbyPins : overviewPins;
  const filteredPins = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const matches = reportScopePins.filter((pin) => {
      const effectiveStatus = getEffectiveStatus(pin, nowMs);
      if (statusFilter !== "all" && effectiveStatus !== statusFilter) return false;
      const reportType = effectiveStatus === "cleared" ? "cleared" : getReportCategory(pin.category);
      if (categoryFilter !== "all" && reportType !== categoryFilter) return false;
      if (q) {
        const hay = `${pin.streetName} ${pin.title} ${pin.note} ${pin.detourNote}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    return statusFilter === "expired"
      ? matches.sort((a, b) => Date.parse(b.expiresAt) - Date.parse(a.expiresAt))
      : matches;
  }, [reportScopePins, statusFilter, categoryFilter, searchQuery, nowMs]);

  const mapPins = useMemo(() => (statusFilter === "expired" ? reportScopePins : filteredPins).filter(
    (pin) => getEffectiveStatus(pin, nowMs) !== "expired"
  ), [filteredPins, nowMs, reportScopePins, statusFilter]);
  const groupPins = activeTab === "group" ? mapPins.filter((pin) => reportGroup?.ids.has(pin.id)) : NO_PINS;

  const selectedPin = useMemo(
    () => visiblePins.find((p) => p.id === selectedPinId) ?? null,
    [visiblePins, selectedPinId]
  );

  useLayoutEffect(() => {
    if (sheetContentRef.current) sheetContentRef.current.scrollTop = nextSheetScrollTop.current;
    nextSheetScrollTop.current = 0;
  }, [activeTab]);

  const returnFromDetail = useCallback(() => {
    nextSheetScrollTop.current = detailOrigin.scrollTop;
    setActiveTab(detailOrigin.tab);
    setExpanded(detailOrigin.expanded);
    if (detailOrigin.tab === "overview") setSelectedPinId(null);
  }, [detailOrigin]);

  useEffect(() => {
    if (activeTab === "detail" && !selectedPin && selectedPinId !== initialSharedPin?.id) {
      setSelectedPinId(null);
      returnFromDetail();
    }
  }, [activeTab, returnFromDetail, selectedPin, selectedPinId, initialSharedPin]);

  useEffect(() => {
    if (initialSharedPin && activeTab === "detail" && selectedPin?.id === initialSharedPin.id
      && getEffectiveStatus(selectedPin) !== "expired" && isOnline) recordReportView(initialSharedPin.id);
  }, [activeTab, initialSharedPin, selectedPin, isOnline]);

  const onlineDetailPinId = activeTab === "detail" && isOnline && selectedPin &&
    selectedPin.hasPhoto !== false && isPinPhotoVisible(selectedPin, nowMs) ? selectedPin.id : undefined;
  useEffect(() => {
    setSubmittedPhoto((current) => current?.pinId === onlineDetailPinId ? current : null);
  }, [onlineDetailPinId]);

  const discardSubmittedPhoto = useCallback((pinId: string) => {
    setSubmittedPhoto((current) => current?.pinId === pinId ? null : current);
  }, []);

  const handleSelectPin = useCallback((pinId: string) => {
    setGuideOpen(null);
    setSelectedPinId(pinId);
    if (activeTab !== "detail") {
      setDetailOrigin({ tab: activeTab, expanded, scrollTop: sheetContentRef.current?.scrollTop ?? 0 });
    }
    setActiveTab("detail");
    setExpanded(true);
    const pin = visiblePins.find((candidate) => candidate.id === pinId);
    if (pin && !pin.isPendingSync && navigator.onLine) recordReportView(pinId);
  }, [activeTab, expanded, visiblePins]);

  const handleSelectReportGroup = (pinIds: string[]) => {
    setReportGroup({ ids: new Set(pinIds), nearby: showingNearby });
    setGuideOpen(null);
    setActiveTab("group");
    setExpanded(true);
  };

  const handleShowAllReports = () => {
    setActiveTab("overview");
    setExpanded(false);
    setSelectedPinId(null);
    setCategoryFilter("all");
    setStatusFilter("all");
    setSearchQuery("");
    setReportFit((current) => ({ id: (current?.id ?? 0) + 1, zoneSlug: zone.slug, refreshed: false }));
  };

  const openZone = useCallback((target: Zone | null) => {
    const nextZone = target ?? MALAYSIA_OVERVIEW;
    setGuideOpen(null);
    setActiveTab("overview");
    setExpanded(false);
    setPickingLocation(false);
    if (nextZone.slug === displayZone.slug) return;
    startZoneNavigation(() => {
      previewZone(nextZone);
      router.push(nextZone.slug ? `/zone/${nextZone.slug}` : "/", { scroll: false });
    });
  }, [displayZone.slug, previewZone, router]);

  const handleSwitchMode = useCallback(
    (targetMode: FloodMode) => {
      if (displayZone.mode === targetMode) return;
      if (!displayZone.slug && !loadingZone) {
        setZone((current) => ({ ...current, mode: targetMode }));
        return;
      }
      const targetZone = zones.find((z) => z.mode === targetMode);
      if (targetZone) {
        openZone(targetZone);
      } else {
        showNotice(targetMode === "flash" ? "No flash zone is available yet." : "No monsoon zone is available yet.");
        setActiveTab("zones");
        setPickingLocation(false);
        setExpanded(true);
      }
    },
    [displayZone, loadingZone, zones, openZone, showNotice]
  );

  const handleCopy = useCallback(async (kind: "link" | "summary") => {
    const url = buildZoneShareUrl(zone.slug);
    try {
      if (kind === "link" && await shareUrl(`Aras Air: ${zone.name}`, url)) return;
      const text = kind === "link" ? url : buildPlainTextSummary(zone, zonePins, url, Date.now(), language);
      await copyText(text);
    } catch {
      showNotice("Clipboard unavailable in this browser.");
      return;
    }
    setCopied(kind);
    showNotice(kind === "link" ? "Zone link copied." : "Facebook / WhatsApp summary copied.");
  }, [zone, zonePins, language, showNotice]);

  const handleShareReport = async (pin: HazardPin) => {
    const url = buildReportShareUrl(pin.id);
    try {
      if (await shareUrl(`Aras Air: ${pin.streetName}`, url)) return;
      await copyText(url);
      showNotice("Report link copied.");
    } catch {
      showNotice("Clipboard unavailable in this browser.");
    }
  };

  const handleCreatePin = useCallback(
    async (input: CreatePinInput) => {
      if (!isPointInMalaysia(input)) throw new OutsideMalaysiaError();
      if (editingReport) {
        setIsSubmittingPin(true);
        try {
          // Save the corrected payload before sending it, in the same transaction that removes the old one.
          await queueCreatePin(input, null, editingReport);
          await refreshOfflineState(activeZoneRef.current);
          setEditingReport(null);
          setHasReportDraft(false);
          setActiveTab("outbox");
          if (navigator.onLine) void runQueueSync();
          else showNotice("Saved on this device. Your report will publish after it syncs.");
        } finally {
          setIsSubmittingPin(false);
        }
        return;
      }
      setIsSubmittingPin(true);
      const nowIso = new Date().toISOString();
      const isCurrentZone = input.zoneSlug === zone.slug;
      const destination = input.zoneSlug === null ? "Nearby reports" : reportZone.name;

      const optimisticPin: HazardPin = {
        id: pendingPinId(input.idempotencyKey),
        zoneId: input.zoneSlug === null ? null : reportZone.id,
        zoneSlug: input.zoneSlug,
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
        hasPhoto: Boolean(input.photoDataUrl),
        photoDataUrl: input.photoDataUrl ?? null,
        photoBytes: input.photoBytes ?? null,
        ttlMinutes: input.ttlMinutes,
        expiresAt: new Date(Date.now() + input.ttlMinutes * 60_000).toISOString(),
        status: input.category === "cleared" ? "cleared" : "active",
        confirmCount: input.category === "cleared" ? 0 : 1,
        clearedCount: input.category === "cleared" ? 1 : 0,
        lastConfirmedAt: nowIso,
        createdAt: nowIso,
        updatedAt: nowIso,
        isPendingSync: true,
      };

      const finishReport = (pin: HazardPin | null, message: string) => {
        pinMutationVersion.current += 1;
        setHasReportDraft(false);
        if (pin && activeZoneRef.current === zone.slug && (!zone.slug || pin.zoneSlug === null || pin.zoneSlug === zone.slug)) {
          if (!pin.isPendingSync && pin.hasPhoto !== false && input.photoDataUrl && isPinPhotoVisible(pin, Date.now())) {
            setSubmittedPhoto({ pinId: pin.id, url: input.photoDataUrl });
          }
          setPins((prev) => [pin, ...prev.filter((item) => item.id !== pin.id && item.id !== optimisticPin.id)]);
          setSelectedPinId(pin.id);
          setDetailOrigin({ tab: zone.slug && pin.zoneSlug === null ? "nearby" : "feed", expanded: true, scrollTop: 0 });
          setActiveTab("detail");
        } else {
          setPins((prev) => prev.filter((item) => item.id !== optimisticPin.id));
          setSelectedPinId(null);
          setActiveTab("overview");
        }
        setExpanded(true);
        showNotice(message);
      };

      const saveForRetry = async (message: string | null = null) => {
        try {
          await queueCreatePin(input, message);
        } catch {
          throw new Error("Could not save your report on this device. Reconnect and try again.");
        }
        setPendingCount((c) => c + 1);
        if (message) setReportSyncError(message);
        setCooldownUntilMs(Date.now() + CLIENT_COOLDOWN_MS);
        finishReport(optimisticPin, "Saved on this device. Your report will publish after it syncs.");
      };

      try {
        if (!navigator.onLine) return await saveForRetry();

        let pin: HazardPin | null;
        try {
          pin = await postCreatePin(input);
        } catch (error) {
          if (error instanceof SubmissionError && (error.status === 0 || error.status === 408
            || error.status === 429 || error.status >= 500)) {
            return await saveForRetry(error.message);
          }
          throw error;
        }
        setCooldownUntilMs(Date.now() + CLIENT_COOLDOWN_MS);
        setLastSyncedAt(new Date().toISOString());
        if (!pin) return finishReport(null, "Report already received.");
        const message = pin.zoneSlug === null ? "Report published in Nearby reports."
          : input.zoneSlug === null ? "Report published in the zone that now covers its location."
          : isCurrentZone ? "Report published." : `Report published in ${destination}.`;
        finishReport(pin, message);
      } finally {
        setIsSubmittingPin(false);
      }
    },
    [zone.slug, reportZone, showNotice, editingReport, refreshOfflineState, runQueueSync]
  );

  const handleVote = useCallback(
    async (pin: HazardPin, action: VoteAction) => {
      if (pin.isPendingSync) {
        showNotice("This report is waiting for sync before accepting votes.");
        return;
      }

      setVotingAction(action);
      const idempotencyKey =
        typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
          ? crypto.randomUUID()
          : `vote-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

      const applyOptimistic = (p: HazardPin): HazardPin => {
        if (p.id !== pin.id) return p;
        return {
          ...p,
          confirmCount: p.confirmCount + Number(action === "confirm"),
          clearedCount: p.clearedCount + Number(action === "clear"),
          flagCount: (p.flagCount ?? 0) + Number(action === "flag"),
          updatedAt: new Date().toISOString(),
        };
      };

      try {
        if (typeof navigator !== "undefined" && !navigator.onLine) {
          await queueVotePin({ pinId: pin.id, action, idempotencyKey });
          setPins((prev) => prev.map(applyOptimistic));
          setPendingCount((c) => c + 1);
          showNotice("Offline: vote queued for auto-sync.");
          return;
        }

        const res = await fetch(`/api/pins/${encodeURIComponent(pin.id)}/vote`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Aras-Client": getOrCreateClientToken(),
          },
          body: JSON.stringify({ action, idempotencyKey }),
        });

        if (res.ok) {
          const data = (await res.json()) as { pin: HazardPin };
          pinMutationVersion.current += 1;
          setPins((prev) => prev.map((p) => (p.id === data.pin.id ? data.pin : p)));
          setLastSyncedAt(new Date().toISOString());
          showNotice(action === "confirm" ? "Confirmed still active." : "Vote saved for moderator review.");
          return;
        }

        const errJson = (await res.json().catch(() => ({}))) as { message?: string };
        showNotice(errJson.message || `Vote failed (HTTP ${res.status}).`);
      } catch {
        await queueVotePin({ pinId: pin.id, action, idempotencyKey });
        setPins((prev) => prev.map(applyOptimistic));
        setPendingCount((c) => c + 1);
        showNotice("Network dropped: vote queued locally.");
      } finally {
        setVotingAction(null);
      }
    },
    [showNotice]
  );

  const handleSaveCorridor = useCallback(async () => {
    setIsCachingCorridor(true);
    setCacheProgress(null);
    try {
      const saved = await saveCorridorForOffline(
        zone,
        zonePins.filter((pin) => !pin.isPendingSync),
        boardData.slug === zone.slug ? boardData.at : null,
        setCacheProgress,
      );
      if (activeZoneRef.current === zone.slug) {
        setSnapshot(saved);
        showNotice(saved.tileCount > 0 ? `Snapshot saved with ${saved.tileCount} map tiles.` : "Reports saved for offline use.");
      }
    } catch {
      showNotice("Unable to save offline snapshot on this browser.");
    } finally {
      setIsCachingCorridor(false);
    }
  }, [zone, zonePins, boardData.slug, boardData.at, showNotice]);

  const handleClearCorridor = useCallback(async () => {
    setIsCachingCorridor(true);
    setCacheProgress(null);
    try {
      await clearOfflineCorridor(zone.slug);
      if (activeZoneRef.current === zone.slug) {
        setSnapshot(null);
        showNotice("Offline snapshot removed.");
      }
    } catch {
      showNotice("Could not remove the offline snapshot.");
    } finally {
      setIsCachingCorridor(false);
    }
  }, [zone.slug, showNotice]);

  const openPanel = (tab: SheetTab) => {
    setGuideOpen(null);
    setPickingLocation(false);
    setActiveTab(tab);
    setExpanded(true);
  };

  const updateSavedReport = async (item: PendingQueueItem, action: "discard" | "retry") => {
    if (action === "discard" && !window.confirm(t("Remove this update from this device?"))) return;
    setIsUpdatingQueue(true);
    try {
      const changed = action === "discard"
        ? await changePendingAction(item, null)
        : await retryFailedAction(item);
      if (editingReport?.id === item.id && changed) {
        setEditingReport(null);
        setHasReportDraft(false);
      }
      updateQueueStatus(await listPendingActions());
      if (!changed) showNotice("This saved report has already changed. Open it again to continue.");
      else if (action === "retry" && navigator.onLine) await runQueueSync();
    } catch {
      showNotice("Could not update the report saved on this device.");
    } finally {
      setIsUpdatingQueue(false);
    }
  };

  const dismissGuide = () => {
    writeLocalPreference(GUIDE_DISMISSAL_KEY, "dismissed");
    setGuideOpen(null);
    guideButtonRef.current?.focus({ preventScroll: true });
  };

  const closePanel = () => {
    setPickingLocation(false);
    setActiveTab("overview");
    setExpanded(false);
    setSelectedPinId(null);
    setCategoryFilter("all");
    setStatusFilter("all");
    setSearchQuery("");
  };

  const currentReportData: ReportDataState = activeTab === "nearby" && hasActiveZone
    ? nearbyData
    : boardData.slug === zone.slug ? boardData : { at: null, source: "checking" };
  const displayedReportData: ReportDataState = isOnline
    ? currentReportData
    : { ...currentReportData, source: currentReportData.at || currentReportData.source === "saved" ? "saved" : "unavailable" };

  return (
    <main className="dispatch-app">
      <TopBar
        zone={displayZone}
        reportsLoading={loadingZone}
        zoneSubtitle={!loadingZone && locatedView && hasActiveZone && !isPointInZone(locatedView, zone)
          ? t("Your location is outside this zone")
          : undefined}
        isOnline={isOnline}
        feedbackScreen={pickingLocation ? "report" : (activeTab === "group" || activeTab === "outbox") ? "map" : expanded || activeTab === "overview" ? activeTab : "map"}
        guideOpen={guideOpen === "reopened"}
        guideButtonRef={guideButtonRef}
        onToggleGuide={() => guideOpen === "reopened" ? dismissGuide() : setGuideOpen("reopened")}
        onOpenZones={() => openPanel("zones")}
        onSwitchMode={handleSwitchMode}
        onOpenComposer={() => {
          if (!hasReportDraft) {
            setConfirmedCoords(null);
            setReportZoneSlug(null);
            setHasReportDraft(true);
          }
          openPanel("report");
        }}
      />

      <OfflineBanner
        isOnline={isOnline}
        pendingCount={pendingCount}
        failedCount={failedActions.length}
        onOpenSavedReports={() => openPanel("outbox")}
        reportError={reportSyncError}
        isSyncing={isSyncing}
        lastSyncedAt={lastSyncedAt}
        onSyncNow={() => void runQueueSync()}
      />

      <div className="dispatch-workspace" data-panel-expanded={expanded && !pickingLocation}>
        {guideOpen && (
          <FirstVisitGuide
            key={guideOpen}
            compact={guideOpen === "first-visit"}
            onDismiss={dismissGuide}
            onOpenGuide={() => setGuideOpen("reopened")}
            onChooseZone={() => {
              writeLocalPreference(GUIDE_DISMISSAL_KEY, "dismissed");
              openPanel("zones");
            }}
          />
        )}
        <section className="map-frame" aria-label={t("Street map and community reports")}>
          <FloodMap
            zone={displayZone}
            pins={loadingZone ? NO_PINS : mapPins}
            selectedPinId={loadingZone ? null : selectedPinId}
            priorityPinId={loadingZone ? undefined : topHazard?.id}
            pickLocationMode={pickingLocation}
            pickedCoords={pickedCoords}
            reportZones={reportZones}
            nowMs={nowMs}
            fitPublicView
            focusPins={loadingZone ? NO_PINS : zone.slug === initialZone.slug ? initialPins : zonePins}
            onLocate={setLocatedView}
            onSelectPin={handleSelectPin}
            onSelectReportGroup={handleSelectReportGroup}
            onShowAllReports={handleShowAllReports}
            reportFit={!loadingZone && reportFitId ? reportFit : undefined}
            onPickLocation={(coords) => {
              setReportLocationRejected(false);
              setPickedCoords(coords);
            }}
            onMapCenterChange={setCurrentMapCenter}
          />
          <button type="button" className="action emergency-action" onClick={() => openPanel("emergency")} aria-label={t("Emergency contacts, 999")}>
            <Phone size={16} aria-hidden="true" /> 999
          </button>
        </section>

        <BottomSheet
          contentRef={sheetContentRef}
          expanded={expanded}
          activeTab={activeTab}
          hasActiveZone={!!displayZone.slug}
          reportsLoading={loadingZone}
          canBrowseNearby={canBrowseNearby}
          summary={summary}
          showingRecent={(activeTab === "feed" || activeTab === "nearby") && statusFilter === "expired"}
          topHazard={topHazard}
          pickingLocation={pickingLocation}
          reportLocationStatus={pickedCoords && (pickedZone
            ? t(isPointInZone(pickedCoords, pickedZone) ? "Inside {0}" : "Outside {0}", pickedZone.name)
            : t("Outside published zones"))}
          reportData={displayedReportData}
          editingSavedReport={editingReport !== null}
          reportLocationError={reportLocationRejected ? t(OUTSIDE_MALAYSIA_MESSAGE) : null}
          nowMs={nowMs}
          notice={notice}
          onExpand={() => openPanel("overview")}
          onClose={closePanel}
          onOpenFeed={() => {
            setCategoryFilter("all");
            setStatusFilter("all");
            setSearchQuery("");
            openPanel("feed");
          }}
          onOpenRecent={() => {
            setCategoryFilter("all");
            setStatusFilter("expired");
            setSearchQuery("");
            openPanel("feed");
          }}
          onOpenNearby={() => {
            setCategoryFilter("all");
            setStatusFilter("all");
            setSearchQuery("");
            openPanel("nearby");
          }}
          onSelectPin={handleSelectPin}
          onCancelPicking={() => setPickingLocation(false)}
          onFinishPicking={() => {
            if (!pickedCoords) return;
            if (!isPointInMalaysia(pickedCoords)) {
              setReportLocationRejected(true);
              return;
            }
            setConfirmedCoords(pickedCoords);
            setPickingLocation(false);
          }}
        >
          {activeTab === "overview" && hasActiveZone && !loadingZone && (
            <div className="panel-stack">
              <ZoneActions
                slug={zone.slug}
                copiedLink={copied === "link"}
                copiedSummary={copied === "summary"}
                onCopyLink={() => void handleCopy("link")}
                onCopySummary={() => void handleCopy("summary")}
              />
              <CorridorOfflineCard
                zone={zone}
                snapshot={snapshot?.slug === zone.slug ? snapshot : null}
                progress={cacheProgress}
                isSaving={isCachingCorridor}
                isOnline={isOnline}
                nowMs={nowMs}
                onSaveCorridor={() => void handleSaveCorridor()}
                onClearCorridor={() => void handleClearCorridor()}
              />
            </div>
          )}

          {activeTab === "nearby" && <p className="report-meta mb-2">{t("Reports outside a zone within {0} km of the map centre. Move the map to see a different area.", NEARBY_REPORT_RADIUS_KM)}</p>}
          {(activeTab === "feed" || activeTab === "nearby") && (
            <PinList
              pins={filteredPins}
              selectedPinId={selectedPinId}
              categoryFilter={categoryFilter}
              statusFilter={statusFilter}
              searchQuery={searchQuery}
              nowMs={nowMs}
              emptyMessage={displayedReportData.source === "checking" ? "Loading reports…"
                : displayedReportData.source === "live" ? undefined
                : displayedReportData.at || displayedReportData.source === "saved"
                  ? "No matching reports in the saved data." : "Current report data is unavailable."}
              onCategoryFilterChange={setCategoryFilter}
              onStatusFilterChange={setStatusFilter}
              onSearchQueryChange={setSearchQuery}
              onSelectPin={handleSelectPin}
            />
          )}

          {activeTab === "group" && (groupPins.length ? (
            <PinRows pins={groupPins} selectedPinId={selectedPinId} nowMs={nowMs} onSelectPin={handleSelectPin} />
          ) : <p className="priority-empty">{t("No reports are currently visible at this spot.")}</p>)}

          {activeTab === "detail" && initialSharedPin && selectedPinId === initialSharedPin.id && !selectedPin && (
            <div className="panel-stack">
              <h2 className="font-bold">{t(Date.parse(initialSharedPin.expiresAt) <= nowMs ? "Report expired" : "Report unavailable")}</h2>
              <p className="priority-empty">{t(Date.parse(initialSharedPin.expiresAt) <= nowMs
                ? "Current conditions are unknown." : "This report is no longer available on the public map.")}</p>
              <button type="button" className="action justify-self-start" onClick={returnFromDetail}>{t("Open flood map")}</button>
            </div>
          )}

          {activeTab === "detail" && selectedPin && (
            <PinDetailPanel
              pin={selectedPin}
              nowMs={nowMs}
              isOnline={isOnline}
              photoPreview={submittedPhoto?.pinId === onlineDetailPinId ? submittedPhoto?.url : undefined}
              onPhotoSettled={discardSubmittedPhoto}
              votingAction={votingAction}
              backLabel={DETAIL_BACK_LABELS[detailOrigin.tab]}
              onBack={returnFromDetail}
              onShare={() => void handleShareReport(selectedPin)}
              hasReportDraft={hasReportDraft}
              onReportCurrent={() => {
                if (!hasReportDraft) {
                  const coords = { lat: selectedPin.lat, lng: selectedPin.lng };
                  setConfirmedCoords(isPointInMalaysia(coords) ? coords : null);
                  setReportZoneSlug(selectedPin.zoneSlug);
                  setHasReportDraft(true);
                }
                openPanel("report");
              }}
              onVote={(p, action) => void handleVote(p, action)}
            />
          )}

          {activeTab === "outbox" && (
            <SavedReports
              items={failedActions}
              busy={isUpdatingQueue || isSyncing || isSubmittingPin}
              pendingCount={pendingCount}
              onFixLocation={(item) => {
                if (hasReportDraft && editingReport?.id !== item.id
                  && !window.confirm(t("Discard your open draft and fix this saved report?"))) return;
                if (editingReport?.id !== item.id) {
                  const input = item.payload as CreatePinInput;
                  setEditingReport(item);
                  setReportZoneSlug(input.zoneSlug);
                  setConfirmedCoords(null);
                  setHasReportDraft(true);
                }
                openPanel("report");
              }}
              onUpdate={(item, action) => void updateSavedReport(item, action)}
            />
          )}

          {hasReportDraft && (
            <div hidden={activeTab !== "report"}>
              {editingReport && <button type="button" className="action mb-2" disabled={isSubmittingPin} onClick={() => {
                setEditingReport(null);
                setHasReportDraft(false);
                openPanel("outbox");
              }}>{t("Cancel changes")}</button>}
              <ReportComposer
                key={editingReport?.id ?? zone.slug}
                savedReport={savedReport}
                zone={reportZone}
                zones={zones}
                existingPins={pins}
                nowMs={nowMs}
                confirmedCoords={confirmedCoords}
                cooldownRemainingSec={editingReport ? 0 : cooldownRemainingSec}
                isSubmitting={isSubmittingPin}
                onPickOnMap={() => {
                  setReportLocationRejected(false);
                  setPickedCoords(confirmedCoords ?? (savedReport ? { lat: savedReport.lat, lng: savedReport.lng } : null));
                  setPickingLocation(true);
                }}
                onSelectZone={(nextZone) => setReportZoneSlug(nextZone.slug)}
                onViewExistingReport={handleSelectPin}
                onSubmit={handleCreatePin}
              />
            </div>
          )}

          {activeTab === "zones" && (
            <ZoneManagerPanel
              currentZone={displayZone}
              zones={zones}
              onChooseZone={openZone}
            />
          )}

          {activeTab === "emergency" && <EmergencyPanel contacts={emergencyContacts} />}
        </BottomSheet>
      </div>
    </main>
  );
}
