import { MathUtils } from 'three';
import { CLASS_MOTORWAY, CLASS_RAIL, type GroundData, HEADER } from './data.ts';
import { fitDividedStreets, fitWasedaBend } from './divided-streets.ts';
import type { junctions } from './junctions.ts';
import { prepareMotorways } from './road-grades.ts';
import { type Polyline, ROAD_Y, roadPoints } from './roads.ts';
import { type CrossingStation, shinagawaCrossingStations } from './shinagawa-crossings.ts';
import { fitTracksideWidths } from './trackside-widths.ts';

interface Edge {
  cls: number;
  level: number;
  x: number;
  z: number;
}

// The same tile lines are stitched twice, once by route and once by bridge
// layer. Either can reverse, and the stitcher snaps one end by up to 2 m.
function bridgeIndex(data: GroundData) {
  const edges = new Map<number, Edge[]>();
  // Quantized coordinates in the Tokyo extract fit in signed 16 bits.
  const key = (x: number, z: number) => x * 65536 + z;
  function add(x: number, z: number, edge: Edge) {
    const id = key(x, z);
    const bucket = edges.get(id);
    if (bucket) bucket.push(edge);
    else edges.set(id, [edge]);
  }
  for (const [cls, level, ...points] of data.bridges ?? []) {
    for (let i = 2; i < points.length; i += 2) {
      const [ax, az, bx, bz] = [points[i - 2], points[i - 1], points[i], points[i + 1]];
      add(ax, az, { cls, level, x: bx, z: bz });
      add(bx, bz, { cls, level, x: ax, z: az });
    }
  }
  function match(cls: number, x: number, z: number, x2: number, z2: number) {
    const bucket = edges.get(key(x, z));
    if (!bucket) return 0;
    let best = Math.min(2 * data.scale, Math.hypot(x2 - x, z2 - z) * 0.45);
    let level = 0;
    for (const edge of bucket) {
      if (edge.cls !== cls) continue;
      const error = Math.hypot(edge.x - x2, edge.z - z2);
      if (error <= best) {
        best = error;
        level = edge.level;
      }
    }
    return level;
  }
  return (road: number[], i: number) =>
    match(road[0], road[i - 2], road[i - 1], road[i], road[i + 1]) ||
    match(road[0], road[i], road[i + 1], road[i - 2], road[i - 1]);
}

// A short river bridge can end just before a railway underpass. Its
// approach must return to street level before passing under the tracks.
// Sample the mapped viaducts into local cells, ignoring parallel streets.
function railClearance(data: GroundData) {
  const cells = new Map<
    number,
    { x: number; z: number; dx: number; dz: number; level: number }[]
  >();
  const key = (x: number, z: number) => Math.floor(x / 32) * 65536 + Math.floor(z / 32);
  for (const r of data.bridges ?? []) {
    if (r[0] !== CLASS_RAIL) continue;
    for (let i = HEADER + 2; i < r.length; i += 2) {
      const dx = (r[i] - r[i - 2]) / data.scale,
        dz = (r[i + 1] - r[i - 1]) / data.scale;
      const length = Math.hypot(dx, dz);
      const steps = Math.ceil(length / 8);
      for (let j = 0; j < steps; j++) {
        const x = r[i - 2] / data.scale + (dx * (j + 0.5)) / steps,
          z = r[i - 1] / data.scale + (dz * (j + 0.5)) / steps;
        const id = key(x, z);
        const cell = cells.get(id) ?? [];
        cell.push({ x, z, dx: dx / length, dz: dz / length, level: r[1] });
        cells.set(id, cell);
      }
    }
  }
  return ({ xs, zs }: Polyline, i: number, t = 1) => {
    const j = i === 0 ? 1 : i - 1;
    const dx = xs[i] - xs[j],
      dz = zs[i] - zs[j];
    const x = xs[j] + dx * t,
      z = zs[j] + dz * t;
    const length = Math.hypot(dx, dz);
    let level = 0;
    for (let a = -1; a <= 1; a++)
      for (let b = -1; b <= 1; b++) {
        const cell = cells.get(key(x + 32 * a, z + 32 * b));
        if (!cell) continue;
        for (const p of cell) {
          if (
            Math.abs(p.dx * dz - p.dz * dx) > 0.4 * length &&
            (p.x - x) ** 2 + (p.z - z) ** 2 < 14 ** 2
          )
            level = Math.max(level, p.level);
        }
      }
    return level;
  };
}

