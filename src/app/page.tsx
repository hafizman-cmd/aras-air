import { ArasAirApp } from "@/components/ArasAirApp";
import { getRepository } from "@/lib/repo";
import { isActivePublicPin } from "@/lib/time";
import type { Zone } from "@/lib/types";

export const dynamic = "force-dynamic";

const malaysiaOverview: Zone = {
  id: "",
  slug: "",
  name: "Malaysia overview",
  state: "Malaysia",
  mode: "flash",
  centerLat: 4.2,
  centerLng: 109.5,
  defaultZoom: 4,
  corridorRadiusKm: 0,
  description: "",
  isSeeded: false,
  createdAt: "",
  updatedAt: "",
};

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
    <ArasAirApp
      isHome
      initialZone={payload?.zone ?? malaysiaOverview}
      initialZones={zones}
      initialPins={pins}
    />
  );
}
