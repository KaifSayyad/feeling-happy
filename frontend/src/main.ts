import "./style.css";
import { cardinalDirection, formatDistance } from "../../shared/geo.js";
import {
  ApiError,
  fetchPlaces,
  fetchRoute,
  fetchStores,
  type Place,
  type Store,
} from "./api.js";

interface LatLng {
  lat: number;
  lng: number;
}

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const statusEl = $<HTMLParagraphElement>("status");
const resultsEl = $<HTMLElement>("results");
const dialEl = $<HTMLDivElement>("dial");
const needleEl = $<HTMLDivElement>("needle");
const markersEl = $<HTMLDivElement>("markers");
const compassNoteEl = $<HTMLParagraphElement>("compass-note");
const enableCompassBtn = $<HTMLButtonElement>("enable-compass");
const storesNoteEl = $<HTMLParagraphElement>("stores-note");
const storeListEl = $<HTMLOListElement>("store-list");
const directionsEl = $<HTMLElement>("directions");
const directionsSummaryEl = $<HTMLParagraphElement>("directions-summary");
const directionsStepsEl = $<HTMLOListElement>("directions-steps");
const directionsLinkEl = $<HTMLAnchorElement>("directions-link");
const areaResultsEl = $<HTMLUListElement>("area-results");

let origin: LatLng | null = null;
let stores: Store[] = [];
let selectedId: string | null = null;
let heading: number | null = null; // degrees clockwise from north, if known

function setStatus(message: string): void {
  statusEl.textContent = message;
}

function statusLabel(store: Store): string {
  const { state, closesAt, opensAt, opensDayOffset } = store.status;
  if (state === "open") return closesAt ? `Open · closes ${closesAt}` : "Open now";
  if (state === "closed") {
    if (!opensAt) return "Closed";
    const when = opensDayOffset === 0 ? `today ${opensAt}` : opensDayOffset === 1 ? `tomorrow ${opensAt}` : `in ${opensDayOffset} days ${opensAt}`;
    return `Closed · opens ${when}`;
  }
  return "Hours unknown";
}

function selectedStore(): Store | undefined {
  return stores.find((s) => s.id === selectedId);
}

/** Re-aim dial, needle, and markers for the current heading/selection. */
function aimCompass(): void {
  const h = heading ?? 0;
  dialEl.style.transform = `rotate(${-h}deg)`;
  const selected = selectedStore();
  needleEl.style.transform = `rotate(${(selected?.bearingDegrees ?? 0) - h}deg)`;
  needleEl.style.opacity = selected ? "1" : "0.25";
  markersEl.querySelectorAll<HTMLButtonElement>(".marker").forEach((marker) => {
    const bearing = Number(marker.dataset.bearing ?? 0);
    const angle = bearing - h;
    marker.style.transform =
      `translate(-50%, -50%) rotate(${angle}deg) translateY(calc(var(--marker-radius) * -1)) rotate(${-angle}deg)`;
  });
}

function renderMarkers(): void {
  markersEl.replaceChildren(
    ...stores.map((store, index) => {
      const marker = document.createElement("button");
      marker.type = "button";
      marker.className = "marker" + (store.id === selectedId ? " selected" : "");
      marker.dataset.bearing = String(store.bearingDegrees);
      marker.textContent = String(index + 1);
      marker.setAttribute(
        "aria-label",
        `Select ${store.name}, ${formatDistance(store.distanceMeters)} ${cardinalDirection(store.bearingDegrees)}, ${statusLabel(store)}`,
      );
      marker.setAttribute("aria-pressed", String(store.id === selectedId));
      marker.addEventListener("click", () => void selectStore(store.id));
      return marker;
    }),
  );
}

