/**
 * @file Builds `public/data/ground.json`: roads, rails, station platforms and water for
 * the demo area, plus trees, path lights and park surfaces in `parks.json`.
 * Both are extracted from OpenStreetMap vector tiles (OpenMapTiles schema) and
 * projected to the local metre grid defined in `src/geo.ts`.
 *
 * parks.json uses whole metres. Each surface grid starts at (x, z) and runs east
 * then south, with step metres between cell centres. Runs encode length * 4 plus
 * the surface class (0 uncovered, 1 lawn, 2 woodland, 3 footpath).
 * Ground coordinates are in units of `1 / SCALE` metres. A road is
 * `[class, level, x0, z0, x1, z1, ...]`, where level is the OSM layer of an elevated
 * motorway and 0 for everything else. The optional `bridges` list records elevated roads
 * and railways independently. Lines are stitched across tile and way boundaries so a road
 * or track is one long run.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { VectorTile } from '@mapbox/vector-tile';
import earcut from 'earcut';
import { PbfReader } from 'pbf';
import { BOUNDS, projectLonLat } from '../src/geo.ts';
import { collectParkTile, parkSamples } from './parks.ts';

const TILEJSON_URL = 'https://tiles.openfreemap.org/planet';
const ZOOM = 14;
const SCALE = 2;
const OUT_FILE = new URL('../public/data/ground.json', import.meta.url);

/** Road class index written to the output; order is brightest first. */
const ROAD_CLASS: Record<string, number> = {
  motorway: 0,
  trunk: 1,
  primary: 1,
  secondary: 2,
  tertiary: 2,
  minor: 3,
  rail: 4,
  transit: 4,
};
/** Sidings, yards and crossovers: track that carries no running trains. */
const CLASS_SIDING = 5;
const FIRST_RAIL_CLASS = 4;
/** Endpoints closer than this, in output units, are the same point. */
const STITCH_TOLERANCE = 4;
/** A continuation must keep within about 60 degrees of the current heading. */
const STITCH_MIN_COS = 0.5;

type Point = { x: number; y: number };

function lonToTileX(lon: number): number {
  return Math.floor(((lon + 180) / 360) * 2 ** ZOOM);
}

function latToTileY(lat: number): number {
  const rad = (lat * Math.PI) / 180;
  return Math.floor(((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * 2 ** ZOOM);
}

/** Converts tile-local coordinates to quantized local metres `[x, z]` (z = south). */
function makeProjector(tx: number, ty: number, extent: number) {
  const n = 2 ** ZOOM;
  return (p: Point): [number, number] => {
    const lon = ((tx + p.x / extent) / n) * 360 - 180;
    const merc = Math.PI * (1 - (2 * (ty + p.y / extent)) / n);
    const lat = (Math.atan(Math.sinh(merc)) * 180) / Math.PI;
    const [east, north] = projectLonLat(lon, lat);
    return [Math.round(east * SCALE), Math.round(-north * SCALE)];
  };
}

/** Clips a segment to the tile square (Liang-Barsky); returns null when fully outside. */
function clipSegment(a: Point, b: Point, extent: number): [Point, Point] | null {
  let t0 = 0;
  let t1 = 1;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const edges: [number, number][] = [
    [-dx, a.x],
    [dx, extent - a.x],
    [-dy, a.y],
    [dy, extent - a.y],
  ];
  for (const [p, q] of edges) {
    if (p === 0) {
      if (q < 0) return null;
      continue;
    }
    const r = q / p;
    if (p < 0) {
      if (r > t1) return null;
      t0 = Math.max(t0, r);
    } else {
      if (r < t0) return null;
      t1 = Math.min(t1, r);
    }
  }
  return [
    { x: a.x + dx * t0, y: a.y + dy * t0 },
    { x: a.x + dx * t1, y: a.y + dy * t1 },
  ];
}

/** Splits a line into the runs that lie inside the tile square. */
function clipLine(line: Point[], extent: number): Point[][] {
  const runs: Point[][] = [];
  let run: Point[] = [];
  for (let i = 0; i + 1 < line.length; i++) {
    const clipped = clipSegment(line[i], line[i + 1], extent);
    if (!clipped) {
      if (run.length > 1) runs.push(run);
      run = [];
      continue;
    }
    const [p, q] = clipped;
    const last = run[run.length - 1];
    if (!last || last.x !== p.x || last.y !== p.y) {
      if (run.length > 1) runs.push(run);
      run = [p];
    }
    run.push(q);
  }
  if (run.length > 1) runs.push(run);
  return runs;
}

function signedArea(ring: Point[]): number {
  let sum = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    sum += (ring[j].x - ring[i].x) * (ring[i].y + ring[j].y);
  }
  return sum;
}

/** Groups MVT rings into polygons: an exterior ring followed by its holes. */
function classifyRings(rings: Point[][]): Point[][][] {
  const polygons: Point[][][] = [];
  let current: Point[][] | null = null;
  let exteriorSign = 0;
  for (const ring of rings) {
    const area = signedArea(ring);
    if (area === 0) continue;
    if (exteriorSign === 0) exteriorSign = Math.sign(area);
    if (Math.sign(area) === exteriorSign) {
      current = [ring];
      polygons.push(current);
    } else if (current) {
      current.push(ring);
    }
  }
  return polygons;
}

async function fetchTile(template: string, x: number, y: number): Promise<VectorTile | null> {
  const url = template
    .replace('{z}', String(ZOOM))
    .replace('{x}', String(x))
    .replace('{y}', String(y));
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await fetch(url);
    if (res.status === 204 || res.status === 404) return null;
    if (res.ok) return new VectorTile(new PbfReader(new Uint8Array(await res.arrayBuffer())));
  }
  throw new Error(`Failed to fetch ${url}`);
}

