// feeling-happy backend: a tiny zero-dependency Node HTTP server.
//
//   GET /api/health
//   GET /api/stores?lat=<n>&lng=<n>[&tzOffsetMinutes=<n>]
//   GET /api/route?lat=<n>&lng=<n>&destLat=<n>&destLng=<n>
//   GET /api/geocode?q=<area name>
//
// Precise coordinates are used for the provider lookup only: they are
// never logged (request logs omit the query string) and never stored.

import { createServer as createHttpServer } from "node:http";
import { fileURLToPath } from "node:url";
import { isValidLatLng } from "../../shared/geo.js";
import { normaliseStores } from "./stores.js";
import { createOsmProvider, ProviderError } from "./providers/osm.js";

export const INITIAL_RADIUS_METERS = 2_000;
export const WIDENED_RADIUS_METERS = 5_000;
export const ATTRIBUTION = "© OpenStreetMap contributors";

class HttpError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function parseLatLng(params, latKey = "lat", lngKey = "lng") {
  const lat = Number(params.get(latKey));
  const lng = Number(params.get(lngKey));
  if (!params.has(latKey) || !params.has(lngKey) || !isValidLatLng(lat, lng)) {
    throw new HttpError(400, "invalid_coordinates", "Valid lat and lng query parameters are required.");
  }
  return { lat, lng };
}

/** "Now" shifted into the user's timezone, for opening-hours evaluation. */
function userLocalNow(params) {
  const offset = Number(params.get("tzOffsetMinutes"));
  if (!params.has("tzOffsetMinutes") || !Number.isFinite(offset) || Math.abs(offset) > 14 * 60) {
    return new Date();
  }
  // getTimezoneOffset() is minutes *behind* UTC; the client sends the same.
  const now = new Date();
  return new Date(now.getTime() + (now.getTimezoneOffset() - offset) * 60_000);
}

function sendJson(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(payload),
    "Cache-Control": "no-store",
  });
  res.end(payload);
}

export function createServer({ provider = createOsmProvider(), logger = console } = {}) {
  // Short-lived in-memory cache of raw provider results, keyed by
  // coordinates rounded to ~100 m. Public Overpass instances are slow and
  // shared; this keeps repeat searches fast without storing anyone's
  // precise location (memory only, 10-minute TTL, never logged).
  const storeCache = new Map();
  async function findStoresCached(origin, radiusMeters) {
    const key = `${origin.lat.toFixed(3)},${origin.lng.toFixed(3)},${radiusMeters}`;
    const hit = storeCache.get(key);
    if (hit && hit.expiresAt > Date.now()) return hit.raw;
    const raw = await provider.findStores({ ...origin, radiusMeters });
    storeCache.set(key, { raw, expiresAt: Date.now() + 10 * 60_000 });
    return raw;
  }

  async function handleStores(params) {
    const origin = parseLatLng(params);
    const now = userLocalNow(params);
    let radiusMeters = INITIAL_RADIUS_METERS;
    let raw = await findStoresCached(origin, radiusMeters);
    let widened = false;
    if (raw.length === 0) {
      radiusMeters = WIDENED_RADIUS_METERS;
      widened = true;
      raw = await findStoresCached(origin, radiusMeters);
    }
    return {
      stores: normaliseStores(raw, origin, now),
      radiusMeters,
      widened,
      attribution: ATTRIBUTION,
    };
  }

  async function handleRoute(params) {
    const from = parseLatLng(params);
    const to = parseLatLng(params, "destLat", "destLng");
    const route = await provider.walkingRoute(from, to);
    return { ...route, attribution: ATTRIBUTION };
  }

  async function handleGeocode(params) {
    const query = (params.get("q") ?? "").trim();
    if (query.length < 2 || query.length > 120) {
      throw new HttpError(400, "invalid_query", "Enter an area or place name (2-120 characters).");
    }
    return { places: await provider.geocode(query), attribution: ATTRIBUTION };
  }

  const routes = {
    "/api/health": async () => ({ ok: true }),
    "/api/stores": handleStores,
    "/api/route": handleRoute,
    "/api/geocode": handleGeocode,
  };

  return createHttpServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    logger.log(`${req.method} ${url.pathname}`); // never log the query string
    try {
      if (req.method !== "GET") {
        throw new HttpError(405, "method_not_allowed", "Only GET is supported.");
      }
      const handler = routes[url.pathname];
      if (!handler) throw new HttpError(404, "not_found", "Unknown endpoint.");
      sendJson(res, 200, await handler(url.searchParams));
    } catch (err) {
      if (err instanceof HttpError || err instanceof ProviderError) {
        sendJson(res, err.status, { error: { code: err.code, message: err.message } });
      } else {
        logger.error("Unhandled error:", err?.message ?? err);
        sendJson(res, 500, {
          error: { code: "internal_error", message: "Something went wrong. Please try again." },
        });
      }
    }
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT ?? 3000);
  createServer().listen(port, () => {
    console.log(`feeling-happy backend listening on port ${port}`);
  });
}