function renderStoreList(): void {
  storeListEl.replaceChildren(
    ...stores.map((store, index) => {
      const item = document.createElement("li");
      const card = document.createElement("button");
      card.type = "button";
      card.className = "store-card" + (store.id === selectedId ? " selected" : "");
      card.setAttribute("aria-pressed", String(store.id === selectedId));

      const title = document.createElement("span");
      title.className = "store-title";
      title.textContent = `${index + 1}. ${store.name}`;

      const meta = document.createElement("span");
      meta.className = "store-meta";
      meta.textContent =
        `${formatDistance(store.distanceMeters)} · ${cardinalDirection(store.bearingDegrees)}` +
        (store.address ? ` · ${store.address}` : "");

      const pill = document.createElement("span");
      pill.className = `pill pill-${store.status.state}`;
      pill.textContent = statusLabel(store);

      card.append(title, meta, pill);
      card.addEventListener("click", () => void selectStore(store.id));
      item.append(card);

      if (store.url) {
        const link = document.createElement("a");
        link.href = store.url;
        link.target = "_blank";
        link.rel = "noopener";
        link.className = "store-link";
        link.textContent = "View on OpenStreetMap";
        item.append(link);
      }
      return item;
    }),
  );
}

async function selectStore(id: string): Promise<void> {
  selectedId = id;
  renderMarkers();
  renderStoreList();
  aimCompass();
  const store = selectedStore();
  if (!store || !origin) return;

  directionsEl.hidden = false;
  directionsSummaryEl.textContent = `Walking to ${store.name}…`;
  directionsStepsEl.replaceChildren();
  directionsLinkEl.href =
    "https://www.openstreetmap.org/directions?engine=fossgis_osrm_foot&route=" +
    `${origin.lat},${origin.lng};${store.lat},${store.lng}`;

  try {
    const route = await fetchRoute(origin, store);
    if (selectedId !== id) return; // user picked another store meanwhile
    const minutes = Math.max(1, Math.round(route.durationSeconds / 60));
    directionsSummaryEl.textContent =
      `${formatDistance(route.distanceMeters)} · about ${minutes} min walk to ${store.name}.`;
    directionsStepsEl.replaceChildren(
      ...route.steps.map((step) => {
        const li = document.createElement("li");
        li.textContent =
          step.distanceMeters > 0
            ? `${step.instruction} (${formatDistance(step.distanceMeters)})`
            : step.instruction;
        return li;
      }),
    );
  } catch (err) {
    if (selectedId !== id) return;
    directionsSummaryEl.textContent =
      err instanceof ApiError
        ? `${err.message} You can still open the route in OpenStreetMap below.`
        : "Directions are unavailable right now. You can still open the route in OpenStreetMap below.";
  }
}

async function searchFrom(point: LatLng, label: string): Promise<void> {
  origin = point;
  setStatus(`Looking for liquor stores near ${label}…`);
  resultsEl.hidden = true;
  try {
    const result = await fetchStores(point.lat, point.lng);
    stores = result.stores;
    selectedId = stores[0]?.id ?? null;

    if (stores.length === 0) {
      setStatus(
        `No liquor stores found within ${formatDistance(result.radiusMeters)} of ${label}. ` +
          "OpenStreetMap coverage can be patchy — try searching a nearby area instead.",
      );
      return;
    }

    const allClosed = stores.every((s) => s.status.state === "closed");
    storesNoteEl.textContent =
      `Found ${stores.length} store${stores.length === 1 ? "" : "s"} within ` +
      `${formatDistance(result.radiusMeters)}${result.widened ? " (search widened — nothing closer)" : ""}, ` +
      "open stores first, then nearest." +
      (allClosed ? " All of them appear to be closed right now." : "");
    setStatus(allClosed ? "All nearby stores appear closed right now." : "");
    resultsEl.hidden = false;
    renderMarkers();
    renderStoreList();
    aimCompass();
    if (selectedId) await selectStore(selectedId);
  } catch (err) {
    setStatus(err instanceof ApiError ? err.message : "Something went wrong. Please try again.");
  }
}

