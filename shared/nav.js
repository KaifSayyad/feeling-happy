// Pure navigation helpers for the live compass screen, shared by the
// frontend and tests. Angles are degrees clockwise from north unless
// stated otherwise.

/** Normalise an angle to 0-360. */
export function normalizeDegrees(angle) {
  return ((angle % 360) + 360) % 360;
}

/**
 * Bearing to the target relative to the way the phone is facing,
 * in -180..180. Negative = target is to the left, positive = right,
 * 0 = straight ahead, ±180 = directly behind.
 */
export function relativeBearing(bearing, heading) {
  const diff = normalizeDegrees(bearing - heading);
  return diff > 180 ? diff - 360 : diff;
}

/** Plain-language cue for a relative bearing (-180..180). */
export function directionCue(relative) {
  const abs = Math.abs(relative);
  if (abs <= 20) return "Straight ahead";
  if (abs >= 160) return "Behind you — turn around";
  const side = relative > 0 ? "right" : "left";
  if (abs <= 65) return `Bear ${side}`;
  if (abs <= 115) return `Turn ${side}`;
  return `Sharp ${side} — almost behind you`;
}

/**
 * Move `current` a fraction `alpha` (0-1) of the way toward `target`
 * along the shortest arc, so smoothing across the 0/360 wrap takes the
 * short way (350 -> 10 passes through 0, not backwards through 180).
 * The result is deliberately not normalised: a continuously rotating
 * needle should keep accumulating angle instead of snapping back.
 */
export function smoothAngle(current, target, alpha) {
  const delta = relativeBearing(target, current);
  return current + delta * Math.min(1, Math.max(0, alpha));
}

export const ARRIVAL_RADIUS_M = 25;

/**
 * Arrival state for a remaining distance and GPS accuracy (metres,
 * may be null). Within the arrival radius we only claim "arrived"
 * when the fix is accurate enough to trust; with a poor fix the
 * honest answer is "very-close".
 */
export function arrivalState(distanceMeters, accuracyMeters) {
  if (!Number.isFinite(distanceMeters) || distanceMeters > ARRIVAL_RADIUS_M) return null;
  if (accuracyMeters != null && accuracyMeters > ARRIVAL_RADIUS_M) return "very-close";
  return "arrived";
}

/** GPS accuracy poor enough to warn about (metres). */
export function isPoorAccuracy(accuracyMeters) {
  return accuracyMeters != null && accuracyMeters > 50;
}
