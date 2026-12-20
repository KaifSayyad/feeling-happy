// OpenStreetMap provider: Overpass for nearby liquor stores, OSRM for
// walking routes, Nominatim for manual area search. Keyless; endpoints are
// env-configurable so they can be self-hosted later. This module is the
// only place that knows about OSM — swapping to Google Places later means
// writing a sibling provider with the same three methods:
//
//   findStores({lat, lng, radiusMeters}) -> raw store list (see stores.js)
//   walkingRoute(from, to)               -> {distanceMeters, durationSeconds, steps[]}
//   geocode(query)                       -> [{label, lat, lng}]

const USER_AGENT = "feeling-happy/0.1 (liquor-store compass; contact via GitHub KaifSayyad/feeling-happy)";

export class ProviderError extends Error {
  constructor(message, { status = 502, code = "provider_error" } = {}) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function fetchJson(url, { timeoutMs = 10_000, ...init } = {}) {
  let response;
  try {
    response = await fetch(url, {
      ...init,
      headers: { "User-Agent": USER_AGENT, Accept: "application/json", ...(init.headers ?? {}) },
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    if (err?.name === "TimeoutError" || err?.name === "AbortError") {
      throw new ProviderError("The maps provider took too long to respond. Please try again.", {
        status: 504,
        code: "provider_timeout",
      });
    }
    throw new ProviderError("Could not reach the maps provider. Check your connection and try again.");
  }
  if (response.status === 429) {
    throw new ProviderError("The maps provider is rate-limiting us right now. Please wait a moment and retry.", {
      status: 503,
      code: "provider_rate_limited",
    });
  }
  if (!response.ok) {
    throw new ProviderError(`The maps provider returned an error (${response.status}). Please try again.`);
  }
  try {
    return await response.json();
  } catch {
    throw new ProviderError("The maps provider returned an unreadable response. Please try again.");
  }
}

function buildOverpassQuery({ lat, lng, radiusMeters }) {
  const around = `(around:${Math.round(radiusMeters)},${lat},${lng})`;
  // shop=alcohol/wine/beverages is the canonical tagging; the name match
  // catches locally-named shops (e.g. "wine shop" in India) tagged with a
  // generic shop type. Bars/pubs are deliberately excluded.
  return [
    "[out:json][timeout:20];",
    "(",
    `  nwr["shop"="alcohol"]${around};`,
    `  nwr["shop"="wine"]${around};`,
    `  nwr["shop"="beverages"]${around};`,
    `  nwr["shop"]["name"~"liquor|wine shop|wines and spirits|wines & spirits|off licence|off license",i]${around};`,
    ");",
    "out center tags;",
  ].join("\n");
}

function elementToStore(element) {
  const tags = element.tags ?? {};
  const lat = element.lat ?? element.center?.lat;
  const lng = element.lon ?? element.center?.lon;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  const addressParts = [
    tags["addr:housenumber"] && tags["addr:street"]
      ? `${tags["addr:housenumber"]} ${tags["addr:street"]}`
      : tags["addr:street"],
    tags["addr:suburb"] ?? tags["addr:neighbourhood"],
    tags["addr:city"],
  ].filter(Boolean);
  return {
    id: `osm:${element.type}/${element.id}`,
    name: tags.name ?? null,
    lat,
    lng,
    address: addressParts.length ? addressParts.join(", ") : null,
    openingHours: tags.opening_hours ?? null,
    url: `https://www.openstreetmap.org/${element.type}/${element.id}`,
  };
}

/**
 * Walking duration in seconds. The public OSRM demo server's "foot"
 * profile can report car-like speeds, so never claim faster than a brisk
 * 5 km/h walk.
 */
export function walkingDurationSeconds(distanceMeters, providerSeconds) {
  const atBriskWalk = distanceMeters / (5_000 / 3_600);
  return Math.round(Math.max(providerSeconds ?? 0, atBriskWalk));
}

function stepInstruction(step) {
  const { type, modifier } = step.maneuver ?? {};
  const road = step.name ? ` onto ${step.name}` : "";
  const direction = modifier ? ` ${modifier.replace(/-/g, " ")}` : "";
  switch (type) {
    case "depart":
      return `Head out${direction}${road}`;
    case "arrive":
      return "Arrive at the store";
    case "turn":
    case "end of road":
      return `Turn${direction}${road}`;
    case "continue":
    case "new name":
      return `Continue${road}`;
    case "roundabout":
    case "rotary":
      return `Take the roundabout${road}`;
    case "fork":
      return `Keep${direction} at the fork${road}`;
    case "merge":
      return `Merge${direction}${road}`;
    default:
      return step.name ? `Continue on ${step.name}` : "Continue";
  }
}

export function createOsmProvider({
  // Public Overpass instances are shared and occasionally overloaded, so
  // fall back to a mirror before giving up. OVERPASS_URL pins one endpoint.
  overpassUrls = process.env.OVERPASS_URL
    ? [process.env.OVERPASS_URL]
    : [
        "https://overpass-api.de/api/interpreter",
        "https://overpass.private.coffee/api/interpreter",
      ],
  osrmUrl = process.env.OSRM_URL ?? "https://router.project-osrm.org",
  nominatimUrl = process.env.NOMINATIM_URL ?? "https://nominatim.openstreetmap.org",
} = {}) {
  return {
    name: "openstreetmap",

    async findStores({ lat, lng, radiusMeters }) {
      const query = buildOverpassQuery({ lat, lng, radiusMeters });
      let lastError;
      for (const url of overpassUrls) {
        try {
          const data = await fetchJson(url, {
            method: "POST",
            headers: { "Content-Type": "application/x-www-form-urlencoded" },
            body: new URLSearchParams({ data: query }),
            timeoutMs: 25_000,
          });
          return (data.elements ?? []).map(elementToStore).filter(Boolean);
        } catch (err) {
          lastError = err;
          if (err?.code === "provider_rate_limited") break;
        }
      }
      throw lastError;
    },

    async walkingRoute(from, to) {
      const coords = `${from.lng},${from.lat};${to.lng},${to.lat}`;
      const url = `${osrmUrl}/route/v1/foot/${coords}?overview=false&steps=true`;
      const data = await fetchJson(url, { timeoutMs: 10_000 });
      const route = data.routes?.[0];
      if (data.code !== "Ok" || !route) {
        throw new ProviderError("No walking route could be found to that store.", {
          status: 404,
          code: "route_not_found",
        });
      }
      const steps = (route.legs ?? []).flatMap((leg) =>
        (leg.steps ?? []).map((step) => ({
          instruction: stepInstruction(step),
          distanceMeters: Math.round(step.distance ?? 0),
          durationSeconds: Math.round(step.duration ?? 0),
        })),
      );
      return {
        distanceMeters: Math.round(route.distance),
        durationSeconds: walkingDurationSeconds(route.distance, route.duration),
        steps,
      };
    },

    async geocode(query) {
      const params = new URLSearchParams({ q: query, format: "jsonv2", limit: "5" });
      const data = await fetchJson(`${nominatimUrl}/search?${params}`, { timeoutMs: 10_000 });
      return (Array.isArray(data) ? data : [])
        .map((place) => ({
          label: place.display_name,
          lat: Number(place.lat),
          lng: Number(place.lon),
        }))
        .filter((place) => Number.isFinite(place.lat) && Number.isFinite(place.lng));
    },
  };
}
