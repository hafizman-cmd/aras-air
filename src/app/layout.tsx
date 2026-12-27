import type { Metadata, Viewport } from "next";
import { LanguageProvider } from "@/components/LanguageProvider";
import { MapAnalytics } from "@/components/MapAnalytics";
import { PwaRegistrar } from "@/components/PwaRegistrar";
import { ThemeProvider } from "@/components/ThemeProvider";
import { languageTag, manifestPath, translate } from "@/lib/language";
import { getServerLanguage } from "@/lib/server-language";
import { themeInitScript } from "@/lib/theme";
import "./globals.css";

export async function generateMetadata(): Promise<Metadata> {
  const language = await getServerLanguage();
  return {
    title: {
      default: `Aras Air | ${translate(language, "Malaysia Flood Dispatch Board")}`,
      template: "%s | Aras Air",
    },
    description: translate(language, "Mobile-first civic flood dispatch map for Malaysia. Street-level water depth reports, lorong detour notes, TTL expiry, and offline queue with zero login."),
    manifest: manifestPath[language],
    icons: {
      icon: [
        { url: "/icons/icon-32.png", sizes: "32x32", type: "image/png" },
        { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      ],
      apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
    },
    appleWebApp: {
      capable: true,
      title: "Aras Air",
      statusBarStyle: "default",
    },
  };
}

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const language = await getServerLanguage();
  return (
    <html lang={languageTag[language]} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
      </head>
      <body>
        <PwaRegistrar />
        <LanguageProvider initialLanguage={language}>
          <ThemeProvider>{children}</ThemeProvider>
        </LanguageProvider>
        {process.env.VERCEL_ENV === "production" && <MapAnalytics />}
      </body>
    </html>
  );
}
