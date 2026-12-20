import assert from "node:assert/strict";
import { test } from "node:test";
import {
  arrivalState,
  directionCue,
  isPoorAccuracy,
  normalizeDegrees,
  relativeBearing,
  smoothAngle,
} from "../shared/nav.js";

test("relative bearing is signed, shortest-arc, and wraps", () => {
  assert.equal(relativeBearing(90, 90), 0); // straight ahead
  assert.equal(relativeBearing(90, 0), 90); // target east, facing north: right
  assert.equal(relativeBearing(270, 0), -90); // target west: left
  assert.equal(relativeBearing(10, 350), 20); // across the 0/360 wrap
  assert.equal(relativeBearing(350, 10), -20);
  assert.equal(Math.abs(relativeBearing(180, 0)), 180); // behind
  assert.equal(normalizeDegrees(-90), 270);
  assert.equal(normalizeDegrees(720), 0);
});

test("direction cue covers ahead, sides, and behind", () => {
  assert.equal(directionCue(0), "Straight ahead");
  assert.equal(directionCue(20), "Straight ahead");
  assert.equal(directionCue(-20), "Straight ahead");
  assert.equal(directionCue(45), "Bear right");
  assert.equal(directionCue(-45), "Bear left");
  assert.equal(directionCue(90), "Turn right");
  assert.equal(directionCue(-90), "Turn left");
  assert.equal(directionCue(140), "Sharp right — almost behind you");
  assert.equal(directionCue(-140), "Sharp left — almost behind you");
  assert.equal(directionCue(180), "Behind you — turn around");
  assert.equal(directionCue(-175), "Behind you — turn around");
});

test("angle smoothing takes the short way across the wrap", () => {
  // 350 -> 10 should move forward through 0, landing on 0 at alpha 0.5.
  assert.equal(smoothAngle(350, 10, 0.5), 360);
  assert.equal(smoothAngle(10, 350, 0.5), 0);
  assert.equal(smoothAngle(0, 90, 0.5), 45);
  assert.equal(smoothAngle(0, 90, 1), 90);
  assert.equal(smoothAngle(0, 90, 0), 0);
  // Repeated smoothing converges without jittering back across the wrap.
  let angle = 355;
  for (let i = 0; i < 30; i++) angle = smoothAngle(angle, 5, 0.25);
  assert.ok(Math.abs(relativeBearing(angle, 5)) < 0.1, `converged near 5, got ${angle}`);
});

test("arrival only claims exact arrival with a trustworthy fix", () => {
  assert.equal(arrivalState(10, 5), "arrived");
  assert.equal(arrivalState(25, 25), "arrived");
  assert.equal(arrivalState(10, null), "arrived");
  assert.equal(arrivalState(10, 80), "very-close"); // poor fix: don't overclaim
  assert.equal(arrivalState(26, 5), null);
  assert.equal(arrivalState(500, 5), null);
  assert.equal(arrivalState(Number.NaN, 5), null);
});

test("poor GPS accuracy is flagged only when known and large", () => {
  assert.equal(isPoorAccuracy(80), true);
  assert.equal(isPoorAccuracy(50), false);
  assert.equal(isPoorAccuracy(10), false);
  assert.equal(isPoorAccuracy(null), false);
});
