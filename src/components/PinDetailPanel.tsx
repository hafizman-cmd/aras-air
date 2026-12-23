"use client";

import { useLanguage } from "@/components/LanguageProvider";
import { ArrowLeft, CheckCircle2, CornerUpRight, MapPin, ThumbsUp } from "lucide-react";
import { useEffect, useState } from "react";
import { getReportPresentation, PASSABILITY_LABELS } from "@/lib/categories";
import { AUTO_CLEAR_VOTE_THRESHOLD } from "@/lib/constants";
import { formatCoords } from "@/lib/geo";
import { translateLabel } from "@/lib/language";
import { formatBytesCompact } from "@/lib/offline/corridor-cache";
import { formatMytStamp, formatTtlBadge, getEffectiveStatus } from "@/lib/time";
import type { HazardPin, VoteAction } from "@/lib/types";

interface PinDetailPanelProps {
  pin: HazardPin;
  nowMs: number;
  isOnline: boolean;
  votingAction: VoteAction | null;
  onBack: () => void;
  onVote: (pin: HazardPin, action: VoteAction) => void;
}

export function PinDetailPanel({ pin, nowMs, isOnline, votingAction, onBack, onVote }: PinDetailPanelProps) {
  const { language, t } = useLanguage();
  const status = getEffectiveStatus(pin, nowMs);
  const { label, tone } = getReportPresentation(pin.category, status, language);
  const ttl = formatTtlBadge(pin, nowMs, language);

  return (
    <div className="panel-stack">
      <div className="panel-row">
        <button type="button" onClick={onBack} className="action"><ArrowLeft size={16} aria-hidden="true" /> {pin.zoneSlug === null ? t("Nearby reports") : t("All reports")}</button>
        <span className="report-meta">{ttl.label}</span>
      </div>
      <div>
        <div className="report-titleline">
          <span className="severity-label" data-tone={tone}><span className="severity-dot" data-tone={tone} />{label}</span>
          {pin.isPendingSync && <span className="report-meta">{t("Queued for sync")}</span>}
          {pin.zoneSlug === null && <span className="report-meta">{t("Outside a zone")}</span>}
        </div>
        <h2 className="mt-2 text-lg leading-snug font-bold">{pin.streetName}</h2>
        <p className="report-secondary">{pin.title}</p>
      </div>
      <dl className="utility-card grid-cols-2">
        <div><dt className="field-label">{t("Water depth")}</dt><dd className="report-secondary tabular-nums">{pin.depthCm === null ? t("Unknown") : t("About {0} cm", pin.depthCm)}</dd></div>
        <div><dt className="field-label">{t("Reported access")}</dt><dd className="report-secondary">{pin.passability ? translateLabel(language, PASSABILITY_LABELS[pin.passability]) : t("Unknown")}</dd></div>
      </dl>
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
        pin.photoDataUrl && <FieldPhoto url={pin.photoDataUrl} bytes={pin.photoBytes} street={pin.streetName} />
      ) : status !== "hidden" && Date.parse(pin.expiresAt) > nowMs && (
        isOnline ? <PublishedFieldPhoto key={pin.id} id={pin.id} street={pin.streetName} />
          : <p className="report-meta">{t("Reconnect to load field photos.")}</p>
      )}
      <div className="grid grid-cols-2 gap-2">
        <button type="button" className="action action-primary" onClick={() => onVote(pin, "confirm")} disabled={votingAction !== null || pin.isPendingSync}>
          <ThumbsUp size={16} aria-hidden="true" /> {t("Still active ({0})", pin.confirmCount)}
        </button>
        <button type="button" className="action" onClick={() => onVote(pin, "clear")} disabled={votingAction !== null || pin.isPendingSync}>
          <CheckCircle2 size={16} aria-hidden="true" /> {t("Mark cleared ({0})", pin.clearedCount)}
        </button>
      </div>
      <p className="report-meta">{t("At least {0} clear votes are required to clear a report. Votes made offline sync when you reconnect.", AUTO_CLEAR_VOTE_THRESHOLD)}</p>
      <div className="report-meta grid grid-cols-2 gap-2 border-t border-[var(--line)] pt-2">
        <span><MapPin size={14} aria-hidden="true" /> {formatCoords(pin.lat, pin.lng)}</span>
        <time dateTime={pin.createdAt}>{t("Posted {0}", formatMytStamp(pin.createdAt))}</time>
        <span>{t("Reporter {0}", pin.reporterLabel === "ANON" && language === "ms" ? t("Anonymous") : pin.reporterLabel)}</span>
        <time dateTime={pin.expiresAt}>{t("Expires {0}", formatMytStamp(pin.expiresAt))}</time>
      </div>
    </div>
  );
}

function FieldPhoto({ url, bytes, street }: { url: string; bytes?: number | null; street: string }) {
  const { t } = useLanguage();
  return (
    <figure className="utility-card">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={url} alt={t("Field photo at {0}", street)} className="max-h-56 w-full rounded object-contain" />
      <figcaption className="report-meta">{t("Field photo")} {bytes ? `· ${formatBytesCompact(bytes)}` : ""}</figcaption>
    </figure>
  );
}

function PublishedFieldPhoto({ id, street }: { id: string; street: string }) {
  const { t } = useLanguage();
  const [photo, setPhoto] = useState<{ url: string; bytes: number } | "loading" | "error" | null>("loading");

  useEffect(() => {
    const controller = new AbortController();
    let objectUrl: string | undefined;
    async function loadPhoto() {
      try {
        const response = await fetch(`/api/pins/${encodeURIComponent(id)}/photo`, {
          cache: "no-store",
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        if (response.status === 404) {
          setPhoto(null);
          return;
        }
        if (!response.ok) throw new Error("Could not load field photo");
        const blob = await response.blob();
        if (controller.signal.aborted) return;
        objectUrl = URL.createObjectURL(blob);
        setPhoto({ url: objectUrl, bytes: blob.size });
      } catch {
        if (!controller.signal.aborted) setPhoto("error");
      }
    }
    void loadPhoto();
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [id]);

  if (photo === "loading") return <p className="report-meta" role="status">{t("Checking for a field photo…")}</p>;
  if (photo === "error") return <p className="report-meta" role="status">{t("Could not load the field photo. Reopen the report to try again.")}</p>;
  if (!photo) return null;
  return <FieldPhoto {...photo} street={street} />;
}
