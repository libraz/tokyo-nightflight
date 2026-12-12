/**
 * @file Shared geographic frame: a local east/up/south metre grid centred on central Tokyo.
 *
 * The same origin drives the 3D Tiles reorientation and the pre-projected ground data, so
 * both land in one coordinate system (x = east, y = up, z = south).
 */

export const ORIGIN_LAT = 35.672;
export const ORIGIN_LON = 139.752;

/** Geoid undulation in central Tokyo; PLATEAU heights are ellipsoidal. */
export const GEOID_HEIGHT = 36.7;

const WGS84_A = 6378137;
const WGS84_E2 = 0.00669437999014;
const DEG = Math.PI / 180;

const sinLat0 = Math.sin(ORIGIN_LAT * DEG);
const w0 = Math.sqrt(1 - WGS84_E2 * sinLat0 * sinLat0);
const PRIME_VERTICAL_RADIUS = WGS84_A / w0;
const MERIDIAN_RADIUS = (WGS84_A * (1 - WGS84_E2)) / (w0 * w0 * w0);
const TAN_LAT0 = Math.tan(ORIGIN_LAT * DEG);

/**
 * Projects a WGS84 coordinate to local metres as `[east, north]`.
 * Sub-metre agreement with a true ENU frame within ~20 km of the origin.
 */
export function projectLonLat(lon: number, lat: number): [number, number] {
  const east = (lon - ORIGIN_LON) * DEG * PRIME_VERTICAL_RADIUS * Math.cos(lat * DEG);
  const north =
    (lat - ORIGIN_LAT) * DEG * MERIDIAN_RADIUS +
    (east * east * TAN_LAT0) / (2 * PRIME_VERTICAL_RADIUS);
  return [east, north];
}

/** Inverse of `projectLonLat`: local `[east, north]` metres back to `[lon, lat]`. */
export function unprojectLonLat(east: number, north: number): [number, number] {
  const northFlat = north - (east * east * TAN_LAT0) / (2 * PRIME_VERTICAL_RADIUS);
  const lat = ORIGIN_LAT + northFlat / MERIDIAN_RADIUS / DEG;
  const lon = ORIGIN_LON + east / (PRIME_VERTICAL_RADIUS * Math.cos(lat * DEG)) / DEG;
  return [lon, lat];
}

/** Ground data bounds (degrees) covered by the pre-built road and water set. */
export const BOUNDS = { west: 139.655, east: 139.855, south: 35.585, north: 35.745 };
