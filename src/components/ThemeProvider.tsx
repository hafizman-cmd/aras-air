"use client";

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { readLocalPreference, writeLocalPreference } from "@/lib/browser-storage";
import { DARK_MODE_QUERY, THEME_COLORS, THEME_PREFERENCE_KEY, type Theme } from "@/lib/theme";

const ThemeContext = createContext<{ theme: Theme; toggleTheme: () => void }>({ theme: "light", toggleTheme: () => {} });

function applyTheme(theme: Theme) {
  document.documentElement.dataset.theme = theme;
  const meta = document.head.querySelector<HTMLMetaElement>('meta[name="theme-color"]') ?? document.createElement("meta");
  meta.name = "theme-color";
  meta.content = THEME_COLORS[theme];
  if (!meta.isConnected) document.head.append(meta);
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState<Theme>("light");
  const preference = useRef<Theme | null>(null);

  useEffect(() => {
    const systemTheme = window.matchMedia(DARK_MODE_QUERY);
    const syncTheme = () => {
      const next = preference.current ?? (systemTheme.matches ? "dark" : "light");
      applyTheme(next);
      setTheme(next);
    };
    const syncPreference = () => {
      const saved = readLocalPreference(THEME_PREFERENCE_KEY);
      preference.current = saved === "light" || saved === "dark" ? saved : null;
      syncTheme();
    };
    const handleStorage = (event: StorageEvent) => {
      if (event.key === THEME_PREFERENCE_KEY || event.key === null) syncPreference();
    };

    syncPreference();
    systemTheme.addEventListener("change", syncTheme);
    window.addEventListener("storage", handleStorage);
    return () => {
      systemTheme.removeEventListener("change", syncTheme);
      window.removeEventListener("storage", handleStorage);
    };
  }, []);

  function toggleTheme() {
    const next = theme === "dark" ? "light" : "dark";
    preference.current = next;
    writeLocalPreference(THEME_PREFERENCE_KEY, next);
    applyTheme(next);
    setTheme(next);
  }

  return <ThemeContext.Provider value={{ theme, toggleTheme }}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  return useContext(ThemeContext);
}