interface Span {
  start: number;
  end: number;
  y: number;
  approachRise?: number;
}

function grade(
  path: Polyline,
  spans: Span[],
  rail: boolean,
  railLayerAt: ReturnType<typeof railClearance>,
  crossings: CrossingStation[],
  nodes?: Map<number, number>,
): Polyline {
  // Layer is an ordering, not a surveyed elevation. Allow room for the
  // girder and a train below. Rail approaches are longer than street ramps.
  const rise = rail ? 0.024 : 0.05;
  const { xs, zs, along, approaches } = path;
  const result: Polyline = { xs: [xs[0]], zs: [zs[0]], along: [0], ys: [] };
  const limits = approaches ? [0, 0] : undefined;
  // Use the upper envelope of eased approaches. Even two adjacent spans
  // with different layers then meet without a vertical step.
  for (let i = 1; i < spans.length; i++) {
    const left = spans[i - 1],
      right = spans[i];
    if (left.y === right.y && right.start - left.end < (rail ? 180 : 50)) left.end = right.start;
  }
  function deckHeightAt(s: number) {
    let y = ROAD_Y;
    for (const span of spans) {
      if (span.y <= y) continue;
      const distance = Math.max(span.start - s, s - span.end, 0);
      if (span.approachRise !== undefined) {
        y = Math.max(y, span.y - distance * span.approachRise);
        continue;
      }
      const run = (span.y - ROAD_Y) / rise;
      if (distance < run)
        y = Math.max(y, MathUtils.lerp(span.y, ROAD_Y, MathUtils.smoothstep(distance, 0, run)));
    }
    return y;
  }
  result.ys.push(deckHeightAt(0));
  for (let i = 1; i < along.length; i++) {
    const a = along[i - 1],
      b = along[i];
    const from = result.ys.at(-1) as number;
    const to = deckHeightAt(b);
    // The approach to a crossing may lie entirely inside one map edge.
    // Sample through 240 m on either side to cover a full rail descent.
    const profileTouchesSegment = crossings.some(
      (crossing) =>
        crossing.along + crossing.halfLength + 240 > a &&
        crossing.along - crossing.halfLength - 240 < b,
    );
    const steps =
      from === to && deckHeightAt((a + b) / 2) === from && !profileTouchesSegment
        ? 1
        : Math.ceil((b - a) / (profileTouchesSegment ? 3 : 18));
    for (let j = 1; j <= steps; j++) {
      const t = j / steps;
      const s = j === steps ? b : MathUtils.lerp(a, b, t);
      result.along.push(s);
      result.xs.push(MathUtils.lerp(xs[i - 1], xs[i], t));
      result.zs.push(MathUtils.lerp(zs[i - 1], zs[i], t));
      result.ys.push(deckHeightAt(s));
      if (limits && approaches) limits.push(approaches[2 * i], approaches[2 * i + 1]);
    }
  }
  if (limits) result.approaches = new Float32Array(limits);
  // Rejoin surface junctions only where the approach can descend at
  // the maximum street grade. Closer turns have to share the deck.
  if (!rail) {
    const { ys, along: samples } = result;
    const junctions = new Set([...(nodes?.keys() ?? [])].map((i) => along[i]));
    let start = 0;
    let onBridge = false;
    for (let i = 0; i < ys.length; i++) {
      const s = samples[i];
      if (
        ys[i] > ROAD_Y &&
        railLayerAt(result, i) &&
        !spans.some((span) => span.start <= s && s <= span.end)
      )
        ys[i] = ROAD_Y;
      if (
        junctions.has(s) &&
        !spans.some((span) => Math.max(span.start - s, s - span.end) < (span.y - ROAD_Y) / 0.09)
      )
        ys[i] = ROAD_Y;
      if (spans.some((span) => span.start <= s && s <= span.end)) onBridge = true;
      // Never leave an isolated hump beyond a forced landing.
      if (ys[i] === ROAD_Y || i === ys.length - 1) {
        if (!onBridge) ys.fill(ROAD_Y, start, i + 1);
        start = i + 1;
        onBridge = false;
      }
      if (i > 0) ys[i] = Math.min(ys[i], ys[i - 1] + 0.09 * (s - samples[i - 1]));
    }
    for (let i = ys.length - 2; i >= 0; i--)
      ys[i] = Math.min(ys[i], ys[i + 1] + 0.09 * (samples[i + 1] - samples[i]));
  }
  // Constrain both routes to the same level through the full crossing.
  // Beyond the stop lines, taper only as far as the existing grade requires.
  for (const crossing of crossings) {
    for (let i = 0; i < result.ys.length; i++) {
      const run = Math.max(0, Math.abs(result.along[i] - crossing.along) - crossing.halfLength);
      const delta = run * (rail ? 0.035 : 0.085);
      result.ys[i] = MathUtils.clamp(
        result.ys[i],
        crossing.height - delta,
        crossing.height + delta,
      );
    }
  }
  return result;
}

