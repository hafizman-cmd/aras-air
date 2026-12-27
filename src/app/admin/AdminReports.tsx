import Link from "next/link";
import { Localized } from "@/components/LanguageProvider";
import { translate, type Language, type Message } from "@/lib/language";
import type { AdminReport } from "@/lib/repo/types";
import { getEffectiveStatus } from "@/lib/time";
import type { Zone } from "@/lib/types";
import { AdminReportList } from "./AdminReportList";

const filters = {
  all: "All",
  active: "Active",
  expired: "Expired",
  cleared: "Cleared",
  removed: "Removed",
} as const satisfies Record<string, Message>;

type Filter = keyof typeof filters;

export function AdminReports({ reports, zones, nowMs, language, status }: {
  reports: AdminReport[];
  zones: Zone[];
  nowMs: number;
  language: Language;
  status?: string;
}) {
  const selected = typeof status === "string" && Object.hasOwn(filters, status) ? status as Filter : "all";
  const byStatus: Record<Filter, AdminReport[]> = { all: reports, active: [], expired: [], cleared: [], removed: [] };
  for (const report of reports) {
    const reportStatus = report.adminRemoved ? "removed" : getEffectiveStatus(report, nowMs);
    if (reportStatus !== "hidden") byStatus[reportStatus].push(report);
  }
  byStatus.expired.sort((a, b) => Date.parse(b.expiresAt) - Date.parse(a.expiresAt));
  const matching = byStatus[selected];
  const zoneNames = new Map(zones.map((zone) => [zone.slug, zone.name]));

  return (
    <div className="admin-card admin-reports panel-stack">
      <nav className="admin-report-filters" aria-label={translate(language, "Filter reports by status")}>
        {(Object.keys(filters) as Filter[]).map((filter) => (
          <Link key={filter} href={filter === "all" ? "/admin?tab=reports" : `/admin?tab=reports&status=${filter}`}
            className="action" aria-current={selected === filter ? "page" : undefined} prefetch={false}>
            <Localized message={filters[filter]} /> <span className="admin-count">{byStatus[filter].length}</span>
          </Link>
        ))}
      </nav>
      <p className="report-secondary"><Localized message="Expired reports are shown for 24 hours after expiry." /></p>
      {matching.length > 0 ? (
        <AdminReportList reports={matching} nowMs={nowMs} zoneNames={zoneNames} />
      ) : (
        <p className="report-secondary"><Localized message={selected === "expired" ? "No recently expired reports." : "No reports with this status."} /></p>
      )}
    </div>
  );
}
