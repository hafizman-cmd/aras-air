"use client";

import { useLanguage } from "@/components/LanguageProvider";
import { WifiOff, RefreshCw } from "lucide-react";
import { formatMytClock } from "@/lib/time";
import { translateFeedback } from "@/lib/language";

interface OfflineBannerProps {
  isOnline: boolean;
  pendingCount: number;
  failedCount: number;
  reportError: string | null;
  isSyncing: boolean;
  lastSyncedAt: string | null;
  onSyncNow: () => void;
  onOpenSavedReports: () => void;
}

export function OfflineBanner({ isOnline, pendingCount, failedCount, reportError, isSyncing, lastSyncedAt, onSyncNow, onOpenSavedReports }: OfflineBannerProps) {
  const { language, t } = useLanguage();
  if (isOnline && pendingCount === 0 && failedCount === 0 && !reportError) return null;

  return (
    <div className="connection-banner">
      <div className="connection-copy">
        {isOnline ? <RefreshCw size={15} aria-hidden="true" /> : <WifiOff size={15} aria-hidden="true" />}
        <span>
          <span role="status">
            {isOnline ? t("Online") : t("Offline · Reports sync when you reconnect")}
            {pendingCount > 0 && t(" · {0} queued", pendingCount)}
            {failedCount > 0 && t(" · {0} failed", failedCount)}
            {lastSyncedAt && t(" · Last sync {0}", formatMytClock(lastSyncedAt))}
          </span>
          {reportError && <span className="block" role="alert">{t("Queued report could not publish.")} {translateFeedback(language, reportError, "Could not sync this update. Please try again.")}</span>}
        </span>
      </div>
      {failedCount > 0 && <button type="button" onClick={onOpenSavedReports}>{t("Review failed updates")}</button>}
      {isOnline && pendingCount > 0 && <button type="button" onClick={onSyncNow} disabled={isSyncing}>{isSyncing ? t("Syncing…") : t("Sync now")}</button>}
    </div>
  );
}
