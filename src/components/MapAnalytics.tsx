"use client";

import { Analytics } from "@vercel/analytics/next";

export function MapAnalytics() {
  return (
    <Analytics
      beforeSend={(event) => {
        const { origin, pathname } = new URL(event.url);
        if (pathname === "/" || /^\/zone\/[^/]+\/?$/.test(pathname)) {
          return { ...event, url: origin + pathname };
        }
        return null;
      }}
    />
  );
}
