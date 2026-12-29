"use client";

import { useLanguage } from "@/components/LanguageProvider";
import { translateFeedback, translateLabel } from "@/lib/language";
import { AlertTriangle, Camera, Crosshair, ImagePlus, Trash2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  getCategoryMeta,
  getReportCategory,
  getReportPresentation,
  MODE_DEFAULT_TTL,
  MODE_TTL_OPTIONS,
  PASSABILITY_LABELS,
} from "@/lib/categories";
import { DUPLICATE_RADIUS_METERS, PDPA_NOTICE } from "@/lib/constants";
import { haversineMeters, isPointInZone } from "@/lib/geo";
import { compressPhotoClient, type CompressedPhoto } from "@/lib/media/compress";
import { formatBytesCompact } from "@/lib/offline/corridor-cache";
import { getEffectiveStatus } from "@/lib/time";
import { REPORT_CATEGORIES, type CreatePinInput, type FloodMode, type HazardPin, type Passability, type ReportCategory, type Zone } from "@/lib/types";

interface ReportComposerProps {
  zone: Zone;
  zones: Zone[];
  existingPins: HazardPin[];
  nowMs: number;
  confirmedCoords: { lat: number; lng: number } | null;
  cooldownRemainingSec: number;
  isSubmitting: boolean;
  savedReport?: CreatePinInput;
  onPickOnMap: () => void;
  onSelectZone: (zone: Zone) => void;
  onViewExistingReport: (pinId: string) => void;
  onSubmit: (input: CreatePinInput) => Promise<void>;
}