// Stitched through-routes and their side streets are separate records.
// Continue the approach through shared road nodes until it meets the street.
// Forward/backward passes give the lowest profile satisfying each join.
function joinStreets(
  data: GroundData,
  paths: Map<number[], Polyline>,
  nodes: ReturnType<typeof junctions>,
) {
  const heights = new Map<number, number>();
  const routes = new Map<number, number[][]>();
  const pending = new Set<number[]>();
  const key = (x: number, z: number) => x * 65536 + z;
  for (const road of data.roads) {
    if (road[0] === CLASS_MOTORWAY || road[0] >= CLASS_RAIL || road[1]) continue;
    if (paths.has(road)) pending.add(road);
    for (let i = HEADER; i < road.length; i += 2) {
      const id = key(road[i], road[i + 1]);
      const entries = routes.get(id);
      if (entries) entries.push(road);
      else routes.set(id, [road]);
    }
  }
  // Deleting before processing lets a later, higher approach enqueue
  // this street again. Only original shared map vertices are junctions.
  for (const road of pending) {
    pending.delete(road);
    const path = paths.get(road) ?? roadPoints(road, 1 / data.scale, nodes.get(road));
    if (path.direction) continue;
    paths.set(road, path);
    const { xs, ys, zs, along } = path;
    const node = (i: number) => key(xs[i] * data.scale, zs[i] * data.scale);
    for (let i = 0; i < ys.length; i++) {
      const y = heights.get(node(i)) ?? ROAD_Y;
      ys[i] = Math.max(ys[i], y, i > 0 ? ys[i - 1] - 0.09 * (along[i] - along[i - 1]) : ROAD_Y);
    }
    for (let i = ys.length - 1; i >= 0; i--) {
      if (i + 1 < ys.length) ys[i] = Math.max(ys[i], ys[i + 1] - 0.09 * (along[i + 1] - along[i]));
      if (ys[i] <= ROAD_Y + 1e-6) {
        ys[i] = ROAD_Y;
        continue;
      }
      const id = node(i);
      const entries = routes.get(id);
      if (!entries || entries.length < 2 || ys[i] <= (heights.get(id) ?? ROAD_Y) + 1e-6) continue;
      heights.set(id, ys[i]);
      for (const other of entries) if (other !== road) pending.add(other);
    }
  }
}

