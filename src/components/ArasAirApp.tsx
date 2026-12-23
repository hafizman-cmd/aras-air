"use client";

import { Localized, useLanguage } from "@/components/LanguageProvider";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { Phone } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { GUIDE_DISMISSAL_KEY, readLocalPreference, SAVED_ZONE_KEY, writeLocalPreference } from "@/lib/browser-storage";
import { CLIENT_COOLDOWN_MS, MALAYSIA_EMERGENCY_CONTACTS, NEARBY_REPORT_RADIUS_KM } from "@/lib/constants";
import { getReportCategory, getReportPresentation } from "@/lib/categories";
import { haversineMeters, isPointInZone } from "@/lib/geo";
import {
  clearOfflineCorridor,
  saveCorridorForOffline,
  type CorridorCacheProgress,
} from "@/lib/offline/corridor-cache";
import {
  getCachedEmergencyContacts,
  getOrCreateClientToken,
  getZoneSnapshot,
  listPendingActions,
} from "@/lib/offline/db";
import { flushPendingQueue, postCreatePin, queueCreatePin, queueVotePin, SubmissionError } from "@/lib/offline/sync-manager";
import { buildPlainTextSummary, buildZoneShareUrl, computeZoneSummary } from "@/lib/share";
import { getEffectiveStatus, isPinPhotoVisible } from "@/lib/time";
import type {
  CachedZoneSnapshot,
  CreatePinInput,
  EmergencyContact,
  FloodMode,
  HazardPin,
  PinStatus,
  ReportCategory,
  VoteAction,
  Zone,
} from "@/lib/types";
import { BottomSheet, type SheetTab } from "./BottomSheet";
import { CorridorOfflineCard } from "./CorridorOfflineCard";
import { EmergencyPanel } from "./EmergencyPanel";
import { FirstVisitGuide } from "./FirstVisitGuide";
import { OfflineBanner } from "./OfflineBanner";
import { PinDetailPanel, type FieldPhotoSource } from "./PinDetailPanel";
import { PinList } from "./PinList";
import { ReportComposer } from "./ReportComposer";
import { TopBar } from "./TopBar";
import { ZoneActions } from "./ZoneActions";
import { ZoneManagerPanel } from "./ZoneManagerPanel";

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
  isHome?: boolean;
}

type MapView = { lat: number; lng: number; zoom: number };

