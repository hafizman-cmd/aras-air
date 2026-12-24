"use client";

import { useLanguage } from "@/components/LanguageProvider";
import { useActionState } from "react";
import { useRouter } from "next/navigation";
import { CreateZoneForm } from "@/components/CreateZoneForm";
import { translateFeedback } from "@/lib/language";
import type { HazardPin, Zone, ZoneSuggestion } from "@/lib/types";
import { dismissAdminSuggestion, mutateAdminZone, publishAdminZone, signInAdmin } from "./actions";

export function AdminSignIn() {
  const { language, t } = useLanguage();
  const [error, action, pending] = useActionState(signInAdmin, "");
  return (
    <form action={action} className="utility-card panel-stack">
      <label>
        <span className="field-label">{t("Admin password")}</span>
        <input className="field" type="password" name="password" autoComplete="current-password" required maxLength={1024} />
      </label>
      {error && <p className="report-warning" role="alert">{translateFeedback(language, error)}</p>}
      <button type="submit" className="action action-primary" disabled={pending}>{pending ? t("Signing in…") : t("Sign in")}</button>
    </form>
  );
}

export function AdminZoneEditor({ zones, baseZone, editZone, suggestion, sourceReport, reports, nowMs }: {
  zones: Zone[];
  baseZone: Zone;
  editZone?: Zone;
  suggestion?: ZoneSuggestion;
  sourceReport?: Pick<HazardPin, "id" | "lat" | "lng" | "mode">;
  reports: HazardPin[];
  nowMs: number;
}) {
  const { language, t } = useLanguage();
  const router = useRouter();
  const [dismissError, dismissAction, dismissing] = useActionState(dismissAdminSuggestion, "");
  return (
    <div className="panel-stack">
      <CreateZoneForm
        currentZone={editZone ?? (sourceReport ? { ...baseZone, mode: sourceReport.mode } : baseZone)}
        zones={zones}
        center={editZone ? { lat: editZone.centerLat, lng: editZone.centerLng }
          : sourceReport ? { lat: sourceReport.lat, lng: sourceReport.lng }
          : suggestion ? { lat: suggestion.centerLat, lng: suggestion.centerLng }
            : { lat: baseZone.centerLat, lng: baseZone.centerLng }}
        initialRadiusKm={editZone?.corridorRadiusKm ?? suggestion?.radiusKm ?? (sourceReport ? 1 : undefined)}
        supportingPins={reports}
        sourceReportId={sourceReport?.id}
        nowMs={nowMs}
        editZone={editZone}
        onSave={async (zone, reportIds) => {
          if (editZone) {
            const result = await mutateAdminZone({ action: "edit", id: editZone.id, details: {
              ...zone, slug: zone.slug === editZone.slug ? undefined : zone.slug,
            } });
            if ("error" in result) {
              if (result.refresh) router.refresh();
              throw new Error(result.error);
            }
            router.replace(`/admin?zone=${encodeURIComponent(editZone.id)}&updated=${encodeURIComponent(editZone.id)}`);
            return;
          }
          const result = await publishAdminZone({ zone, reportIds, suggestionId: suggestion?.id ?? null });
          if ("error" in result) throw new Error(result.error);
          router.replace(`/admin?published=${encodeURIComponent(result.slug)}&assigned=${result.assignedCount}`);
        }}
      />
      {suggestion && (
        <details className="utility-card report-options" open={dismissError ? true : undefined}>
          <summary>{t("Dismiss this suggestion")}</summary>
          <form action={dismissAction} className="panel-stack mt-3">
            <input type="hidden" name="suggestionId" value={suggestion.id} />
            <p className="report-meta">{t("The supporting flood reports will stay visible to the public.")}</p>
            {dismissError && <p className="report-warning" role="alert">{translateFeedback(language, dismissError)}</p>}
            <button className="action justify-self-start" type="submit" disabled={dismissing}>{dismissing ? t("Dismissing…") : t("Confirm dismissal")}</button>
          </form>
        </details>
      )}
    </div>
  );
}
