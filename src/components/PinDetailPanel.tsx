"use client";

import { useLanguage } from "@/components/LanguageProvider";
import { ArrowLeft, CheckCircle2, CornerUpRight, MapPin, Share2, ThumbsUp } from "lucide-react";
import { useEffect, useState } from "react";
import { getReportPresentation, PASSABILITY_LABELS } from "@/lib/categories";
import { formatCoords } from "@/lib/geo";
import { translateLabel, type Message } from "@/lib/language";
import { formatMytStamp, formatTtlBadge, getEffectiveStatus, isPinPhotoVisible } from "@/lib/time";
import type { HazardPin, VoteAction } from "@/lib/types";
import { ReportFreshness } from "./ReportFreshness";

interface PinDetailPanelProps {
  pin: HazardPin;
  nowMs: number;
  isOnline: boolean;
  photoPreview?: string;
  onPhotoSettled: (id: string) => void;
  votingAction: VoteAction | null;
  backLabel: Message;
  onBack: () => void;
  onShare: () => void;
  hasReportDraft: boolean;
  onReportCurrent: () => void;
  onVote: (pin: HazardPin, action: VoteAction) => void;
}

export function PinDetailPanel({ pin, nowMs, isOnline, photoPreview, onPhotoSettled, votingAction, backLabel, onBack, onShare, hasReportDraft, onReportCurrent, onVote }: PinDetailPanelProps) {
  const { language, t } = useLanguage();
  const status = getEffectiveStatus(pin, nowMs);
  const { label, tone } = getReportPresentation(pin.category, status, language);
  const ttl = formatTtlBadge(pin, nowMs, language);
  const clearedWarning = status === "cleared" && pin.category !== "cleared";

  return (
    <div className="panel-stack">
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={onBack} className="action"><ArrowLeft size={16} aria-hidden="true" /> {t(backLabel)}</button>
        {!pin.isPendingSync && <button type="button" onClick={onShare} className="action">
          <Share2 size={16} aria-hidden="true" /> {t("Share report")}
        </button>}
      </div>
      {ttl.isExpired && <p className="priority-empty">{t("Current conditions are unknown.")}</p>}
      <div>
        <div className="report-titleline">
          <span className="severity-label" data-tone={tone}><span className="severity-dot" data-tone={tone} />{label}</span>
          {pin.isPendingSync && <span className="report-meta">{t("Queued for sync")}</span>}
          {pin.zoneSlug === null && <span className="report-meta">{t("Outside a zone")}</span>}
        </div>
        <h2 className="mt-2 text-lg leading-snug font-bold">{pin.streetName}</h2>
        <div className="report-titleline mt-1">
          <ReportFreshness pin={pin} nowMs={nowMs} />
          <span className={ttl.isExpired ? "severity-label" : "report-meta"} data-tone={ttl.isExpired ? "expired" : undefined}>{ttl.label}</span>
        </div>
        {clearedWarning && (
          <>
            {pin.adminClearedAt && (
              <time className="report-meta" dateTime={pin.adminClearedAt}>{t("Cleared {0}", formatMytStamp(pin.adminClearedAt))}</time>
            )}
            <h3 className="field-label mt-2">{t("Original warning")}</h3>
          </>
        )}
        <p className="report-secondary">{pin.title}</p>
      </div>
      <div className="utility-card report-conditions">
        {pin.depthCm == null ? (
          <p className="report-secondary">{t("Water depth not reported")}</p>
        ) : (
          <dl>
            <dt className="field-label">{t("Water depth")}</dt>
            <dd className="report-secondary tabular-nums">{t("About {0} cm", pin.depthCm)}</dd>
          </dl>
        )}
        {pin.passability ? (
          <dl>
            <dt className="field-label">{t("Road access")}</dt>
            <dd className="report-secondary">{translateLabel(language, PASSABILITY_LABELS[pin.passability])}</dd>
          </dl>
        ) : (
          <p className="report-secondary">{t("Road access not reported")}</p>
        )}
      </div>
      {pin.detourNote.trim() && (
        <div className="utility-card">
          <h3 className="flex items-center gap-2 text-sm font-bold"><CornerUpRight size={16} aria-hidden="true" /> {t("Detour")}</h3>
          <p className="report-secondary">{pin.detourNote}</p>
        </div>
      )}
      {pin.note.trim() && (
        <div className="utility-card"><h3 className="text-sm font-bold">{t("Field notes")}</h3><p className="report-secondary">{pin.note}</p></div>
      )}
      {pin.isPendingSync ? (
        pin.photoDataUrl && <FieldPhoto src={pin.photoDataUrl} street={pin.streetName} />
      ) : pin.hasPhoto !== false && isPinPhotoVisible(pin, nowMs) && (
        isOnline ? <PublishedFieldPhoto key={`${pin.id}:${pin.hasPhoto}`} id={pin.id} street={pin.streetName} hasPhoto={pin.hasPhoto}
          preview={photoPreview} onSettled={onPhotoSettled} />
          : <p className="report-meta">{t("Reconnect to load field photos.")}</p>
      )}
      {ttl.isExpired || clearedWarning ? (
        <button type="button" className="action action-primary" onClick={onReportCurrent}>
          {t(hasReportDraft ? "Back to draft" : "Report current conditions")}
        </button>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" className="action action-primary" onClick={() => onVote(pin, "confirm")} disabled={votingAction !== null || pin.isPendingSync}>
              <ThumbsUp size={16} aria-hidden="true" /> {t("Still active ({0})", pin.confirmCount)}
            </button>
            <button type="button" className="action" onClick={() => onVote(pin, "clear")} disabled={votingAction !== null || pin.isPendingSync}>
              <CheckCircle2 size={16} aria-hidden="true" /> {t("Suggest clearing ({0})", pin.clearedCount)}
            </button>
          </div>
          <p className="report-meta">{t("Moderators review clear votes. Offline votes sync when you reconnect.")}</p>
        </>
      )}
      <div className="report-meta grid grid-cols-2 gap-2 border-t border-[var(--line)] pt-2">
        <span><MapPin size={14} aria-hidden="true" /> {formatCoords(pin.lat, pin.lng)}</span>
        <time dateTime={pin.createdAt}>{t("Posted {0}", formatMytStamp(pin.createdAt))}</time>
        <span>{t("Reporter {0}", pin.reporterLabel === "ANON" && language === "ms" ? t("Anonymous") : pin.reporterLabel)}</span>
        <time dateTime={pin.expiresAt}>{t(ttl.isExpired ? "Expired {0}" : "Expires {0}", formatMytStamp(pin.expiresAt))}</time>
      </div>
    </div>
  );
}

