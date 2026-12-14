import type { GroundData } from './data.ts';
import type { Polyline } from './roads.ts';

const CELL_SIZE = 256;
const SAMPLE_SPACING = 6;
const APPROACH = 36;
const MIN_DECK_HEIGHT = 0.31;

interface WaterTriangle {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  x2: number;
  z2: number;
}

function waterIndex(data: GroundData) {
  const { positions, indices } = data.water;
  if (indices.length < 3 || positions.length < 6) return undefined;
  const inverseScale = 1 / data.scale;
  const triangles: WaterTriangle[] = [];
  const cells = new Map<string, number[]>();
  const key = (x: number, z: number) => `${x},${z}`;

  for (let i = 0; i + 2 < indices.length; i += 3) {
    const a = indices[i] * 2;
    const b = indices[i + 1] * 2;
    const c = indices[i + 2] * 2;
    const triangle = {
      x0: positions[a] * inverseScale,
      z0: positions[a + 1] * inverseScale,
      x1: positions[b] * inverseScale,
      z1: positions[b + 1] * inverseScale,
      x2: positions[c] * inverseScale,
      z2: positions[c + 1] * inverseScale,
    };
    const area =
      (triangle.x1 - triangle.x0) * (triangle.z2 - triangle.z0) -
      (triangle.z1 - triangle.z0) * (triangle.x2 - triangle.x0);
    if (Math.abs(area) < 1e-6) continue;
    const id = triangles.push(triangle) - 1;
    const minX = Math.floor(Math.min(triangle.x0, triangle.x1, triangle.x2) / CELL_SIZE);
    const maxX = Math.floor(Math.max(triangle.x0, triangle.x1, triangle.x2) / CELL_SIZE);
    const minZ = Math.floor(Math.min(triangle.z0, triangle.z1, triangle.z2) / CELL_SIZE);
    const maxZ = Math.floor(Math.max(triangle.z0, triangle.z1, triangle.z2) / CELL_SIZE);
    for (let x = minX; x <= maxX; x++) {
      for (let z = minZ; z <= maxZ; z++) {
        const cellKey = key(x, z);
        const bucket = cells.get(cellKey);
        if (bucket) bucket.push(id);
        else cells.set(cellKey, [id]);
      }
    }
  }

  return (x: number, z: number): boolean => {
    const bucket = cells.get(key(Math.floor(x / CELL_SIZE), Math.floor(z / CELL_SIZE)));
    if (!bucket) return false;
    for (const id of bucket) {
      const t = triangles[id];
      const e0 = (t.x1 - t.x0) * (z - t.z0) - (t.z1 - t.z0) * (x - t.x0);
      const e1 = (t.x2 - t.x1) * (z - t.z1) - (t.z2 - t.z1) * (x - t.x1);
      const e2 = (t.x0 - t.x2) * (z - t.z2) - (t.z0 - t.z2) * (x - t.x2);
      if ((e0 >= -0.01 && e1 >= -0.01 && e2 >= -0.01) || (e0 <= 0.01 && e1 <= 0.01 && e2 <= 0.01))
        return true;
    }
    return false;
  };
}

// Conservative limits from the 2025 PLATEAU bridge tile content bounds.
// Leave the central and port models, including the repaired Kachidoki span, intact.
function inFallbackArea(x: number, z: number): boolean {
  return z < -950 || (x > 2200 && z < 3350) || x > 3560 || (x > 2940 && z < 4150);
}

/** Finds raised road segments over mapped water where the bridge model is absent. */
export function createWaterCrossings(data: GroundData): (path: Polyline) => Uint8Array | undefined {
  const containsWater = waterIndex(data);
  return (path) => {
    if (!containsWater || path.xs.length < 2) return undefined;
    const waterRuns: [number, number][] = [];
    for (let i = 0; i < path.xs.length - 1; i++) {
      const x0 = path.xs[i];
      const z0 = path.zs[i];
      const x1 = path.xs[i + 1];
      const z1 = path.zs[i + 1];
      const y0 = path.ys[i];
      const y1 = path.ys[i + 1];
      const start = path.along[i];
      const end = path.along[i + 1];
      if (Math.max(y0, y1) <= MIN_DECK_HEIGHT) continue;
      const length = Math.hypot(x1 - x0, z1 - z0);
      const steps = Math.max(1, Math.ceil(length / SAMPLE_SPACING));
      for (let j = 0; j <= steps; j++) {
        const t = j / steps;
        const x = x0 + (x1 - x0) * t;
        const z = z0 + (z1 - z0) * t;
        if (y0 + (y1 - y0) * t <= MIN_DECK_HEIGHT || !inFallbackArea(x, z) || !containsWater(x, z))
          continue;
        const distance = start + (end - start) * t;
        const run = waterRuns.at(-1);
        if (!run || distance - run[1] > SAMPLE_SPACING * 1.5) waterRuns.push([distance, distance]);
        else run[1] = distance;
      }
    }
    if (!waterRuns.length) return undefined;

    const flags = new Uint8Array(path.xs.length - 1);
    for (let i = 0; i < flags.length; i++) {
      if (Math.max(path.ys[i], path.ys[i + 1]) <= MIN_DECK_HEIGHT) continue;
      const middleX = (path.xs[i] + path.xs[i + 1]) * 0.5;
      const middleZ = (path.zs[i] + path.zs[i + 1]) * 0.5;
      if (!inFallbackArea(middleX, middleZ)) continue;
      const start = Math.min(path.along[i], path.along[i + 1]);
      const end = Math.max(path.along[i], path.along[i + 1]);
      if (
        waterRuns.some(
          ([waterStart, waterEnd]) => waterEnd + APPROACH >= start && waterStart - APPROACH <= end,
        )
      )
        flags[i] = 1;
    }
    // Follow each descending approach to street level. Stop at a flat
    // viaduct or a rise so a crossing cannot take over a whole expressway.
    const { xs, ys, zs } = path;
    for (const step of [-1, 1]) {
      for (let i = step > 0 ? 1 : flags.length - 2; i >= 0 && i < flags.length; i += step) {
        if (flags[i] || !flags[i - step]) continue;
        const from = step > 0 ? i : i + 1;
        const to = step > 0 ? i + 1 : i;
        if (ys[from] > MIN_DECK_HEIGHT && ys[from] > ys[to] && inFallbackArea(xs[to], zs[to]))
          flags[i] = 1;
      }
    }
    return flags.some(Boolean) ? flags : undefined;
  };
}
