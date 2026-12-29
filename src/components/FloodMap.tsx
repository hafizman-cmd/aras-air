"use client";

import { useLanguage } from "@/components/LanguageProvider";
import { translate, type Language, type Message } from "@/lib/language";
import L from "leaflet";
import { LocateFixed, Maximize, Minus, Plus, RotateCw } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { getReportPresentation } from "@/lib/categories";
import { OFFLINE_TILES_ENABLED, TILE_ATTRIBUTION, TILE_URL_TEMPLATE } from "@/lib/constants";
import { isPointInZone } from "@/lib/geo";
import { getEffectiveStatus, getRemainingMs } from "@/lib/time";
import type { HazardPin, Zone } from "@/lib/types";

type MapView = { lat: number; lng: number; zoom: number };
const MALAYSIA_BOUNDS: L.LatLngBoundsLiteral = [[0.8, 99.4], [7.6, 119.5]];
const CLUSTER_MAX_ZOOM = 13;
const STREET_ZOOM = 16;
const REPORT_GROUP_SIZE = 36;

interface FloodMapProps {
  zone: Zone;
  pins: readonly HazardPin[];
  selectedPinId: string | null;
  pickLocationMode: boolean;
  pickedCoords: { lat: number; lng: number } | null;
  nowMs: number;
  onSelectPin?: (pinId: string) => void;
  onSelectReportGroup?: (pinIds: string[]) => void;
  onShowAllReports?: () => void;
  reportFit?: { id: number; refreshed: boolean };
  onPickLocation: (coords: { lat: number; lng: number }) => void;
  onMapCenterChange?: (coords: MapView) => void;
  onLocate?: (view: MapView) => void;
  fitPublicView?: boolean;
  focusPins?: readonly HazardPin[];
  priorityPinId?: string;
  coveragePreviewKm?: number;
  reportZones?: readonly Zone[];
}

function framePublicZone(map: L.Map, zone: Zone, options: L.FitBoundsOptions) {
  if (!zone.slug) {
    map.fitBounds(MALAYSIA_BOUNDS, { ...options, padding: [20, 20] });
  } else if (zone.corridorRadiusKm > 0) {
    const bounds = L.latLng(zone.centerLat, zone.centerLng).toBounds(zone.corridorRadiusKm * 2000);
    map.fitBounds(bounds, options);
  } else {
    map.setView([zone.centerLat, zone.centerLng], zone.defaultZoom, options);
  }
}

function groupOverlappingPins(map: L.Map, pins: readonly HazardPin[], zoom: number) {
  const cells = new Map<string, { anchor: L.Point; pins: HazardPin[] }>();
  const groups: HazardPin[][] = [];
  for (const pin of pins) {
    const point = map.project([pin.lat, pin.lng], zoom);
    const cellX = Math.floor(point.x / REPORT_GROUP_SIZE);
    const cellY = Math.floor(point.y / REPORT_GROUP_SIZE);
    let match: HazardPin[] | undefined;
    // Check neighbouring cells so reports across a cell boundary can still share a marker.
    for (let x = cellX - 1; x <= cellX + 1 && !match; x++) {
      for (let y = cellY - 1; y <= cellY + 1 && !match; y++) {
        const candidate = cells.get(`${x}:${y}`);
        if (candidate && Math.abs(candidate.anchor.x - point.x) < REPORT_GROUP_SIZE &&
          Math.abs(candidate.anchor.y - point.y) < REPORT_GROUP_SIZE) match = candidate.pins;
      }
    }
    if (match) {
      match.push(pin);
    } else {
      const group = [pin];
      cells.set(`${cellX}:${cellY}`, { anchor: point, pins: group });
      groups.push(group);
    }
  }
  return groups;
}