export function ArasAirApp({ initialZone, initialZones, initialPins, isHome = false }: ArasAirAppProps) {
  const { language, t } = useLanguage();
  const router = useRouter();

  const [zone, setZone] = useState<Zone>(initialZone);
  const [zones, setZones] = useState<Zone[]>(initialZones);
  const [pins, setPins] = useState<HazardPin[]>(initialPins);
  const hasActiveZone = !!zone.slug;
  const [guideOpen, setGuideOpen] = useState<"first-visit" | "reopened" | null>(null);
  const guideButtonRef = useRef<HTMLButtonElement>(null);
  const [locatedView, setLocatedView] = useState<MapView>();

  const [expanded, setExpanded] = useState(false);
  const [activeTab, setActiveTab] = useState<SheetTab>("overview");
  const [pickingLocation, setPickingLocation] = useState(false);
  const [selectedPinId, setSelectedPinId] = useState<string | null>(null);
  const [submittedPhoto, setSubmittedPhoto] = useState<(FieldPhotoSource & { pinId: string }) | null>(null);

  const [categoryFilter, setCategoryFilter] = useState<ReportCategory | "all">("all");
  const [statusFilter, setStatusFilter] = useState<PinStatus | "all">("all");
  const [searchQuery, setSearchQuery] = useState("");

  const [isOnline, setIsOnline] = useState<boolean>(true);
  const [pendingCount, setPendingCount] = useState<number>(0);
  const [failedCount, setFailedCount] = useState<number>(0);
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
  const [pickedCoords, setPickedCoords] = useState<{ lat: number; lng: number }>({
    lat: initialZone.centerLat,
    lng: initialZone.centerLng,
  });
  const [confirmedCoords, setConfirmedCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [hasReportDraft, setHasReportDraft] = useState(false);
  const [reportZoneSlug, setReportZoneSlug] = useState<string | null>(null);
  const reportZone = zones.find((candidate) => candidate.slug === reportZoneSlug) ?? zone;
  const pickedZone = reportZone.slug ? reportZone : zones.find((candidate) => isPointInZone(pickedCoords, candidate));
  const isCountryOverview = !hasActiveZone && currentMapCenter.zoom < 10;

  const [isSubmittingPin, setIsSubmittingPin] = useState(false);
  const [votingAction, setVotingAction] = useState<VoteAction | null>(null);
  const [cooldownUntilMs, setCooldownUntilMs] = useState<number>(0);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [copied, setCopied] = useState<"link" | "summary" | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const noticeTimerRef = useRef<number | null>(null);
  const hasExplicitZoneRef = useRef(!!initialZone.slug);
  const activeZoneRef = useRef(zone.slug);
  const pinMutationVersion = useRef(0);
  activeZoneRef.current = zone.slug;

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
    setLocatedView(undefined);
    setSelectedPinId(null);
    setCategoryFilter("all");
    setStatusFilter("all");
    setSearchQuery("");
    setCurrentMapCenter({
      lat: initialZone.centerLat,
      lng: initialZone.centerLng,
      zoom: initialZone.defaultZoom,
    });
    setPickedCoords({
      lat: initialZone.centerLat,
      lng: initialZone.centerLng,
    });
  }, [initialZone, initialZones, initialPins]);

  useEffect(() => {
    const firstVisit = isHome && window.location.pathname === "/" && readLocalPreference(GUIDE_DISMISSAL_KEY) !== "dismissed";
    setGuideOpen(firstVisit ? "first-visit" : null);
  }, [isHome]);

  useEffect(() => {
    hasExplicitZoneRef.current = !!initialZone.slug;
    if (initialZone.slug) {
      writeLocalPreference(SAVED_ZONE_KEY, initialZone.slug);
      return;
    }
    if (!isHome) return;

    // The service worker can serve the cached home shell for an uncached URL.
    const { pathname, search } = window.location;
    const routeSlug = pathname.match(/^\/zone\/([a-z0-9-]+)\/?$/)?.[1];
    const querySlugs = new URLSearchParams(search).getAll("zone");
    const explicitSlug = routeSlug ?? (querySlugs.length === 1 ? querySlugs[0] : undefined);
    const explicitZone = initialZones.find((candidate) => candidate.slug === explicitSlug);
    hasExplicitZoneRef.current = !!explicitZone;
    if (explicitZone) writeLocalPreference(SAVED_ZONE_KEY, explicitZone.slug);
    const savedSlug = readLocalPreference(SAVED_ZONE_KEY);
    const entryZone = explicitZone ?? initialZones.find((candidate) => candidate.slug === savedSlug);
    if (entryZone) {
      setZone(entryZone);
      setCurrentMapCenter({ lat: entryZone.centerLat, lng: entryZone.centerLng, zoom: entryZone.defaultZoom });
    }
  }, [isHome, initialZone, initialZones]);

  const entryZoneSlug = zone.slug !== initialZone.slug ? zone.slug : "";
  useEffect(() => {
    if (!entryZoneSlug) return;
    const controller = new AbortController();
    const load = async () => {
      const version = pinMutationVersion.current;
      try {
        const response = await fetch(`/api/zones/${encodeURIComponent(entryZoneSlug)}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        if (!response.ok) return;
        const data = await response.json() as { pins: HazardPin[] };
        if (controller.signal.aborted || activeZoneRef.current !== entryZoneSlug) return;
        setPins((prev) => {
          const keepCurrent = !isOnline || version !== pinMutationVersion.current;
          const retained = prev.filter((pin) => keepCurrent || pin.zoneSlug !== entryZoneSlug || pin.isPendingSync);
          const keys = new Set(retained.map((pin) => pin.idempotencyKey));
          return [...retained, ...data.pins.filter((pin) => !keys.has(pin.idempotencyKey))];
        });
      } catch {
        // The existing offline refresh can restore a saved corridor snapshot.
      }
    };
    void load();
    return () => controller.abort();
  }, [entryZoneSlug, isOnline]);

  useEffect(() => {
    setActiveTab("overview");
    setExpanded(false);
    setPickingLocation(false);
    setConfirmedCoords(null);
    setHasReportDraft(false);
    setReportZoneSlug(null);
    setCopied(null);
  }, [initialZone.slug]);

  // Refresh queue counters and merge any locally queued pins into view.
  const refreshOfflineState = useCallback(async (activeSlug: string, activeZoneId: string) => {
    const [pending, savedSnap, cachedContacts] = await Promise.all([
      listPendingActions(),
      getZoneSnapshot(activeSlug),
      getCachedEmergencyContacts(),
    ]);

    if (activeZoneRef.current !== activeSlug) return;
    setPendingCount(pending.length);
    setFailedCount(pending.filter((i) => i.status === "failed").length);
    setReportSyncError(pending.find((item) => item.type === "create_pin" && item.lastError)
      ?.lastError?.replace(/^OUTSIDE_ZONE: /, "") ?? null);
    setSnapshot(savedSnap);
    setEmergencyContacts(cachedContacts);
    if (savedSnap && !navigator.onLine) setPins(savedSnap.pins);

    // If we have queued create_pin items for this zone, keep them visible optimistically.
    const queuedCreates = pending.filter((item) => {
      if (item.type !== "create_pin" || (item.status === "failed" && item.lastError?.startsWith("OUTSIDE_ZONE: "))) return false;
      const input = item.payload as CreatePinInput;
      return input.zoneSlug === activeSlug || input.zoneSlug === null;
    });

    if (queuedCreates.length > 0) {
      setPins((prev) => {
        const existingKeys = new Set(prev.map((p) => p.idempotencyKey));
        const missing: HazardPin[] = [];
        for (const item of queuedCreates) {
          const q = item.payload as CreatePinInput;
          if (existingKeys.has(q.idempotencyKey)) continue;
          const nowIso = item.createdAt;
          missing.push({
            id: `pending-${q.idempotencyKey.slice(0, 8)}`,
            zoneId: q.zoneSlug === null ? null : activeZoneId,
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
            idempotencyKey: q.idempotencyKey,
            createdAt: nowIso,
            updatedAt: nowIso,
            isPendingSync: true,
          });
        }
        return missing.length > 0 ? [...missing, ...prev] : prev;
      });
    }
  }, []);

  // Trigger queue sync to server with retry/dedupe.
  const runQueueSync = useCallback(async () => {
    setIsSyncing(true);
    try {
      const result = await flushPendingQueue();
      setPendingCount(result.remainingCount);
      setFailedCount(result.failedCount);
      setReportSyncError(result.reportError);
      if (result.outsideZoneKeys.length > 0) {
        const rejected = new Set(result.outsideZoneKeys);
        setPins((prev) => prev.filter((pin) => !pin.isPendingSync || !rejected.has(pin.idempotencyKey)));
      }
      if (result.syncedCount > 0) {
        pinMutationVersion.current += 1;
        const syncedKeys = new Set(result.syncedPins.map((pin) => pin.idempotencyKey));
        setPins((prev) => [
          ...result.syncedPins.filter((pin) => pin.zoneSlug === null || pin.zoneSlug === activeZoneRef.current),
          ...prev.filter((pin) => !syncedKeys.has(pin.idempotencyKey)),
        ]);
        setSelectedPinId((id) => {
          const published = result.syncedPins.find((pin) => id === `pending-${pin.idempotencyKey.slice(0, 8)}`);
          return published ? published.id : id;
        });
        setLastSyncedAt(new Date().toISOString());
        showNotice(`Synced ${result.syncedCount} queued update(s).`);
        // Fetch fresh zone data to reconcile server IDs, votes, and timestamps.
        if (!zone.slug) return;
        try {
          const res = await fetch(`/api/zones/${encodeURIComponent(zone.slug)}`, {
            cache: "no-store",
          });
          if (res.ok && activeZoneRef.current === zone.slug) {
            const data = (await res.json()) as { zone: Zone; pins: HazardPin[] };
            setZone(data.zone);
            setPins((prev) => {
              const keys = new Set(data.pins.map((pin) => pin.idempotencyKey));
              return [...data.pins, ...prev.filter((pin) => (pin.zoneSlug === null || pin.isPendingSync) && !keys.has(pin.idempotencyKey))];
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
  }, [zone.slug, showNotice]);

  // Monitor connectivity, Service Worker sync bridge, and TTL clock tick.
  useEffect(() => {
    if (typeof window === "undefined") return;
    setIsOnline(navigator.onLine);
    void refreshOfflineState(zone.slug, zone.id).then(() => {
      if (activeZoneRef.current === zone.slug && navigator.onLine) return runQueueSync();
    });

    const onOnline = () => {
      setIsOnline(true);
      showNotice("Back online. Syncing queued updates...");
      void runQueueSync();
    };
    const onOffline = () => {
      setIsOnline(false);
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

  useEffect(() => {
    if (!isOnline || isCountryOverview) return;
    const controller = new AbortController();
    const { lat, lng } = currentMapCenter;
    const query = new URLSearchParams({ nearby: "1", lat: lat.toFixed(5), lng: lng.toFixed(5) });
    const refresh = async () => {
      const version = pinMutationVersion.current;
      try {
        const response = await fetch(`/api/pins?${query}`, { signal: controller.signal, cache: "no-store" });
        if (!response.ok) return;
        const data = await response.json() as { pins: HazardPin[] };
        if (controller.signal.aborted || version !== pinMutationVersion.current) return;
        const keys = new Set(data.pins.map((pin) => pin.idempotencyKey));
        setPins((prev) => [...prev.filter((pin) => !keys.has(pin.idempotencyKey)
          && (pin.zoneSlug !== null || pin.isPendingSync || pin.id === selectedPinId)), ...data.pins]);
      } catch {
        // Keep the last nearby reports during network interruptions.
      }
    };
    const start = window.setTimeout(() => void refresh(), 300);
    const poll = window.setInterval(() => void refresh(), 30_000);
    return () => {
      window.clearTimeout(start);
      window.clearInterval(poll);
      controller.abort();
    };
  }, [currentMapCenter, isCountryOverview, isOnline, selectedPinId]);

  const zonePins = useMemo(() => pins.filter((pin) => pin.zoneSlug === zone.slug), [pins, zone.slug]);
  const nearbyPins = useMemo(() => isCountryOverview ? [] : pins.filter((pin) => pin.zoneSlug === null && (
    pin.id === selectedPinId || haversineMeters(currentMapCenter.lat, currentMapCenter.lng, pin.lat, pin.lng) <= NEARBY_REPORT_RADIUS_KM * 1000
  )), [pins, currentMapCenter, isCountryOverview, selectedPinId]);
  const overviewPins = hasActiveZone ? zonePins : nearbyPins;
  const summary = useMemo(() => computeZoneSummary(overviewPins, nowMs), [overviewPins, nowMs]);
  const topHazard = useMemo(() => overviewPins
    .map((pin) => ({ pin, tone: getReportPresentation(pin.category, getEffectiveStatus(pin, nowMs)).tone }))
    .filter(({ tone }) => tone === "danger" || tone === "caution")
    .sort((a, b) => Number(b.tone === "danger") - Number(a.tone === "danger")
      || b.pin.confirmCount - a.pin.confirmCount
      || Date.parse(b.pin.updatedAt) - Date.parse(a.pin.updatedAt))[0]?.pin,
  [overviewPins, nowMs]);

  const filteredPins = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return [...zonePins, ...nearbyPins].filter((pin) => {
      const effectiveStatus = getEffectiveStatus(pin, nowMs);
      if (statusFilter !== "all" && effectiveStatus !== statusFilter) return false;
      if (categoryFilter !== "all" && getReportCategory(pin.category) !== categoryFilter) return false;
      if (q) {
        const hay = `${pin.streetName} ${pin.title} ${pin.note} ${pin.detourNote}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [zonePins, nearbyPins, statusFilter, categoryFilter, searchQuery, nowMs]);

  const mapPins = statusFilter === "expired" ? filteredPins : filteredPins.filter(
    (pin) => getEffectiveStatus(pin, nowMs) !== "expired" || pin.id === selectedPinId
  );

  const selectedPin = useMemo(
    () => pins.find((p) => p.id === selectedPinId) ?? null,
    [pins, selectedPinId]
  );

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
    setActiveTab("detail");
    setExpanded(true);
  }, []);

  const openZone = useCallback((slug: string) => {
    router.push(`/zone/${slug}`);
  }, [router]);

  const handleLocate = (view: MapView) => {
    if (hasReportDraft) return;
    setLocatedView(view);
    if (hasExplicitZoneRef.current || (hasActiveZone && isPointInZone(view, zone))) return;

    const coveringZone = zones
      .filter((candidate) => isPointInZone(view, candidate))
      .sort((a, b) => haversineMeters(view.lat, view.lng, a.centerLat, a.centerLng)
        - haversineMeters(view.lat, view.lng, b.centerLat, b.centerLng))[0];
    const nextZone = coveringZone ?? { ...initialZone, mode: zone.mode };
    if (nextZone.slug !== zone.slug) {
      setZone(nextZone);
      setPins((prev) => prev.filter((pin) => pin.zoneSlug === null));
      setSelectedPinId(null);
      setCategoryFilter("all");
      setStatusFilter("all");
      setSearchQuery("");
      if (activeTab === "feed" || activeTab === "detail") setActiveTab("overview");
    }
  };

  const handleSwitchMode = useCallback(
    (targetMode: FloodMode) => {
      if (zone.mode === targetMode) return;
      if (!hasActiveZone) {
        setZone((current) => ({ ...current, mode: targetMode }));
        return;
      }
      const targetZone = zones.find((z) => z.mode === targetMode);
      if (targetZone) {
        openZone(targetZone.slug);
      } else {
        showNotice(targetMode === "flash" ? "No flash zone is available yet." : "No monsoon zone is available yet.");
        setActiveTab("zones");
        setPickingLocation(false);
        setExpanded(true);
      }
    },
    [zone.mode, hasActiveZone, zones, openZone, showNotice]
  );

  const handleCopy = useCallback(async (kind: "link" | "summary") => {
    const url = buildZoneShareUrl(zone.slug);
    if (kind === "link" && typeof navigator.share === "function") {
      try {
        await navigator.share({ title: `Aras Air · ${zone.name}`, url });
        return;
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") return;
      }
    }
    const text = kind === "link" ? url : buildPlainTextSummary(zone, zonePins, url, Date.now(), language);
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
      } catch {
        showNotice("Clipboard unavailable in this browser.");
        return;
      } finally {
        area.remove();
        if (focused instanceof HTMLElement) focused.focus();
      }
    }
    setCopied(kind);
    showNotice(kind === "link" ? "Zone link copied." : "Facebook / WhatsApp summary copied.");
  }, [zone, zonePins, language, showNotice]);

  const handleCreatePin = useCallback(
    async (input: CreatePinInput) => {
      setIsSubmittingPin(true);
      const nowIso = new Date().toISOString();
      const isCurrentZone = input.zoneSlug === zone.slug;
      const destination = input.zoneSlug === null ? "Nearby reports" : reportZone.name;

      const optimisticPin: HazardPin = {
        id: `pending-${input.idempotencyKey.slice(0, 8)}`,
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
        idempotencyKey: input.idempotencyKey,
        createdAt: nowIso,
        updatedAt: nowIso,
        isPendingSync: true,
      };

      const finishReport = (pin: HazardPin, message: string) => {
        pinMutationVersion.current += 1;
        setHasReportDraft(false);
        if (activeZoneRef.current === zone.slug && (pin.zoneSlug === null || pin.zoneSlug === zone.slug)) {
          if (!pin.isPendingSync && pin.hasPhoto !== false && input.photoDataUrl && isPinPhotoVisible(pin, Date.now())) {
            setSubmittedPhoto({ pinId: pin.id, url: input.photoDataUrl, bytes: input.photoBytes });
          }
          setPins((prev) => [pin, ...prev.filter((item) => item.idempotencyKey !== pin.idempotencyKey)]);
          setSelectedPinId(pin.id);
          setActiveTab("detail");
        } else {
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

        let pin: HazardPin;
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
        const message = pin.zoneSlug === null ? "Report published in Nearby reports."
          : input.zoneSlug === null ? "Report published in the zone that now covers its location."
          : isCurrentZone ? "Report published." : `Report published in ${destination}.`;
        finishReport(pin, message);
      } finally {
        setIsSubmittingPin(false);
      }
    },
    [zone.slug, reportZone, showNotice]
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
        const nextConfirm = action === "confirm" ? p.confirmCount + 1 : p.confirmCount;
        const nextClear = action === "clear" ? p.clearedCount + 1 : p.clearedCount;
        return {
          ...p,
          confirmCount: nextConfirm,
          clearedCount: nextClear,
          status:
            action === "clear" && nextClear >= 3 && nextClear >= Math.ceil(nextConfirm * 0.6)
              ? "cleared"
              : p.status,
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
          showNotice(action === "confirm" ? "Confirmed still active." : "Marked cleared vote saved.");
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
      const saved = await saveCorridorForOffline(zone, zonePins, (p) => setCacheProgress(p));
      if (activeZoneRef.current === zone.slug) {
        setSnapshot(saved);
        showNotice(saved.tileCount > 0 ? `Snapshot saved with ${saved.tileCount} map tiles.` : "Reports saved for offline use.");
      }
    } catch {
      showNotice("Unable to save offline snapshot on this browser.");
    } finally {
      setIsCachingCorridor(false);
    }
  }, [zone, zonePins, showNotice]);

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

  return (
    <main className="dispatch-app">
      <TopBar
        zone={zone}
        zoneSubtitle={locatedView && (!hasActiveZone || !isPointInZone(locatedView, zone))
          ? t(hasActiveZone ? "Your location is outside this zone" : "Outside published zones")
          : undefined}
        isCountryOverview={isCountryOverview}
        isOnline={isOnline}
        guideOpen={guideOpen !== null}
        guideButtonRef={guideButtonRef}
        onToggleGuide={() => guideOpen ? dismissGuide() : setGuideOpen("reopened")}
        onOpenZones={() => openPanel("zones")}
        onSwitchMode={handleSwitchMode}
        onOpenComposer={() => {
          if (!hasReportDraft) {
            setPickedCoords({ lat: currentMapCenter.lat, lng: currentMapCenter.lng });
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
        failedCount={failedCount}
        reportError={reportSyncError}
        isSyncing={isSyncing}
        lastSyncedAt={lastSyncedAt}
        onSyncNow={() => void runQueueSync()}
      />

      <div className="dispatch-workspace" data-panel-expanded={expanded && !pickingLocation}>
        {guideOpen && (
          <FirstVisitGuide
            key={guideOpen}
            focusOnOpen={guideOpen === "reopened"}
            onDismiss={dismissGuide}
            onChooseZone={() => openPanel("zones")}
          />
        )}
        <section className="map-frame" aria-label={t("Street map and community reports")}>
          <FloodMap
            zone={zone}
            pins={mapPins}
            selectedPinId={selectedPinId}
            priorityPinId={topHazard?.id}
            pickLocationMode={pickingLocation}
            pickedCoords={pickedCoords}
            reportZone={pickingLocation && reportZone.slug ? reportZone : undefined}
            nowMs={nowMs}
            overviewZones={!hasActiveZone && !pickingLocation ? zones : undefined}
            locatedView={locatedView}
            onLocate={isHome ? handleLocate : undefined}
            onOpenZone={openZone}
            onSelectPin={handleSelectPin}
            onPickLocation={setPickedCoords}
            onMapCenterChange={setCurrentMapCenter}
          />
          <button type="button" className="action emergency-action" onClick={() => openPanel("emergency")} aria-label={t("Emergency contacts, 999")}>
            <Phone size={16} aria-hidden="true" /> 999
          </button>
        </section>

        <BottomSheet
          expanded={expanded}
          activeTab={activeTab}
          hasActiveZone={hasActiveZone}
          isCountryOverview={isCountryOverview}
          summary={summary}
          topHazard={topHazard}
          pickingLocation={pickingLocation}
          reportLocationStatus={pickedZone
            ? t(isPointInZone(pickedCoords, pickedZone) ? "Inside {0}" : "Outside {0}", pickedZone.name)
            : t("This pin will appear in Nearby reports.")}
          nowMs={nowMs}
          notice={notice}
          onExpand={() => openPanel("overview")}
          onClose={closePanel}
          onOpenFeed={() => openPanel("feed")}
          onOpenNearby={() => {
            setCategoryFilter("all");
            setStatusFilter("all");
            setSearchQuery("");
            openPanel("nearby");
          }}
          onSelectPin={handleSelectPin}
          onFinishPicking={() => {
            setConfirmedCoords(pickedCoords);
            setPickingLocation(false);
          }}
        >
          {activeTab === "overview" && hasActiveZone && (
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
              pins={filteredPins.filter((pin) => activeTab === "nearby" ? pin.zoneSlug === null : pin.zoneSlug === zone.slug)}
              selectedPinId={selectedPinId}
              categoryFilter={categoryFilter}
              statusFilter={statusFilter}
              searchQuery={searchQuery}
              nowMs={nowMs}
              onCategoryFilterChange={setCategoryFilter}
              onStatusFilterChange={setStatusFilter}
              onSearchQueryChange={setSearchQuery}
              onSelectPin={handleSelectPin}
            />
          )}

          {activeTab === "detail" && selectedPin && (
            <PinDetailPanel
              pin={selectedPin}
              nowMs={nowMs}
              isOnline={isOnline}
              photoPreview={submittedPhoto?.pinId === onlineDetailPinId ? submittedPhoto : null}
              onPhotoSettled={discardSubmittedPhoto}
              votingAction={votingAction}
              onBack={() => setActiveTab(selectedPin.zoneSlug === null ? "nearby" : "feed")}
              onVote={(p, action) => void handleVote(p, action)}
            />
          )}

          {hasReportDraft && (
            <div hidden={activeTab !== "report"}>
              <ReportComposer
                key={zone.slug}
                zone={reportZone}
                zones={zones}
                existingPins={pins}
                confirmedCoords={confirmedCoords}
                cooldownRemainingSec={cooldownRemainingSec}
                isSubmitting={isSubmittingPin}
                onPickOnMap={() => setPickingLocation(true)}
                onSelectZone={(nextZone) => setReportZoneSlug(nextZone.slug)}
                onSubmit={handleCreatePin}
              />
            </div>
          )}

          {activeTab === "zones" && (
            <ZoneManagerPanel
              currentZone={zone}
              zones={zones}
            />
          )}

          {activeTab === "emergency" && <EmergencyPanel contacts={emergencyContacts} />}
        </BottomSheet>
      </div>
    </main>
  );
}
