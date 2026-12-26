import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { ArasAirApp } from "@/components/ArasAirApp";
import { AppOpenRecorder } from "@/components/AppOpenRecorder";
import { MODE_LABELS } from "@/lib/categories";
import { DEFAULT_APP_URL, SAFETY_DISCLAIMER_SHORT } from "@/lib/constants";
import { translate } from "@/lib/language";
import { getPrivacyOperator } from "@/lib/privacy-server";
import { getRepository } from "@/lib/repo";
import { buildZoneShareUrl } from "@/lib/share";
import { getServerLanguage } from "@/lib/server-language";
import { formatMytStamp } from "@/lib/time";

export const dynamic = "force-dynamic";
const getZonePayload = cache((slug: string) => getRepository().getZonePayload(slug));

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const language = await getServerLanguage();
  const t = translate.bind(null, language);
  const payload = await getZonePayload(slug);

  if (!payload) {
    return {
      title: t("Zone Not Found"),
      description: t("Requested flood dispatch zone was not found."),
    };
  }

  const { zone, summary, generatedAt } = payload;
  const mode = language === "ms" ? t(zone.mode === "flash" ? "Flash" : "Monsoon").toUpperCase() : MODE_LABELS[zone.mode].code;
  const stamp = formatMytStamp(generatedAt);
  const title = `[${mode}] ${zone.name} (${zone.state}) - ${t("Flood Board")}`;
  const description = t("Active: {0} | High-risk: {1} | Cleared: {2} | Updated {3}. {4}", summary.active, summary.hazard, summary.cleared, stamp, t(SAFETY_DISCLAIMER_SHORT));
  const shareUrl = buildZoneShareUrl(zone.slug, DEFAULT_APP_URL);
  const ogImageUrl = `${DEFAULT_APP_URL.replace(/\/+$/, "")}/api/og?slug=${encodeURIComponent(
    zone.slug
  )}&lang=${language}`;

  return {
    title,
    description,
    alternates: {
      canonical: shareUrl,
    },
    openGraph: {
      type: "website",
      locale: `${language}_MY`,
      url: shareUrl,
      siteName: "Aras Air",
      title,
      description,
      images: [
        {
          url: ogImageUrl,
          width: 1200,
          height: 630,
          alt: t("{0} flood dispatch summary card", zone.name),
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [ogImageUrl],
    },
  };
}

export default async function ZonePage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const repo = getRepository();
  const [zones, payload] = await Promise.all([
    repo.listZones(),
    getZonePayload(slug),
  ]);

  if (!payload) {
    notFound();
  }

  return (
    <>
      {getPrivacyOperator() && <AppOpenRecorder />}
      <ArasAirApp
        initialZone={payload.zone}
        initialZones={zones}
        initialPins={payload.pins}
      />
    </>
  );
}