function useMyLocation(): void {
  if (!("geolocation" in navigator)) {
    setStatus("This browser doesn’t support location. Search an area instead.");
    return;
  }
  setStatus("Waiting for your location…");
  navigator.geolocation.getCurrentPosition(
    (position) => {
      void searchFrom(
        { lat: position.coords.latitude, lng: position.coords.longitude },
        "you",
      );
    },
    (error) => {
      setStatus(
        error.code === error.PERMISSION_DENIED
          ? "Location permission was denied — no problem. Search an area instead, or allow location in your browser settings and try again."
          : "Your location couldn’t be determined. Search an area instead, or try again.",
      );
    },
    { enableHighAccuracy: false, timeout: 15_000, maximumAge: 60_000 },
  );
}

async function searchArea(query: string): Promise<void> {
  setStatus(`Searching for “${query}”…`);
  areaResultsEl.replaceChildren();
  try {
    const places = await fetchPlaces(query);
    if (places.length === 0) {
      setStatus(`No place found for “${query}”. Try a neighbourhood or city name.`);
      return;
    }
    if (places.length === 1 && places[0]) {
      await searchFrom(places[0], places[0].label);
      return;
    }
    setStatus("Which area did you mean?");
    areaResultsEl.replaceChildren(
      ...places.map((place: Place) => {
        const li = document.createElement("li");
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = place.label;
        button.addEventListener("click", () => {
          areaResultsEl.replaceChildren();
          void searchFrom(place, place.label);
        });
        li.append(button);
        return li;
      }),
    );
  } catch (err) {
    setStatus(err instanceof ApiError ? err.message : "Area search failed. Please try again.");
  }
}

// --- Live compass heading -------------------------------------------------
interface OrientationEventWithCompass extends DeviceOrientationEvent {
  webkitCompassHeading?: number;
}

function onOrientation(event: DeviceOrientationEvent): void {
  const compassHeading = (event as OrientationEventWithCompass).webkitCompassHeading;
  if (typeof compassHeading === "number" && Number.isFinite(compassHeading)) {
    heading = compassHeading;
  } else if (event.alpha !== null && event.absolute) {
    heading = (360 - event.alpha) % 360;
  } else {
    return; // relative-only orientation can't give a true heading
  }
  compassNoteEl.textContent = "Live compass on — the needle points the way to walk.";
  enableCompassBtn.hidden = true;
  aimCompass();
}

async function enableCompass(): Promise<void> {
  const ctor = window.DeviceOrientationEvent as
    | (typeof DeviceOrientationEvent & { requestPermission?: () => Promise<string> })
    | undefined;
  if (!ctor) {
    compassNoteEl.textContent = "This device has no compass sensor — north is up on the dial.";
    enableCompassBtn.hidden = true;
    return;
  }
  try {
    // iOS Safari requires a user-gesture permission request.
    if (typeof ctor.requestPermission === "function") {
      const permission = await ctor.requestPermission();
      if (permission !== "granted") {
        compassNoteEl.textContent =
          "Compass permission wasn’t granted — north is up on the dial, and the list still works.";
        enableCompassBtn.hidden = true;
        return;
      }
    }
    window.addEventListener("deviceorientationabsolute", onOrientation);
    window.addEventListener("deviceorientation", onOrientation);
    compassNoteEl.textContent = "Listening for compass heading… move the phone a little if nothing changes.";
  } catch {
    compassNoteEl.textContent = "The live compass couldn’t be started — north is up on the dial.";
    enableCompassBtn.hidden = true;
  }
}

if ("DeviceOrientationEvent" in window) {
  enableCompassBtn.hidden = false;
  enableCompassBtn.addEventListener("click", () => void enableCompass());
} else {
  compassNoteEl.textContent = "This device has no compass sensor — north is up on the dial.";
}

$<HTMLButtonElement>("locate").addEventListener("click", useMyLocation);
$<HTMLFormElement>("area-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const query = $<HTMLInputElement>("area-input").value.trim();
  if (query.length >= 2) void searchArea(query);
});
window.addEventListener("offline", () =>
  setStatus("You’re offline. Reconnect to search for stores."),
);
