import { ArasAirApp } from "@/components/ArasAirApp";
import { getRepository } from "@/lib/repo";
import { buildSeedData } from "@/lib/seed";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const repo = getRepository();
  const zones = await repo.listZones();
  const defaultZone =
    zones.find((z) => z.slug === "shah-alam-sri-muda") || zones[0];
  if (!defaultZone) {
    const [defaultMap] = buildSeedData().zones;
    return (
      <ArasAirApp
        initialZone={{ ...defaultMap, slug: "", name: "Nearby reports", state: "Malaysia" }}
        initialZones={[]}
        initialPins={[]}
      />
    );
  }
  const payload = await repo.getZonePayload(defaultZone.slug);

  return (
    <ArasAirApp
      initialZone={payload?.zone || defaultZone}
      initialZones={zones}
      initialPins={payload?.pins || []}
    />
  );
}
