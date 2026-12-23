"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition, type FormEvent } from "react";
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

export function AdminZoneManagement({ zones }: { zones: AdminZone[] }) {
  const { t } = useLanguage();
  const [deletions, setDeletions] = useState<ZoneDeletion[]>([]);
  const visibleZones = zones.filter((zone) => !deletions.some((deletion) => deletion.id === zone.id));

  return (
    <section className="admin-card panel-stack mt-4" aria-labelledby="managed-zones">
      <div className="admin-section-title"><h2 id="managed-zones">{t("Manage zones")}</h2></div>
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
      {visibleZones.length === 0 && <p className="report-secondary">{t("There are no zones to manage.")}</p>}
      <ul className="panel-stack">
        {visibleZones.map((zone) => (
          <li key={zone.id} className="utility-card panel-stack">
            <ManagedZone zone={zone} targets={visibleZones.filter((target) => target.id !== zone.id)}
              onDelete={(deletion) => setDeletions((previous) => [...previous, deletion])} />
          </li>
        ))}
      </ul>
    </section>
  );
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

  function saveDetails(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    submit({ action: "edit", id: zone.id, details: {
      slug: String(data.get("slug")).trim() || undefined,
      name: String(data.get("name")),
      state: String(data.get("state")),
      mode: data.get("mode") === "monsoon" ? "monsoon" : "flash",
      centerLat: Number(data.get("centerLat")),
      centerLng: Number(data.get("centerLng")),
      corridorRadiusKm: Number(data.get("corridorRadiusKm")),
      description: String(data.get("description")),
    } });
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
      <div className="admin-section-title">
        <div className="min-w-0">
          <h3 className="font-semibold">{zone.name}</h3>
          <p className="report-meta break-all">{zone.state} · {zone.slug}</p>
        </div>
        <span className="admin-count">{t(zone.isPublished ? "Published" : "Archived")} · {t("Pins: {0}", zone.pinCount)}</span>
      </div>
      {feedback && <p className={feedback.error ? "report-warning" : "report-meta"} role={feedback.error ? "alert" : "status"}>{t(feedback.message)}</p>}
      <details className="report-options">
        <summary>{t("Edit zone details")}</summary>
        <form key={zone.updatedAt} onSubmit={saveDetails} className="mt-3">
          <fieldset disabled={pending} className="panel-stack">
            <div className="grid gap-3 sm:grid-cols-2">
              <label><span className="field-label">{t("Zone name")}</span><input className="field" name="name" defaultValue={zone.name} required minLength={3} maxLength={80} /></label>
              <label><span className="field-label">{t("State")}</span><input className="field" name="state" defaultValue={zone.state} required minLength={2} maxLength={40} /></label>
              <label>
                <span className="field-label">{t("Flood mode")}</span>
                <select className="field" name="mode" defaultValue={zone.mode}>
                  <option value="flash">{t("Flash")}</option>
                  <option value="monsoon">{t("Monsoon")}</option>
                </select>
              </label>
              <label><span className="field-label">{t("Radius (km)")}</span><input className="field" type="number" name="corridorRadiusKm" defaultValue={zone.corridorRadiusKm} min={0.5} max={30} step="any" required /></label>
              <label><span className="field-label">{t("Centre latitude")}</span><input className="field" type="number" name="centerLat" defaultValue={zone.centerLat} min={-90} max={90} step="any" required /></label>
              <label><span className="field-label">{t("Centre longitude")}</span><input className="field" type="number" name="centerLng" defaultValue={zone.centerLng} min={-180} max={180} step="any" required /></label>
            </div>
            <label><span className="field-label">{t("Roads or landmarks covered (optional)")}</span><input className="field" name="description" defaultValue={zone.description} maxLength={240} /></label>
            <label>
              <span className="field-label">{t("New slug (optional)")}</span>
              <input className="field" name="slug" placeholder={zone.slug} minLength={3} maxLength={64} spellCheck={false} />
              <span className="report-meta">{t("Changing the slug changes the public link.")}</span>
            </label>
            <button className="action action-primary justify-self-start" type="submit">{t("Save zone details")}</button>
          </fieldset>
        </form>
      </details>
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
