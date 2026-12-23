import { useLanguage } from "@/components/LanguageProvider";
import { ChevronRight } from "lucide-react";
import Link from "next/link";
import type { Zone } from "@/lib/types";

export function ZoneManagerPanel({ currentZone, zones }: { currentZone: Zone; zones: Zone[] }) {
  const { t } = useLanguage();
  if (!zones.length) return <p className="report-secondary">{t("No zones have been published yet.")}</p>;

  return (
    <div className="panel-stack">
      <span className="field-label">{t(zones.length === 1 ? "{0} available zone" : "{0} available zones", zones.length)}</span>
      <div className="zone-directory">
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
    </div>
  );
}
