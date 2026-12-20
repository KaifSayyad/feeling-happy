import { test } from "node:test";
import assert from "node:assert/strict";
import {
  bearingDegrees,
  cardinalDirection,
  distanceMeters,
  formatDistance,
  isValidLatLng,
} from "../shared/geo.js";

test("distanceMeters: known city pair and zero distance", () => {
  // Mumbai CST -> Bandra is roughly 14 km straight-line.
  const d = distanceMeters({ lat: 18.9398, lng: 72.8355 }, { lat: 19.0596, lng: 72.8295 });
  assert.ok(d > 13_000 && d < 14_500, `got ${d}`);
  assert.equal(distanceMeters({ lat: 10, lng: 20 }, { lat: 10, lng: 20 }), 0);
});

test("bearingDegrees: cardinal directions", () => {
  const origin = { lat: 0, lng: 0 };
  assert.equal(Math.round(bearingDegrees(origin, { lat: 1, lng: 0 })), 0); // north
  assert.equal(Math.round(bearingDegrees(origin, { lat: 0, lng: 1 })), 90); // east
  assert.equal(Math.round(bearingDegrees(origin, { lat: -1, lng: 0 })), 180); // south
  assert.equal(Math.round(bearingDegrees(origin, { lat: 0, lng: -1 })), 270); // west
});

test("cardinalDirection and formatDistance", () => {
  assert.equal(cardinalDirection(0), "N");
  assert.equal(cardinalDirection(44), "NE");
  assert.equal(cardinalDirection(359), "N");
  assert.equal(formatDistance(450), "450 m");
  assert.equal(formatDistance(1500), "1.5 km");
  assert.equal(formatDistance(12_400), "12 km");
});

test("isValidLatLng rejects out-of-range and NaN", () => {
  assert.ok(isValidLatLng(19.07, 72.87));
  assert.ok(!isValidLatLng(91, 0));
  assert.ok(!isValidLatLng(0, 181));
  assert.ok(!isValidLatLng(Number.NaN, 0));
});
