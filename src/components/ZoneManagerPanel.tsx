import { useLanguage } from "@/components/LanguageProvider";
import { ChevronRight } from "lucide-react";
import Link from "next/link";
import type { Zone } from "@/lib/types";

export function ZoneManagerPanel({ currentZone, zones }: { currentZone: Zone; zones: Zone[] }) {
  const { t } = useLanguage();
  return (
    <div className="panel-stack">
      <div className="zone-directory">
        <Link href="/" className="zone-entry" aria-current={!currentZone.slug ? "page" : undefined}>
          <strong>{t("All reports")}</strong>
          {currentZone.slug ? <ChevronRight size={18} aria-hidden="true" /> : <span className="current-zone">{t("Current")}</span>}
        </Link>
        {zones.map((zone) => {
          const isCurrent = zone.slug === currentZone.slug;
          return (
            <Link key={zone.id} href={`/zone/${zone.slug}`} className="zone-entry" aria-current={isCurrent ? "page" : undefined}>
              <span className="min-w-0"><strong>{zone.name}</strong><small>{zone.state} · {zone.mode === "flash" ? t("Flash") : t("Monsoon")}</small></span>
              {isCurrent ? <span className="current-zone">{t("Current")}</span> : <ChevronRight size={18} aria-hidden="true" />}
            </Link>
          );
        })}
      </div>
      {!zones.length && <p className="report-secondary">{t("No zones have been published yet.")}</p>}
    </div>
  );
}