const tilejson = (await (await fetch(TILEJSON_URL)).json()) as { tiles: string[] };
const template = tilejson.tiles[0];

const x0 = lonToTileX(BOUNDS.west);
const x1 = lonToTileX(BOUNDS.east);
const y0 = latToTileY(BOUNDS.north);
const y1 = latToTileY(BOUNDS.south);

interface Line {
  cls: number;
  level: number;
  points: number[];
}

const lines: Line[] = [];
const bridgeLines: Line[] = [];
const waterPositions: number[] = [];
const waterIndices: number[] = [];
const platformPositions: number[] = [];
const platformIndices: number[] = [];

/** Appends triangulated polygons to a shared position and index list. */
function addPolygons(
  rings: Point[][],
  project: (p: Point) => [number, number],
  positions: number[],
  indices: number[],
): void {
  for (const polygon of classifyRings(rings)) {
    const flat: number[] = [];
    const holes: number[] = [];
    for (const [r, ring] of polygon.entries()) {
      if (r > 0) holes.push(flat.length / 2);
      for (const p of ring) flat.push(...project(p));
    }
    const base = positions.length / 2;
    for (const index of earcut(flat, holes)) indices.push(base + index);
    positions.push(...flat);
  }
}

/** Unit heading of a line where it leaves through its start (`end` 0) or its end (1). */
function outwardHeading(points: number[], end: number): [number, number] {
  const n = points.length;
  const [ax, az, bx, bz] =
    end === 0
      ? [points[2], points[3], points[0], points[1]]
      : [points[n - 4], points[n - 3], points[n - 2], points[n - 1]];
  const length = Math.hypot(bx - ax, bz - az) || 1;
  return [(bx - ax) / length, (bz - az) / length];
}

function reversed(points: number[]): number[] {
  const out: number[] = [];
  for (let i = points.length - 2; i >= 0; i -= 2) out.push(points[i], points[i + 1]);
  return out;
}

/** Joins lines of one class and level end to end, always taking the straightest way on. */
function stitch(input: Line[]): Line[] {
  const cell = (x: number, z: number) =>
    `${Math.round(x / STITCH_TOLERANCE)},${Math.round(z / STITCH_TOLERANCE)}`;
  const ends = new Map<string, [number, number][]>();
  for (const [index, line] of input.entries()) {
    const n = line.points.length;
    for (const [end, x, z] of [
      [0, line.points[0], line.points[1]],
      [1, line.points[n - 2], line.points[n - 1]],
    ]) {
      const key = cell(x, z);
      const list = ends.get(key);
      if (list) list.push([index, end]);
      else ends.set(key, [[index, end]]);
    }
  }

  const used = new Uint8Array(input.length);
  const extend = (points: number[], cls: number, level: number): void => {
    for (;;) {
      const n = points.length;
      const x = points[n - 2];
      const z = points[n - 1];
      const [hx, hz] = outwardHeading(points, 1);
      let best: [number, number] | null = null;
      let bestCos = STITCH_MIN_COS;
      for (let dx = -1; dx <= 1; dx++) {
        for (let dz = -1; dz <= 1; dz++) {
          const key = cell(x + dx * STITCH_TOLERANCE, z + dz * STITCH_TOLERANCE);
          for (const [index, end] of ends.get(key) ?? []) {
            const other = input[index];
            if (used[index] || other.cls !== cls || other.level !== level) continue;
            const m = other.points.length;
            const ox = end === 0 ? other.points[0] : other.points[m - 2];
            const oz = end === 0 ? other.points[1] : other.points[m - 1];
            if (Math.hypot(ox - x, oz - z) > STITCH_TOLERANCE) continue;
            // The candidate continues away from its matched end.
            const [ex, ez] = outwardHeading(other.points, end);
            const cos = -(hx * ex + hz * ez);
            if (cos > bestCos) {
              bestCos = cos;
              best = [index, end];
            }
          }
        }
      }
      if (!best) return;
      used[best[0]] = 1;
      const next = best[1] === 0 ? input[best[0]].points : reversed(input[best[0]].points);
      for (let i = 2; i < next.length; i++) points.push(next[i]);
    }
  };

  const out: Line[] = [];
  for (const [index, line] of input.entries()) {
    if (used[index]) continue;
    used[index] = 1;
    let points = [...line.points];
    extend(points, line.cls, line.level);
    points = reversed(points);
    extend(points, line.cls, line.level);
    out.push({ cls: line.cls, level: line.level, points });
  }
  return out;
}

