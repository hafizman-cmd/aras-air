import { ArasAirApp } from "@/components/ArasAirApp";
import { MALAYSIA_OVERVIEW } from "@/lib/constants";
import { getRepository } from "@/lib/repo";
import { isCurrentPublicPin, isRecentlyExpiredPin } from "@/lib/time";

export const dynamic = "force-dynamic";

export default async function HomePage({ searchParams }: {
  searchParams: Promise<{ zone?: string | string[] }>;
}) {
  const repo = getRepository();
  const [zones, { zone }] = await Promise.all([repo.listZones(), searchParams]);
  const requestedZone = zones.find((candidate) => candidate.slug === zone);
  const payload = requestedZone ? await repo.getZonePayload(requestedZone.slug, true) : null;
  const publishedSlugs = new Set(zones.map(({ slug }) => slug));
  const now = Date.now();
  const pins = payload?.pins ?? (await repo.listPins(undefined, true)).filter((pin) =>
    (isCurrentPublicPin(pin, now) || isRecentlyExpiredPin(pin, now)) &&
    (pin.zoneSlug === null || publishedSlugs.has(pin.zoneSlug))
  );

  return (
    <ArasAirApp
      isHome
      initialZone={payload?.zone ?? MALAYSIA_OVERVIEW}
      initialZones={zones}
      initialPins={pins}
      initialReportsAt={payload?.generatedAt ?? new Date(now).toISOString()}
    />
  );
}
