import { MathUtils } from 'three';
import { CLASS_MOTORWAY, type GroundData } from './data.ts';
import {
  type Polyline,
  roadHalfWidth,
  roadLampSeed,
  roadLightDistance,
  roadPoints,
} from './roads.ts';

interface Height {
  y: number;
  fixed: boolean;
}

interface Run {
  path: Polyline;
  ends: [Height, Height];
  length: number;
  base: number;
  odaibaEnd?: 0 | 1;
}

interface End {
  run: Run;
  side: 0 | 1;
  // Unit tangent pointing into this road record.
  dx: number;
  dz: number;
}

// A cubic ease has a peak slope 1.5 times the mean. Allow 6% at the steepest point.
const RISE = 0.06 / 1.5;

function connect(a: End, b: End): boolean {
  if (a.run === b.run || a.dx * b.dx + a.dz * b.dz > -0.6) return false;
  const first = a.run.ends[a.side];
  const second = b.run.ends[b.side];
  if (first.fixed && second.fixed && first.y !== second.y) return false;
  // Preserve the surveyed bridge profile. Otherwise taper down to the lower deck.
  const shared = first.fixed
    ? first
    : second.fixed
      ? second
      : { y: Math.min(first.y, second.y), fixed: false };
  a.run.ends[a.side] = b.run.ends[b.side] = shared;
  if (!!a.run.path.direction !== !!b.run.path.direction) {
    const split = a.run.path.direction ? a : b;
    const approach = split === a ? b : a;
    approach.run.path[approach.side === 0 ? 'startHalfWidth' : 'endHalfWidth'] = roadHalfWidth(
      split.run.path,
      CLASS_MOTORWAY,
    );
  }
  const x = a.dx - b.dx;
  const z = a.dz - b.dz;
  const norm = Math.hypot(x, z);
  for (const end of [a, b]) {
    const sign = (end === a ? 1 : -1) * (end.side === 0 ? 1 : -1);
    end.run.path[end.side === 0 ? 'startHeading' : 'endHeading'] = [
      (sign * x) / norm,
      (sign * z) / norm,
    ];
  }
  return true;
}

function assignLighting(links: Map<Run, [End | undefined, End | undefined]>): void {
  const visited = new Set<Run>();
  for (const first of links.keys()) {
    if (first.path.direction) continue;
    const firstLinks = links.get(first);
    if (!firstLinks) continue;
    const degree = Number(firstLinks[0] !== undefined) + Number(firstLinks[1] !== undefined);
    if (degree !== 1) continue;

    const seed = roadLampSeed(first.path);
    let run = first;
    let entrySide: 0 | 1 = firstLinks[0] ? 1 : 0;
    let distance = 0;
    while (!visited.has(run) && !run.path.direction) {
      visited.add(run);
      const sign = entrySide === 0 ? 1 : -1;
      const entryAlong = entrySide === 0 ? 0 : run.length;
      run.path.lighting = {
        origin: distance - sign * entryAlong,
        sign,
        seed,
      };

      const exitSide: 0 | 1 = entrySide === 0 ? 1 : 0;
      const next = links.get(run)?.[exitSide];
      if (!next || next.run.path.direction || visited.has(next.run)) break;
      distance += run.length;
      run = next.run;
      entrySide = next.side;
    }
  }
}

