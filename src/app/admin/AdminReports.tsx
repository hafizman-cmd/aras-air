import Link from "next/link";
import { Localized } from "@/components/LanguageProvider";
import { translate, type Language, type Message } from "@/lib/language";
import type { AdminReport } from "@/lib/repo/types";
import { getEffectiveStatus } from "@/lib/time";
import type { Zone } from "@/lib/types";
import { AdminReportList } from "./AdminReportList";
import { ReportStatusSelect } from "./AdminFilterControls";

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
  const options = (Object.keys(filters) as Filter[]).map((filter) => ({
    href: filter === "all" ? "/admin?tab=reports" : `/admin?tab=reports&status=${filter}`,
    label: filters[filter],
    count: byStatus[filter].length,
    active: selected === filter,
  }));

  return (
    <div className="admin-card admin-reports panel-stack">
      <nav className="admin-report-filters" aria-label={translate(language, "Filter reports by status")}>
        {options.map(({ href, label, count, active }) => (
          <Link key={href} href={href} className="action" aria-current={active ? "page" : undefined} prefetch={false}>
            <Localized message={label} /> <span className="admin-count">{count}</span>
          </Link>
        ))}
      </nav>
      <ReportStatusSelect options={options} />
      <p className="report-secondary"><Localized message="Expired reports are shown for 24 hours after expiry." /></p>
      {matching.length > 0 ? (
        <AdminReportList reports={matching} nowMs={nowMs} zoneNames={zoneNames} />
      ) : (
        <p className="report-secondary"><Localized message={selected === "expired" ? "No recently expired reports." : "No reports with this status."} /></p>
      )}
    </div>
  );
}
