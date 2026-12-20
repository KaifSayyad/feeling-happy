// Normalise provider results into the one internal store shape and rank
// them: open stores first, then unknown hours, then closed; nearest first
// within each group. At most MAX_STORES are returned.

import { bearingDegrees, distanceMeters } from "../../shared/geo.js";
import { evaluateOpeningHours } from "../../shared/openingHours.js";

export const MAX_STORES = 5;
const STATE_RANK = { open: 0, unknown: 1, closed: 2 };

/**
 * @param rawStores provider-shaped [{id, name, lat, lng, address, openingHours, url}]
 * @param origin {lat, lng} the user's location (used for distance/bearing only)
 * @param now Date in the user's local time, for opening-hours evaluation
 */
export function normaliseStores(rawStores, origin, now = new Date()) {
  const seen = new Set();
  const stores = [];
  for (const raw of rawStores ?? []) {
    if (!raw || !Number.isFinite(raw.lat) || !Number.isFinite(raw.lng)) continue;
    const id = String(raw.id ?? `${raw.lat},${raw.lng}`);
    if (seen.has(id)) continue;
    seen.add(id);
    stores.push({
      id,
      name: (raw.name && String(raw.name).trim()) || "Unnamed liquor store",
      lat: raw.lat,
      lng: raw.lng,
      address: raw.address ?? null,
      openingHours: raw.openingHours ?? null,
      status: evaluateOpeningHours(raw.openingHours, now),
      distanceMeters: Math.round(distanceMeters(origin, raw)),
      bearingDegrees: Math.round(bearingDegrees(origin, raw)),
      url: raw.url ?? null,
    });
  }
  stores.sort(
    (a, b) =>
      STATE_RANK[a.status.state] - STATE_RANK[b.status.state] ||
      a.distanceMeters - b.distanceMeters,
  );
  return stores.slice(0, MAX_STORES);
}
