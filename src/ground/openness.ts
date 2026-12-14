/**
 * @file Openness map: how wide the open space in front of a wall is, rasterised on the CPU
 * over the street-map bounds. Texel `(i, j)` covers `x = minX + (i + 0.5) * dx`,
 * `z = minZ + (j + 0.5) * dz`, so row 0 is the minimum-z edge like the street map.
 *
 * Encoding: 0 unknown, 1..254 open width in half metres, 255 water (unbounded).
 */
import { CLASS_RAIL, type GroundData, HEADER, ROAD_WIDTH } from './data.ts';

/** Extent as `(minX, minZ, maxX, maxZ)` in metres. */
export interface OpenBounds {
  x: number;
  y: number;
  z: number;
  w: number;
}

/** Pavement added to the kerb-to-kerb width of a road: 4 m each side. */
export const PAVEMENT = 8;

/** Open width of a ground-level railway in metres. */
export const RAIL_OPEN = 16;

/** Metres per stored step. */
const STEP = 0.5;

export const WATER_VALUE = 255;

const toValue = (width: number): number => Math.min(254, Math.max(1, Math.round(width / STEP)));

/** Bakes the openness map into a `size * size` byte array. */
export function bakeOpenness(data: GroundData, bounds: OpenBounds, size: number): Uint8Array {
  const out = new Uint8Array(size * size);
  const dx = (bounds.z - bounds.x) / size;
  const dz = (bounds.w - bounds.y) / size;
  const texel = Math.max(dx, dz);

  const band = (ax: number, az: number, bx: number, bz: number, width: number, value: number) => {
    const half = Math.max(width / 2, texel / 2);
    const i0 = Math.max(0, Math.floor((Math.min(ax, bx) - half - bounds.x) / dx));
    const i1 = Math.min(size - 1, Math.floor((Math.max(ax, bx) + half - bounds.x) / dx));
    const j0 = Math.max(0, Math.floor((Math.min(az, bz) - half - bounds.y) / dz));
    const j1 = Math.min(size - 1, Math.floor((Math.max(az, bz) + half - bounds.y) / dz));
    const ex = bx - ax;
    const ez = bz - az;
    const len2 = ex * ex + ez * ez;
    for (let j = j0; j <= j1; j++) {
      const pz = bounds.y + (j + 0.5) * dz - az;
      for (let i = i0; i <= i1; i++) {
        const px = bounds.x + (i + 0.5) * dx - ax;
        const t = len2 > 0 ? Math.min(1, Math.max(0, (px * ex + pz * ez) / len2)) : 0;
        const ox = px - t * ex;
        const oz = pz - t * ez;
        if (ox * ox + oz * oz > half * half) continue;
        const k = j * size + i;
        if (out[k] < value) out[k] = value;
      }
    }
  };

  for (const road of data.roads) {
    const cls = road[0];
    if (road[1] > 0) continue;
    const width = cls > CLASS_RAIL - 0.5 ? RAIL_OPEN : (ROAD_WIDTH[cls] ?? 0) + PAVEMENT;
    const value = toValue(width);
    for (let i = HEADER; i + 3 < road.length; i += 2) {
      band(
        road[i] / data.scale,
        road[i + 1] / data.scale,
        road[i + 2] / data.scale,
        road[i + 3] / data.scale,
        width,
        value,
      );
    }
  }

  const { positions, indices } = data.water;
  for (let t = 0; t + 2 < indices.length; t += 3) {
    const ax = positions[indices[t] * 2] / data.scale;
    const az = positions[indices[t] * 2 + 1] / data.scale;
    const bx = positions[indices[t + 1] * 2] / data.scale;
    const bz = positions[indices[t + 1] * 2 + 1] / data.scale;
    const cx = positions[indices[t + 2] * 2] / data.scale;
    const cz = positions[indices[t + 2] * 2 + 1] / data.scale;
    const area = (bx - ax) * (cz - az) - (bz - az) * (cx - ax);
    if (area === 0) continue;
    const i0 = Math.max(0, Math.floor((Math.min(ax, bx, cx) - bounds.x) / dx));
    const i1 = Math.min(size - 1, Math.floor((Math.max(ax, bx, cx) - bounds.x) / dx));
    const j0 = Math.max(0, Math.floor((Math.min(az, bz, cz) - bounds.y) / dz));
    const j1 = Math.min(size - 1, Math.floor((Math.max(az, bz, cz) - bounds.y) / dz));
    for (let j = j0; j <= j1; j++) {
      const pz = bounds.y + (j + 0.5) * dz;
      for (let i = i0; i <= i1; i++) {
        const px = bounds.x + (i + 0.5) * dx;
        const w0 = ((bx - px) * (cz - pz) - (bz - pz) * (cx - px)) / area;
        const w1 = ((cx - px) * (az - pz) - (cz - pz) * (ax - px)) / area;
        const w2 = 1 - w0 - w1;
        if (w0 >= 0 && w1 >= 0 && w2 >= 0) out[j * size + i] = WATER_VALUE;
      }
    }
  }
  return out;
}
