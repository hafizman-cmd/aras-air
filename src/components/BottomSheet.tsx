"use client";

import { useLanguage } from "@/components/LanguageProvider";
import { ArrowDown, ArrowRight, ArrowUp, Crosshair, List, X } from "lucide-react";
import { useEffect, useRef, type RefObject } from "react";
import { getReportPresentation } from "@/lib/categories";
import { SAFETY_DISCLAIMER_SHORT } from "@/lib/constants";
import { translateFeedback, type Message } from "@/lib/language";
import type { HazardPin, ZoneSummaryCounts } from "@/lib/types";
import { ReportFreshness } from "./ReportFreshness";

export type SheetTab = "overview" | "feed" | "nearby" | "group" | "detail" | "report" | "zones" | "emergency";

interface BottomSheetProps {
  contentRef: RefObject<HTMLDivElement | null>;
  expanded: boolean;
  activeTab: SheetTab;
  hasActiveZone: boolean;
  reportsLoading: boolean;
  canBrowseNearby: boolean;
  summary: ZoneSummaryCounts;
  showingRecent: boolean;
  topHazard: HazardPin | undefined;
  pickingLocation: boolean;
  reportLocationStatus: string | null;
  reportLocationError: string | null;
  nowMs: number;
  notice: string | null;
  onExpand: () => void;
  onClose: () => void;
  onOpenFeed: () => void;
  onOpenRecent: () => void;
  onOpenNearby: () => void;
  onSelectPin: (pinId: string) => void;
  onCancelPicking: () => void;
  onFinishPicking: () => void;
  children: React.ReactNode;
}

const PANEL_TITLES: Record<SheetTab, Message> = {
  overview: "Zone overview",
  feed: "Reports",
  nearby: "Nearby reports",
  group: "Reports at this spot",
  detail: "Report details",
  report: "New report",
  zones: "Flood zones",
  emergency: "Emergency contacts",
};

