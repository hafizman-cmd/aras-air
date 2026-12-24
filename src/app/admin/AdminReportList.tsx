"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { useLanguage } from "@/components/LanguageProvider";
import type { Message } from "@/lib/language";
import type { AdminReport } from "@/lib/repo/types";
import { formatMytStamp, getEffectiveStatus } from "@/lib/time";
import { moderateAdminReport } from "./actions";

export function AdminReportList({ reports, nowMs, outsideZones = false }: {
  reports: AdminReport[];
  nowMs: number;
  outsideZones?: boolean;
}) {
  return (
    <ul className="zone-directory admin-report-directory">
      {reports.map((report) => (
        <ReportRow key={report.id} report={report} nowMs={nowMs} outsideZones={outsideZones} />
      ))}
    </ul>
  );
}

function ReportRow({ report, nowMs, outsideZones }: {
  report: AdminReport;
  nowMs: number;
  outsideZones: boolean;
}) {
  const { t } = useLanguage();
  const [confirming, setConfirming] = useState(false);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<Message>();
  const status = getEffectiveStatus(report, nowMs);
  const statusLabel = status === "cleared" ? "Cleared" : status === "expired" ? "Expired" : "Active";

  function setRemoved(removed: boolean) {
    setError(undefined);
    startTransition(async () => {
      try {
        const result = await moderateAdminReport({ id: report.id, removed });
        if ("error" in result) setError(result.error);
        else setConfirming(false);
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
        </div>
        <div className="admin-actions">
          {outsideZones && !report.adminRemoved && (
            <Link className="action" prefetch={false}
              href={`/admin?report=${encodeURIComponent(report.id)}`}>{t("Start zone")}</Link>
          )}
          {report.adminRemoved ? (
            <button type="button" className="action" disabled={pending} onClick={() => setRemoved(false)}>{t("Restore report")}</button>
          ) : (
            <button type="button" className="action" disabled={pending || confirming}
              onClick={() => { setConfirming(true); setError(undefined); }}>{t("Remove from public map")}</button>
          )}
        </div>
      </div>
      {confirming && !report.adminRemoved && (
        <div className="panel-stack mt-2">
          <p className="report-meta">{t("Remove this report from the public map? You can restore it later.")}</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="action action-primary" disabled={pending} onClick={() => setRemoved(true)}>{t("Confirm removal")}</button>
            <button type="button" className="action" disabled={pending} onClick={() => { setConfirming(false); setError(undefined); }}>{t("Cancel")}</button>
          </div>
        </div>
      )}
      {error && <p className="report-warning" role="alert">{t(error)}</p>}
    </li>
  );
}
