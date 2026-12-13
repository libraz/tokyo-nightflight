import { CLASS_RAIL, type GroundData, HEADER } from './data.ts';
import type { junctions } from './junctions.ts';
import { type Polyline, ROAD_Y, roadHalfWidth, roadPoints } from './roads.ts';

const CELL = 48;
const MIN_RUN = 40;
const TAPER = 30;
// Same 1.12 m soffit depth and 4.5 m headroom as the underpass lights.
const CLEARANCE = 1.12 + 4.5;
const PROBE = 24;
// Class 2 has a 7 m half-width. Allow room for the rail bed and half
// the coarse probe interval on either side of a candidate.
const PAD = 10 + PROBE / 2;
const key = (x: number, z: number) => Math.floor(x / CELL) * 65536 + Math.floor(z / CELL);
interface Track {
  index: number;
  path: Polyline;
  x: number;
  z: number;
  dx: number;
  dz: number;
  length: number;
  half: number;
  y: number;
  grade: number;
  compact: boolean;
}
interface Run {
  start: number;
  end: number;
  side: number;
  half: number;
  tracks: Set<Track>;
}

// Index short pieces of each ground track. Long diagonal records should
// touch only cells along the track, not its entire bounding rectangle.
function trackIndex(data: GroundData, paths: Map<number[], Polyline>) {
  const cells = new Map<number, Track[]>();
  for (const road of data.roads) {
    if (road[0] !== CLASS_RAIL) continue;
    const path = paths.get(road) ?? roadPoints(road, 1 / data.scale);
    const { xs, zs, ys } = path;
    const half = roadHalfWidth(path, CLASS_RAIL);
    for (let i = 1; i < xs.length; i++) {
      if (Math.min(ys[i - 1], ys[i]) - ROAD_Y >= CLEARANCE) continue;
      const x = xs[i - 1],
        z = zs[i - 1],
        dx = xs[i] - x,
        dz = zs[i] - z;
      const length = Math.hypot(dx, dz);
      if (!length) continue;
      const track = {
        index: i,
        path,
        x,
        z,
        dx: dx / length,
        dz: dz / length,
        length,
        half,
        y: ys[i - 1],
        grade: (ys[i] - ys[i - 1]) / length,
        compact: Math.max(ys[i - 1], ys[i]) > ROAD_Y,
      };
      const n = Math.ceil(length / CELL);
      for (let j = 0; j < n; j++) {
        const x0 = x + (dx * j) / n,
          x1 = x + (dx * (j + 1)) / n,
          z0 = z + (dz * j) / n,
          z1 = z + (dz * (j + 1)) / n;
        for (
          let a = Math.floor((Math.min(x0, x1) - PAD) / CELL);
          a <= Math.floor((Math.max(x0, x1) + PAD) / CELL);
          a++
        ) {
          for (
            let b = Math.floor((Math.min(z0, z1) - PAD) / CELL);
            b <= Math.floor((Math.max(z0, z1) + PAD) / CELL);
            b++
          ) {
            const id = a * 65536 + b;
            const bucket = cells.get(id);
            if (!bucket) cells.set(id, [track]);
            else if (bucket.at(-1) !== track) bucket.push(track);
          }
        }
      }
    }
  }
  return cells;
}

// Most streets are far from the railway. Reject them before constructing
// their rendering paths or sampling at four-metre intervals.
function nearTracks(cells: Map<number, Track[]>, road: number[], scale: number) {
  for (let i = HEADER + 2; i < road.length; i += 2) {
    const x = road[i - 2],
      z = road[i - 1],
      dx = road[i] - x,
      dz = road[i + 1] - z;
    const n = Math.ceil(Math.max(Math.abs(dx), Math.abs(dz)) / (PROBE * scale));
    for (let j = 0; j < n; j++) {
      const t = (j + 0.5) / n;
      if (cells.has(key((x + dx * t) / scale, (z + dz * t) / scale))) return true;
    }
  }
  return false;
}

// Insert only the ends of the constrained run and the transitions. An
// approach pair belongs to its segment's final vertex, including at splits.
function fitWidths(path: Polyline, runs: Run[], nominal: number) {
  const { xs, ys, zs, along, approaches } = path;
  const limits = approaches ? Array.from(approaches) : undefined;
  for (const { start, end } of runs) {
    for (const s of [start - TAPER, start, end, end + TAPER]) {
      const i = along.findIndex((d) => d >= s);
      if (i <= 0 || along[i] - s < 0.01 || s - along[i - 1] < 0.01) continue;
      const t = (s - along[i - 1]) / (along[i] - along[i - 1]);
      for (const values of [xs, ys, zs])
        values.splice(i, 0, values[i - 1] + (values[i] - values[i - 1]) * t);
      along.splice(i, 0, s);
      if (limits) limits.splice(2 * i, 0, limits[2 * i], limits[2 * i + 1]);
    }
  }
  if (limits) path.approaches = new Float32Array(limits);
  path.halfWidths = Float32Array.from(along, (s) => {
    let width = nominal;
    for (const { start, end, half } of runs) {
      const distance = Math.max(start - s, s - end, 0);
      if (distance < TAPER) width = Math.min(width, half + ((nominal - half) * distance) / TAPER);
    }
    return width;
  });
}

