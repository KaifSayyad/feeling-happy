import { test } from "node:test";
import assert from "node:assert/strict";
import { evaluateOpeningHours, parseOpeningHours } from "../shared/openingHours.js";

// 2026-12-21 is a Monday; 2026-12-27 is a Sunday.
const mon = (h, m = 0) => new Date(2026, 11, 21, h, m);
const sun = (h, m = 0) => new Date(2026, 11, 27, h, m);

test("24/7 is always open", () => {
  assert.equal(evaluateOpeningHours("24/7", mon(3)).state, "open");
  assert.equal(evaluateOpeningHours("24/7", sun(23, 59)).state, "open");
});

test("day range with open and closed times", () => {
  const hours = "Mo-Sa 09:00-22:00; Su off";
  assert.deepEqual(evaluateOpeningHours(hours, mon(10)), {
    state: "open", closesAt: "22:00", opensAt: null, opensDayOffset: null,
  });
  const beforeOpen = evaluateOpeningHours(hours, mon(8));
  assert.equal(beforeOpen.state, "closed");
  assert.equal(beforeOpen.opensAt, "09:00");
  assert.equal(beforeOpen.opensDayOffset, 0);
  const sunday = evaluateOpeningHours(hours, sun(10));
  assert.equal(sunday.state, "closed");
  assert.equal(sunday.opensAt, "09:00");
  assert.equal(sunday.opensDayOffset, 1); // Monday
});

test("overnight ranges stay open past midnight", () => {
  const hours = "Mo-Su 18:00-02:00";
  assert.equal(evaluateOpeningHours(hours, mon(23)).state, "open");
  const afterMidnight = evaluateOpeningHours(hours, mon(1));
  assert.equal(afterMidnight.state, "open");
  assert.equal(afterMidnight.closesAt, "02:00");
  assert.equal(evaluateOpeningHours(hours, mon(3)).state, "closed");
});

test("split hours and day lists", () => {
  const hours = "Mo,We,Fr 09:00-13:00,17:00-22:00";
  assert.equal(evaluateOpeningHours(hours, mon(12)).state, "open");
  assert.equal(evaluateOpeningHours(hours, mon(15)).state, "closed");
  assert.equal(evaluateOpeningHours(hours, mon(15)).opensAt, "17:00");
  // Tuesday is unspecified, so we must not guess.
  assert.equal(evaluateOpeningHours(hours, new Date(2026, 11, 22, 10)).state, "unknown");
});

test("unparseable or missing hours are unknown, never guessed", () => {
  for (const value of [null, undefined, "", "PH off", "Mo-Fr sunrise-sunset",
    "Jan-Dec 09:00-22:00", "Mo-Sa 09:00+", "whenever", "Mo 09:00-22:00; Mo 10:00-20:00"]) {
    assert.equal(evaluateOpeningHours(value, mon(10)).state, "unknown", String(value));
    assert.equal(parseOpeningHours(value), null, String(value));
  }
});

test("bare time range applies every day", () => {
  assert.equal(evaluateOpeningHours("10:00-23:00", sun(12)).state, "open");
  assert.equal(evaluateOpeningHours("10:00-23:00", sun(9)).state, "closed");
});
