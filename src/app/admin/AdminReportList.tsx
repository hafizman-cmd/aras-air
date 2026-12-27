"use client";

import Link from "next/link";
import { Eye } from "lucide-react";
import { useState, useTransition } from "react";
import { useLanguage } from "@/components/LanguageProvider";
import type { Message } from "@/lib/language";
import type { AdminReport } from "@/lib/repo/types";
import { formatMytStamp, getEffectiveStatus } from "@/lib/time";
import { moderateAdminReport } from "./actions";

export function AdminReportList({ reports, nowMs, outsideZones = false, zoneNames }: {
  reports: AdminReport[];
  nowMs: number;
  outsideZones?: boolean;
  zoneNames?: Map<string, string>;
}) {
  return (
    <ul className="zone-directory admin-report-directory">
      {reports.map((report) => (
        <ReportRow key={report.id} report={report} nowMs={nowMs} outsideZones={outsideZones} zoneNames={zoneNames} />
      ))}
    </ul>
  );
}

function ReportRow({ report, nowMs, outsideZones, zoneNames }: {
  report: AdminReport;
  nowMs: number;
  outsideZones: boolean;
  zoneNames?: Map<string, string>;
}) {
  const { language, t } = useLanguage();
  const [confirming, setConfirming] = useState<"remove" | "clear" | null>(null);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<Message>();
  const status = getEffectiveStatus(report, nowMs);
  const statusLabel = status === "cleared" ? "Cleared" : status === "expired" ? "Expired" : "Active";

  function review(change: { removed: boolean } | { cleared: boolean }) {
    setError(undefined);
    startTransition(async () => {
      try {
        const result = await moderateAdminReport({ id: report.id, ...change });
        if ("error" in result) setError(result.error);
        else setConfirming(null);
      } catch {
        setError("Could not update the report. Try again.");
      }
    });
  }

  return (
    <li className="admin-suggestion-row admin-report-row">
      <div className="admin-section-title">
        <div className="min-w-0">
          <strong className="break-words">{report.streetName}</strong>
          <p className="report-meta break-words">{report.title} · {report.lat.toFixed(5)}, {report.lng.toFixed(5)}</p>
          <p className="report-meta" aria-live="polite">
            {t(report.adminRemoved ? "Removed from public map" : statusLabel)} · {formatMytStamp(report.createdAt)}
          </p>
          {zoneNames && (
            <p className="report-meta break-words">
              {report.zoneSlug ? zoneNames.get(report.zoneSlug) ?? report.zoneSlug : t("Outside zones")}
              {" · "}<time dateTime={report.expiresAt}>
                {t(Date.parse(report.expiresAt) <= nowMs ? "Expired {0}" : "Expires {0}", formatMytStamp(report.expiresAt))}
              </time>
            </p>
          )}
          {((report.flagCount ?? 0) > 0 || report.clearedCount > 0) && (
            <p className="report-meta">{t("{0} clear votes, {1} flags", report.clearedCount, report.flagCount ?? 0)}</p>
          )}
        </div>
        <dl className="report-meta flex items-center gap-2">
          <dt className="flex items-center gap-1"><Eye size={15} aria-hidden="true" /> {t("Views")}</dt>
          <dd className="font-semibold tabular-nums">{report.viewCount.toLocaleString(language === "ms" ? "ms-MY" : "en-MY")}</dd>
        </dl>
        <div className="admin-actions">
          {outsideZones && !report.adminRemoved && (
            <Link className="action" prefetch={false}
              href={`/admin?report=${encodeURIComponent(report.id)}`}>{t("Start zone")}</Link>
          )}
          {report.adminRemoved ? (
            <button type="button" className="action" disabled={pending} onClick={() => review({ removed: false })}>{t("Restore report")}</button>
          ) : (
            <>
              {report.category !== "cleared" && Date.parse(report.expiresAt) > nowMs && (status === "active" || status === "cleared") && (
                <button type="button" className="action" disabled={pending || confirming !== null}
                  onClick={() => {
                    if (status === "cleared") review({ cleared: false });
                    else { setConfirming("clear"); setError(undefined); }
                  }}>{t(status === "active" ? "Mark location clear" : "Reopen warning")}</button>
              )}
              <button type="button" className="action" disabled={pending || confirming !== null}
                onClick={() => { setConfirming("remove"); setError(undefined); }}>{t("Remove from public map")}</button>
            </>
          )}
        </div>
      </div>
      {confirming && !report.adminRemoved && (
        <div className="panel-stack mt-2">
          <p className="report-meta">{t(confirming === "clear" ? "Mark this location as clear on the public map until the report expires?" : "Remove this report from the public map? You can restore it later.")}</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="action action-primary" disabled={pending}
              onClick={() => review(confirming === "clear" ? { cleared: true } : { removed: true })}>
              {t(confirming === "clear" ? "Confirm clearing" : "Confirm removal")}
            </button>
            <button type="button" className="action" disabled={pending} onClick={() => { setConfirming(null); setError(undefined); }}>{t("Cancel")}</button>
          </div>
        </div>
      )}
      {error && <p className="report-warning" role="alert">{t(error)}</p>}
    </li>
  );
}
