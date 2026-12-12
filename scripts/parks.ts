/** Sample trees and path lights inside OpenStreetMap land cover, in local metres.
 * These are representative plantings and fixtures, not survey points. */
import type { VectorTile } from '@mapbox/vector-tile';
import { projectLonLat } from '../src/geo.ts';

type Point = { x: number; y: number };
type Project = (p: Point) => [number, number];
const WOOD = 1,
  PARK = 2,
  WATER = 4,
  PATH = 8;
const STEP = 2;
const zones = [
  [139.6903, 35.6901, 340], // Shinjuku Central Park
  [139.6978, 35.6714, 780], // Yoyogi and Meiji Jingu
  [139.749, 35.656, 460], // Shiba Park
  [139.756, 35.673, 370], // Hibiya
  [139.757, 35.686, 510], // Imperial Palace East Gardens
  [139.763, 35.66, 480], // Hamarikyu
  [139.773, 35.715, 560], // Ueno
].map(([lon, lat, r]) => {
  const [east, north] = projectLonLat(lon, lat);
  const x = Math.round(east) - r,
    z = Math.round(-north) - r;
  const size = (2 * r) / STEP;
  return { x, z, size, mask: new Uint8Array(size * size) };
});

// Even-odd scan conversion keeps holes in woodland and water polygons.
// Combine tiles with bitwise OR so buffered tile seams and fetch order don't matter.
function raster(rings: Point[][], project: Project, flag: number) {
  const lines = rings.map((r) => r.map(project));
  const xs = lines.flat().map((p) => p[0]),
    zs = lines.flat().map((p) => p[1]);
  const left = Math.min(...xs),
    right = Math.max(...xs),
    top = Math.min(...zs),
    bottom = Math.max(...zs);
  for (const { x, z, size, mask } of zones) {
    if (right < x || left > x + size * STEP || bottom < z || top > z + size * STEP) continue;
    for (
      let j = Math.max(0, Math.ceil((top - z) / STEP));
      j < size && z + j * STEP <= bottom;
      j++
    ) {
      const row = z + j * STEP;
      const hits: number[] = [];
      for (const ring of lines) {
        for (let i = 1; i < ring.length; i++) {
          const [ax, az] = ring[i - 1],
            [bx, bz] = ring[i];
          if (az > row !== bz > row) hits.push(ax + ((row - az) * (bx - ax)) / (bz - az));
        }
      }
      hits.sort((a, b) => a - b);
      for (let k = 1; k < hits.length; k += 2) {
        for (
          let i = Math.max(0, Math.ceil((hits[k - 1] - x) / STEP));
          i < size && x + i * STEP < hits[k];
          i++
        )
          mask[j * size + i] |= flag;
      }
    }
  }
}

export function collectParkTile(tile: VectorTile, projector: (extent: number) => Project) {
  for (const name of ['landcover', 'water', 'transportation']) {
    const layer = tile.layers[name];
    if (!layer) continue;
    const project = projector(layer.extent);
    for (let i = 0; i < layer.length; i++) {
      const f = layer.feature(i);
      const { class: cls, subclass, brunnel } = f.properties;
      if (brunnel === 'tunnel') continue;
      if (name === 'transportation') {
        if (
          f.type !== 2 ||
          cls !== 'path' ||
          brunnel === 'bridge' ||
          !['footway', 'pedestrian', 'path'].includes(String(subclass))
        )
          continue;
        for (const line of f.loadGeometry()) {
          for (let k = 1; k < line.length; k++) {
            const [a, b] = project(line[k - 1]),
              [c, d] = project(line[k]);
            for (const { x, z, size, mask } of zones) {
              if (
                Math.max(a, c) < x ||
                Math.min(a, c) >= x + size * STEP ||
                Math.max(b, d) < z ||
                Math.min(b, d) >= z + size * STEP
              )
                continue;
              const n = Math.max(1, Math.ceil(Math.hypot(c - a, d - b) / STEP));
              for (let s = 0; s <= n; s++) {
                const u = Math.round((a - x + ((c - a) * s) / n) / STEP),
                  v = Math.round((b - z + ((d - b) * s) / n) / STEP);
                if (u >= 0 && u < size && v >= 0 && v < size) mask[v * size + u] |= PATH;
              }
            }
          }
        }
      } else if (f.type === 3) {
        const flag =
          name === 'water'
            ? WATER
            : cls === 'wood'
              ? WOOD
              : subclass === 'park' || subclass === 'garden'
                ? PARK
                : 0;
        if (flag) raster(f.loadGeometry(), project, flag);
      }
    }
  }
}

export function parkSamples() {
  const trees: number[] = [],
    lamps: number[] = [],
    surfaces: { x: number; z: number; size: number; step: number; runs: number[] }[] = [];
  let state = 314159;
  function random() {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  }
  for (const { x, z, size, mask } of zones) {
    const occupied = new Uint8Array(mask.length);
    function reserve(i: number, j: number, r: number) {
      for (let v = Math.max(0, j - r); v <= Math.min(size - 1, j + r); v++) {
        for (let u = Math.max(0, i - r); u <= Math.min(size - 1, i + r); u++) {
          if ((u - i) ** 2 + (v - j) ** 2 <= r * r) occupied[v * size + u] = 1;
        }
      }
    }
    // Scatter along paths first, then leave a clear opening around each light.
    for (let k = 0; k < mask.length; k++) {
      const f = mask[k];
      if (!(f & PATH) || !(f & PARK) || f & WATER || occupied[k] || random() > 0.19) continue;
      const i = k % size,
        j = Math.floor(k / size);
      lamps.push(x + i * STEP, z + j * STEP);
      reserve(i, j, 12 + Math.floor(random() * 7));
    }
    occupied.fill(0);
    for (let k = 0; k < mask.length; k++)
      if (mask[k] & (WATER | PATH)) reserve(k % size, Math.floor(k / size), 2);
    for (let n = 0; n < mask.length / 3; n++) {
      const k = Math.floor(random() * mask.length);
      if (!(mask[k] & WOOD) || occupied[k]) continue;
      const i = k % size,
        j = Math.floor(k / size);
      trees.push(x + i * STEP, z + j * STEP);
      reserve(i, j, 3 + Math.floor(random() * 2));
    }

    // Preserve the sampled park surface as compact row-major runs. The low
    // two bits identify the ground type, and the remaining bits store length.
    // Water and cells outside mapped vegetation or parks stay unclassified.
    const runs: number[] = [];
    let runKind = -1;
    let runLength = 0;
    for (const flags of mask) {
      const kind =
        flags & WATER
          ? 0
          : flags & PATH && flags & (PARK | WOOD)
            ? 3
            : flags & WOOD
              ? 2
              : flags & PARK
                ? 1
                : 0;
      if (kind === runKind) {
        runLength++;
      } else {
        if (runLength > 0) runs.push(runLength * 4 + runKind);
        runKind = kind;
        runLength = 1;
      }
    }
    if (runLength > 0) runs.push(runLength * 4 + runKind);
    surfaces.push({ x, z, size, step: STEP, runs });
  }
  return { trees, lamps, surfaces };
}
