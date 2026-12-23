"use client";

import { useLanguage } from "@/components/LanguageProvider";
import { Check, Copy, ExternalLink, Link2 } from "lucide-react";

interface ZoneActionsProps {
  slug: string;
  copiedLink: boolean;
  copiedSummary: boolean;
  onCopyLink: () => void;
  onCopySummary: () => void;
}

export function ZoneActions({ slug, copiedLink, copiedSummary, onCopyLink, onCopySummary }: ZoneActionsProps) {
  const { language, t } = useLanguage();
  return (
    <section className="utility-card" aria-labelledby="share-title">
      <div className="utility-heading">
        <span className="utility-icon"><Link2 size={18} aria-hidden="true" /></span>
        <div>
          <h2 id="share-title">{t("Share this zone")}</h2>
          <p>{t("Send the map or a text update to your group.")}</p>
        </div>
      </div>
      <div className="share-actions">
        <button type="button" className="action" onClick={onCopyLink}>
          {copiedLink ? <Check size={16} aria-hidden="true" /> : <Link2 size={16} aria-hidden="true" />}
          {copiedLink ? t("Link copied") : t("Share link")}
        </button>
        <button type="button" className="action" onClick={onCopySummary}>
          {copiedSummary ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}
          {copiedSummary ? t("Summary copied") : t("Copy FB/WA summary")}
        </button>
      </div>
      <a className="quiet-link" href={`/api/og?slug=${encodeURIComponent(slug)}&lang=${language}`} target="_blank" rel="noopener noreferrer">
        {t("Preview share card")} <ExternalLink size={13} aria-hidden="true" />
      </a>
    </section>
  );
}
