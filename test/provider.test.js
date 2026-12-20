import { test } from "node:test";
import assert from "node:assert/strict";
import { walkingDurationSeconds } from "../backend/src/providers/osm.js";

test("walking duration never implies faster than a brisk walk", () => {
  // Public OSRM reported 331 m in 35 s (car speed); a walk is ~4 minutes.
  assert.equal(walkingDurationSeconds(331, 35), 238);
  // A slower provider estimate is kept as-is.
  assert.equal(walkingDurationSeconds(331, 400), 400);
  assert.equal(walkingDurationSeconds(1000, undefined), 720);
});
