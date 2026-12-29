"use client";

import { useLanguage } from "@/components/LanguageProvider";
import { translateFeedback } from "@/lib/language";
import { getRejectedReportLocationMessage } from "@/lib/offline/sync-manager";
import { formatMytStamp } from "@/lib/time";
import type { CreatePinInput, PendingQueueItem } from "@/lib/types";

interface SavedReportsProps {
  items: PendingQueueItem[];
  busy: boolean;
  pendingCount: number;
  onFixLocation: (item: PendingQueueItem) => void;
  onUpdate: (item: PendingQueueItem, action: "discard" | "retry") => void;
}

export function SavedReports({ items, busy, pendingCount, onFixLocation, onUpdate }: SavedReportsProps) {
  const { language, t } = useLanguage();

  return (
    <div className="panel-stack">
      {pendingCount > 0 && <p className="report-meta">{t("{0} updates waiting to sync.", pendingCount)}</p>}
      {items.length === 0 && <p className="priority-empty">{t("No failed updates on this device.")}</p>}
      {items.map((item) => {
        const report = item.type === "create_pin" ? item.payload as CreatePinInput : null;
        const locationError = getRejectedReportLocationMessage(item);
        const reason = locationError ?? item.lastError ?? "Could not sync this update. Please try again.";
        return (
          <article className="utility-card panel-stack" key={item.id}>
            <div>
              <h2 className="font-bold">{report?.title ?? t("Report vote")}</h2>
              <p className="report-meta">{report?.streetName && <>{report.streetName} · </>}
                <time dateTime={item.createdAt}>{formatMytStamp(item.createdAt)}</time>
              </p>
              <p>{translateFeedback(language, reason, "Could not sync this update. Please try again.")}</p>
            </div>
            <div className="flex flex-wrap gap-2">
              {locationError
                ? <button className="action action-primary" type="button" disabled={busy} onClick={() => onFixLocation(item)}>{t("Fix location")}</button>
                : <button className="action action-primary" type="button" disabled={busy} onClick={() => onUpdate(item, "retry")}>{t("Retry saved update")}</button>}
              <button className="action" type="button" disabled={busy} onClick={() => onUpdate(item, "discard")}>{t("Remove from device")}</button>
            </div>
          </article>
        );
      })}
    </div>
  );
}