export function BottomSheet({
  contentRef,
  expanded,
  activeTab,
  hasActiveZone,
  reportsLoading,
  canBrowseNearby,
  summary,
  showingRecent,
  topHazard,
  pickingLocation,
  reportLocationStatus,
  reportLocationError,
  nowMs,
  notice,
  onExpand,
  onClose,
  onOpenFeed,
  onOpenRecent,
  onOpenNearby,
  onSelectPin,
  onCancelPicking,
  onFinishPicking,
  children,
}: BottomSheetProps) {
  const { language, t } = useLanguage();
  const touchY = useRef<number | null>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const showPeek = !expanded || pickingLocation;
  const isOverview = activeTab === "overview";
  const isFeed = activeTab === "feed";
  const overviewTitle = hasActiveZone ? PANEL_TITLES.overview : "All reports";
  const panelTitle = t(pickingLocation ? "Set report location" : showPeek || isOverview
    ? overviewTitle : showingRecent ? "Recent reports" : PANEL_TITLES[activeTab]);
  const priority = topHazard && getReportPresentation(topHazard.category, "active", language);
  const recentReportsButton = summary.expired > 0 && (
    <button type="button" className="action w-full" onClick={onOpenRecent}>
      {t(summary.expired === 1 ? "View 1 recently expired report" : "View {0} recently expired reports", summary.expired)}
      <ArrowRight size={16} aria-hidden="true" />
    </button>
  );
  const browseReportsButton = (
    <button type="button" className="action browse-reports" onClick={onOpenFeed}>
      <List size={17} aria-hidden="true" /> {t("Browse reports")} <span className="report-total">{summary.total}</span>
      <ArrowRight size={16} aria-hidden="true" className="feed-arrow" />
    </button>
  );

  useEffect(() => {
    if (!isOverview) titleRef.current?.focus({ preventScroll: true });
  }, [activeTab, isOverview, pickingLocation]);

  return (
    <section
      className="dispatch-sheet"
      data-compact-overview={isOverview && !hasActiveZone}
      data-expanded={expanded}
      data-picking={pickingLocation}
      aria-labelledby="dispatch-title"
    >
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
        <h1 id="dispatch-title" ref={titleRef} tabIndex={-1}>
          {isFeed ? (
            <>
              <span className="sheet-feed-desktop">{t(overviewTitle)}</span>
              <span className="sheet-feed-mobile">{panelTitle}</span>
            </>
          ) : panelTitle}
        </h1>
        {pickingLocation ? (
          <button type="button" className="action action-quiet" onClick={onCancelPicking}>{t("Cancel")}</button>
        ) : (
          <>
            <button type="button" aria-expanded={expanded} aria-controls="dispatch-panel" onClick={expanded ? onClose : onExpand} className="action action-quiet sheet-toggle">
              {expanded ? <ArrowDown size={16} aria-hidden="true" /> : <ArrowUp size={16} aria-hidden="true" />}
              {expanded ? t("Collapse") : t("Expand")}
            </button>
            {!isOverview && activeTab !== "detail" && (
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
            {reportLocationError
              ? <p className="sheet-location-error" role="alert">{reportLocationError}</p>
              : <p role="status">{reportLocationStatus}</p>}
          </div>
          <button type="button" className="action action-primary" disabled={!reportLocationStatus || !!reportLocationError} onClick={onFinishPicking}>
            <Crosshair size={17} aria-hidden="true" /> {t("Use this location")}
          </button>
        </div>
      )}
      {reportsLoading && isOverview && <p className="sheet-peek" role="status">{t("Loading reports…")}</p>}
      <div className="sheet-peek" hidden={reportsLoading || pickingLocation || (!isOverview && !isFeed)}>
        <dl className="status-grid">
          <div><dt>{t("Active")}</dt><dd>{summary.active}</dd></div>
          <div data-tone="danger"><dt>{t("High risk")}</dt><dd>{summary.hazard}</dd></div>
          <div data-tone="clear"><dt>{t("Cleared")}</dt><dd>{summary.cleared}</dd></div>
          <div data-tone="expired"><dt>{t("Expired")}</dt><dd>{summary.expired}</dd></div>
        </dl>
        {isOverview && (topHazard && priority ? (
          <button type="button" className="priority-report" data-tone={priority.tone} onClick={() => onSelectPin(topHazard.id)}>
            <span className="priority-copy">
              <span className="priority-label"><span className="severity-dot" data-tone={priority.tone} />{priority.label}{topHazard.depthCm ? ` · ${topHazard.depthCm} cm` : ""}</span>
              <strong>{topHazard.streetName}</strong>
              <ReportFreshness pin={topHazard} nowMs={nowMs} />
            </span>
            <ArrowRight size={17} aria-hidden="true" />
          </button>
        ) : (
          <p className="priority-empty">{t(summary.active > 0 ? "No active hazards reported." : hasActiveZone
            ? "No active reports in this zone." : "No active reports.")}</p>
        ))}
        {isOverview && !expanded && recentReportsButton}
        {isOverview && !expanded && browseReportsButton}
      </div>
      <div id="dispatch-panel" ref={contentRef} className="sheet-content aras-scroll" hidden={pickingLocation}>
        {isFeed && <h2 className="sheet-feed-desktop sheet-feed-title">{panelTitle}</h2>}
        {isOverview && !reportsLoading && (
          <div className="overview-feed">
            {expanded && recentReportsButton}
            {browseReportsButton}
            {canBrowseNearby && <button type="button" className="action" onClick={onOpenNearby}>
              <Crosshair size={17} aria-hidden="true" /> {t("Nearby reports")}
              <ArrowRight size={17} aria-hidden="true" className="feed-arrow" />
            </button>}
          </div>
        )}
        {children}
      </div>
      {notice && <div className="notice" role="status">{translateFeedback(language, notice, "Could not complete the request. Please try again.")}</div>}
      <footer className="safety-footer">{t(SAFETY_DISCLAIMER_SHORT)}</footer>
    </section>
  );
}
