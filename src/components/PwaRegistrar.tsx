"use client";

import { useEffect } from "react";
import { seedEmergencyContactsCache } from "@/lib/offline/db";

export function PwaRegistrar() {
  useEffect(() => {
    void seedEmergencyContactsCache();

    if (typeof window === "undefined" || !("serviceWorker" in navigator)) {
      return;
    }

    const register = () => {
      navigator.serviceWorker
        .register("/sw.js", { scope: "/" })
        .catch(() => {
          // Service worker registration can fail on non-HTTPS origins other than localhost.
        });
    };

    if (document.readyState === "complete") {
      register();
    } else {
      window.addEventListener("load", register, { once: true });
      return () => window.removeEventListener("load", register);
    }
  }, []);

  return null;
}