function compareRecords(a: number[], b: number[]): number {
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    if (a[i] !== b[i]) return a[i] - b[i];
  }
  return a.length - b.length;
}

function bridgeRecord({ cls, level, points }: Line): number[] {
  const forward = [cls, level, ...points];
  const reverse = [cls, level, ...reversed(points)];
  return compareRecords(forward, reverse) <= 0 ? forward : reverse;
}

const jobs: [number, number][] = [];
for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) jobs.push([x, y]);

async function processTile(tx: number, ty: number): Promise<void> {
  const tile = await fetchTile(template, tx, ty);
  if (!tile) return;

  collectParkTile(tile, (extent) => {
    const project = makeProjector(tx, ty, extent);
    return (point) => {
      const [x, z] = project(point);
      return [x / SCALE, z / SCALE];
    };
  });
  const transport = tile.layers.transportation;
  if (transport) {
    const project = makeProjector(tx, ty, transport.extent);
    for (let i = 0; i < transport.length; i++) {
      const feature = transport.feature(i);
      const properties = feature.properties;
      if (properties.brunnel === 'tunnel') continue;
      if (feature.type === 3 && properties.subclass === 'platform') {
        addPolygons(feature.loadGeometry(), project, platformPositions, platformIndices);
        continue;
      }
      let cls = ROAD_CLASS[String(properties.class)];
      if (cls === undefined || feature.type !== 2) continue;
      if (cls === FIRST_RAIL_CLASS && properties.service) cls = CLASS_SIDING;
      // Keep the existing motorway heights. Bridge polylines additionally preserve
      // elevated non-motorway roads and railway approaches for the 3D renderer.
      const layer = Number(properties.layer) || 0;
      const elevated = cls === 0 && properties.brunnel === 'bridge';
      const isBridge =
        cls >= 1 &&
        cls <= 5 &&
        (properties.brunnel === 'bridge' || (cls >= FIRST_RAIL_CLASS && layer > 0));
      const level = elevated ? Math.max(1, layer) : 0;
      const bridgeLevel = isBridge ? Math.max(1, layer) : 0;
      for (const line of feature.loadGeometry()) {
        for (const run of clipLine(line, transport.extent)) {
          const points: number[] = [];
          for (const p of run) {
            const [x, z] = project(p);
            const n = points.length;
            if (n === 0 || points[n - 2] !== x || points[n - 1] !== z) points.push(x, z);
          }
          if (points.length >= 4) {
            lines.push({ cls, level, points });
            if (isBridge) bridgeLines.push({ cls, level: bridgeLevel, points });
          }
        }
      }
    }
  }

  const water = tile.layers.water;
  if (water) {
    const project = makeProjector(tx, ty, water.extent);
    for (let i = 0; i < water.length; i++) {
      const feature = water.feature(i);
      if (feature.type !== 3 || feature.properties.brunnel === 'tunnel') continue;
      addPolygons(feature.loadGeometry(), project, waterPositions, waterIndices);
    }
  }
}

const CONCURRENCY = 8;
await Promise.all(
  Array.from({ length: CONCURRENCY }, async () => {
    for (let job = jobs.pop(); job; job = jobs.pop()) await processTile(job[0], job[1]);
  }),
);

await mkdir(new URL('.', OUT_FILE), { recursive: true });
const parks = parkSamples();
await writeFile(new URL('parks.json', OUT_FILE), JSON.stringify(parks));
console.log(`trees ${parks.trees.length / 2}, path lights ${parks.lamps.length / 2}`);
const roads = stitch(lines).map((line) => [line.cls, line.level, ...line.points]);
const bridges = stitch(bridgeLines.sort((a, b) => compareRecords(bridgeRecord(a), bridgeRecord(b))))
  .map(bridgeRecord)
  .sort(compareRecords);
const payload = {
  scale: SCALE,
  roads,
  bridges,
  platforms: { positions: platformPositions, indices: platformIndices },
  water: { positions: waterPositions, indices: waterIndices },
};
await writeFile(OUT_FILE, JSON.stringify(payload));
console.log(
  `tiles ${(x1 - x0 + 1) * (y1 - y0 + 1)}, lines ${lines.length} stitched to ${roads.length}, platform triangles ${platformIndices.length / 3}, water triangles ${waterIndices.length / 3}`,
);
