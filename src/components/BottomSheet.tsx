"use client";

import { useLanguage } from "@/components/LanguageProvider";
import { ArrowDown, ArrowRight, ArrowUp, Crosshair, List, X } from "lucide-react";
import { useEffect, useRef } from "react";
import { getReportPresentation } from "@/lib/categories";
import { SAFETY_DISCLAIMER_SHORT } from "@/lib/constants";
import { translateFeedback, type Message } from "@/lib/language";
import { formatAgeShort } from "@/lib/time";
import type { HazardPin, ZoneSummaryCounts } from "@/lib/types";

export type SheetTab = "overview" | "feed" | "nearby" | "detail" | "report" | "zones" | "emergency";

interface BottomSheetProps {
  expanded: boolean;
  activeTab: SheetTab;
  hasActiveZone: boolean;
  isCountryOverview: boolean;
  summary: ZoneSummaryCounts;
  topHazard: HazardPin | undefined;
  pickingLocation: boolean;
  reportLocationStatus: string;
  nowMs: number;
  notice: string | null;
  onExpand: () => void;
  onClose: () => void;
  onOpenFeed: () => void;
  onOpenNearby: () => void;
  onSelectPin: (pinId: string) => void;
  onFinishPicking: () => void;
  children: React.ReactNode;
}

const PANEL_TITLES: Record<SheetTab, Message> = {
  overview: "Zone overview",
  feed: "Reports",
  nearby: "Nearby reports",
  detail: "Report details",
  report: "New report",
  zones: "Flood zones",
  emergency: "Emergency contacts",
};

export function BottomSheet({
  expanded,
  activeTab,
  hasActiveZone,
  isCountryOverview,
  summary,
  topHazard,
  pickingLocation,
  reportLocationStatus,
  nowMs,
  notice,
  onExpand,
  onClose,
  onOpenFeed,
  onOpenNearby,
  onSelectPin,
  onFinishPicking,
  children,
}: BottomSheetProps) {
  const { language, t } = useLanguage();
  const touchY = useRef<number | null>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const showPeek = !expanded || pickingLocation;
  const overviewTitle = hasActiveZone ? PANEL_TITLES.overview : isCountryOverview ? "Malaysia overview" : PANEL_TITLES.nearby;
  const panelTitle = t(pickingLocation ? "Set report location" : showPeek || activeTab === "overview" ? overviewTitle : PANEL_TITLES[activeTab]);
  const priority = topHazard && getReportPresentation(topHazard.category, "active", language);

  useEffect(() => {
    if (activeTab !== "overview") titleRef.current?.focus({ preventScroll: true });
  }, [activeTab, pickingLocation]);

  useEffect(() => {
    if (contentRef.current) contentRef.current.scrollTop = 0;
  }, [activeTab]);

  return (
    <section className="dispatch-sheet" data-expanded={expanded} data-picking={pickingLocation} aria-labelledby="dispatch-title">
      <div className="sheet-grip"
        onTouchStart={(event) => { touchY.current = event.touches[0].clientY; }}
        onTouchEnd={(event) => {
          if (touchY.current === null) return;
          const offset = event.changedTouches[0].clientY - touchY.current;
          touchY.current = null;
          if (pickingLocation) return;
          if (offset < -25 && !expanded) onExpand();
          if (offset > 25 && expanded) onClose();
        }}
      ><span /></div>
      <div className="sheet-heading">
        <h1 id="dispatch-title" ref={titleRef} tabIndex={-1}>{panelTitle}</h1>
        {!pickingLocation && (
          <>
            <button type="button" aria-expanded={expanded} aria-controls="dispatch-panel" onClick={expanded ? onClose : onExpand} className="action action-quiet sheet-toggle">
              {expanded ? <ArrowDown size={16} aria-hidden="true" /> : <ArrowUp size={16} aria-hidden="true" />}
              {expanded ? t("Collapse") : t("Expand")}
            </button>
            {activeTab !== "overview" && (
              <button type="button" className="action icon-action sheet-close" aria-label={t("Back to overview")} onClick={onClose}>
                <X size={19} aria-hidden="true" />
              </button>
            )}
          </>
        )}
      </div>
      {pickingLocation && (
        <div className="sheet-location">
          <div>
            <p>{t("Tap the map or use your current GPS location.")}</p>
            <p role="status">{reportLocationStatus}</p>
          </div>
          <button type="button" className="action action-primary" onClick={onFinishPicking}>
            <Crosshair size={17} aria-hidden="true" /> {t("Use this location")}
          </button>
        </div>
      )}
      <div className="sheet-peek" hidden={pickingLocation || activeTab !== "overview"}>
        {isCountryOverview ? (
          <p className="priority-empty">{t("Choose a zone or zoom in for local reports.")}</p>
        ) : (
          <>
            <dl className="status-grid">
              <div><dt>{t("Active")}</dt><dd>{summary.active}</dd></div>
              <div data-tone="danger"><dt>{t("High risk")}</dt><dd>{summary.hazard}</dd></div>
              <div data-tone="clear"><dt>{t("Cleared")}</dt><dd>{summary.cleared}</dd></div>
              <div data-tone="expired"><dt>{t("Expired")}</dt><dd>{summary.expired}</dd></div>
            </dl>
            {topHazard && priority ? (
              <button type="button" className="priority-report" data-tone={priority.tone} onClick={() => onSelectPin(topHazard.id)}>
                <span className="priority-copy">
                  <span className="priority-label"><span className="severity-dot" data-tone={priority.tone} />{priority.label}{topHazard.depthCm ? ` · ${topHazard.depthCm} cm` : ""}</span>
                  <strong>{topHazard.streetName}</strong>
                </span>
                <ArrowRight size={17} aria-hidden="true" />
              </button>
            ) : (
              <p className="priority-empty">{hasActiveZone ? t("No active hazards reported in this zone.") : t("No active hazards reported nearby.")}</p>
            )}
          </>
        )}
      </div>
      <div id="dispatch-panel" ref={contentRef} className="sheet-content aras-scroll" hidden={pickingLocation}>
        {activeTab === "overview" && (
          <div className="overview-feed">
            {hasActiveZone && <button type="button" className="action" onClick={onOpenFeed}>
              <List size={17} aria-hidden="true" /> {t("Browse reports")} <span className="report-total">{summary.total}</span>
              <ArrowRight size={16} aria-hidden="true" className="feed-arrow" />
            </button>}
            {!isCountryOverview && <button type="button" className="action" onClick={onOpenNearby}>
              <Crosshair size={17} aria-hidden="true" /> {t("Nearby reports")}
              <ArrowRight size={17} aria-hidden="true" className="feed-arrow" />
            </button>}
            {topHazard && <p>{t("Priority report updated {0}.", formatAgeShort(topHazard.updatedAt, nowMs, language).toLowerCase())}</p>}
          </div>
        )}
        {children}
      </div>
      {notice && <div className="notice" role="status">{translateFeedback(language, notice, "Could not complete the request. Please try again.")}</div>}
      <footer className="safety-footer">{t(SAFETY_DISCLAIMER_SHORT)}</footer>
    </section>
  );
}
