export declare function normalizeDegrees(angle: number): number;
export declare function relativeBearing(bearing: number, heading: number): number;
export declare function directionCue(relative: number): string;
export declare function smoothAngle(current: number, target: number, alpha: number): number;
export declare const ARRIVAL_RADIUS_M: number;
export declare function arrivalState(
  distanceMeters: number,
  accuracyMeters: number | null,
): "arrived" | "very-close" | null;
export declare function isPoorAccuracy(accuracyMeters: number | null): boolean;