function shapeRamp({ path, ends, length, base, odaibaEnd }: Run): void {
  const [start, end] = ends.map((e) => e.y);
  if (start === base && end === base) return;
  // Short links may never attain their nominal deck height. If the two
  // transitions overlap, meet at the highest point reachable from both ends.
  const peak = MathUtils.clamp(
    base,
    (start + end - length * RISE) / 2,
    (start + end + length * RISE) / 2,
  );
  const climb = Math.abs(peak - start) / RISE;
  const descent = Math.abs(peak - end) / RISE;
  // The Ariake-bound ramps stay high over the interchange. On the return
  // carriageway the second ramp merges at an interior vertex of the first.
  const merge =
    odaibaEnd === undefined ? -1 : path.xs.findIndex((x, i) => x === 2677.5 && path.zs[i] === 4263);
  const toMerge =
    merge < 0 ? undefined : Math.abs(path.along[merge] - (odaibaEnd === 0 ? 0 : length));
  const height = (s: number) => {
    if (s <= 0) return start;
    if (s >= length) return end;
    if (odaibaEnd !== undefined) {
      const d = odaibaEnd === 0 ? s : length - s;
      const landing = ends[odaibaEnd].y;
      const limit = ends[1 - odaibaEnd].y + (length - d) * 0.059;
      if (toMerge !== undefined) {
        if (d < toMerge) return MathUtils.mapLinear(d, 0, toMerge, landing, 28);
        return Math.min(limit, Math.max(20.7, 28 - (d - toMerge) * 0.026));
      }
      return Math.min(limit, landing - d * (base > 0.3 ? 0.0045 : 0.009));
    }
    if (climb + descent > length + 1e-6) return MathUtils.lerp(start, end, s / length);
    if (s < climb) return MathUtils.lerp(start, peak, MathUtils.smoothstep(s, 0, climb));
    if (length - s < descent)
      return MathUtils.lerp(end, peak, MathUtils.smoothstep(length - s, 0, descent));
    return peak;
  };
  // Insert profile samples on sparse map segments, preserving horizontal
  // chainage so vehicles and lamp pools use exactly the same coordinates.
  const { xs, zs, along } = path;
  path.xs = [xs[0]];
  path.zs = [zs[0]];
  path.ys = [start];
  path.along = [0];
  for (let i = 1; i < along.length; i++) {
    const from = along[i - 1];
    const span = along[i] - from;
    const steps = from < climb || along[i] > length - descent ? Math.ceil(span / 18) : 1;
    for (let j = 1; j <= steps; j++) {
      const t = j / steps;
      const s = j === steps ? along[i] : from + span * t;
      path.xs.push(MathUtils.lerp(xs[i - 1], xs[i], t));
      path.zs.push(MathUtils.lerp(zs[i - 1], zs[i], t));
      path.ys.push(height(s));
      path.along.push(s);
    }
  }
}

// Each separately mapped interchange ramp carries traffic in just one
// direction. Preserve the bridge's lamp grid through either record orientation.
function continueCarriageway(parent: Polyline, index: number, outward: number, end: End) {
  const { run, side } = end;
  const sign = outward * (side === 0 ? 1 : -1);
  const phaseSign = sign * (parent.lighting?.sign ?? 1);

  run.path.direction = (parent.direction ?? 1) * sign;
  run.path.lighting = {
    origin: roadLightDistance(parent, index) - phaseSign * (side === 0 ? 0 : run.length),
    sign: phaseSign,
    seed: roadLampSeed(parent),
  };
}

function extendOdaibaRamp(parent: Polyline, index: number, outward: number, end: End, y: number) {
  end.run.ends[end.side] = { y, fixed: true };
  end.run.odaibaEnd = end.side;
  continueCarriageway(parent, index, outward, end);
}

