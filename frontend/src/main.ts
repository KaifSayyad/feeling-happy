import "./style.css";
import { bearingDegrees, cardinalDirection, distanceMeters, formatDistance } from "../../shared/geo.js";
import {
  arrivalState,
  directionCue,
  isPoorAccuracy,
  normalizeDegrees,
  relativeBearing,
  smoothAngle,
} from "../../shared/nav.js";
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

const introEl = $<HTMLElement>("intro");
const statusEl = $<HTMLParagraphElement>("status");
const resultsEl = $<HTMLElement>("results");
const storesHeadingEl = $<HTMLHeadingElement>("stores-heading");
const storesNoteEl = $<HTMLParagraphElement>("stores-note");
const storeListEl = $<HTMLOListElement>("store-list");
const areaResultsEl = $<HTMLUListElement>("area-results");

const navEl = $<HTMLElement>("nav");
const navHeadingEl = $<HTMLHeadingElement>("nav-heading");
const navStoreMetaEl = $<HTMLParagraphElement>("nav-store-meta");
const dialEl = $<HTMLDivElement>("dial");
const needleEl = $<HTMLDivElement>("needle");
const navCueEl = $<HTMLParagraphElement>("nav-cue");
const navDistanceEl = $<HTMLParagraphElement>("nav-distance");
const navNoteEl = $<HTMLParagraphElement>("nav-note");
const navLiveEl = $<HTMLParagraphElement>("nav-live");
const enableLocationBtn = $<HTMLButtonElement>("enable-location");
const directionsSummaryEl = $<HTMLParagraphElement>("directions-summary");
const directionsStepsEl = $<HTMLOListElement>("directions-steps");
const directionsLinkEl = $<HTMLAnchorElement>("directions-link");

// --- Search state -----------------------------------------------------------
let origin: LatLng | null = null; // point the store list was searched from
let originIsGps = false; // true when origin came from the device's location
let stores: Store[] = [];

// --- Live-compass state -------------------------------------------------------
let navStore: Store | null = null;
let livePos: LatLng | null = null; // latest watchPosition fix
let liveAccuracy: number | null = null; // metres
let heading: number | null = null; // degrees clockwise from north, if known
let displayedNeedle = 0; // smoothed needle angle (unwrapped, may exceed 360)
let displayedDial = 0; // smoothed dial angle
let watchId: number | null = null;
let orientationListening = false;
let wakeLock: { release: () => Promise<void> } | null = null;
let routeOrigin: LatLng | null = null; // where the current route was fetched from
let routeFetchedAt = 0;
let routeInFlight = false;
let lastAnnounced = "";
let lastAnnouncedAt = 0;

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

function showScreen(screen: "intro" | "results" | "nav"): void {
  introEl.hidden = screen !== "intro";
  resultsEl.hidden = screen !== "results";
  navEl.hidden = screen !== "nav";
  if (screen !== "intro") setStatus("");
  window.scrollTo({ top: 0 });
}

// --- Screen 2: the store list -------------------------------------------------

function renderStoreList(): void {
  storeListEl.replaceChildren(
    ...stores.map((store, index) => {
      const item = document.createElement("li");
      const card = document.createElement("button");
      card.type = "button";
      card.className = "store-card";
      card.setAttribute(
        "aria-label",
        `${store.name}, ${formatDistance(store.distanceMeters)} away, ${statusLabel(store)}. ` +
          "Tap to open the live compass.",
      );

      const main = document.createElement("span");
      main.className = "store-main";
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
      main.append(title, meta, pill);

      const chevron = document.createElement("span");
      chevron.className = "store-chevron";
      chevron.setAttribute("aria-hidden", "true");
      chevron.textContent = "›";

      card.append(main, chevron);
      card.addEventListener("click", () => openNav(store));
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

async function searchFrom(point: LatLng, label: string, isGps: boolean): Promise<void> {
  origin = point;
  originIsGps = isGps;
  setStatus(`Looking for liquor stores near ${label}…`);
  try {
    const result = await fetchStores(point.lat, point.lng);
    stores = result.stores;

    if (stores.length === 0) {
      showScreen("intro");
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
    renderStoreList();
    showScreen("results");
    storesHeadingEl.focus({ preventScroll: true });
  } catch (err) {
    showScreen("intro");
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
        true,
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
      await searchFrom(places[0], places[0].label, false);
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
          void searchFrom(place, place.label, false);
        });
        li.append(button);
        return li;
      }),
    );
  } catch (err) {
    setStatus(err instanceof ApiError ? err.message : "Area search failed. Please try again.");
  }
}

// --- Screen 3: live GPS compass ------------------------------------------------

interface OrientationEventWithCompass extends DeviceOrientationEvent {
  webkitCompassHeading?: number;
}

function currentPoint(): LatLng | null {
  return livePos ?? origin;
}

function announce(message: string, force = false): void {
  const now = Date.now();
  // Throttle screen-reader updates: at most every 10s, and only on change.
  if (!force && (message === lastAnnounced || now - lastAnnouncedAt < 10_000)) return;
  lastAnnounced = message;
  lastAnnouncedAt = now;
  navLiveEl.textContent = message;
}

