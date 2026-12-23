"use client";

import { Localized, useLanguage } from "@/components/LanguageProvider";
import { translateFeedback } from "@/lib/language";
import { ChevronRight, Crosshair, Minus, Plus, Search } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { MALAYSIAN_STATES } from "@/lib/constants";
import { isPointInZone, slugifyZoneName } from "@/lib/geo";
import { getEffectiveStatus } from "@/lib/time";
import type { CreateZoneInput, FloodMode, HazardPin, PlaceSearchResult, Zone } from "@/lib/types";

const FloodMap = dynamic(() => import("./FloodMap"), {
  ssr: false,
  loading: () => <div className="aras-map-container map-loading" role="status"><Localized message="Loading street map…" /></div>,
});

const COVERAGE_SIZES_KM = [0.5, 1, 1.5, 2, 2.5, 3, 4, 5, 7.5, 10, 15, 20, 25, 30];
const EMPTY_PINS = [] as const;

interface CreateZoneFormProps {
  currentZone: Zone;
  zones: Zone[];
  center: { lat: number; lng: number };
  initialRadiusKm?: number;
  supportingPins?: readonly HazardPin[];
  sourceReportId?: string;
  nowMs: number;
  onCreateZone: (input: CreateZoneInput, reportIds: string[]) => Promise<void>;
}

