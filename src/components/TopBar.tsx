"use client";

import { useLanguage } from "@/components/LanguageProvider";
import { ChevronDown, CircleHelp, MapPin, Plus, ShieldCheck, Waves } from "lucide-react";
import Link from "next/link";
import type { RefObject } from "react";
import type { FeedbackScreen } from "@/lib/feedback";
import type { FloodMode, Zone } from "@/lib/types";
import { FeedbackDialog } from "./FeedbackDialog";
import { LanguageSwitch } from "./LanguageSwitch";

interface TopBarProps {
  zone: Zone;
  reportsLoading: boolean;
  zoneSubtitle?: string;
  isOnline: boolean;
  feedbackScreen: FeedbackScreen;
  guideOpen: boolean;
  guideButtonRef: RefObject<HTMLButtonElement | null>;
  onToggleGuide: () => void;
  onOpenZones: () => void;
  onSwitchMode: (mode: FloodMode) => void;
  onOpenComposer: () => void;
}

export function TopBar({
  zone, reportsLoading, zoneSubtitle, isOnline, feedbackScreen, guideOpen, guideButtonRef,
  onToggleGuide, onOpenZones, onSwitchMode, onOpenComposer,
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
        <div className="mode-switch" role="group" aria-label={t("Flood mode")}>
          <button type="button" aria-pressed={zone.mode === "flash"} onClick={() => onSwitchMode("flash")}>
            {t("Flash")} <span>{t("2–4h")}</span>
          </button>
          <button type="button" aria-pressed={zone.mode === "monsoon"} onClick={() => onSwitchMode("monsoon")}>
            {t("Monsoon")} <span>{t("3–24h")}</span>
          </button>
        </div>
        <div className="header-utilities">
          <div className="app-connection" data-offline={!isOnline}>
            <span className="connection-dot" aria-hidden="true" />
            <span className="connection-label">{isOnline ? t("Online") : t("Offline")}</span>
          </div>
          <LanguageSwitch />
          <button
            type="button"
            className="action action-quiet icon-action guide-trigger"
            ref={guideButtonRef}
            aria-label={t("Quick guide")}
            title={t("Quick guide")}
            aria-expanded={guideOpen}
            aria-controls={guideOpen ? "dispatch-guide" : undefined}
            onClick={onToggleGuide}
          >
            <CircleHelp size={20} aria-hidden="true" />
          </button>
          <FeedbackDialog screen={feedbackScreen} isOnline={isOnline} />
          <Link href="/privacy" prefetch={false} className="action action-quiet icon-action" aria-label={t("Privacy and analytics")} title={t("Privacy and analytics")}>
            <ShieldCheck size={19} aria-hidden="true" />
          </Link>
        </div>
      </div>
      <button type="button" className="action action-primary report-action" disabled={reportsLoading} onClick={onOpenComposer}>
        <Plus size={18} aria-hidden="true" /> {t("Report")}
      </button>
    </header>
  );
}
