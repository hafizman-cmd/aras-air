"use client";

import { useLanguage } from "./LanguageProvider";

export function LanguageSwitch() {
  const { language, setLanguage, t } = useLanguage();
  return (
    <div className="language-switch" role="group" aria-label={t("Language")}>
      <button type="button" lang="en" aria-label="English" aria-pressed={language === "en"} onClick={() => setLanguage("en")}>EN</button>
      <button type="button" lang="ms" aria-label="Bahasa Melayu" aria-pressed={language === "ms"} onClick={() => setLanguage("ms")}>BM</button>
    </div>
  );
}
