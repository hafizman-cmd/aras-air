"use client";

import { useLanguage } from "@/components/LanguageProvider";
import { ChevronDown, CircleHelp, MapPin, Plus, Waves } from "lucide-react";
import type { RefObject } from "react";
import type { FeedbackScreen } from "@/lib/feedback";
import type { Zone } from "@/lib/types";
import { ActivityDialog } from "./ActivityDialog";
import { FeedbackDialog } from "./FeedbackDialog";
import { LanguageSwitch } from "./LanguageSwitch";
import { ThemeToggle } from "./ThemeToggle";

interface TopBarProps {
  zone: Zone;
  reportsLoading: boolean;
  zoneSubtitle?: string;
  isOnline: boolean;
  feedbackScreen: FeedbackScreen;
  guideButtonRef: RefObject<HTMLButtonElement | null>;
  onOpenGuide: () => void;
  onOpenZones: () => void;
  onOpenComposer: () => void;
}

export function TopBar({
  zone, reportsLoading, zoneSubtitle, isOnline, feedbackScreen, guideButtonRef,
  onOpenGuide, onOpenZones, onOpenComposer,
}: TopBarProps) {
  const { t } = useLanguage();
  const zoneName = zone.slug ? zone.name : t("All reports");
  const zoneLabel = zone.slug ? t("Change zone. Current zone: {0}", zoneName) : t("Choose zone");
  return (
    <header className="app-header">
      <div className="app-brand">
        <span className="app-mark"><Waves aria-hidden="true" /></span>
        <span>Aras Air</span>
      </div>
      <button type="button" className="zone-switch" onClick={onOpenZones} aria-label={zoneSubtitle ? `${zoneLabel}. ${zoneSubtitle}` : zoneLabel}>
        <MapPin size={17} aria-hidden="true" />
        <span className="zone-switch-text">
          <strong>{zoneName}</strong>
          <span>{zoneSubtitle ?? (zone.slug ? zone.state : t("Choose zone"))}</span>
        </span>
        <ChevronDown size={16} aria-hidden="true" />
      </button>
      <div className="header-controls">
        <ActivityDialog />
        <div className="header-utilities">
          <div className="app-connection" data-offline={!isOnline}>
            <span className="connection-dot" aria-hidden="true" />
            <span className="connection-label">{isOnline ? t("Online") : t("Offline")}</span>
          </div>
          <LanguageSwitch />
          <ThemeToggle />
          <button
            type="button"
            className="action action-quiet icon-action guide-trigger"
            ref={guideButtonRef}
            aria-label={t("Quick guide")}
            title={t("Quick guide")}
            aria-haspopup="dialog"
            aria-controls="quick-guide-dialog"
            onClick={onOpenGuide}
          >
            <CircleHelp size={20} aria-hidden="true" />
          </button>
          <FeedbackDialog screen={feedbackScreen} isOnline={isOnline} />
        </div>
      </div>
      <button type="button" className="action action-primary report-action" disabled={reportsLoading} onClick={onOpenComposer}>
        <Plus size={18} aria-hidden="true" /> {t("Report")}
      </button>
    </header>
  );
}