// Both expressway branches meet the middle of a Rainbow Bridge carriageway.
// Ordinary shared-endpoint matching deliberately ignores such nodes, because
// elsewhere a coincident vertex can be an overpass. Only fit these two forks.
function fitOdaibaForks(paths: Map<number[], Polyline>, nodes: Map<string, End[]>, runs: Set<Run>) {
  for (const main of paths.values()) {
    if (!main.direction) continue;
    for (const [x, z, endX, endZ, landing] of [
      [1508, 4123, 2651.5, 4246, 29.5],
      [1511, 4112, 2573, 4115, 30.5],
    ]) {
      const i = main.xs.findIndex((px, j) => px === x && main.zs[j] === z);
      if (i <= 0 || i === main.xs.length - 1) continue;
      const fork = nodes.get(`${x},${z}`)?.find((e) => runs.has(e.run));
      if (!fork) continue;
      const { run, side } = fork;
      const { path, length } = run;
      const far = side === 0 ? path.xs.length - 1 : 0;
      if (path.xs[far] !== endX || path.zs[far] !== endZ) continue;
      const exits = nodes.get(`${endX},${endZ}`)?.filter((e) => e.run !== run);
      if (!exits?.length) continue;
      const start = main.ys[i];
      runs.delete(run);
      run.ends[side] = { y: start, fixed: true };
      run.ends[1 - side] = { y: landing, fixed: true };

      // Continue the through lanes and lamp phase even for a reversed record.
      const dx = main.xs[i + 1] - main.xs[i - 1],
        dz = main.zs[i + 1] - main.zs[i - 1];
      const sign = Math.sign(dx * fork.dx + dz * fork.dz) * (side === 0 ? 1 : -1);
      path.direction = main.direction * sign;
      const origin = side === 0 ? 0 : length;
      path.lighting = { origin: main.along[i] - sign * origin, sign, seed: roadLampSeed(main) };
      for (const exit of exits) {
        extendOdaibaRamp(path, far, side === 0 ? 1 : -1, exit, landing);
        const ramp = exit.run.path;
        const merge = ramp.xs.findIndex((px, j) => px === 2677.5 && ramp.zs[j] === 4263);
        if (merge < 0) continue;
        for (const entry of nodes.get('2677.5,4263') ?? []) {
          extendOdaibaRamp(ramp, merge, exit.side === 0 ? 1 : -1, entry, 28);
        }
      }
      // Follow the main span until the pavement separates, then stay over
      // the lower deck through the shallow bend before the last descent.
      path.ys = path.along.map((s) => {
        const d = Math.abs(s - origin);
        if (d <= 100) return MathUtils.mapLinear(d, 0, 100, start, 45.5);
        if (d <= 250) return MathUtils.mapLinear(d, 100, 250, 45.5, 41);
        if (d <= 690) return MathUtils.mapLinear(d, 250, 690, 41, 36);
        return MathUtils.mapLinear(d, 690, length, 36, landing);
      });
    }
  }
}

// The paired expressway bends along the railway. Each line represents
// just one carriageway. The westbound exit crosses a map layer boundary.
const RAILSIDE_ROADS = [
  [-2316, -1021, -2897, -867.5, 3.45],
  [-2896, -875, -2321, -1028.5, 3.45],
  [-2711, -846.5, -2882.5, -797, 2.45],
  [-2882.5, -797, -2898.5, -767.5, 2.45],
  [-2879.5, -785.5, -2871, -732, 2.45],
];

function fitRailsideMotorway(path: Polyline) {
  const { xs, zs, along } = path;
  const last = xs.length - 1;
  const at = (i: number, x: number, z: number) => xs[i] === x && zs[i] === z;
  for (const [x, z, endX, endZ, half] of RAILSIDE_ROADS) {
    const forward = at(0, x, z) && at(last, endX, endZ);
    if (!forward && !(at(last, x, z) && at(0, endX, endZ))) continue;
    path.direction = forward ? 1 : -1;
    path.halfWidth = half;
    path.compactDeck = true;
    const split = xs.findIndex((_, i) => at(i, -2711, -846.5));
    if (split >= 0) {
      const station = along[split];
      const reach = station + path.direction * 55;
      path.fork = {
        side: (half > 3 ? -1 : 1) * path.direction,
        start: Math.min(station, reach),
        end: Math.max(station, reach),
      };
    }
    break;
  }
}