function FieldPhoto({ src, street, preview, loading, onLoad, onError }: {
  src?: string;
  street: string;
  preview?: string;
  loading?: boolean;
  onLoad?: () => void;
  onError?: () => void;
}) {
  const { t } = useLanguage();
  const alt = t("Field photo at {0}", street);
  return (
    <figure className="utility-card">
      <div className="relative mx-auto grid aspect-video w-full max-w-[398px] place-items-center overflow-hidden rounded bg-[var(--paper)]">
        {loading && <span className="sr-only" role="status">{t("Checking for a field photo…")}</span>}
        {src && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={src} alt={loading ? "" : alt} fetchPriority={loading ? "high" : undefined}
            onLoad={onLoad} onError={onError} className="absolute inset-0 size-full object-contain" />
        )}
        {preview && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={preview} alt={alt} className="absolute inset-0 size-full bg-[var(--paper)] object-contain" />
        )}
        {!loading && !src && (
          <p className="report-meta px-3 text-center" role="status">{t("Could not load the field photo. Reopen the report to try again.")}</p>
        )}
      </div>
    </figure>
  );
}

function PublishedFieldPhoto({ id, street, hasPhoto, preview, onSettled }: {
  id: string;
  street: string;
  hasPhoto?: boolean;
  preview?: string;
  onSettled: (id: string) => void;
}) {
  const endpoint = `/api/pins/${encodeURIComponent(id)}/photo`;
  const [state, setState] = useState<"loading" | "ready" | "error" | "missing">("loading");
  const [legacyUrl, setLegacyUrl] = useState<string>();

  useEffect(() => {
    // Older cached records still need to distinguish an absent photo from a failed request.
    if (hasPhoto === true) return;
    const controller = new AbortController();
    let objectUrl: string | undefined;
    function settle(result: "error" | "missing") {
      if (controller.signal.aborted) return;
      setState(result);
      onSettled(id);
    }

    async function loadPhoto() {
      try {
        const response = await fetch(endpoint, {
          cache: "no-store",
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        if (response.status === 404) {
          settle("missing");
          return;
        }
        if (!response.ok) throw new Error("Could not load field photo");
        const blob = await response.blob();
        if (controller.signal.aborted) return;
        objectUrl = URL.createObjectURL(blob);
        setLegacyUrl(objectUrl);
      } catch {
        settle("error");
      }
    }
    void loadPhoto();
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [endpoint, hasPhoto, id, onSettled]);

  if (state === "missing") return null;
  return (
    <FieldPhoto
      src={state === "error" ? undefined : hasPhoto ? endpoint : legacyUrl}
      street={street}
      preview={state === "loading" ? preview : undefined}
      loading={state === "loading"}
      onLoad={() => { setState("ready"); onSettled(id); }}
      onError={() => { setState("error"); onSettled(id); }}
    />
  );
}