function buildPinIcon(pin: HazardPin, selected: boolean, priority: boolean, nowMs: number, language: Language, compact: boolean): L.DivIcon {
  const status = getEffectiveStatus(pin, nowMs);
  const { label, tone } = getReportPresentation(pin.category, status, language);
  const depth = status === "active" && pin.depthCm ? ` · ${pin.depthCm} cm` : "";
  const caption = document.createElement("span");
  caption.className = "map-pin-caption";
  caption.textContent = label + (depth && (priority || selected) ? depth : "") +
    (pin.zoneSlug === null ? ` · ${translate(language, "Outside a zone")}` : "");
  caption.dataset.tone = tone;
  caption.dataset.selected = String(selected);
  caption.dataset.priority = String(priority);
  caption.dataset.pending = String(!!pin.isPendingSync);
  caption.dataset.compact = String(compact);
  if (compact) caption.textContent = "";

  return L.divIcon({
    html: caption,
    className: "aras-pin-icon",
    iconSize: [24, 24],
    iconAnchor: [12, 18],
  });
}
function buildCrosshairIcon(): L.DivIcon {
  const html = `
    <div style="width:28px;height:28px;transform:translate(-50%,-50%);position:relative;">
      <div style="position:absolute;left:50%;top:0;bottom:0;width:2px;margin-left:-1px;background:var(--danger);"></div>
      <div style="position:absolute;top:50%;left:0;right:0;height:2px;margin-top:-1px;background:var(--danger);"></div>
      <div style="position:absolute;left:8px;top:8px;width:12px;height:12px;border:2px solid var(--ink);background:var(--surface);"></div>
    </div>
  `;
  return L.divIcon({
    html,
    className: "aras-crosshair-icon",
    iconSize: [0, 0],
    iconAnchor: [0, 0],
  });
}

