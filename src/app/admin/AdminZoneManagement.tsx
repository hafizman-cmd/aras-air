"use client";

import { ArrowLeft, ArrowRight, ChevronRight, Pencil, Search } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition, type FormEvent } from "react";
import type { AdminReport } from "@/lib/repo/types";
import { groupZonesByState } from "@/lib/zone-groups";
import { AdminReportList } from "./AdminReportList";
import { useLanguage } from "@/components/LanguageProvider";
import type { Message } from "@/lib/language";
import type { AdminZone, ZonePinHandling } from "@/lib/types";
import { mutateAdminZone, type ZoneMutationInput } from "./actions";

interface ZoneDeletion {
  id: string;
  name: string;
  affectedCount: number;
  photoKeys: string[];
}

export function AdminZoneManagement({ zones, reportCounts, selectedZoneId, updated, reports, nowMs, canManageZones }: {
  zones: AdminZone[];
  reportCounts: Record<string, number>;
  selectedZoneId?: string;
  updated: boolean;
  reports: AdminReport[];
  nowMs: number;
  canManageZones: boolean;
}) {
  const { t } = useLanguage();
  const router = useRouter();
  const [deletions, setDeletions] = useState<ZoneDeletion[]>([]);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("all");
  const visibleZones = zones.filter((zone) => !deletions.some((deletion) => deletion.id === zone.id));
  const selected = visibleZones.find((zone) => zone.id === selectedZoneId);
  const search = query.trim().toLowerCase();
  const filteredZones = visibleZones.filter((zone) =>
    (status === "all" || zone.isPublished === (status === "published")) &&
    [zone.name, zone.state, zone.slug].some((value) => value.toLowerCase().includes(search))
  );
  const sortedZones = groupZonesByState(filteredZones).flatMap(({ zones }) => zones);

  if (selected) {
    return (
      <section className="panel-stack" aria-labelledby="admin-zone-name">
        <Link href="/admin" className="action action-quiet justify-self-start" prefetch={false}>
          <ArrowLeft size={16} aria-hidden="true" /> {t("Back to zones")}
        </Link>
        <div className="admin-card admin-zone-summary">
          <div>
            <h2 id="admin-zone-name">{selected.name}</h2>
            <p className="report-secondary break-all">{selected.state} ? {selected.slug}</p>
          </div>
          <div className="admin-actions">
            <ZoneStatus isPublished={selected.isPublished} />
            {selected.isPublished && (
              <Link href={`/zone/${selected.slug}`} className="action" prefetch={false}>
                {t("Open zone")} <ArrowRight size={16} aria-hidden="true" />
              </Link>
            )}
            {canManageZones && (
              <Link href={`/admin?edit=${encodeURIComponent(selected.id)}`} className="action action-primary" prefetch={false}>
                <Pencil size={15} aria-hidden="true" /> {t("Edit zone details")}
              </Link>
            )}
          </div>
        </div>
        {updated && <p className="admin-notice" role="status">{t("Zone updated.")}</p>}
        <section className="admin-card panel-stack" aria-labelledby="admin-zone-reports">
          <div className="admin-section-title">
            <h2 id="admin-zone-reports">{t("Reports")}</h2>
            <span className="admin-count">{t("{0} total", reports.length)}</span>
          </div>
          {reports.length ? <AdminReportList reports={reports} nowMs={nowMs} /> :
            <p className="report-secondary">{t("No reports to review in this zone.")}</p>}
        </section>
        {canManageZones && (
          <section className="admin-card panel-stack" aria-labelledby="admin-zone-actions">
            <div className="admin-section-title"><h2 id="admin-zone-actions">{t("Zone actions")}</h2></div>
            <ManagedZone key={selected.id} zone={selected} targets={visibleZones.filter((target) => target.id !== selected.id)}
              onDelete={(deletion) => {
                setDeletions((previous) => [...previous, deletion]);
                router.replace("/admin", { scroll: false });
              }} />
          </section>
        )}
      </section>
    );
  }

  return (
    <section className="admin-card admin-zone-directory" aria-labelledby="managed-zones">
      <div className="admin-zone-toolbar">
        <div className="admin-section-title"><h2 id="managed-zones">{t(canManageZones ? "Manage zones" : "Reports by zone")}</h2></div>
        <div className="admin-zone-filters">
          <label className="admin-zone-search">
            <Search size={17} aria-hidden="true" />
            <input type="search" className="field" aria-label={t("Search zones")} placeholder={t("Search zones")} value={query}
              onChange={(event) => setQuery(event.target.value)} />
          </label>
          <select className="field" aria-label={t("Status")} value={status} onChange={(event) => setStatus(event.target.value)}>
            <option value="all">{t("All statuses")}</option>
            <option value="published">{t("Published")}</option>
            <option value="archived">{t("Archived")}</option>
          </select>
        </div>
      </div>
      {deletions.length > 0 && <div className="panel-stack" aria-live="polite">
        {deletions.map(({ id, name, affectedCount, photoKeys }) => (
          <div key={id} className="utility-card panel-stack">
            <p>{t("{0} deleted. Pins affected: {1}.", name, affectedCount)}</p>
            {photoKeys.length > 0 && (
              <label>
                <span className="field-label">{t("Pin photo keys for storage cleanup")}</span>
                <textarea className="field font-mono" rows={3} readOnly value={photoKeys.join("\n")} />
              </label>
            )}
          </div>
        ))}
      </div>}
      {sortedZones.length ? (
        <table className="admin-zone-table">
          <thead>
            <tr>
              <th scope="col">{t("Zone name")}</th>
              <th scope="col" className="admin-zone-state">{t("State")}</th>
              <th scope="col">{t("Status")}</th>
              <th scope="col" className="admin-zone-report-count">{t("Reports")}</th>
              <th scope="col"><span className="sr-only">{t("Open zone details")}</span></th>
            </tr>
          </thead>
          <tbody>
            {sortedZones.map((zone) => (
              <tr key={zone.id}>
                <td>
                  <Link href={`/admin?zone=${encodeURIComponent(zone.id)}`} className="admin-zone-link" prefetch={false}>
                    {zone.name}<span className="admin-zone-state-small">{zone.state}</span>
                  </Link>
                </td>
                <td className="admin-zone-state">{zone.state}</td>
                <td><ZoneStatus isPublished={zone.isPublished} /></td>
                <td className="admin-zone-report-count">{reportCounts[zone.slug] ?? 0}</td>
                <td><ChevronRight size={16} aria-hidden="true" /></td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : <p className="admin-zone-empty report-secondary">{t(visibleZones.length ? "No zones match your search or filters." : "There are no zones to manage.")}</p>}
    </section>
  );
}

function ZoneStatus({ isPublished }: { isPublished: boolean }) {
  const { t } = useLanguage();
  return <span className={isPublished ? "admin-count admin-zone-status" : "admin-count admin-zone-status is-archived"}>{t(isPublished ? "Published" : "Archived")}</span>;
}

function ManagedZone({ zone, targets, onDelete }: {
  zone: AdminZone;
  targets: AdminZone[];
  onDelete: (deletion: ZoneDeletion) => void;
}) {
  const { t } = useLanguage();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [feedback, setFeedback] = useState<{ message: Message; error?: boolean }>();
  const [pinMode, setPinMode] = useState<ZonePinHandling>("unassign");
  const deleteMode = zone.pinCount === 0 ? "unassign" : pinMode;

  function submit(change: ZoneMutationInput) {
    setFeedback(undefined);
    startTransition(async () => {
      try {
        const result = await mutateAdminZone(change);
        if ("error" in result) {
          setFeedback({ message: result.error, error: true });
          if (result.refresh) router.refresh();
        } else if ("saved" in result) {
          setFeedback({ message: "Zone updated." });
        } else {
          onDelete({ id: zone.id, name: zone.name, ...result });
        }
      } catch {
        setFeedback({ message: "Could not apply the zone change. Try again.", error: true });
      }
    });
  }

  function deleteZone(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    if (data.get("confirmed") !== "on") return;
    submit({ action: "delete", id: zone.id, pinMode: deleteMode, expectedPinCount: zone.pinCount,
      confirmed: true,
      targetZoneId: deleteMode === "reassign" ? String(data.get("targetZoneId")) : undefined,
      confirmSlug: deleteMode === "delete_pins" ? String(data.get("confirmSlug")) : undefined,
    });
  }

  return (
    <>
      {feedback && <p className={feedback.error ? "report-warning" : "report-meta"} role={feedback.error ? "alert" : "status"}>{t(feedback.message)}</p>}
      <div>
        <button className="action" type="button" disabled={pending}
          onClick={() => submit({ action: "publication", id: zone.id, isPublished: !zone.isPublished })}>
          {t(zone.isPublished ? "Archive zone" : "Republish zone")}
        </button>
      </div>
      <details className="report-options">
        <summary>{t("Delete zone")}</summary>
        <form key={`${zone.pinCount}:${zone.slug}`} onSubmit={deleteZone} className="mt-3">
          <fieldset disabled={pending} className="panel-stack">
            {zone.pinCount > 0 && (
              <label>
                <span className="field-label">{t("Handle existing pins")}</span>
                <select className="field" value={deleteMode} onChange={(event) => setPinMode(event.target.value as ZonePinHandling)}>
                  <option value="unassign">{t("Keep pins as nearby reports (unassign)")}</option>
                  <option value="reassign" disabled={targets.length === 0}>{t("Move pins to another zone")}</option>
                  <option value="delete_pins">{t("Permanently delete pins and votes")}</option>
                </select>
              </label>
            )}
            {deleteMode === "reassign" && (
              <label>
                <span className="field-label">{t("Destination zone")}</span>
                <select className="field" name="targetZoneId" defaultValue="" required>
                  <option value="">{t("Choose a zone")}</option>
                  {targets.map((target) => <option key={target.id} value={target.id}>{target.name} ({target.slug}){target.isPublished ? "" : ` · ${t("Archived")}`}</option>)}
                </select>
              </label>
            )}
            {deleteMode === "delete_pins" && (
              <label>
                <span className="field-label">{t("Type {0} to permanently delete {1} pins and their votes.", zone.slug, zone.pinCount)}</span>
                <input className="field" name="confirmSlug" maxLength={64} autoComplete="off" spellCheck={false} required />
              </label>
            )}
            <label key={deleteMode} className="admin-report-option">
              <input type="checkbox" name="confirmed" required /> {t("I confirm deletion of {0}.", zone.name)}
            </label>
            <button className="action justify-self-start" type="submit">{t("Confirm zone deletion")}</button>
          </fieldset>
        </form>
      </details>
    </>
  );
}
