"use client";

import { useLanguage } from "@/components/LanguageProvider";
import { Search } from "lucide-react";
import type { Message } from "@/lib/language";
import { getReportPresentation } from "@/lib/categories";
import { formatAgeShort, formatMytStamp, formatTtlBadge, getEffectiveStatus } from "@/lib/time";
import { REPORT_CATEGORIES, type HazardPin, type PinStatus, type ReportCategory } from "@/lib/types";

interface PinRowsProps {
  pins: HazardPin[];
  selectedPinId: string | null;
  nowMs: number;
  onSelectPin: (pinId: string) => void;
}

interface PinListProps extends PinRowsProps {
  categoryFilter: ReportCategory | "all";
  statusFilter: PinStatus | "all";
  searchQuery: string;
  emptyMessage?: Message;
  onCategoryFilterChange: (cat: ReportCategory | "all") => void;
  onStatusFilterChange: (status: PinStatus | "all") => void;
  onSearchQueryChange: (q: string) => void;
}

export function PinList({
  pins, selectedPinId, categoryFilter, statusFilter, searchQuery, nowMs, emptyMessage,
  onCategoryFilterChange, onStatusFilterChange, onSearchQueryChange, onSelectPin,
}: PinListProps) {
  const { language, t } = useLanguage();
  return (
    <div className="panel-stack">
      <div className="report-search">
        <Search size={16} aria-hidden="true" />
        <input type="search" className="field" aria-label={t("Search reports by street or description")}
          placeholder={t("Search street or lorong")} value={searchQuery} onChange={(event) => onSearchQueryChange(event.target.value)} />
      </div>
      <div className="grid grid-cols-2 gap-2">
        <label>
          <span className="field-label">{t("Status")}</span>
          <select className="field" value={statusFilter} onChange={(event) => onStatusFilterChange(event.target.value as PinStatus | "all")}>
            <option value="all">{t("All statuses")}</option>
            <option value="active">{t("Active")}</option>
            <option value="cleared">{t("Cleared")}</option>
            <option value="expired">{t("Expired")}</option>
          </select>
        </label>
        <label>
          <span className="field-label">{t("Report type")}</span>
          <select className="field" value={categoryFilter} onChange={(event) => onCategoryFilterChange(event.target.value as ReportCategory | "all")}>
            <option value="all">{t("All types")}</option>
            {REPORT_CATEGORIES.map((category) => (
              <option key={category} value={category}>{getReportPresentation(category, "active", language).label}</option>
            ))}
          </select>
        </label>
      </div>
      {pins.length === 0 ? <p className="priority-empty">{t(emptyMessage ?? (statusFilter === "expired" && categoryFilter === "all" && !searchQuery.trim()
        ? "No recently expired reports." : "No matching reports. Try another search or filter."))}</p> : (
        <PinRows pins={pins} selectedPinId={selectedPinId} nowMs={nowMs} onSelectPin={onSelectPin} />
      )}
    </div>
  );
}

export function PinRows({ pins, selectedPinId, nowMs, onSelectPin }: PinRowsProps) {
  const { language, t } = useLanguage();
  return (
    <ul className="report-list">
      {pins.map((pin) => {
        const status = getEffectiveStatus(pin, nowMs);
        const { label, tone } = getReportPresentation(pin.category, status, language);
        const ttl = formatTtlBadge(pin, nowMs, language);
        const clearedWarning = status === "cleared" && pin.category !== "cleared";
        return (
          <li key={pin.id}>
            <button type="button" className="report-row" data-selected={pin.id === selectedPinId} onClick={() => onSelectPin(pin.id)}>
              <span className="report-titleline">
                <span className="severity-label" data-tone={tone}><span className="severity-dot" data-tone={tone} />{label}</span>
                <span className={ttl.isExpired ? "severity-label" : "report-meta"} data-tone={ttl.isExpired ? "expired" : undefined}>{ttl.label}</span>
              </span>
              <strong className="report-street">{pin.streetName}</strong>
              {!clearedWarning && <span className="report-secondary">{pin.title}</span>}
              {ttl.isExpired ? (
                <span className="report-meta">
                  <time dateTime={pin.createdAt}>{t("Posted {0}", formatMytStamp(pin.createdAt))}</time>
                  {" · "}
                  <time dateTime={pin.expiresAt}>{t("Expired {0}", formatMytStamp(pin.expiresAt))}</time>
                </span>
              ) : clearedWarning ? (
                pin.adminClearedAt && <time className="report-meta" dateTime={pin.adminClearedAt}>
                  {t("Cleared {0}", formatMytStamp(pin.adminClearedAt))}
                </time>
              ) : (
                <span className="report-meta">
                  {pin.zoneSlug === null && t("Outside a zone · ")}
                  {pin.isPendingSync ? t("Queued for sync") : formatAgeShort(pin.updatedAt, nowMs, language)}
                  {status === "active" && !!pin.depthCm && ` · ${pin.depthCm} cm`}
                  {t(" · {0} confirmed", pin.confirmCount)}
                </span>
              )}
            </button>
          </li>
        );
      })}
    </ul>
  );
}
