"use client";

import { useLanguage } from "@/components/LanguageProvider";
import { Search } from "lucide-react";
import { getCategoriesForMode, getReportPresentation } from "@/lib/categories";
import { formatAgeShort, formatTtlBadge, getEffectiveStatus } from "@/lib/time";
import type { FloodMode, HazardPin, PinCategory, PinStatus } from "@/lib/types";

interface PinListProps {
  mode?: FloodMode;
  pins: HazardPin[];
  selectedPinId: string | null;
  categoryFilter: PinCategory | "all";
  statusFilter: PinStatus | "all";
  searchQuery: string;
  nowMs: number;
  onCategoryFilterChange: (cat: PinCategory | "all") => void;
  onStatusFilterChange: (status: PinStatus | "all") => void;
  onSearchQueryChange: (q: string) => void;
  onSelectPin: (pinId: string) => void;
}

export function PinList({
  mode, pins, selectedPinId, categoryFilter, statusFilter, searchQuery, nowMs,
  onCategoryFilterChange, onStatusFilterChange, onSearchQueryChange, onSelectPin,
}: PinListProps) {
  const { language, t } = useLanguage();
  const categories = mode ? getCategoriesForMode(mode) : [
    ...getCategoriesForMode("flash"),
    ...getCategoriesForMode("monsoon").filter((category) => category.id !== "cleared"),
  ];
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
          <select className="field" value={categoryFilter} onChange={(event) => onCategoryFilterChange(event.target.value as PinCategory | "all")}>
            <option value="all">{t("All types")}</option>
            {categories.map((category) => (
              <option key={category.id} value={category.id}>{getReportPresentation(category.id, "active", language).label}</option>
            ))}
          </select>
        </label>
      </div>
      {pins.length === 0 ? <p className="priority-empty">{t("No matching reports. Try another search or filter.")}</p> : (
        <ul className="report-list">
          {pins.map((pin) => {
            const status = getEffectiveStatus(pin, nowMs);
            const { label, tone } = getReportPresentation(pin.category, status, language);
            const ttl = formatTtlBadge(pin, nowMs, language);
            return (
              <li key={pin.id}>
                <button type="button" className="report-row" data-selected={pin.id === selectedPinId} onClick={() => onSelectPin(pin.id)}>
                  <span className="report-titleline">
                    <span className="severity-label" data-tone={tone}><span className="severity-dot" data-tone={tone} />{label}</span>
                    <span className="report-meta">{ttl.label}</span>
                  </span>
                  <strong className="report-street">{pin.streetName}</strong>
                  <span className="report-secondary">{pin.title}</span>
                  <span className="report-meta">
                    {pin.zoneSlug === null && t("Outside a zone · ")}
                    {pin.isPendingSync ? t("Queued for sync") : formatAgeShort(pin.updatedAt, nowMs, language)}
                    {status === "active" && !!pin.depthCm && ` · ${pin.depthCm} cm`}
                    {t(" · {0} confirmed", pin.confirmCount)}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
