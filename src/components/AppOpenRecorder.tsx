"use client";

import { useEffect } from "react";
import { readLocalPreference } from "@/lib/browser-storage";
import { PRIVACY_NOTICE_VERSION, USAGE_PREFERENCE_KEY } from "@/lib/privacy";

let appOpened = false;

export function AppOpenRecorder() {
  useEffect(() => {
    const navigation = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
    if (navigation?.type === "reload" || navigation?.type === "back_forward") return;

    function recordVisibleOpen() {
      if (appOpened || document.visibilityState !== "visible") return;
      appOpened = true;
      const browserId = readLocalPreference(USAGE_PREFERENCE_KEY);
      if (!browserId || !navigator.onLine || !globalThis.crypto?.randomUUID) return;

      void fetch("/api/usage", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: "open", browserId, id: crypto.randomUUID(), notice: PRIVACY_NOTICE_VERSION }),
        credentials: "omit",
        referrerPolicy: "no-referrer",
        keepalive: true,
      }).then((response) => {
        if (response.status === 409 && readLocalPreference(USAGE_PREFERENCE_KEY) === browserId) {
          localStorage.removeItem(USAGE_PREFERENCE_KEY);
        }
      }).catch(() => undefined);
    }

    recordVisibleOpen();
    document.addEventListener("visibilitychange", recordVisibleOpen);
    return () => document.removeEventListener("visibilitychange", recordVisibleOpen);
  }, []);

  return null;
}
