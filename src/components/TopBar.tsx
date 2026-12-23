"use client";

import { useLanguage } from "@/components/LanguageProvider";
import { ChevronDown, MapPin, Plus, Waves } from "lucide-react";
import type { FloodMode, Zone } from "@/lib/types";
import { LanguageSwitch } from "./LanguageSwitch";

interface TopBarProps {
  zone: Zone;
  isOnline: boolean;
  onOpenZones: () => void;
  onSwitchMode: (mode: FloodMode) => void;
  onOpenComposer: () => void;
}

export function TopBar({ zone, isOnline, onOpenZones, onSwitchMode, onOpenComposer }: TopBarProps) {
  const { t } = useLanguage();
  return (
    <header className="app-header">
      <div className="app-brand">
        <span className="app-mark"><Waves aria-hidden="true" /></span>
        <span>Aras Air</span>
      </div>
      <button type="button" className="zone-switch" onClick={onOpenZones} aria-label={t("Change zone. Current zone: {0}", zone.name)}>
        <MapPin size={17} aria-hidden="true" />
        <span className="zone-switch-text">
          <strong>{zone.name}</strong>
          <span>{zone.state}</span>
        </span>
        <ChevronDown size={16} aria-hidden="true" />
      </button>
      <div className="header-controls">
        <div className="mode-switch" role="group" aria-label={t("Flood mode")}>
          <button type="button" aria-pressed={zone.mode === "flash"} onClick={() => onSwitchMode("flash")}>
            {t("Flash")} <span>{t("2–4h")}</span>
          </button>
          <button type="button" aria-pressed={zone.mode === "monsoon"} onClick={() => onSwitchMode("monsoon")}>
            {t("Monsoon")} <span>{t("12–24h")}</span>
          </button>
        </div>
        <div className="header-utilities">
          <div className="app-connection" data-offline={!isOnline}>
            <span className="connection-dot" aria-hidden="true" />
            <span className="connection-label">{isOnline ? t("Online") : t("Offline")}</span>
          </div>
          <LanguageSwitch />
        </div>
      </div>
      <button type="button" className="action action-primary report-action" onClick={onOpenComposer}>
        <Plus size={18} aria-hidden="true" /> {t("Report")}
      </button>
    </header>
  );
}
