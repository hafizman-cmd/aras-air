import { useLanguage } from "@/components/LanguageProvider";
import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { groupZonesByState } from "@/lib/zone-groups";
import type { Zone } from "@/lib/types";

export function ZoneManagerPanel({ currentZone, zones, onChooseZone }: {
  currentZone: Zone;
  zones: Zone[];
  onChooseZone: (zone: Zone | null) => void;
}) {
  const { t } = useLanguage();
  return (
    <div className="panel-stack">
      <div className="zone-directory">
        <Link href="/" className="zone-entry" aria-current={!currentZone.slug ? "page" : undefined}
          onNavigate={(event) => { event.preventDefault(); onChooseZone(null); }}>
          <strong>{t("All reports")}</strong>
          {currentZone.slug ? <ChevronRight size={18} aria-hidden="true" /> : <span className="current-zone">{t("Current")}</span>}
        </Link>
        {groupZonesByState(zones).map(({ state, zones: stateZones }) => (
          <section key={state} className="zone-state-group" aria-label={state}>
            <h2 className="zone-state-heading">{state}</h2>
            {stateZones.map((zone) => {
              const isCurrent = zone.slug === currentZone.slug;
              return (
                <Link key={zone.id} href={`/zone/${zone.slug}`} className="zone-entry" aria-current={isCurrent ? "page" : undefined}
                  onNavigate={(event) => { event.preventDefault(); onChooseZone(zone); }}>
                  <span className="min-w-0"><strong>{zone.name}</strong><small>{zone.mode === "flash" ? t("Flash") : t("Monsoon")}</small></span>
                  {isCurrent ? <span className="current-zone">{t("Current")}</span> : <ChevronRight size={18} aria-hidden="true" />}
                </Link>
              );
            })}
          </section>
        ))}
      </div>
      {!zones.length && <p className="report-secondary">{t("No zones have been published yet.")}</p>}
    </div>
  );
}
