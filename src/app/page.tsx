import { ArasAirApp } from "@/components/ArasAirApp";
import { AppOpenRecorder } from "@/components/AppOpenRecorder";
import { MALAYSIA_OVERVIEW } from "@/lib/constants";
import { getPrivacyOperator } from "@/lib/privacy-server";
import { getRepository } from "@/lib/repo";
import { isActivePublicPin } from "@/lib/time";

export const dynamic = "force-dynamic";

export default async function HomePage({ searchParams }: {
  searchParams: Promise<{ zone?: string | string[] }>;
}) {
  const repo = getRepository();
  const [zones, { zone }] = await Promise.all([repo.listZones(), searchParams]);
  const requestedZone = zones.find((candidate) => candidate.slug === zone);
  const payload = requestedZone ? await repo.getZonePayload(requestedZone.slug) : null;
  const publishedSlugs = new Set(zones.map(({ slug }) => slug));
  const now = Date.now();
  const pins = payload?.pins ?? (await repo.listPins()).filter((pin) =>
    isActivePublicPin(pin, now) && (pin.zoneSlug === null || publishedSlugs.has(pin.zoneSlug))
  );

  return (
    <>
      {getPrivacyOperator() && <AppOpenRecorder />}
      <ArasAirApp
        isHome
        initialZone={payload?.zone ?? MALAYSIA_OVERVIEW}
        initialZones={zones}
        initialPins={pins}
      />
    </>
  );
}