export function ReportComposer({
  zone,
  zones,
  existingPins,
  nowMs,
  confirmedCoords,
  cooldownRemainingSec,
  isSubmitting,
  savedReport,
  onPickOnMap,
  onSelectZone,
  onViewExistingReport,
  onSubmit,
}: ReportComposerProps) {
  const { language, t } = useLanguage();
  const insideZone = !!zone.slug && confirmedCoords !== null && isPointInZone(confirmedCoords, zone);
  const matchingZones = confirmedCoords && !insideZone
    ? zones.filter((candidate) => candidate.slug !== zone.slug && isPointInZone(confirmedCoords, candidate))
    : [];
  const outsideAllZones = !!confirmedCoords && !insideZone && matchingZones.length === 0;
  const showZoneWarning = !!confirmedCoords && !insideZone && (!!zone.slug || matchingZones.length > 0);
  const [outsideMode, setOutsideMode] = useState<FloodMode | null>(savedReport?.mode ?? null);
  const mode = outsideAllZones ? outsideMode ?? zone.mode : zone.mode;
  const ttlOptions = MODE_TTL_OPTIONS[mode];

  const [category, setCategory] = useState<ReportCategory>(savedReport ? getReportCategory(savedReport.category) : REPORT_CATEGORIES[0]);
  const [editedStreetName, setEditedStreetName] = useState<string | null>(savedReport?.streetName ?? null);
  const [locationLookup, setLocationLookup] = useState<{
    coords: NonNullable<ReportComposerProps["confirmedCoords"]>;
    name: string | null;
  } | null>(null);
  const [title, setTitle] = useState(savedReport?.title ?? "");
  const [detourNote, setDetourNote] = useState(savedReport?.detourNote ?? "");
  const [note, setNote] = useState(savedReport?.note ?? "");
  const [depthCm, setDepthCm] = useState(savedReport?.depthCm?.toString() ?? "");
  const [passability, setPassability] = useState<Passability | "">(savedReport?.passability ?? "");
  const [ttlMinutes, setTtlMinutes] = useState<number | null>(savedReport?.ttlMinutes ?? null);
  const [reporterLabel, setReporterLabel] = useState(savedReport?.reporterLabel ?? "ANON");
  const [compressedPhoto, setCompressedPhoto] = useState<Pick<CompressedPhoto, "dataUrl" | "compressedBytes"> | null>(
    savedReport?.photoDataUrl ? { dataUrl: savedReport.photoDataUrl, compressedBytes: savedReport.photoBytes ?? 0 } : null,
  );
  const [compressing, setCompressing] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const lastSubmission = useRef<CreatePinInput | null>(savedReport ?? null);

  const currentLookup = locationLookup?.coords === confirmedCoords ? locationLookup : null;
  const streetName = editedStreetName ?? currentLookup?.name ?? "";
  const preferredExpiry = ttlMinutes ?? (mode === "flash" ? getCategoryMeta(category).defaultTtlMinutes : MODE_DEFAULT_TTL[mode]);
  const expiry = ttlOptions.some((option) => option.minutes === preferredExpiry) ? preferredExpiry : MODE_DEFAULT_TTL[mode];
  const canSubmitLocation = insideZone || outsideAllZones;
  const destination = insideZone ? zone.slug : null;

  useEffect(() => {
    if (!confirmedCoords) return;
    const controller = new AbortController();

    const lookupLocation = async () => {
      let name: string | null = null;
      try {
        const response = await fetch("/api/location-name", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(confirmedCoords),
          signal: controller.signal,
        });
        if (response.ok) {
          const result = await response.json();
          if (typeof result.name === "string") name = result.name;
        }
      } catch {
        // Manual entry remains available when the lookup fails.
      }
      if (!controller.signal.aborted) setLocationLookup({ coords: confirmedCoords, name });
    };

    void lookupLocation();
    return () => controller.abort();
  }, [confirmedCoords]);

  // Detect nearby duplicate pin warning inside DUPLICATE_RADIUS_METERS.
  const nearbyDuplicate = useMemo(() => {
    if (!confirmedCoords) return;
    return existingPins.find((p) => {
      if (!canSubmitLocation || p.zoneSlug !== destination || getReportCategory(p.category) !== category) return false;
      if (getEffectiveStatus(p, nowMs) !== "active") return false;
      return haversineMeters(confirmedCoords.lat, confirmedCoords.lng, p.lat, p.lng) <= DUPLICATE_RADIUS_METERS;
    });
  }, [existingPins, category, confirmedCoords, canSubmitLocation, destination, nowMs]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setPhotoError(null);
    setCompressing(true);
    try {
      const result = await compressPhotoClient(file);
      setCompressedPhoto(result);
    } catch (err) {
      setPhotoError(err instanceof Error ? err.message : "Could not attach the photo. Choose another image.");
    } finally {
      setCompressing(false);
      e.target.value = "";
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!confirmedCoords || !canSubmitLocation || isSubmitting || compressing) return;
    if (cooldownRemainingSec > 0) {
      setError(`Spam cooldown active. Wait ${cooldownRemainingSec}s before posting again.`);
      return;
    }
    if (streetName.trim().length < 2) {
      setError("Enter the street, junction, or lorong name.");
      return;
    }
    if (title.trim().length < 3) {
      setError("Enter a short headline (min 3 characters).");
      return;
    }

    const parsedDepth = depthCm.trim() === "" ? null : Number.parseInt(depthCm, 10);
    if (parsedDepth !== null && (!Number.isFinite(parsedDepth) || parsedDepth < 0 || parsedDepth > 600)) {
      setError("Water depth must be between 0 and 600 cm.");
      return;
    }

    const draft = {
      zoneSlug: destination,
      mode,
      category,
      title: title.trim(),
      streetName: streetName.trim(),
      note: note.trim(),
      detourNote: detourNote.trim(),
      depthCm: parsedDepth,
      passability: passability || null,
      lat: confirmedCoords.lat,
      lng: confirmedCoords.lng,
      reporterLabel: reporterLabel.trim().toUpperCase().slice(0, 24) || "ANON",
      photoDataUrl: compressedPhoto?.dataUrl ?? null,
      photoBytes: compressedPhoto?.compressedBytes ?? null,
      ttlMinutes: expiry,
    };
    const previous = lastSubmission.current;
    const fields = Object.keys(draft) as (keyof typeof draft)[];
    const idempotencyKey = previous && fields.every((field) => draft[field] === previous[field])
      ? previous.idempotencyKey
      : (globalThis.crypto?.randomUUID?.() ?? `pin-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`);
    const input = { ...draft, idempotencyKey };
    lastSubmission.current = input;

    try {
      await onSubmit(input);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to submit report.");
    }
  };

  return (
    <form onSubmit={handleSubmit} className="panel-stack">
      <div className="utility-card panel-row">
        <div>
          <strong className="field-label">{t("Pin location")}</strong>
          <span className="report-meta" role="status">
            {!confirmedCoords ? t("Confirm where it happened on the map.")
              : insideZone ? t("Inside {0}", zone.name)
              : zone.slug ? t("Outside {0}", zone.name)
              : outsideAllZones ? t("This pin will appear in Nearby reports.")
              : t("This pin is in a published zone.")}
          </span>
        </div>
        <button type="button" className="action shrink-0" onClick={() => { setError(null); onPickOnMap(); }} disabled={isSubmitting}>
          <Crosshair size={16} aria-hidden="true" /> {t("Set on map")}
        </button>
      </div>

      {showZoneWarning && (
        <div className="report-zone-options">
          <p id="report-zone-warning" className="report-warning" role="alert">
            <AlertTriangle size={16} aria-hidden="true" />
            {matchingZones.length > 0
              ? t(zone.slug ? "This pin is outside the selected zone. Choose a zone below to submit." : "Choose a zone below that covers this pin.")
              : t("This pin is outside all reporting zones. You can still share it in Nearby reports.")}
          </p>
          {matchingZones.map((match) => (
            <button key={match.id} type="button" className="action" disabled={isSubmitting} onClick={() => {
              setError(null);
              onSelectZone(match);
            }}>
              {t("Use {0}", match.name)}
            </button>
          ))}
        </div>
      )}

      {outsideAllZones && (
        <label>
          <span className="field-label">{t("Flood mode")}</span>
          <select className="field" value={mode} onChange={(event) => setOutsideMode(event.target.value as FloodMode)}>
            <option value="flash">{t("Flash")}</option>
            <option value="monsoon">{t("Monsoon")}</option>
          </select>
        </label>
      )}

      <label>
        <span className="field-label">{t("Report type")}</span>
        <select className="field" required value={category} onChange={(event) => {
          setCategory(event.target.value as ReportCategory);
          setTtlMinutes(null);
        }}>
          {REPORT_CATEGORIES.map((category) => (
            <option key={category} value={category}>{getReportPresentation(category, "active", language).label}</option>
          ))}
        </select>
      </label>

      {nearbyDuplicate && (
        <div className="report-warning">
          <AlertTriangle size={16} aria-hidden="true" />
          <div>
            <p>{t("A similar report is already active at {0}.", nearbyDuplicate.streetName)}</p>
            <button type="button" className="action" onClick={() => onViewExistingReport(nearbyDuplicate.id)}>
              {t("View existing report")}
            </button>
          </div>
        </div>
      )}

      <label>
        <span className="field-label">{t("Street, lorong or landmark")}</span>
        <input className="field" required maxLength={120} value={streetName} onChange={(e) => setEditedStreetName(e.target.value)} placeholder={t("e.g. Jalan Makmur 25/64")} aria-describedby="location-name-status" />
      </label>
      <div id="location-name-status" className="report-meta" role="status" hidden={!confirmedCoords || editedStreetName !== null}>
        {!currentLookup ? t("Looking up the pin location…") : currentLookup.name
          ? t("Suggested from OpenStreetMap. You can edit the name.")
          : t("Enter the street, lorong or landmark for this pin.")}
      </div>
      <label>
        <span className="field-label">{t("What happened?")}</span>
        <input className="field" required value={title} onChange={(e) => setTitle(e.target.value)} placeholder={t("e.g. Water rising near the culvert")} />
      </label>

      <div className="grid grid-cols-3 gap-2">
        <label>
          <span className="field-label">{t("Depth (cm)")}</span>
          <input className="field tabular-nums" type="number" min={0} max={600} value={depthCm} onChange={(e) => setDepthCm(e.target.value)} placeholder={t("Optional")} />
        </label>
        <label className="col-span-2">
          <span className="field-label">{t("Road access")}</span>
          <select className="field" value={passability} onChange={(e) => setPassability(e.target.value as Passability | "")}>
            <option value="">{t("Optional")}</option>
            {Object.entries(PASSABILITY_LABELS).map(([value, label]) => <option key={value} value={value}>{translateLabel(language, label)}</option>)}
          </select>
        </label>
      </div>
      <label>
        <span className="field-label">{t("Show on live map for")}</span>
        <select className="field" aria-describedby="report-expiry-help" value={expiry} onChange={(e) => setTtlMinutes(Number(e.target.value))}>
          {ttlOptions.map((option) => <option key={option.minutes} value={option.minutes}>{t("{0} hours", option.minutes / 60)}</option>)}
        </select>
      </label>
      <p className="report-meta" id="report-expiry-help">{t("After expiry, your report stays in Recent reports for 24 hours.")}</p>

      <details className="utility-card report-options">
        <summary>{t("Additional details and photo")}</summary>
        <div className="panel-stack mt-2">
          <label>
            <span className="field-label">{t("Detour or lorong")}</span>
            <input className="field" value={detourNote} onChange={(e) => setDetourNote(e.target.value)} placeholder={t("e.g. Exit via Lorong Cempaka")} />
          </label>
          <label>
            <span className="field-label">{t("Field notes")}</span>
            <textarea className="field" rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
          </label>
          <label>
            <span className="field-label">{t("Reporter name")}</span>
            <input className="field" maxLength={24} value={reporterLabel} onChange={(e) => setReporterLabel(e.target.value)} placeholder={t("Anonymous")} />
          </label>
          <fieldset disabled={compressing || isSubmitting}>
            <legend className="field-label">{t(compressedPhoto ? "Replace photo" : "Add photo")}</legend>
            <div className="flex flex-wrap gap-2">
              <label className="action upload-photo">
                <Camera size={16} aria-hidden="true" /> {t("Take photo")}
                <input type="file" accept="image/*" capture="environment" onChange={handleFileChange} className="sr-only" />
              </label>
              <label className="action upload-photo">
                <ImagePlus size={16} aria-hidden="true" /> {t("Choose from gallery")}
                <input type="file" accept="image/*" onChange={handleFileChange} className="sr-only" />
              </label>
            </div>
          </fieldset>
          {compressing && <p className="report-meta" role="status">{t("Preparing photo…")}</p>}
          {compressedPhoto && (
            <div className="panel-row">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={compressedPhoto.dataUrl} alt={t("Attached photo")} className="size-14 rounded object-cover" />
              <span className="report-meta">{formatBytesCompact(compressedPhoto.compressedBytes)}</span>
              <button type="button" className="action icon-action" onClick={() => setCompressedPhoto(null)} aria-label={t("Remove attached photo")} disabled={compressing || isSubmitting}>
                <Trash2 size={17} aria-hidden="true" />
              </button>
            </div>
          )}
          {photoError && <p className="report-warning" role="alert">{translateFeedback(language, photoError, "Could not attach the photo. Choose another image.")}</p>}
          <p className="report-meta">{t(PDPA_NOTICE)}</p>
        </div>
      </details>

      {error && <p className="report-warning" role="alert">{translateFeedback(language, error, "Failed to submit report.")}</p>}
      <button
        type="submit"
        className="action action-primary"
        aria-describedby={showZoneWarning ? "report-zone-warning" : undefined}
        disabled={!canSubmitLocation || isSubmitting || compressing || cooldownRemainingSec > 0}
      >
        {isSubmitting ? t("Saving report…") : cooldownRemainingSec > 0 ? t("Try again in {0}s", cooldownRemainingSec) : zones.length > 0 && outsideAllZones ? t("Submit outside a zone") : t("Submit report")}
      </button>
    </form>
  );
}
