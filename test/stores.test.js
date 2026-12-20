import { test } from "node:test";
import assert from "node:assert/strict";
import { normaliseStores, MAX_STORES } from "../backend/src/stores.js";

const origin = { lat: 19.076, lng: 72.8777 }; // Mumbai (sample coordinate)
const mondayNoon = new Date(2026, 11, 21, 12, 0);
const near = (dLat, extra = {}) => ({ lat: origin.lat + dLat, lng: origin.lng, ...extra });

test("open stores first, then unknown, then closed; nearest within group", () => {
  const stores = normaliseStores(
    [
      near(0.001, { id: "closed-near", name: "Closed Near", openingHours: "Mo off" }),
      near(0.01, { id: "open-far", name: "Open Far", openingHours: "24/7" }),
      near(0.002, { id: "unknown", name: "Unknown Hours" }),
      near(0.005, { id: "open-near", name: "Open Near", openingHours: "Mo-Su 09:00-23:00" }),
    ],
    origin,
    mondayNoon,
  );
  assert.deepEqual(stores.map((s) => s.id), ["open-near", "open-far", "unknown", "closed-near"]);
  assert.equal(stores[0].status.state, "open");
  assert.equal(stores[2].status.state, "unknown");
  assert.ok(stores[0].distanceMeters < stores[1].distanceMeters);
  assert.equal(stores[0].bearingDegrees, 0); // due north
});

test("caps at five, dedupes, drops invalid coordinates, names unnamed stores", () => {
  const raw = Array.from({ length: 8 }, (_, i) =>
    near(0.001 * (i + 1), { id: `s${i}`, name: `Store ${i}`, openingHours: "24/7" }));
  raw.push(near(0.0005, { id: "s0", name: "Duplicate" }));
  raw.push({ id: "bad", name: "No coords", lat: Number.NaN, lng: 0 });
  const stores = normaliseStores(raw, origin, mondayNoon);
  assert.equal(stores.length, MAX_STORES);

  const [unnamed] = normaliseStores([near(0.001, { id: "x" })], origin, mondayNoon);
  assert.equal(unnamed.name, "Unnamed liquor store");
  assert.equal(unnamed.status.state, "unknown");
});
