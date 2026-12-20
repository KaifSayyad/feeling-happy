import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "../backend/src/server.js";
import { ProviderError } from "../backend/src/providers/osm.js";

// Mocked provider: no network calls in tests.
const calls = [];
const provider = {
  async findStores({ radiusMeters }) {
    calls.push(radiusMeters);
    if (radiusMeters < 5000) return []; // force the widen-once path
    return [{
      id: "osm:node/1", name: "Test Wine Shop", lat: 19.08, lng: 72.88,
      address: null, openingHours: "24/7", url: "https://www.openstreetmap.org/node/1",
    }];
  },
  async walkingRoute() {
    return { distanceMeters: 800, durationSeconds: 600, steps: [{ instruction: "Head out", distanceMeters: 800, durationSeconds: 600 }] };
  },
  async geocode(query) {
    if (query === "nowhere") return [];
    return [{ label: "Bandra West, Mumbai", lat: 19.0596, lng: 72.8295 }];
  },
};

let server;
let base;
before(async () => {
  server = createServer({ provider, logger: { log() {}, error() {} } });
  await new Promise((resolve) => server.listen(0, resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

test("GET /api/stores widens the radius once when nothing is found", async () => {
  const res = await fetch(`${base}/api/stores?lat=19.076&lng=72.8777`);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.deepEqual(calls, [2000, 5000]);
  assert.equal(body.widened, true);
  assert.equal(body.radiusMeters, 5000);
  assert.equal(body.stores.length, 1);
  assert.equal(body.stores[0].status.state, "open");
});

test("invalid coordinates and queries are rejected honestly", async () => {
  for (const path of ["/api/stores?lat=999&lng=0", "/api/stores", "/api/route?lat=1&lng=2",
    "/api/geocode?q=x", "/api/nope"]) {
    const res = await fetch(`${base}${path}`);
    assert.ok(res.status >= 400, path);
    const body = await res.json();
    assert.ok(body.error?.message, path);
  }
});

test("route and geocode happy paths", async () => {
  const route = await (await fetch(`${base}/api/route?lat=19.076&lng=72.8777&destLat=19.08&destLng=72.88`)).json();
  assert.equal(route.distanceMeters, 800);
  assert.equal(route.steps.length, 1);
  const geo = await (await fetch(`${base}/api/geocode?q=Bandra`)).json();
  assert.equal(geo.places[0].label, "Bandra West, Mumbai");
});

test("provider failures surface as typed errors, not crashes", async () => {
  const failing = createServer({
    provider: { async findStores() { throw new ProviderError("Rate limited", { status: 503, code: "provider_rate_limited" }); } },
    logger: { log() {}, error() {} },
  });
  await new Promise((resolve) => failing.listen(0, resolve));
  try {
    const res = await fetch(`http://127.0.0.1:${failing.address().port}/api/stores?lat=1&lng=2`);
    assert.equal(res.status, 503);
    assert.equal((await res.json()).error.code, "provider_rate_limited");
  } finally {
    failing.close();
  }
});
