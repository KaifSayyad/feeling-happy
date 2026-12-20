// Typed client for the feeling-happy backend. The backend normalises
// provider data, so the UI never sees raw OpenStreetMap shapes.

export interface StoreStatus {
  state: "open" | "closed" | "unknown";
  closesAt: string | null;
  opensAt: string | null;
  opensDayOffset: number | null;
}

export interface Store {
  id: string;
  name: string;
  lat: number;
  lng: number;
  address: string | null;
  openingHours: string | null;
  status: StoreStatus;
  distanceMeters: number;
  bearingDegrees: number;
  url: string | null;
}

export interface StoresResponse {
  stores: Store[];
  radiusMeters: number;
  widened: boolean;
  attribution: string;
}

export interface RouteStep {
  instruction: string;
  distanceMeters: number;
  durationSeconds: number;
}

export interface RouteResponse {
  distanceMeters: number;
  durationSeconds: number;
  steps: RouteStep[];
  attribution: string;
}

export interface Place {
  label: string;
  lat: number;
  lng: number;
}

export class ApiError extends Error {}

async function getJson<T>(path: string): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, { headers: { Accept: "application/json" } });
  } catch {
    throw new ApiError(
      navigator.onLine
        ? "Couldn’t reach the server. Please try again."
        : "You appear to be offline. Reconnect and try again.",
    );
  }
  const body = (await response.json().catch(() => null)) as
    | (T & { error?: { message?: string } })
    | null;
  if (!response.ok || !body) {
    throw new ApiError(body?.error?.message ?? `Request failed (${response.status}). Please try again.`);
  }
  return body;
}

export function fetchStores(lat: number, lng: number): Promise<StoresResponse> {
  const params = new URLSearchParams({
    lat: String(lat),
    lng: String(lng),
    tzOffsetMinutes: String(new Date().getTimezoneOffset()),
  });
  return getJson(`/api/stores?${params}`);
}

export function fetchRoute(
  from: { lat: number; lng: number },
  to: { lat: number; lng: number },
): Promise<RouteResponse> {
  const params = new URLSearchParams({
    lat: String(from.lat),
    lng: String(from.lng),
    destLat: String(to.lat),
    destLng: String(to.lng),
  });
  return getJson(`/api/route?${params}`);
}

export async function fetchPlaces(query: string): Promise<Place[]> {
  const params = new URLSearchParams({ q: query });
  const body = await getJson<{ places: Place[] }>(`/api/geocode?${params}`);
  return body.places;
}
