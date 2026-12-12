import { MathUtils } from 'three';
import { CLASS_MOTORWAY, type GroundData } from './data.ts';
import { type Polyline, roadHalfWidth, roadLampSeed, roadPoints } from './roads.ts';

interface Height {
  y: number;
  fixed: boolean;
}

interface Run {
  path: Polyline;
  ends: [Height, Height];
  length: number;
  base: number;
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

function shapeRamp({ path, ends, length, base }: Run): void {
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
  const height = (s: number) => {
    if (s <= 0) return start;
    if (s >= length) return end;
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

/** Keep motorway geometry and vehicles on one profile across map layer changes. */
export function prepareMotorways(data: GroundData): Map<number[], Polyline> {
  const paths = new Map<number[], Polyline>();
  const nodes = new Map<string, End[]>();
  const runs: Run[] = [];
  const links = new Map<Run, [End | undefined, End | undefined]>();
  const blocked = new Set<string>();
  for (const road of data.roads) {
    if (road[0] !== CLASS_MOTORWAY) continue;
    const path = roadPoints(road, 1 / data.scale);
    const { xs, zs, ys, along } = path;
    const last = xs.length - 1;
    if (last < 1) continue;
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
    if (!fixed) runs.push(run);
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
  for (const run of runs) shapeRamp(run);
  assignLighting(links);
  return paths;
}
