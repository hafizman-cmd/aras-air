import type { Zone } from "./types";

export function groupZonesByState<T extends Zone>(zones: T[]) {
  const groups = new Map<string, { state: string; zones: T[] }>();
  for (const zone of zones) {
    const state = zone.state.trim();
    const key = state.toLowerCase();
    const group = groups.get(key);
    if (group) group.zones.push(zone);
    else groups.set(key, { state, zones: [zone] });
  }
  return [...groups.values()]
    .sort((a, b) => a.state.localeCompare(b.state))
    .map((group) => ({ ...group, zones: group.zones.sort((a, b) => a.name.localeCompare(b.name)) }));
}
