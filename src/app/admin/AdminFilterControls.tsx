"use client";

import { ChevronDown } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useOptimistic, useState, useTransition, type ReactNode } from "react";
import { useLanguage } from "@/components/LanguageProvider";
import type { Message } from "@/lib/language";

export function ReportStatusSelect({ options }: {
  options: { href: string; label: Message; count: number; active: boolean }[];
}) {
  const router = useRouter();
  const { t } = useLanguage();
  const [, startTransition] = useTransition();
  const [href, setHref] = useOptimistic(options.find((option) => option.active)?.href ?? "");

  return (
    <label className="admin-report-status">
      <span>{t("Status")}</span>
      <select className="field" value={href} onChange={(event) => {
        const next = event.currentTarget.value;
        startTransition(() => {
          setHref(next);
          router.push(next, { scroll: false });
        });
      }}>
        {options.map((option) => (
          <option key={option.href} value={option.href}>{t(option.label)} ({option.count})</option>
        ))}
      </select>
    </label>
  );
}

export function FeedbackFilterFields({ activeCount, initiallyExpanded, children }: {
  activeCount: number;
  initiallyExpanded: boolean;
  children: ReactNode;
}) {
  const [expanded, setExpanded] = useState(initiallyExpanded);
  const fieldsId = useId();
  const { t } = useLanguage();

  return (
    <>
      <button type="button" className="action feedback-filter-toggle" aria-expanded={expanded}
        aria-controls={fieldsId} onClick={() => setExpanded(!expanded)}>
        {t("Filters")}
        {activeCount > 0 && <span className="admin-count">{t("{0} active", activeCount)}</span>}
        <ChevronDown size={16} aria-hidden="true" />
      </button>
      <div className="feedback-filter-fields" id={fieldsId} data-expanded={expanded}>
        {children}
      </div>
    </>
  );
}