export function prepareTransport(data: GroundData, nodes: ReturnType<typeof junctions>) {
  const paths = prepareMotorways(data);
  if (!data.bridges?.length) {
    fitTracksideWidths(data, paths, nodes);
    return paths;
  }
  const layer = bridgeIndex(data);
  const railLayerAt = railClearance(data);
  for (const road of data.roads) {
    if (road[0] === CLASS_MOTORWAY || road[1] !== 0) continue;
    let path = road[0] === 2 ? roadPoints(road, 1 / data.scale, nodes.get(road)) : undefined;

    const spans: Span[] = [];
    let vertex = 0;
    for (let i = HEADER + 2; i < road.length; i += 2) {
      if (road[i] === road[i - 2] && road[i + 1] === road[i - 1]) continue;
      vertex++;
      const level = layer(road, i);
      if (!level) continue;
      path ??= roadPoints(road, 1 / data.scale, nodes.get(road));
      if (!spans.length && (path.direction || path.ys.some((y) => y !== ROAD_Y))) break;
      const start = path.along[vertex - 1],
        end = path.along[vertex];
      // Layer numbers can skip floors. Only add a third or higher
      // road deck when there is an intervening railway to clear.
      let decks = level;
      if (road[0] < CLASS_RAIL && level > 2) {
        decks = 2;
        const steps = Math.ceil((end - start) / 12);
        for (let j = 0; j <= steps; j++) {
          const below = railLayerAt(path, vertex, j / steps);
          if (below < level) decks = Math.max(decks, below + 1);
        }
      }
      // The monorail shares this long edge with a 16.5 m expressway.
      // Use the same eased approaches as other spans on both tracks.
      const north = path.zs[vertex] < path.zs[vertex - 1] ? vertex : vertex - 1;
      const south = north === vertex ? vertex - 1 : vertex;
      const aboveExpressway =
        road[0] === CLASS_RAIL &&
        level === 3 &&
        path.zs[north] === 5816 &&
        ((path.xs[north] === 6 && path.xs[south] === -87.5 && path.zs[south] === 6959.5) ||
          (path.xs[north] === 9.5 && path.xs[south] === -83 && path.zs[south] === 6960));
      // Kachidoki's surveyed deck reaches 8.32 m. Keep both carriageways
      // just above it and descend at the maximum street grade on each bank.
      const kachidoki =
        road[0] === 1 &&
        level === 1 &&
        ((path.xs[north] === 2002.5 &&
          path.zs[north] === 979.5 &&
          path.xs[south] === 2150.5 &&
          path.zs[south] === 1176.5) ||
          (path.xs[north] === 1996.5 &&
            path.zs[north] === 983 &&
            path.xs[south] === 2144 &&
            path.zs[south] === 1181.5));
      const y = aboveExpressway ? 22.8 : kachidoki ? 8.35 : ROAD_Y + 6.5 * decks;
      const approachRise = kachidoki ? 0.09 : undefined;
      const last = spans.at(-1);
      if (last && last.end === start && last.y === y && last.approachRise === approachRise)
        last.end = end;
      else spans.push({ start, end, y, approachRise });
    }
    if (!path || path.direction) continue;
    const crossings = shinagawaCrossingStations(path, road[0]);
    // At the west bend of the Waseda reservation the road passes under
    // both tracks. Constrain the approaches before joining side streets.
    if (road[0] === 1) {
      const west = path.xs.findIndex((x, i) => x === -3659 && path.zs[i] === -4698);
      const east = path.xs.findIndex((x, i) => x === -3525 && path.zs[i] === -4622.5);
      if (west >= 0 && east >= 0)
        crossings.push({
          along: path.along[west] + Math.sign(east - west) * 29,
          halfLength: 19,
          height: ROAD_Y,
        });
    } else if (road[0] === CLASS_RAIL) {
      const terminus = path.xs.findIndex((x, i) => x === -3002.5 && path.zs[i] === -4427);
      if (terminus >= 0) {
        // The short terminal stub and the returning tracks share a bed.
        crossings.push({ along: path.along[terminus], halfLength: 32, height: ROAD_Y });
        for (let i = 0; i < path.xs.length; i++) {
          if (
            (path.xs[i] === -3635 && path.zs[i] === -4674.5) ||
            (path.xs[i] === -3627.5 && path.zs[i] === -4672.5)
          )
            crossings.push({ along: path.along[i], halfLength: 16, height: 6.8 });
        }
      }
    }
    if (spans.length || crossings.length)
      paths.set(
        road,
        grade(path, spans, road[0] >= CLASS_RAIL, railLayerAt, crossings, nodes.get(road)),
      );
  }
  for (const [road, path] of paths) if (road[0] === 1) fitWasedaBend(path);
  joinStreets(data, paths, nodes);
  fitDividedStreets(paths);
  // The short two-lane link beside the Odaiba guideway is only 6.2 m
  // from the track centre. Reserve room for its kerb and the railway slab.
  for (const [road, path] of paths) {
    if (road[0] !== 2) continue;
    const at = (x: number, z: number) =>
      (path.xs[0] === x && path.zs[0] === z) || (path.xs.at(-1) === x && path.zs.at(-1) === z);
    if (at(2344, 4187) && at(2492, 4409.5)) path.halfWidth = 3.1;
  }
  fitTracksideWidths(data, paths, nodes);
  return paths;
}
