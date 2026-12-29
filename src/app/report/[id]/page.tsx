import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { ArasAirApp } from "@/components/ArasAirApp";
import { MALAYSIA_OVERVIEW } from "@/lib/constants";
import { translate } from "@/lib/language";
import { getRepository } from "@/lib/repo";
import { getServerLanguage } from "@/lib/server-language";
import { buildReportShareUrl } from "@/lib/share";
import { isCurrentPublicPin, isPinPhotoVisible, isRecentlyExpiredPin } from "@/lib/time";

export const dynamic = "force-dynamic";

const getSharedReport = cache(async (id: string) => {
  const repo = getRepository();
  const pin = /^[a-z0-9-]{1,80}$/i.test(id) ? await repo.getSharedPin(id) : null;
  const zone = pin?.zoneSlug ? await repo.getZoneBySlug(pin.zoneSlug) : null;
  if (!pin || ((pin.zoneId || pin.zoneSlug) && !zone)) return null;

  const now = Date.now();
  return { pin, zone, expired: !isPinPhotoVisible(pin, now) && !isRecentlyExpiredPin(pin, now) };
});

type ReportPageProps = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: ReportPageProps): Promise<Metadata> {
  const { id } = await params;
  const [result, language] = await Promise.all([getSharedReport(id), getServerLanguage()]);
  const t = translate.bind(null, language);
  const title = result && !result.expired
    ? result.pin.streetName
    : t(result ? "Report expired" : "Report unavailable");
  const description = t("Open Aras Air to see the current status of this community report.");
  const url = buildReportShareUrl(id);
  return {
    title,
    description,
    robots: { index: false },
    alternates: { canonical: url },
    openGraph: { type: "website", title: `${title} | Aras Air`, description, url },
  };
}

export default async function SharedReportPage({ params }: ReportPageProps) {
  const { id } = await params;
  const result = await getSharedReport(id);

  if (!result || result.expired) {
    const t = translate.bind(null, await getServerLanguage());
    const mapHref = result?.zone ? `/zone/${encodeURIComponent(result.zone.slug)}` : "/";
    return (
      <main className="mx-auto grid max-w-md gap-4 p-6">
        <h1 className="text-xl font-bold">{t(result ? "Report expired" : "Report unavailable")}</h1>
        <p>{t(result ? "Current conditions are unknown." : "This report is no longer available on the public map.")}</p>
        <Link className="action action-primary justify-self-start" href={mapHref}>{t("Open flood map")}</Link>
      </main>
    );
  }

  const { pin, zone } = result;
  const repo = getRepository();
  const [zones, payload, unzonedPins] = await Promise.all([
    repo.listZones(),
    zone ? repo.getZonePayload(zone.slug, true) : null,
    zone ? [] : repo.listPins(null, true),
  ]);
  const now = Date.now();
  if (zone && !payload) notFound();
  const pins = (payload?.pins ?? unzonedPins.filter((candidate) =>
    isCurrentPublicPin(candidate, now) || isRecentlyExpiredPin(candidate, now)
  )).filter((candidate) => candidate.id !== pin.id);

  return (
    <ArasAirApp
      key={pin.id}
      initialZone={payload?.zone ?? MALAYSIA_OVERVIEW}
      initialZones={zones}
      initialPins={[pin, ...pins]}
      initialReportsAt={payload?.generatedAt ?? new Date(now).toISOString()}
      initialSharedPin={pin}
    />
  );
}
