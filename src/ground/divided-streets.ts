import { MathUtils } from 'three';
import { type Polyline, roadLampSeed } from './roads.ts';

interface Corridor {
  start: [number, number];
  end: [number, number];
  halfWidth?: number;
}

// Endpoints in the direction of traffic. The first pair flank the Waseda
// terminal, the other two cross the river alongside the northbound bend.
const CORRIDORS: Corridor[] = [
  { start: [-2886, -4377], end: [-3932.5, -4787] },
  {
    start: [-3932, -4797.5],
    end: [-2849, -4375.5],
  },
  { start: [-3506.5, -5133], end: [-3755, -4529] },
  { start: [-3767, -4523], end: [-3513, -5134.5] },
  // Bayshore arterial and its two westbound flyovers beside the railway.
  { start: [3445.5, 4130], end: [9415, 2785.5], halfWidth: 5.2 },
  { start: [9415, 2852], end: [3445.5, 4228], halfWidth: 5.2 },
  { start: [8150, 2764], end: [5906, 2964], halfWidth: 5.2 },
  { start: [4337.5, 3635.5], end: [3482.5, 4204], halfWidth: 5.2 },
];

function pointIndex(path: Polyline, [x, z]: [number, number]) {
  return path.xs.findIndex((value, i) => value === x && path.zs[i] === z);
}

function heading(path: Polyline, index: number): [number, number] {
  const before = Math.max(0, index - 1);
  const after = Math.min(path.xs.length - 1, index + 1);
  const dx = path.xs[after] - path.xs[before];
  const dz = path.zs[after] - path.zs[before];
  const length = Math.hypot(dx, dz) || 1;
  return [dx / length, dz / length];
}

function section(path: Polyline, start: number, end: number, sourceSeed: number): Polyline {
  const first = Math.min(start, end);
  const last = Math.max(start, end);
  const offset = path.along[first];
  const xs = path.xs.slice(first, last + 1);
  const zs = path.zs.slice(first, last + 1);
  const ys = path.ys.slice(first, last + 1);
  const along = path.along.slice(first, last + 1).map((distance) => distance - offset);
  const result: Polyline = {
    xs,
    zs,
    ys,
    along,
    lighting: {
      origin: (path.lighting?.origin ?? 0) + (path.lighting?.sign ?? 1) * offset,
      sign: path.lighting?.sign ?? 1,
      seed: sourceSeed,
    },
    startHeading: heading(path, first),
    endHeading: heading(path, last),
  };
  if (path.approaches) {
    result.approaches = path.approaches.slice(first * 2, (last + 1) * 2);
    for (let i = 0; i < result.approaches.length; i++) result.approaches[i] -= offset;
  }
  return result;
}

/** Move the inside kerb before the side streets impose their approach slopes. */
export function fitWasedaBend(path: Polyline) {
  const at = pointIndex(path, [-3390.5, -4547]);
  if (at < 0 || pointIndex(path, [-3419, -4559.5]) < 0) return;
  const { xs, zs, along } = path;
  const origin = along[at];
  for (let i = 1; i < xs.length; i++) {
    const amount = 1 - MathUtils.smoothstep(Math.abs(along[i] - origin), 0, 28);
    xs[i] += 0.75 * amount;
    zs[i] -= 2.1 * amount;
    along[i] = along[i - 1] + Math.hypot(xs[i] - xs[i - 1], zs[i] - zs[i - 1]);
  }
}

/** Fit only the divided lengths, preserving the remaining street and its junctions. */
export function fitDividedStreets(paths: Map<number[], Polyline>): void {
  for (const [road, path] of paths) {
    if (road[0] !== 1) continue;
    for (const { start, end, halfWidth = 3.1 } of CORRIDORS) {
      const a = pointIndex(path, start);
      if (a < 0) continue;
      const b = pointIndex(path, end);
      if (b < 0) continue;
      const low = Math.min(a, b),
        high = Math.max(a, b);
      const last = path.xs.length - 1;
      const direction = a < b ? 1 : -1;
      if (low === 0 && high === last) {
        path.direction = direction;
        path.halfWidth = halfWidth;
        break;
      }

      const seed = roadLampSeed(path);
      const centre = section(path, low, high, seed);
      centre.halfWidth = halfWidth;
      centre.direction = direction;
      if (centre.lighting) centre.lighting.seed = direction * Math.abs(seed);
      path.sections = [centre];
      if (low > 0) {
        const before = section(path, 0, low, seed);
        before.endHalfWidth = halfWidth;
        path.sections.unshift(before);
      }
      if (high < last) {
        const after = section(path, high, last, seed);
        after.startHalfWidth = halfWidth;
        path.sections.push(after);
      }
      break;
    }
  }
}
