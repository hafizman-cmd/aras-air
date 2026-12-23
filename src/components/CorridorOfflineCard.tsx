"use client";

import { useLanguage } from "@/components/LanguageProvider";
import { Download, HardDrive, Trash2 } from "lucide-react";
import { OFFLINE_TILES_ENABLED, TILE_URL_TEMPLATE } from "@/lib/constants";
import type { CorridorCacheProgress } from "@/lib/offline/corridor-cache";
import { formatAgeShort, formatMytStamp } from "@/lib/time";
import type { CachedZoneSnapshot, Zone } from "@/lib/types";

interface CorridorOfflineCardProps {
  zone: Zone;
  snapshot: CachedZoneSnapshot | null;
  progress: CorridorCacheProgress | null;
  isSaving: boolean;
  isOnline: boolean;
  nowMs: number;
  onSaveCorridor: () => void;
  onClearCorridor: () => void;
}

export function CorridorOfflineCard({
  zone,
  snapshot,
  progress,
  isSaving,
  isOnline,
  nowMs,
  onSaveCorridor,
  onClearCorridor,
}: CorridorOfflineCardProps) {
  const { language, t } = useLanguage();
  const hasTiles = !!snapshot && OFFLINE_TILES_ENABLED && snapshot.tileSource === TILE_URL_TEMPLATE && snapshot.tileCount > 0;
  const sizeMb = (snapshot?.approxBytes ?? 0) / 1024 ** 2;
  const sizeLabel = sizeMb < 0.01 ? "<0.01 MB" : `${sizeMb.toFixed(2)} MB`;
  const hasPartialMap = hasTiles && !!snapshot.tileTargetCount && snapshot.tileCount < snapshot.tileTargetCount;
  const reportState = snapshot ? t("Reports are saved on this device.") : t("Save the current reports on this device.");
  const guidance = !isOnline
    ? `${snapshot ? reportState + " " : ""}${t("Reconnect to save the latest reports.")}`
    : OFFLINE_TILES_ENABLED
      ? t("Try saving reports and map tiles within {0} km of the zone centre.", zone.corridorRadiusKm)
      : t("{0} The street map requires an internet connection.", reportState);

  return (
    <section className="utility-card" aria-labelledby="offline-title">
      <div className="utility-heading">
        <span className="utility-icon"><HardDrive size={18} aria-hidden="true" /></span>
        <div>
          <h2 id="offline-title">{t("Offline snapshot")}</h2>
          <p>{t("Keep this zone’s reports handy during connection drops.")}</p>
        </div>
      </div>
      <div className="snapshot-status">
        <strong>{hasPartialMap ? t("Partial map saved") : hasTiles ? t("Map and reports saved") : t("Not cached yet")}</strong>
        {!hasTiles && <p>{guidance}</p>}
        {hasPartialMap && <p>{t("Reports are saved. Refresh the snapshot when online to retry the missing map tiles.")}</p>}
        {snapshot && (
          <div className="snapshot-meta">
            <time dateTime={snapshot.savedAt} title={formatMytStamp(snapshot.savedAt)}>{t("Saved {0}", formatAgeShort(snapshot.savedAt, nowMs, language).toLowerCase())}</time>
            {hasTiles && <span>{t(snapshot.tileCount === 1 ? "{0} tile" : "{0} tiles", snapshot.tileCount)}</span>}
            {(hasTiles || snapshot.tileCount === 0) && <span>{sizeLabel}</span>}
          </div>
        )}
      </div>
      {isSaving && progress && (
        <div className="snapshot-progress" role="status">
          <progress max={progress.total} value={progress.done} aria-label={t("Saving offline map tiles")} />
          {t("{0} of {1} map tiles checked", progress.done, progress.total)}
          {progress.failedTiles > 0 && t(" · {0} unavailable", progress.failedTiles)}
        </div>
      )}
      <div className="snapshot-actions">
        <button type="button" className="action action-primary" onClick={onSaveCorridor} disabled={!isOnline || isSaving}>
          <Download size={16} aria-hidden="true" />
          {isSaving ? t("Saving…") : hasTiles ? t("Refresh snapshot") : OFFLINE_TILES_ENABLED ? t("Save for offline") : snapshot ? t("Refresh saved reports") : t("Save reports")}
        </button>
        {snapshot && (
          <button type="button" className="action icon-action" onClick={onClearCorridor} disabled={isSaving} aria-label={t("Remove offline snapshot")} title={t("Remove offline snapshot")}>
            <Trash2 size={17} aria-hidden="true" />
          </button>
        )}
      </div>
    </section>
  );
}
