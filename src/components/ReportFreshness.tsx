import { useLanguage } from "@/components/LanguageProvider";
import { formatAgeShort, formatMytStamp } from "@/lib/time";
import type { HazardPin } from "@/lib/types";

export function ReportFreshness({ pin, nowMs }: { pin: HazardPin; nowMs: number }) {
  const { language, t } = useLanguage();
  // A new report starts with its confirmation timestamp set to its posting time.
  const confirmed = !pin.isPendingSync && pin.confirmCount > 0 &&
    Date.parse(pin.lastConfirmedAt) > Date.parse(pin.createdAt);
  const date = confirmed ? pin.lastConfirmedAt : pin.createdAt;
  const label = pin.isPendingSync ? "Saved {0}" : confirmed ? "Last confirmed {0}" : "Posted {0}";

  return (
    <time className="report-meta" dateTime={date} title={formatMytStamp(date)}>
      {t(label, formatAgeShort(date, nowMs, language).toLowerCase())}
    </time>
  );
}
