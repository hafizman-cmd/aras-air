export const THEME_PREFERENCE_KEY = "arasair_theme";
export const DARK_MODE_QUERY = "(prefers-color-scheme: dark)";
export const THEME_COLORS = { light: "#f7f6f2", dark: "#111918" } as const;

export type Theme = keyof typeof THEME_COLORS;

// Initialize before the app paints, including when the service worker serves a cached page.
export const themeInitScript = `(() => {
  let preference;
  try { preference = localStorage.getItem(${JSON.stringify(THEME_PREFERENCE_KEY)}); } catch {}
  const theme = preference === "light" || preference === "dark" ? preference
    : matchMedia(${JSON.stringify(DARK_MODE_QUERY)}).matches ? "dark" : "light";
  document.documentElement.dataset.theme = theme;
  const meta = document.createElement("meta");
  meta.name = "theme-color";
  meta.content = ${JSON.stringify(THEME_COLORS)}[theme];
  document.head.appendChild(meta);
})();`;