/** Reserve the rail bed without moving junctions, traffic lanes or crossings. */
export function fitTracksideWidths(
  data: GroundData,
  paths: Map<number[], Polyline>,
  nodes: ReturnType<typeof junctions>,
) {
  const cells = trackIndex(data, paths);
  if (!cells.size) return;
  for (const road of data.roads) {
    const cls = road[0];
    if ((cls !== 2 && cls !== 3) || road[1] !== 0) continue;
    if (!nearTracks(cells, road, data.scale)) continue;
    const path = paths.get(road) ?? roadPoints(road, 1 / data.scale, nodes.get(road));
    const { xs, zs, along, ys } = path;
    if (path.direction || path.halfWidth !== undefined || along[along.length - 1] < MIN_RUN)
      continue;
    const nominal = roadHalfWidth(path, cls);
    // The moving lanes sit at ±1.65 m and each body extends up to 1.04 m.
    const minimum = cls === 2 ? 3.1 : 1.9;
    const runs: Run[] = [];
    let run: Run | undefined;
    for (let i = 1; i < xs.length; i++) {
      if (ys[i - 1] !== ROAD_Y || ys[i] !== ROAD_Y) {
        run = undefined;
        continue;
      }
      const length = along[i] - along[i - 1];
      const dx = (xs[i] - xs[i - 1]) / length,
        dz = (zs[i] - zs[i - 1]) / length;
      const count = Math.ceil(length / 4),
        step = length / count;
      for (let j = 0; j < count; j++) {
        const offset = step * (j + 0.5);
        const x = xs[i - 1] + dx * offset,
          z = zs[i - 1] + dz * offset;
        // A surveyed narrow approach only covers one end of a long street.
        const station = along[i - 1] + offset;
        if (
          path.narrowLength &&
          ((path.startHalfWidth !== undefined && station <= path.narrowLength + 90) ||
            (path.endHalfWidth !== undefined &&
              along[along.length - 1] - station <= path.narrowLength + 90))
        ) {
          run = undefined;
          continue;
        }
        const tracks = cells.get(key(x, z));
        let closest = nominal,
          side = 0,
          closestTrack: Track | undefined;
        if (tracks)
          for (const rail of tracks) {
            const dot = dx * rail.dx + dz * rail.dz;
            if (Math.abs(dot) < 0.985) continue;
            const u = (x - rail.x) * rail.dx + (z - rail.z) * rail.dz;
            if (u < 0 || u > rail.length) continue;
            if (rail.y + rail.grade * u - ROAD_Y >= CLEARANCE) continue;
            const cross = (x - rail.x) * rail.dz - (z - rail.z) * rail.dx;
            const space = Math.abs(cross) - rail.half;
            // Ignore close encounters that cannot support the minimum lane.
            // Measure this threshold from the bare rail edge before adding
            // the compact viaduct slab's 0.30 m overhang below.
            const available = space - (rail.compact ? 0.3 : 0);
            if (space < minimum - 0.25 || available >= closest) continue;
            side = Math.sign(cross * dot);
            closest = available;
            closestTrack = rail;
          }
        if (!side) {
          run = undefined;
          continue;
        }
        const half = Math.max(minimum, closest - 0.2);
        const start = along[i - 1] + j * step;
        if (!run || run.side !== side) {
          run = { start, end: start, side, half, tracks: new Set() };
          runs.push(run);
        }
        run.end = start + step;
        run.half = Math.min(run.half, half);
        if (closestTrack) run.tracks.add(closestTrack);
      }
    }
    if (!runs.length) continue;
    // Keep the shoulder narrow around a bend if it would otherwise widen
    // for less than one transition. Isolated short crossings stay untouched.
    const sustained = (r: Run) => r.end - r.start >= MIN_RUN - 1e-6;
    const selected = runs.filter((r, i) => {
      if (sustained(r)) return true;
      const prev = runs[i - 1],
        next = runs[i + 1];
      return (
        (prev?.side === r.side && sustained(prev) && r.start - prev.end <= TAPER) ||
        (next?.side === r.side && sustained(next) && next.start - r.end <= TAPER)
      );
    });
    if (!selected.length) continue;
    for (const range of selected) {
      for (const track of range.tracks) {
        if (!track.compact) continue;
        track.path.compactEdges ??= new Set();
        const edges = track.path.compactEdges;
        edges.add(track.index - 1);
        edges.add(track.index);
      }
    }
    fitWidths(path, selected, nominal);
    paths.set(road, path);
  }
}
