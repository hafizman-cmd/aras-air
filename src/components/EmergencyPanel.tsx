"use client";

import { useLanguage } from "@/components/LanguageProvider";
import { ExternalLink, Phone, ShieldAlert } from "lucide-react";
import { translateLabel } from "@/lib/language";
import type { EmergencyContact } from "@/lib/types";

export function EmergencyPanel({ contacts }: { contacts: EmergencyContact[] }) {
  const { language, t } = useLanguage();
  return (
    <div className="panel-stack">
      <div className="utility-card border-[var(--danger-line)] bg-[var(--danger-soft)]">
        <h2 className="flex items-center gap-2 font-bold text-[var(--danger)]"><ShieldAlert size={18} aria-hidden="true" /> {t("Emergency help")}</h2>
        <p className="report-secondary">{t("For urgent help from Bomba, police, or ambulance services.")}</p>
        <a href="tel:999" className="action emergency-call"><Phone size={17} aria-hidden="true" /> {t("Call 999")}</a>
        <p className="report-secondary">{t("Tell the operator where you are and what’s happening.")}</p>
      </div>
      <ul className="panel-stack">
        {contacts.map((contact) => (
          <li key={contact.id} className="utility-card">
            <div className="panel-row">
              <div>
                <h3 className="text-sm font-bold">{contact.code}</h3>
                <p className="report-secondary">{translateLabel(language, contact.name)}</p>
              </div>
              <a href={`tel:${contact.number.replace(/[^0-9+]/g, "")}`} className="action tabular-nums shrink-0" aria-label={t("Call {0} at {1}", contact.code, contact.number)}>
                <Phone size={15} aria-hidden="true" /> {contact.number}
              </a>
            </div>
            <p className="report-secondary">{translateLabel(language, contact.notes)}</p>
            {contact.url && (
              <a href={contact.url} target="_blank" rel="noopener noreferrer" className="quiet-link">
                {t("Official website")} <ExternalLink size={13} aria-hidden="true" />
              </a>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
