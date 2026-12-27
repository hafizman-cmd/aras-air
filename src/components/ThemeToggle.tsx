"use client";

import { Moon, Sun } from "lucide-react";
import { useLanguage } from "./LanguageProvider";
import { useTheme } from "./ThemeProvider";

export function ThemeToggle() {
  const { t } = useLanguage();
  const { theme, toggleTheme } = useTheme();
  const isDark = theme === "dark";
  const Icon = isDark ? Sun : Moon;

  return (
    <button
      type="button"
      className="action action-quiet icon-action theme-toggle"
      aria-label={t("Dark mode")}
      aria-pressed={isDark}
      title={t("Dark mode")}
      onClick={toggleTheme}
    >
      <Icon size={19} aria-hidden="true" />
    </button>
  );
}