export function CreateZoneForm({ currentZone, zones, center: initialCenter, initialRadiusKm = 2.5, supportingPins = EMPTY_PINS, sourceReportId, nowMs, onCreateZone }: CreateZoneFormProps) {
  const { language, t } = useLanguage();
  const [center, setCenter] = useState(initialCenter);
  const viewportCenter = useRef(center);
  const [sizeIndex, setSizeIndex] = useState(() => Math.max(0, COVERAGE_SIZES_KM.indexOf(initialRadiusKm)));
  const radiusKm = COVERAGE_SIZES_KM[sizeIndex];
  const [selectedReports, setSelectedReports] = useState<string[]>(() => sourceReportId ? [sourceReportId] : []);
  const [name, setName] = useState("");
  const [state, setState] = useState("");
  const nameEdited = useRef(false);
  const stateEdited = useRef(false);
  const [mode, setMode] = useState(currentZone.mode);
  const [description, setDescription] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [places, setPlaces] = useState<PlaceSearchResult[]>([]);
  const [searchMessage, setSearchMessage] = useState("");
  const searchRequest = useRef<AbortController | null>(null);
  useEffect(() => () => searchRequest.current?.abort(), []);

  const coveringZones = zones.filter((zone) => isPointInZone(center, zone));
  const coverage = { centerLat: center.lat, centerLng: center.lng, corridorRadiusKm: radiusKm };
  const visibleReports = sourceReportId ? supportingPins.filter((pin) =>
    pin.id === sourceReportId || selectedReports.includes(pin.id) || isPointInZone(pin, coverage)) : supportingPins;

  const handleSearch = async () => {
    const searchQuery = query.trim();
    if (searchQuery.length < 3 || searching) return;

    const controller = new AbortController();
    searchRequest.current = controller;
    setSearching(true);
    setPlaces([]);
    setSearchMessage("Searching for places…");
    try {
      const res = await fetch("/api/place-search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query: searchQuery }),
        signal: controller.signal,
      });
      const data = await res.json() as { places?: PlaceSearchResult[]; message?: string };
      if (controller.signal.aborted) return;
      if (!res.ok) {
        setSearchMessage(data.message || "Search is unavailable. Choose a point on the map.");
        return;
      }

      const results = data.places ?? [];
      setPlaces(results);
      setSearchMessage(results.length ? "Choose a place to centre the map." : "No places found. Try adding the town or choose a point on the map.");
    } catch {
      if (!controller.signal.aborted) setSearchMessage("Place search is unavailable. You can still choose a point on the map.");
    } finally {
      if (!controller.signal.aborted) setSearching(false);
    }
  };

  const selectPlace = (place: PlaceSearchResult) => {
    setCenter({ lat: place.lat, lng: place.lng });
    setQuery(place.name);
    setPlaces([]);
    setSearchMessage(`Map centred on ${place.name}.`);
    if (!nameEdited.current) setName(place.name);
    if (!stateEdited.current) setState(MALAYSIAN_STATES.find((option) => option === place.state) ?? "");
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const slug = slugifyZoneName(name);
    if (slug.length < 3) {
      setError("Enter a zone name with at least 3 letters or numbers.");
      return;
    }

    setError(null);
    setSubmitting(true);
    try {
      await onCreateZone({
        slug,
        name: name.trim(),
        state,
        mode,
        centerLat: center.lat,
        centerLng: center.lng,
        defaultZoom: mode === "monsoon" ? 12 : 14,
        corridorRadiusKm: radiusKm,
        description: description.trim(),
      }, selectedReports.filter((id) => supportingPins.some((pin) =>
        pin.id === id && pin.zoneSlug === null && getEffectiveStatus(pin) === "active" && isPointInZone(pin, coverage))));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create zone.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="utility-card mb-3">
      <fieldset className="panel-stack min-w-0" disabled={submitting}>
        <legend className="mb-2 font-bold">{t("Create a zone")}</legend>

        <div>
          <label className="field-label" htmlFor="zone-place">{t("Find a place")}</label>
          <div className="zone-place-search">
            <input
              id="zone-place"
              className="field"
              type="search"
              maxLength={100}
              value={query}
              placeholder={t("Taman, kampung or road")}
              onChange={(event) => {
                searchRequest.current?.abort();
                setQuery(event.target.value);
                setSearching(false);
                setPlaces([]);
                setSearchMessage("");
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  void handleSearch();
                }
              }}
            />
            <button type="button" className="action" onClick={() => void handleSearch()} disabled={query.trim().length < 3 || searching}>
              <Search size={15} aria-hidden="true" /> {t("Search")}
            </button>
          </div>
          <p className="report-meta mt-1" role="status" hidden={!searchMessage}>{translateFeedback(language, searchMessage)}</p>
          {places.length > 0 && (
            <ul className="zone-place-results" aria-label={t("Place search results")}>
              {places.map((place) => (
                <li key={`${place.name}-${place.lat}-${place.lng}`}>
                  <button type="button" className="zone-entry w-full text-left" onClick={() => selectPlace(place)}>
                    <span>
                      <strong>{place.name}</strong>
                      <small>{[...new Set([place.locality, place.state].filter((part) => part && part !== place.name))].join(" · ") || "Malaysia"}</small>
                    </span>
                    <ChevronRight size={16} aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <section aria-labelledby="zone-coverage-label" className="zone-coverage">
          <div>
            <h2 className="field-label" id="zone-coverage-label">{t("Community reporting area")}</h2>
            <p className="report-meta">{t("Tap the map or use your location to move the centre.")}</p>
          </div>
          <div className="zone-preview-map">
            <FloodMap
              zone={currentZone}
              pins={visibleReports}
              selectedPinId={null}
              pickLocationMode
              pickedCoords={center}
              coveragePreviewKm={radiusKm}
              nowMs={nowMs}
              onPickLocation={setCenter}
              onMapCenterChange={(point) => { viewportCenter.current = { lat: point.lat, lng: point.lng }; }}
            />
          </div>
          <button type="button" className="action action-quiet justify-self-start" onClick={() => setCenter(viewportCenter.current)}>
            <Crosshair size={15} aria-hidden="true" /> {t("Use map centre")}
          </button>
          <div className="zone-coverage-size">
            <button type="button" className="action" disabled={sizeIndex === 0} onClick={() => setSizeIndex(sizeIndex - 1)}>
              <Minus size={15} aria-hidden="true" /> {t("Smaller")}
            </button>
            <output aria-label={t("Coverage distance")} className="report-meta" aria-live="polite">{t("{0} km from centre", radiusKm)}</output>
            <button type="button" className="action" disabled={sizeIndex === COVERAGE_SIZES_KM.length - 1} onClick={() => setSizeIndex(sizeIndex + 1)}>
              <Plus size={15} aria-hidden="true" /> {t("Larger")}
            </button>
          </div>
          {coveringZones.length > 0 && (
            <div className="zone-existing">
              <p className="report-meta">{t("Existing zones covering this location")}</p>
              {coveringZones.map((zone) => <Link href={`/zone/${zone.slug}`} key={zone.id}>{zone.name}</Link>)}
            </div>
          )}
        </section>

        <label>
          <span className="field-label">{t("Zone name")}</span>
          <input type="text" required maxLength={80} value={name} className="field" placeholder={t("e.g. Kota Bharu Pusat Bandar")} onChange={(event) => {
            nameEdited.current = true;
            setName(event.target.value);
          }} />
        </label>
        <div className="grid grid-cols-2 gap-1.5">
          <div>
            <label className="field-label" htmlFor="new-zone-state">{t("State")}</label>
            <select id="new-zone-state" required value={state} className="field" onChange={(event) => {
              stateEdited.current = true;
              setState(event.target.value);
            }}>
              <option value="" disabled>{t("Select state")}</option>
              {MALAYSIAN_STATES.map((name) => <option key={name}>{name}</option>)}
            </select>
          </div>
          <div>
            <label className="field-label" htmlFor="new-zone-mode">{t("Flood mode")}</label>
            <select id="new-zone-mode" value={mode} onChange={(event) => setMode(event.target.value as FloodMode)} className="field">
              <option value="flash">{t("Flash (2–4h)")}</option>
              <option value="monsoon">{t("Monsoon (12–24h)")}</option>
            </select>
          </div>
        </div>
        <label>
          <span className="field-label">{t("Roads or landmarks covered (optional)")}</span>
          <input type="text" maxLength={240} value={description} className="field" onChange={(event) => setDescription(event.target.value)} />
        </label>
        {supportingPins.length > 0 && (
          <section className="panel-stack" aria-labelledby="supporting-reports">
            <div>
              <h2 id="supporting-reports" className="field-label">{t("Supporting reports")}</h2>
              <p className="report-meta">{t("Select active reports inside the boundary to add them to the new zone.")}</p>
            </div>
            <ul className="report-list">
              {visibleReports.map((pin) => {
                const status = getEffectiveStatus(pin, nowMs);
                const reason = pin.zoneSlug !== null ? t("Already assigned")
                  : status === "expired" ? t("Expired")
                  : status === "cleared" ? t("Cleared")
                  : !isPointInZone(pin, coverage) ? t("Outside the proposed boundary") : null;
                return (
                  <li key={pin.id}>
                    <label className="admin-report-option">
                      <input type="checkbox" disabled={!!reason} checked={!reason && selectedReports.includes(pin.id)} onChange={(event) => {
                        const checked = event.target.checked;
                        setSelectedReports((previous) => checked ? [...previous, pin.id] : previous.filter((id) => id !== pin.id));
                      }} />
                      <span>
                        <strong>{pin.streetName}</strong>
                        <span className="report-meta block">{pin.title}</span>
                        {reason && <span className="report-meta block">{reason}</span>}
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
          </section>
        )}
        {error && <p className="report-warning" role="alert">{translateFeedback(language, error, "Could not create zone.")}</p>}
        <button type="submit" className="action action-primary">{submitting ? t("Publishing…") : t("Publish zone")}</button>
      </fieldset>
    </form>
  );
}