export default function FloodMap({
  zone,
  pins,
  selectedPinId,
  pickLocationMode,
  pickedCoords,
  nowMs,
  onSelectPin,
  onSelectReportGroup,
  onShowAllReports,
  reportFit,
  onPickLocation,
  onMapCenterChange,
  onLocate,
  fitPublicView = false,
  focusPins,
  priorityPinId,
  coveragePreviewKm,
  reportZones,
}: FloodMapProps) {
  const { language, t } = useLanguage();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const zoomOutButtonRef = useRef<HTMLButtonElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileLayerRef = useRef<L.TileLayer | null>(null);
  const markersLayerRef = useRef<L.LayerGroup | null>(null);
  const pickedMarkerRef = useRef<L.Marker | null>(null);
  const coverageCircleRef = useRef<L.Circle | null>(null);
  const framedZoneSlugRef = useRef<string | null>(null);
  const lastReportFitRef = useRef<{ id: number; awaitingRefresh: boolean } | null>(null);
  const pickModeRef = useRef<boolean>(pickLocationMode);
  const pickedCoordsRef = useRef(pickedCoords);
  const onPickLocationRef = useRef(onPickLocation);
  const onSelectPinRef = useRef(onSelectPin);
  const onSelectReportGroupRef = useRef(onSelectReportGroup);
  const onMapCenterChangeRef = useRef(onMapCenterChange);
  const onLocateRef = useRef(onLocate);
  const locateRequestRef = useRef(0);
  const [tileStatus, setTileStatus] = useState<"loading" | "ready" | "unavailable">("loading");
  const [locateMessage, setLocateMessage] = useState<Message | null>(null);

  pickModeRef.current = pickLocationMode;
  pickedCoordsRef.current = pickedCoords;
  onPickLocationRef.current = onPickLocation;
  onSelectPinRef.current = onSelectPin;
  onSelectReportGroupRef.current = onSelectReportGroup;
  onMapCenterChangeRef.current = onMapCenterChange;
  onLocateRef.current = onLocate;

  const cancelLocate = useCallback(() => {
    locateRequestRef.current += 1;
    setLocateMessage(null);
  }, []);

  useEffect(() => {
    cancelLocate();
  }, [cancelLocate, pickLocationMode, zone.slug]);

  // Initialize Leaflet map once.
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: [zone.centerLat, zone.centerLng],
      zoom: zone.defaultZoom,
      zoomControl: false,
      attributionControl: true,
      maxZoom: 19,
      minZoom: 4,
      zoomSnap: fitPublicView ? 0.25 : 1,
    });
    map.attributionControl.setPrefix(false);

    const tileLayer = L.tileLayer(TILE_URL_TEMPLATE, {
      attribution: TILE_ATTRIBUTION,
      maxZoom: 19,
      // Only offline packs need CORS-readable tiles.
      crossOrigin: OFFLINE_TILES_ENABLED,
    });

    const failedTiles = new Set<HTMLElement>();
    let tileTimeout: number | undefined;
    const tileEvents: L.LeafletEventHandlerFnMap = {
      loading: () => {
        window.clearTimeout(tileTimeout);
        setTileStatus(failedTiles.size ? "unavailable" : "loading");
        tileTimeout = window.setTimeout(() => setTileStatus("unavailable"), 8000);
      },
      tileerror: (event: L.TileErrorEvent) => {
        failedTiles.add(event.tile);
        setTileStatus("unavailable");
      },
      tileunload: (event: L.TileEvent) => {
        if (failedTiles.delete(event.tile) && !failedTiles.size && !tileLayer.isLoading()) {
          setTileStatus("ready");
        }
      },
      load: () => {
        window.clearTimeout(tileTimeout);
        setTileStatus(failedTiles.size ? "unavailable" : "ready");
      },
    };
    tileLayer.on(tileEvents);

    tileLayer.addTo(map);
    const layerGroup = L.layerGroup().addTo(map);

    const handleMapClick = (evt: L.LeafletMouseEvent) => {
      if (pickModeRef.current) {
        cancelLocate();
        const { lat, lng } = evt.latlng.wrap();
        onPickLocationRef.current({
          lat: Number(lat.toFixed(6)),
          lng: Number(lng.toFixed(6)),
        });
        if (fitPublicView && map.getZoom() < CLUSTER_MAX_ZOOM) {
          map.setView([lat, lng], CLUSTER_MAX_ZOOM, { animate: false });
        }
      }
    };

    const handleMoveEnd = () => {
      const center = map.getCenter().wrap();
      if (onMapCenterChangeRef.current) {
        onMapCenterChangeRef.current({
          lat: Number(center.lat.toFixed(6)),
          lng: Number(center.lng.toFixed(6)),
          zoom: map.getZoom(),
        });
      }
    };
    const cancelReportRefit = () => {
      if (lastReportFitRef.current) lastReportFitRef.current.awaitingRefresh = false;
    };
    map.on("click", handleMapClick);
    map.on("movestart", cancelReportRefit);
    map.on("moveend", handleMoveEnd);

    mapRef.current = map;
    tileLayerRef.current = tileLayer;
    markersLayerRef.current = layerGroup;
    handleMoveEnd();

    // Keep the geographic center as the mobile sheet changes height.
    const observer = typeof ResizeObserver === "function"
      ? new ResizeObserver(() => map.invalidateSize())
      : null;
    observer?.observe(containerRef.current);

    return () => {
      observer?.disconnect();
      window.clearTimeout(tileTimeout);
      tileLayer.off(tileEvents);
      map.off("click", handleMapClick);
      map.off("movestart", cancelReportRefit);
      map.off("moveend", handleMoveEnd);
      map.remove();
      mapRef.current = null;
      tileLayerRef.current = null;
      markersLayerRef.current = null;
      pickedMarkerRef.current = null;
      coverageCircleRef.current = null;
      framedZoneSlugRef.current = null;
      lastReportFitRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Frame each zone on entry, independently of the report overview control.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || framedZoneSlugRef.current === zone.slug) return;
    const animate = framedZoneSlugRef.current !== null && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    framedZoneSlugRef.current = zone.slug;
    if (!fitPublicView) {
      map.setView([zone.centerLat, zone.centerLng], zone.defaultZoom, { animate: false });
      return;
    }

    map.invalidateSize({ animate: false });
    const options = { padding: L.point(42, 42), maxZoom: STREET_ZOOM, animate };
    if (!zone.slug) {
      framePublicZone(map, zone, options);
      return;
    }
    const now = Date.now();
    const locations = focusPins?.filter((pin) => pin.status !== "hidden" && getRemainingMs(pin.expiresAt, now) > 0)
      .map((pin): L.LatLngTuple => [pin.lat, pin.lng]) ?? [];
    if (locations.length) {
      map.fitBounds(L.latLngBounds(locations), options);
    } else {
      framePublicZone(map, zone, options);
    }
  }, [fitPublicView, focusPins, zone]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !reportFit || selectedPinId || pickLocationMode) return;
    const previousFit = lastReportFitRef.current;
    const firstFit = previousFit?.id !== reportFit.id;
    if (!firstFit && !(previousFit?.awaitingRefresh && reportFit.refreshed)) return;

    // Measure the map after the report sheet has collapsed.
    const frame = window.requestAnimationFrame(() => {
      if (!firstFit && !previousFit?.awaitingRefresh) return;
      map.invalidateSize({ animate: false });
      const bounds = L.latLngBounds(pins.map((pin): L.LatLngTuple => [pin.lat, pin.lng]));
      const options = { padding: L.point(42, 42), maxZoom: CLUSTER_MAX_ZOOM, animate: false };
      if (firstFit) {
        map.stop();
        if (bounds.isValid()) map.fitBounds(bounds, options);
        else framePublicZone(map, zone, options);
      } else if (bounds.isValid() && !map.getBounds().contains(bounds)) {
        map.fitBounds(bounds, options);
      }
      lastReportFitRef.current = { id: reportFit.id, awaitingRefresh: !reportFit.refreshed };
    });
    return () => window.cancelAnimationFrame(frame);
  }, [reportFit, pins, pickLocationMode, selectedPinId, zone]);

  // Place readable severity labels at each reported location.
  useEffect(() => {
    const map = mapRef.current;
    const layer = markersLayerRef.current;
    if (!map || !layer) return;
    const pickReportLocation = (pin: HazardPin) => {
      cancelLocate();
      onPickLocationRef.current({ lat: Number(pin.lat.toFixed(6)), lng: Number(pin.lng.toFixed(6)) });
      if (fitPublicView && map.getZoom() < CLUSTER_MAX_ZOOM) {
        map.setView([pin.lat, pin.lng], CLUSTER_MAX_ZOOM, { animate: false });
      }
    };
    const addPin = (pin: HazardPin, compact: boolean) => {
      const isSelected = pin.id === selectedPinId;
      const isPriority = pin.id === priorityPinId;
      const { label, tone } = getReportPresentation(pin.category, getEffectiveStatus(pin, nowMs), language);
      const marker = L.marker([pin.lat, pin.lng], {
        icon: buildPinIcon(pin, isSelected, isPriority, nowMs, language, compact),
        zIndexOffset: isSelected || isPriority ? 600 : tone === "danger" ? 300 : 100,
        keyboard: true,
        title: `${label}: ${pin.streetName}`,
      });
      marker.on("click", () => {
        if (pickModeRef.current) pickReportLocation(pin);
        else onSelectPinRef.current?.(pin.id);
      });
      marker.addTo(layer);
      marker.getElement()?.setAttribute("aria-label", `${label}, ${pin.streetName}`);
    };

    const addGroup = (group: HazardPin[], compact: boolean) => {
      const anchor = group[0];
      const bounds = L.latLngBounds(group.map((pin) => [pin.lat, pin.lng]));
      const sameLocation = bounds.getNorthWest().equals(bounds.getSouthEast(), 0);
      const opensReports = !compact || sameLocation;
      const label = translate(language, opensReports ? "View {0} reports" : "Zoom to {0} reports", group.length);
      const count = document.createElement("span");
      count.textContent = String(group.length);
      const selected = opensReports && group.some((pin) => pin.id === selectedPinId);
      const marker = L.marker(opensReports ? [anchor.lat, anchor.lng] : bounds.getCenter(), {
        icon: L.divIcon({ className: "map-report-cluster", html: count, iconSize: [REPORT_GROUP_SIZE, REPORT_GROUP_SIZE] }),
        title: label,
        zIndexOffset: selected ? 600 : 400,
      }).addTo(layer);
      const element = marker.getElement();
      if (element) {
        element.setAttribute("aria-label", label);
        if (selected) element.dataset.selected = "true";
        if (opensReports) {
          const tones = group.map((pin) => getReportPresentation(pin.category, getEffectiveStatus(pin, nowMs)).tone);
          if (tones.includes("danger")) element.dataset.tone = "danger";
          else if (tones.includes("caution")) element.dataset.tone = "caution";
        }
      }
      marker.on("click", () => {
        if (opensReports) {
          if (pickModeRef.current) pickReportLocation(anchor);
          else onSelectReportGroupRef.current?.(group.map((pin) => pin.id));
          return;
        }
        const animate = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        map.fitBounds(bounds, { padding: [44, 44], maxZoom: CLUSTER_MAX_ZOOM, animate });
      });
    };

    const renderMarkers = () => {
      layer.clearLayers();
      const zoom = map.getZoom();
      if (!onSelectReportGroupRef.current) {
        for (const pin of pins) addPin(pin, false);
        return;
      }
      if (!fitPublicView || zoom >= CLUSTER_MAX_ZOOM) {
        for (const group of groupOverlappingPins(map, pins, zoom)) {
          if (group.length === 1) addPin(group[0], false);
          else addGroup(group, false);
        }
        return;
      }

      // Group markers in fixed pixel cells so dragging the map does not regroup the reports.
      const groups = new Map<string, HazardPin[]>();
      for (const pin of pins) {
        const point = map.project([pin.lat, pin.lng], zoom);
        const key = `${Math.floor(point.x / 44)}:${Math.floor(point.y / 44)}`;
        const group = groups.get(key);
        if (group) group.push(pin);
        else groups.set(key, [pin]);
      }
      for (const group of groups.values()) {
        if (group.length === 1) addPin(group[0], true);
        else addGroup(group, true);
      }
    };
    renderMarkers();
    map.on("zoomend", renderMarkers);
    return () => { map.off("zoomend", renderMarkers); };
  }, [pins, selectedPinId, priorityPinId, nowMs, language, fitPublicView, cancelLocate]);

  const selectedPin = selectedPinId ? pins.find((pin) => pin.id === selectedPinId) : undefined;
  const selectedLat = selectedPin?.lat;
  const selectedLng = selectedPin?.lng;

  // Wait for the report panel to resize the map before centering the pin.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || pickModeRef.current || selectedLat === undefined || selectedLng === undefined) return;
    const frame = window.requestAnimationFrame(() => {
      map.invalidateSize({ animate: false });
      const position: L.LatLngTuple = [selectedLat, selectedLng];
      const zoom = Math.max(map.getZoom(), STREET_ZOOM);
      const animate = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      if (animate) map.flyTo(position, zoom, { duration: 0.45 });
      else map.setView(position, zoom, { animate: false });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [selectedPinId, selectedLat, selectedLng]);

  // Show crosshair marker when composer is picking coordinates.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (pickLocationMode && pickedCoords) {
      if (!pickedMarkerRef.current) {
        pickedMarkerRef.current = L.marker([pickedCoords.lat, pickedCoords.lng], {
          icon: buildCrosshairIcon(),
          interactive: false,
          zIndexOffset: 900,
        }).addTo(map);
      } else {
        pickedMarkerRef.current.setLatLng([pickedCoords.lat, pickedCoords.lng]);
      }
    } else if (pickedMarkerRef.current) {
      pickedMarkerRef.current.remove();
      pickedMarkerRef.current = null;
    }
  }, [pickLocationMode, pickedCoords]);

  const isCoveragePreview = coveragePreviewKm !== undefined;
  const isPickingReportLocation = pickLocationMode && !isCoveragePreview;
  const coverageLat = pickedCoords?.lat;
  const coverageLng = pickedCoords?.lng;
  const coverageKm = coveragePreviewKm;

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !pickLocationMode || !reportZones?.length) return;
    const layer = L.layerGroup().addTo(map);
    for (const zone of reportZones) {
      const circle = L.circle([zone.centerLat, zone.centerLng], {
        radius: zone.corridorRadiusKm * 1000,
        color: "var(--map-coverage-stroke)",
        fillColor: "var(--map-coverage-fill)",
        fillOpacity: 0.22,
        weight: 2,
        interactive: false,
      }).addTo(layer);
      const picked = pickedCoordsRef.current;
      if (reportZones.length === 1 && picked && isPointInZone(picked, zone) &&
        !map.getBounds().contains(circle.getBounds())) {
        map.fitBounds(circle.getBounds(), { padding: [30, 30], maxZoom: STREET_ZOOM, animate: false });
      }
    }
    return () => { layer.remove(); };
  }, [pickLocationMode, reportZones]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (coverageLat === undefined || coverageLng === undefined || coverageKm === undefined) {
      coverageCircleRef.current?.remove();
      coverageCircleRef.current = null;
      return;
    }

    const center: L.LatLngTuple = [coverageLat, coverageLng];
    const radius = coverageKm * 1000;
    if (coverageCircleRef.current) {
      coverageCircleRef.current.setLatLng(center).setRadius(radius);
    } else {
      coverageCircleRef.current = L.circle(center, {
        radius,
        color: "var(--map-coverage-stroke)",
        fillColor: "var(--map-coverage-fill)",
        fillOpacity: 0.22,
        weight: 2,
        interactive: false,
      }).addTo(map);
    }
    if (isCoveragePreview) {
      map.fitBounds(coverageCircleRef.current.getBounds(), {
        padding: [18, 18], maxZoom: 16, animate: false,
      });
    }
  }, [coverageLat, coverageLng, coverageKm, isCoveragePreview]);

  const handleLocate = () => {
    const map = mapRef.current;
    if (!map) return;
    const request = ++locateRequestRef.current;
    const isCurrentRequest = () => mapRef.current === map && locateRequestRef.current === request && pickModeRef.current === pickLocationMode;
    const showLocateMessage = (message: Message) => {
      setLocateMessage(message);
      window.setTimeout(() => {
        if (isCurrentRequest()) setLocateMessage(null);
      }, 2200);
    };
    if (!navigator.geolocation) {
      showLocateMessage("GPS unavailable");
      return;
    }
    setLocateMessage("Finding your location…");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        if (!isCurrentRequest()) return;
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lng = Number(pos.coords.longitude.toFixed(6));
        const zoom = Math.max(map.getZoom(), 15);
        map.setView([lat, lng], zoom, { animate: false });
        if (pickModeRef.current) {
          onPickLocationRef.current({ lat, lng });
        } else {
          onLocateRef.current?.({ lat, lng, zoom });
        }
        showLocateMessage("Showing your location");
      },
      () => {
        if (isCurrentRequest()) showLocateMessage("Could not get your location");
      },
      { enableHighAccuracy: true, timeout: 6000 }
    );
  };

  return (
    <div className="map-surface" data-picking={pickLocationMode}>
      {/* Leaflet adds its own classes to the map container. */}
      <div ref={containerRef} className="aras-map-container" />

      {(tileStatus !== "ready" || locateMessage) && (
        <div className="map-caption">
          <div className="map-status" role="status">
            {tileStatus === "loading" && <span>{t("Loading street map…")}</span>}
            {tileStatus === "unavailable" && <span>{t("Could not load all street map tiles.")}</span>}
            {locateMessage && <span>{t(locateMessage)}</span>}
          </div>
          {tileStatus === "unavailable" && (
            <button type="button" className="action map-retry" onClick={() => tileLayerRef.current?.redraw()}>
              <RotateCw size={15} aria-hidden="true" /> {t("Retry map")}
            </button>
          )}
        </div>
      )}

      <div className="map-controls">
        <div className="zoom-controls">
          <button type="button" className="action icon-action" aria-label={t("Zoom in")} onClick={() => mapRef.current?.zoomIn()}>
            <Plus size={20} aria-hidden="true" />
          </button>
          <button ref={zoomOutButtonRef} type="button" className="action icon-action" aria-label={t("Zoom out")} onClick={() => mapRef.current?.zoomOut()}>
            <Minus size={20} aria-hidden="true" />
          </button>
          {selectedPinId && onShowAllReports && !pickLocationMode && (
            <button
              type="button"
              className="action icon-action map-fit-reports"
              aria-label={t("Show all reports")}
              title={t("Show all reports")}
              onClick={(event) => {
                if (document.activeElement === event.currentTarget) zoomOutButtonRef.current?.focus({ preventScroll: true });
                onShowAllReports();
              }}
            >
              <Maximize size={19} aria-hidden="true" />
            </button>
          )}
        </div>
        {!isCoveragePreview && (
          <button
            type="button"
            className={isPickingReportLocation ? "action report-gps" : "action icon-action"}
            aria-label={t(isPickingReportLocation ? "Use my GPS" : "Find my location")}
            disabled={locateMessage === "Finding your location…"}
            onClick={handleLocate}
          >
            <LocateFixed size={19} aria-hidden="true" />
            {isPickingReportLocation && t("Use my GPS")}
          </button>
        )}
      </div>

      {isCoveragePreview && (
        <button type="button" className="action zone-map-locate" disabled={locateMessage === "Finding your location…"} onClick={handleLocate}>
          <LocateFixed size={16} aria-hidden="true" /> {t("Use my location")}
        </button>
      )}

      {!isCoveragePreview && <ul className="map-legend" aria-label={t("Map severity legend")}>
        <li><span className="severity-dot" data-tone="danger" /> {t("High risk")}</li>
        <li><span className="severity-dot" data-tone="caution" /> {t("Caution")}</li>
        <li><span className="severity-dot" data-tone="clear" /> {t("Clear route")}</li>
      </ul>}
    </div>
  );
}