/** Recompute needle, cue, and remaining distance from the latest fix/heading. */
function updateNav(): void {
  if (!navStore) return;
  const point = currentPoint();
  if (!point) return;

  const bearing = bearingDegrees(point, navStore);
  const remaining = distanceMeters(point, navStore);
  const arrival = arrivalState(remaining, livePos ? liveAccuracy : null);

  // Needle points at the store relative to the way the phone faces;
  // without heading data the dial is north-up and the needle shows the
  // absolute bearing. Smooth along the shortest arc to avoid jitter.
  const targetNeedle = heading === null ? bearing : relativeBearing(bearing, heading);
  displayedNeedle = smoothAngle(displayedNeedle, targetNeedle, 0.35);
  displayedDial = smoothAngle(displayedDial, heading === null ? 0 : -heading, 0.35);
  needleEl.style.transform = `rotate(${displayedNeedle}deg)`;
  dialEl.style.transform = `rotate(${displayedDial}deg)`;

  if (arrival === "arrived") {
    navCueEl.textContent = "🎉 You’ve arrived";
    navDistanceEl.textContent = `${navStore.name} should be right here.`;
    announce(`You’ve arrived at ${navStore.name}.`, true);
    return;
  }
  if (arrival === "very-close") {
    navCueEl.textContent = "You’re very close";
    navDistanceEl.textContent =
      `About ${formatDistance(remaining)} away (straight-line) — GPS accuracy is low, so look around.`;
    announce(`You’re very close to ${navStore.name}, about ${formatDistance(remaining)} away.`);
    return;
  }

  const cue =
    heading === null
      ? `Head ${cardinalDirection(bearing)}`
      : directionCue(relativeBearing(bearing, heading));
  navCueEl.textContent = cue;
  navDistanceEl.textContent =
    `${formatDistance(remaining)} away (straight-line, updates as you walk)`;
  announce(`${cue}. ${formatDistance(remaining)} to ${navStore.name}.`);
}

function setNavNote(): void {
  const notes: string[] = [];
  if (livePos) {
    notes.push("Live GPS on — the needle and distance update as you walk.");
    if (isPoorAccuracy(liveAccuracy)) {
      notes.push(`GPS accuracy is low (about ±${Math.round(liveAccuracy ?? 0)} m), so the needle may wander.`);
    }
  } else if (originIsGps) {
    notes.push("Waiting for a live GPS fix…");
  } else {
    notes.push(
      "Showing the direction from the area you searched. Enable live GPS and the compass " +
        "will follow you as you walk.",
    );
  }
  if (heading === null) {
    notes.push("No compass heading from this device — north is up on the dial.");
  } else {
    notes.push("Hold the phone flat, pointing the way you’re walking.");
  }
  navNoteEl.textContent = notes.join(" ");
  enableLocationBtn.hidden = livePos !== null || watchId !== null;
}

async function loadRoute(from: LatLng): Promise<void> {
  if (!navStore || routeInFlight) return;
  const store = navStore;
  routeInFlight = true;
  routeOrigin = from;
  routeFetchedAt = Date.now();
  directionsLinkEl.href =
    "https://www.openstreetmap.org/directions?engine=fossgis_osrm_foot&route=" +
    `${from.lat},${from.lng};${store.lat},${store.lng}`;
  try {
    const route = await fetchRoute(from, store);
    if (navStore !== store) return;
    const minutes = Math.max(1, Math.round(route.durationSeconds / 60));
    directionsSummaryEl.textContent =
      `Walking route: ${formatDistance(route.distanceMeters)} · about ${minutes} min to ${store.name}. ` +
      "The big distance above is straight-line; this route follows streets.";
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
    if (navStore !== store) return;
    directionsSummaryEl.textContent =
      err instanceof ApiError
        ? `${err.message} The compass above still points the way, and you can open the route in OpenStreetMap below.`
        : "Directions are unavailable right now. The compass above still points the way.";
    directionsStepsEl.replaceChildren();
  } finally {
    routeInFlight = false;
  }
}

/** Refresh the walking route if the user has moved well away from its start. */
function maybeRefreshRoute(): void {
  if (!livePos || !routeOrigin || routeInFlight) return;
  const moved = distanceMeters(routeOrigin, livePos);
  if (moved > 150 && Date.now() - routeFetchedAt > 30_000) {
    void loadRoute(livePos);
  }
}

function startWatch(): void {
  if (watchId !== null || !("geolocation" in navigator)) {
    if (!("geolocation" in navigator)) {
      navNoteEl.textContent =
        "This browser doesn’t support live GPS, so the compass shows the direction from " +
        "the area you searched and won’t follow you as you walk.";
      enableLocationBtn.hidden = true;
    }
    return;
  }
  watchId = navigator.geolocation.watchPosition(
    (position) => {
      livePos = { lat: position.coords.latitude, lng: position.coords.longitude };
      liveAccuracy = position.coords.accuracy ?? null;
      updateNav();
      setNavNote();
      maybeRefreshRoute();
    },
    (error) => {
      stopWatch();
      navNoteEl.textContent =
        error.code === error.PERMISSION_DENIED
          ? "Live GPS needs location permission. Allow location in your browser settings, then tap “Enable live GPS”. " +
            "Until then the compass shows the direction from where you searched."
          : "Live GPS couldn’t get a fix. The compass shows the direction from where you searched — " +
            "tap “Enable live GPS” to try again.";
      enableLocationBtn.hidden = false;
    },
    { enableHighAccuracy: true, timeout: 20_000, maximumAge: 1_000 },
  );
  setNavNote();
}