/** Keep motorway geometry and vehicles on one profile across map layer changes. */
export function prepareMotorways(data: GroundData): Map<number[], Polyline> {
  const paths = new Map<number[], Polyline>();
  const nodes = new Map<string, End[]>();
  const runs = new Set<Run>();
  const links = new Map<Run, [End | undefined, End | undefined]>();
  const blocked = new Set<string>();
  for (const road of data.roads) {
    if (road[0] !== CLASS_MOTORWAY) continue;
    const path = roadPoints(road, 1 / data.scale);
    const { xs, zs, ys, along } = path;
    const last = xs.length - 1;
    if (last < 1) continue;
    fitRailsideMotorway(path);
    paths.set(road, path);
    const custom = ys.some((y) => y !== ys[0]);
    const fixed = custom || road[1] === 0;
    const run: Run = {
      path,
      base: ys[0],
      length: along[last],
      ends: [
        { y: ys[0], fixed },
        { y: ys[last], fixed },
      ],
    };
    if (!fixed) runs.add(run);
    for (let i = 1; i < last; i++) blocked.add(`${xs[i]},${zs[i]}`);
    for (const side of [0, 1] as const) {
      const i = side === 0 ? 0 : last;
      const j = side === 0 ? 1 : last - 1;
      const d = Math.abs(along[i] - along[j]);
      const key = `${xs[i]},${zs[i]}`;
      const entries = nodes.get(key) ?? [];
      entries.push({ run, side, dx: (xs[j] - xs[i]) / d, dz: (zs[j] - zs[i]) / d });
      nodes.set(key, entries);
    }
  }
  fitOdaibaForks(paths, nodes, runs);
  // Follow each separately mapped carriageway in order. The Odaiba
  // off-ramps flank the Yurikamome guideway on opposite sides.
  for (const key of [
    '474,2864.5',
    '528.5,3126.5',
    '482.5,2876.5',
    '1745.5,4068',
    '2243.5,4013',
    '1723.5,4109',
    '2342.5,4196.5',
  ]) {
    const pair = nodes.get(key);
    if (pair?.length !== 2) continue;
    const from = pair.find((e) => e.run.path.direction);
    const to = pair.find((e) => !e.run.path.direction);
    if (!from || !to) continue;
    const parent = from.run.path;
    continueCarriageway(
      parent,
      from.side === 0 ? 0 : parent.xs.length - 1,
      from.side === 0 ? -1 : 1,
      to,
    );
  }
  // The PLATEAU decks outlast their mapped bridge tags. Continue each
  // descent onto just the adjoining layer-zero link, keeping its far end fixed.
  for (const [key, y] of [
    ['2545.5,4754.5', 6.6],
    ['3265,4321', 6.5],
    ['2566.5,4786.5', 3.4],
    ['3244,4292', 4.9],
  ] as const) {
    const pair = nodes.get(key);
    if (pair?.length !== 2) continue;
    const ramp = pair.find((end) => end.run.odaibaEnd !== undefined);
    const foot = pair.find((end) => end.run.base === 0.3 && !end.run.path.direction);
    if (!ramp || !foot) continue;
    const parent = ramp.run.path;
    const index = ramp.side === 0 ? 0 : parent.xs.length - 1;
    ramp.run.ends[ramp.side] = { y, fixed: true };
    extendOdaibaRamp(parent, index, ramp.side === 0 ? -1 : 1, foot, y);
    runs.add(foot.run);
  }
  for (const [key, ends] of nodes) {
    if (ends.length !== 2 || blocked.has(key)) continue;
    const [a, b] = ends;
    if (!connect(a, b) || a.run.path.direction || b.run.path.direction) continue;
    const aLinks: [End | undefined, End | undefined] = links.get(a.run) ?? [undefined, undefined];
    const bLinks: [End | undefined, End | undefined] = links.get(b.run) ?? [undefined, undefined];
    aLinks[a.side] = b;
    bLinks[b.side] = a;
    links.set(a.run, aLinks);
    links.set(b.run, bLinks);
  }
  // Propagate low endpoints across short elevated links until adjacent
  // records can share the same end height without a vertical step.
  let changed = true;
  while (changed) {
    changed = false;
    for (const { ends, length } of runs) {
      const [low, high] = ends[0].y < ends[1].y ? ends : [ends[1], ends[0]];
      if (!high.fixed && high.y > low.y + length * RISE) {
        high.y = low.y + length * RISE;
        changed = true;
      }
    }
  }
  for (const run of runs) {
    shapeRamp(run);
    // Dip both expressway carriageways below the surveyed Yurikamome
    // guideway near Shimbashi. Keep the connecting ends at their fitted grade.
    const { xs, ys, zs, along } = run.path;
    const under = xs.findIndex((x, i) => (x === 733 || x === 744) && zs[i] === 1631.5);
    if (under <= 0 || under === xs.length - 1) continue;
    for (let i = 1; i < xs.length - 1; i++) {
      const distance = Math.abs(along[i] - along[under]);
      if (distance < 130)
        ys[i] = Math.min(ys[i], 11.2 + 1.8 * MathUtils.smoothstep(distance, 20, 130));
    }
  }
  assignLighting(links);
  return paths;
}
