export interface LatLng {
  lat: number;
  lng: number;
}
export declare function distanceMeters(a: LatLng, b: LatLng): number;
export declare function bearingDegrees(a: LatLng, b: LatLng): number;
export declare function cardinalDirection(bearing: number): string;
export declare function formatDistance(meters: number): string;
export declare function isValidLatLng(lat: number, lng: number): boolean;