function stopWatch(): void {
  if (watchId !== null && "geolocation" in navigator) {
    navigator.geolocation.clearWatch(watchId);
  }
  watchId = null;
}

function onOrientation(event: DeviceOrientationEvent): void {
  const compassHeading = (event as OrientationEventWithCompass).webkitCompassHeading;
  let next: number | null = null;
  if (typeof compassHeading === "number" && Number.isFinite(compassHeading)) {
    next = compassHeading;
  } else if (event.alpha !== null && event.absolute) {
    next = (360 - event.alpha) % 360;
  }
  if (next === null) return; // relative-only orientation can't give a true heading
  const first = heading === null;
  heading = normalizeDegrees(next);
  if (first) setNavNote();
  updateNav();
}

function startOrientation(): void {
  if (orientationListening) return;
  const ctor = window.DeviceOrientationEvent as
    | (typeof DeviceOrientationEvent & { requestPermission?: () => Promise<string> })
    | undefined;
  if (!ctor) {
    setNavNote();
    return;
  }
  const listen = () => {
    orientationListening = true;
    window.addEventListener("deviceorientationabsolute", onOrientation);
    window.addEventListener("deviceorientation", onOrientation);
  };
  try {
    // iOS Safari: requestPermission must be called from the tap gesture,
    // so this runs synchronously inside the store-tap handler chain.
    if (typeof ctor.requestPermission === "function") {
      void ctor
        .requestPermission()
        .then((permission) => {
          if (permission === "granted") listen();
          else setNavNote();
        })
        .catch(() => setNavNote());
    } else {
      listen();
    }
  } catch {
    setNavNote();
  }
}

function stopOrientation(): void {
  if (!orientationListening) return;
  orientationListening = false;
  window.removeEventListener("deviceorientationabsolute", onOrientation);
  window.removeEventListener("deviceorientation", onOrientation);
}

async function acquireWakeLock(): Promise<void> {
  try {
    const nav = navigator as Navigator & {
      wakeLock?: { request: (type: "screen") => Promise<{ release: () => Promise<void> }> };
    };
    wakeLock = (await nav.wakeLock?.request("screen")) ?? null;
  } catch {
    wakeLock = null; // best-effort only
  }
}

function releaseWakeLock(): void {
  void wakeLock?.release().catch(() => undefined);
  wakeLock = null;
}

function openNav(store: Store): void {
  navStore = store;
  livePos = null;
  liveAccuracy = null;
  heading = null;
  lastAnnounced = "";
  lastAnnouncedAt = 0;
  routeOrigin = null;

  navHeadingEl.textContent = store.name;
  navStoreMetaEl.replaceChildren();
  const pill = document.createElement("span");
  pill.className = `pill pill-${store.status.state}`;
  pill.textContent = statusLabel(store);
  navStoreMetaEl.append(pill);
  if (store.address) navStoreMetaEl.append(document.createTextNode(` ${store.address}`));

  // Start the needle already aimed from the search point, no swing-in.
  const point = currentPoint();
  if (point) displayedNeedle = bearingDegrees(point, store);
  displayedDial = 0;

  showScreen("nav");
  navHeadingEl.focus({ preventScroll: true });
  navCueEl.textContent = "Finding your direction…";
  directionsSummaryEl.textContent = `Walking to ${store.name}…`;
  directionsStepsEl.replaceChildren();

  startOrientation(); // inside the tap gesture for iOS permission
  if (originIsGps) startWatch();
  void acquireWakeLock();
  updateNav();
  setNavNote();
  if (point) void loadRoute(point);
  announce(
    `Live compass to ${store.name}. ${formatDistance(store.distanceMeters)} away.`,
    true,
  );
}

function closeNav(): void {
  stopWatch();
  stopOrientation();
  releaseWakeLock();
  navStore = null;
  livePos = null;
  heading = null;
  showScreen("results");
  storesHeadingEl.focus({ preventScroll: true });
}

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") {
    releaseWakeLock();
  } else if (navStore) {
    void acquireWakeLock();
  }
});

$<HTMLButtonElement>("locate").addEventListener("click", useMyLocation);
$<HTMLButtonElement>("search-again").addEventListener("click", () => showScreen("intro"));
$<HTMLButtonElement>("nav-back").addEventListener("click", closeNav);
enableLocationBtn.addEventListener("click", () => {
  startWatch();
  setNavNote();
});
$<HTMLFormElement>("area-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const query = $<HTMLInputElement>("area-input").value.trim();
  if (query.length >= 2) void searchArea(query);
});
window.addEventListener("offline", () => {
  if (!navStore) setStatus("You’re offline. Reconnect to search for stores.");
});
