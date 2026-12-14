import * as THREE from 'three';
import type { SharedUniforms } from '../environment.ts';
import { FOG_GLSL } from '../shader-chunks.ts';
import { createDrawRangeCuller } from '../visibility.ts';
import { miterOffset, type Polyline, roadHalfWidth } from './roads.ts';
import { atShinagawaCrossing } from './shinagawa-crossings.ts';

const CHUNK_SIZE = 2500;
const SUPPORT_CELL_SIZE = 50;
const PIER_SPACING = 32;
const PIER_MIN_HEIGHT = 4.2;

interface Route {
  path: Polyline;
  cls: number;
}

interface DayBridgeOptions {
  group: THREE.Group;
  crossings: (path: Polyline) => Uint8Array | undefined;
}

interface VertexData {
  positions: number[];
  colors: number[];
  indices: number[];
}

interface Segment {
  route: Route;
  index: number;
}

const slabTop = new THREE.Color(0x141a20);
const slabSide = new THREE.Color(0x29333c);
const slabEdge = new THREE.Color(0x39444e);
const railTop = new THREE.Color(0x171b20);
const railSide = new THREE.Color(0x30363b);
const railEdge = new THREE.Color(0x484f54);
const pierColor = new THREE.Color(0x30373c);
const capColor = new THREE.Color(0x424a50);
const beamColor = new THREE.Color(0x303941);
const diaphragmColor = new THREE.Color(0x252c32);
const reflectorColor = new THREE.Color(0x756245);
const offsetScratch = new THREE.Vector2();

function raised(path: Polyline, index: number): boolean {
  return Math.max(path.ys[index], path.ys[index + 1]) > 0.31;
}

function halfWidth(route: Route): number {
  return roadHalfWidth(route.path, route.cls);
}

function normalAt(path: Polyline, index: number): [number, number] {
  const last = path.xs.length - 1;
  const before = Math.max(0, index - 1);
  const after = Math.min(last, index + 1);
  const dx = path.xs[after] - path.xs[before];
  const dz = path.zs[after] - path.zs[before];
  const length = Math.hypot(dx, dz) || 1;
  return [-dz / length, dx / length];
}

function offsetAt(path: Polyline, index: number, distance: number): [number, number] {
  const offset = miterOffset(path, index, distance, offsetScratch);
  return [path.xs[index] + offset.x, path.zs[index] + offset.y];
}

function pushQuad(data: VertexData, a: number, b: number, c: number, d: number): void {
  data.indices.push(a, b, c, a, c, d);
}

function pushFace(data: VertexData, color: THREE.Color, points: [number, number, number][]): void {
  const base = data.positions.length / 3;
  for (const point of points) {
    data.positions.push(point[0], point[1], point[2]);
    data.colors.push(color.r * 255, color.g * 255, color.b * 255);
  }
  pushQuad(data, base, base + 1, base + 2, base + 3);
}

function pushBox(
  data: VertexData,
  center: [number, number, number],
  axis: [number, number],
  across: [number, number],
  halfLength: number,
  halfWidth: number,
  bottom: number,
  top: number,
  color: THREE.Color,
): void {
  const corner = (along: number, side: number, y: number): [number, number, number] => [
    center[0] + axis[0] * along + across[0] * side,
    y,
    center[2] + axis[1] * along + across[1] * side,
  ];
  const a = corner(-halfLength, -halfWidth, bottom);
  const b = corner(halfLength, -halfWidth, bottom);
  const c = corner(halfLength, halfWidth, bottom);
  const d = corner(-halfLength, halfWidth, bottom);
  const e = corner(-halfLength, -halfWidth, top);
  const f = corner(halfLength, -halfWidth, top);
  const g = corner(halfLength, halfWidth, top);
  const h = corner(-halfLength, halfWidth, top);
  const base = data.positions.length / 3;
  for (const point of [a, b, c, d, e, f, g, h]) {
    data.positions.push(...point);
    data.colors.push(color.r * 255, color.g * 255, color.b * 255);
  }
  pushQuad(data, base + 4, base + 5, base + 6, base + 7);
  pushQuad(data, base, base + 3, base + 2, base + 1);
  pushQuad(data, base, base + 1, base + 5, base + 4);
  pushQuad(data, base + 1, base + 2, base + 6, base + 5);
  pushQuad(data, base + 2, base + 3, base + 7, base + 6);
  pushQuad(data, base + 3, base, base + 4, base + 7);
}

function slabSection(
  data: VertexData,
  path: Polyline,
  index: number,
  w: number,
  top: THREE.Color,
  side: THREE.Color,
): number {
  const base = data.positions.length / 3;
  const [lx, lz] = offsetAt(path, index, -w);
  const [rx, rz] = offsetAt(path, index, w);
  const y = path.ys[index] - 0.08;
  const bottom = Math.max(0.04, y - 0.92);
  // The upper corners need separate colors for the deck and side faces.
  data.positions.push(lx, y, lz, rx, y, rz, lx, y, lz, rx, y, rz, lx, bottom, lz, rx, bottom, rz);
  for (const color of [top, top, side, side, side, side]) {
    data.colors.push(color.r * 255, color.g * 255, color.b * 255);
  }
  return base;
}

// A girder and a parapet each meet a horizontal face at the outer corner.
// Duplicate that corner for the two colors, but share it along the route.
function edgeSection(
  data: VertexData,
  path: Polyline,
  index: number,
  side: number,
  width: number,
  girder: boolean,
  sideColor: THREE.Color,
  edgeColor: THREE.Color,
): number {
  const base = data.positions.length / 3;
  const [x, z] = offsetAt(path, index, side * (girder ? width - 0.18 : width));
  const [ix, iz] = offsetAt(path, index, side * (width - (girder ? 0.82 : 0.18)));
  const y = path.ys[index];
  const a = girder ? Math.max(0.04, y - 0.94) : y - 0.05;
  const b = girder ? Math.max(0.04, y - 1.58) : a + 0.76;
  data.positions.push(x, a, z, x, b, z, x, b, z, ix, b, iz);
  for (const color of [sideColor, sideColor, edgeColor, edgeColor]) {
    data.colors.push(color.r * 255, color.g * 255, color.b * 255);
  }
  return base;
}

interface SlabSegmentEnds {
  slab: number;
  girders: (number | undefined)[];
  parapets: (number | undefined)[];
}

function pushSlabSegment(
  data: VertexData,
  route: Route,
  index: number,
  previous: SlabSegmentEnds | undefined,
): SlabSegmentEnds {
  const { path, cls } = route;
  const rail = cls >= 4;
  const topColor = rail ? railTop : slabTop;
  const sideColor = rail ? railSide : slabSide;
  const edgeColor = rail ? railEdge : slabEdge;
  // Use one width at each shared vertex so the girder and parapet taper
  // together where the railway clears the adjacent street.
  const half = halfWidth(route);
  const edge0 = half + (path.compactDeck || path.compactEdges?.has(index) ? 0.3 : 0.75);
  const edge1 = half + (path.compactDeck || path.compactEdges?.has(index + 1) ? 0.3 : 0.75);
  const w0 = edge0 - 0.05;
  const w1 = edge1 - 0.05;
  const fork = path.fork;
  const openSide =
    fork && path.along[index] < fork.end && path.along[index + 1] > fork.start ? fork.side : 0;
  const startAlong = path.along[index];
  const endAlong = path.along[index + 1];
  const approaches = path.approaches;
  const startBound = approaches?.[2 * (index + 1)];
  const endBound = approaches?.[2 * (index + 1) + 1];
  const hasParapet =
    !(
      approaches &&
      startBound !== undefined &&
      endBound !== undefined &&
      (startAlong < startBound || endAlong > endBound)
    ) &&
    !atShinagawaCrossing(path.xs[index], path.zs[index]) &&
    !atShinagawaCrossing(path.xs[index + 1], path.zs[index + 1]);
  const start = previous?.slab ?? slabSection(data, path, index, w0, topColor, sideColor);
  const end = slabSection(data, path, index + 1, w1, topColor, sideColor);
  pushQuad(data, start, start + 1, end + 1, end);
  pushQuad(data, start + 2, end + 2, end + 4, start + 4);
  pushQuad(data, start + 3, end + 3, end + 5, start + 5);
  pushQuad(data, start + 4, start + 5, end + 5, end + 4);

  // Sloped fascia girders follow the real deck corners instead of stacking
  // horizontal boxes when a bridge climbs or falls.
  const span = endAlong - startAlong;
  const meanY = (path.ys[index] + path.ys[index + 1]) * 0.5;
  const ends: SlabSegmentEnds = { slab: end, girders: [], parapets: [] };
  if (meanY > 2.5) {
    for (let i = 0; i < 2; i++) {
      const side = i === 0 ? -1 : 1;
      const a =
        previous?.girders[i] ??
        edgeSection(data, path, index, side, w0, true, beamColor, edgeColor);
      const b = edgeSection(data, path, index + 1, side, w1, true, beamColor, edgeColor);
      pushQuad(data, a, b, b + 1, a + 1);
      pushQuad(data, a + 2, b + 2, b + 3, a + 3);
      ends.girders[i] = b;
    }

    // Cross diaphragms recur at fixed chainage and inherit the changing deck
    // elevation, so the underside stays articulated through a long ramp.
    const firstDiaphragm = Math.ceil(startAlong / 36) * 36;
    for (let station = firstDiaphragm; station < endAlong - 1; station += 36) {
      const t = (station - startAlong) / span;
      const cx = THREE.MathUtils.lerp(path.xs[index], path.xs[index + 1], t);
      const cz = THREE.MathUtils.lerp(path.zs[index], path.zs[index + 1], t);
      const cy = THREE.MathUtils.lerp(path.ys[index], path.ys[index + 1], t);
      const [nx, nz] = normalAt(path, index);
      const [tx, tz] = [nz, -nx];
      const w = THREE.MathUtils.lerp(w0, w1, t);
      const left0 = [cx - nx * (w - 0.7) - tx * 0.2, cz - nz * (w - 0.7) - tz * 0.2] as const;
      const right0 = [cx + nx * (w - 0.7) - tx * 0.2, cz + nz * (w - 0.7) - tz * 0.2] as const;
      const left1 = [cx - nx * (w - 0.7) + tx * 0.2, cz - nz * (w - 0.7) + tz * 0.2] as const;
      const right1 = [cx + nx * (w - 0.7) + tx * 0.2, cz + nz * (w - 0.7) + tz * 0.2] as const;
      const upper = cy - 0.9;
      const lower = Math.max(0.04, cy - 1.35);
      pushFace(data, diaphragmColor, [
        [left0[0], upper, left0[1]],
        [right0[0], upper, right0[1]],
        [right0[0], lower, right0[1]],
        [left0[0], lower, left0[1]],
      ]);
      pushFace(data, edgeColor, [
        [left0[0], lower, left0[1]],
        [right0[0], lower, right0[1]],
        [right1[0], lower, right1[1]],
        [left1[0], lower, left1[1]],
      ]);
    }

    if (cls <= 2 && hasParapet) {
      const firstMarker = Math.ceil(startAlong / 48) * 48;
      for (let marker = firstMarker; marker < endAlong - 1; marker += 48) {
        const t = (marker - startAlong) / span;
        const mx = THREE.MathUtils.lerp(path.xs[index], path.xs[index + 1], t);
        const mz = THREE.MathUtils.lerp(path.zs[index], path.zs[index + 1], t);
        const my = THREE.MathUtils.lerp(path.ys[index], path.ys[index + 1], t);
        const parapetOffset = THREE.MathUtils.lerp(edge0, edge1, t) - 0.18;
        const [markerNx, markerNz] = normalAt(path, index);
        const [tx, tz] = [markerNz, -markerNx];
        for (const side of [-1, 1]) {
          if (side === openSide) continue;
          const x = mx + markerNx * side * (parapetOffset + 0.02);
          const z = mz + markerNz * side * (parapetOffset + 0.02);
          pushFace(data, reflectorColor, [
            [x - tx * 0.14, my + 0.36, z - tz * 0.14],
            [x + tx * 0.14, my + 0.36, z + tz * 0.14],
            [x + tx * 0.14, my + 0.52, z + tz * 0.14],
            [x - tx * 0.14, my + 0.52, z - tz * 0.14],
          ]);
        }
      }
    }
  }

  if (!hasParapet) return ends;
  for (let i = 0; i < 2; i++) {
    const side = i === 0 ? -1 : 1;
    if (side === openSide) continue;
    const a =
      previous?.parapets[i] ??
      edgeSection(data, path, index, side, edge0, false, sideColor, edgeColor);
    const b = edgeSection(data, path, index + 1, side, edge1, false, sideColor, edgeColor);
    pushQuad(data, a, b, b + 1, a + 1);
    pushQuad(data, a + 3, a + 2, b + 2, b + 3);
    ends.parapets[i] = b;
  }
  return ends;
}

function pointDistanceToSegment(
  x: number,
  z: number,
  a: [number, number],
  b: [number, number],
): number {
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const t = THREE.MathUtils.clamp(
    ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1),
    0,
    1,
  );
  return Math.hypot(x - a[0] - t * dx, z - a[1] - t * dz);
}

function supportIndex(paths: Route[]): Map<string, Segment[]> {
  const cells = new Map<string, Segment[]>();
  for (const route of paths) {
    const { path } = route;
    for (let i = 0; i + 1 < path.xs.length; i++) {
      const minX = Math.floor((Math.min(path.xs[i], path.xs[i + 1]) - 18) / SUPPORT_CELL_SIZE);
      const maxX = Math.floor((Math.max(path.xs[i], path.xs[i + 1]) + 18) / SUPPORT_CELL_SIZE);
      const minZ = Math.floor((Math.min(path.zs[i], path.zs[i + 1]) - 18) / SUPPORT_CELL_SIZE);
      const maxZ = Math.floor((Math.max(path.zs[i], path.zs[i + 1]) + 18) / SUPPORT_CELL_SIZE);
      const segment = { route, index: i };
      for (let x = minX; x <= maxX; x++) {
        for (let z = minZ; z <= maxZ; z++) {
          const key = `${x},${z}`;
          const entries = cells.get(key) ?? [];
          entries.push(segment);
          cells.set(key, entries);
        }
      }
    }
  }
  return cells;
}

function clearSupport(
  x: number,
  y: number,
  z: number,
  route: Route,
  cells: Map<string, Segment[]>,
): boolean {
  const cell = `${Math.floor(x / SUPPORT_CELL_SIZE)},${Math.floor(z / SUPPORT_CELL_SIZE)}`;
  for (const segment of cells.get(cell) ?? []) {
    const { path, cls } = segment.route;
    // Only the space below this deck must stay clear. A lane beside
    // the deck or crossing above it does not obstruct the column.
    if (
      segment.route === route ||
      Math.min(path.ys[segment.index], path.ys[segment.index + 1]) >= y - 1
    )
      continue;
    if (
      pointDistanceToSegment(
        x,
        z,
        [path.xs[segment.index], path.zs[segment.index]],
        [path.xs[segment.index + 1], path.zs[segment.index + 1]],
      ) <=
      roadHalfWidth(path, cls) + 2.2
    )
      return false;
  }
  return true;
}

function clearCrossbeam(
  x: number,
  y: number,
  z: number,
  nx: number,
  nz: number,
  halfSpan: number,
  route: Route,
  cells: Map<string, Segment[]>,
): boolean {
  const bottom = y - 2.2;
  const top = y - 1.1;
  for (let offset = -halfSpan; offset <= halfSpan; offset += 1.5) {
    const px = x + nx * offset;
    const pz = z + nz * offset;
    const cell = `${Math.floor(px / SUPPORT_CELL_SIZE)},${Math.floor(pz / SUPPORT_CELL_SIZE)}`;
    for (const segment of cells.get(cell) ?? []) {
      const { path, cls } = segment.route;
      if (segment.route === route) continue;
      const segmentBottom = Math.min(path.ys[segment.index], path.ys[segment.index + 1]);
      const segmentTop = Math.max(path.ys[segment.index], path.ys[segment.index + 1]);
      if (segmentTop < bottom || segmentBottom > top) continue;
      if (
        pointDistanceToSegment(
          px,
          pz,
          [path.xs[segment.index], path.zs[segment.index]],
          [path.xs[segment.index + 1], path.zs[segment.index + 1]],
        ) <=
        roadHalfWidth(path, cls) + 1.05
      )
        return false;
    }
  }
  return true;
}

function addPier(
  data: VertexData,
  x: number,
  y: number,
  z: number,
  normal: [number, number],
): void {
  const tangent: [number, number] = [normal[1], -normal[0]];
  pushBox(data, [x, y / 2, z], tangent, normal, 0.9, 0.9, 0.04, y - 0.95, pierColor);
  pushBox(data, [x, y - 1.2, z], tangent, normal, 1.9, 1.9, y - 1.65, y - 0.86, capColor);
}

function supportAt(
  data: VertexData,
  route: Route,
  index: number,
  x: number,
  y: number,
  z: number,
  cells: Map<string, Segment[]>,
): number {
  const { path } = route;
  const [nx, nz] = normalAt(path, index);
  if (!atShinagawaCrossing(x, z) && clearSupport(x, y, z, route, cells)) {
    addPier(data, x, y, z, [nx, nz]);
    return 1;
  }
  return 0;
}

function generatedSupportAt(
  data: VertexData,
  route: Route,
  index: number,
  x: number,
  y: number,
  z: number,
  cells: Map<string, Segment[]>,
): number {
  if (atShinagawaCrossing(x, z)) return 0;
  const { path } = route;
  if (clearSupport(x, y, z, route, cells)) {
    addPier(data, x, y, z, normalAt(path, index));
    return 1;
  }

  const dx = path.xs[index] - path.xs[index - 1];
  const dz = path.zs[index] - path.zs[index - 1];
  const length = Math.hypot(dx, dz) || 1;
  const nx = -dz / length;
  const nz = dx / length;
  const tangent: [number, number] = [nz, -nx];
  const across: [number, number] = [nx, nz];
  for (const offset of [12, 17]) {
    const left: [number, number] = [x - nx * offset, z - nz * offset];
    const right: [number, number] = [x + nx * offset, z + nz * offset];
    if (
      !clearSupport(left[0], y, left[1], route, cells) ||
      !clearSupport(right[0], y, right[1], route, cells) ||
      !clearCrossbeam(x, y, z, nx, nz, offset + 1.05, route, cells)
    )
      continue;

    for (const [px, pz] of [left, right]) {
      pushBox(data, [px, y / 2, pz], tangent, across, 0.9, 0.9, 0.04, y - 1.4, pierColor);
      pushBox(data, [px, y - 1.2, pz], tangent, across, 1.9, 1.9, y - 1.65, y - 0.86, capColor);
    }
    pushBox(
      data,
      [x, y - 1.65, z],
      tangent,
      across,
      1.05,
      offset + 1.05,
      y - 2.2,
      y - 1.1,
      beamColor,
    );
    return 2;
  }
  return 0;
}

function mesh(data: VertexData, name: string, material: THREE.Material): THREE.Mesh | undefined {
  if (data.positions.length === 0) return undefined;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(data.positions, 3));
  geometry.setAttribute('color', new THREE.Uint8BufferAttribute(data.colors, 3, true));
  geometry.setIndex(data.indices);
  geometry.computeBoundingSphere();
  const result = new THREE.Mesh(geometry, material);
  // Trim offscreen runs within each 2.5 km chunk without splitting draw calls.
  const cullRange = createDrawRangeCuller(result, 384 * 3);
  result.intersectsFrustum = (frustum) => frustum.intersectsObject(result) && cullRange(frustum);
  result.name = name;
  result.renderOrder = 0.25;
  result.userData.pierCount = 0;
  return result;
}

function viaductMaterial(uniforms: SharedUniforms, daytime = false): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    defines: daytime ? { WATER_CROSSING: 1 } : {},
    uniforms,
    vertexShader: /* glsl */ `
        attribute vec3 color;
        varying vec3 vColor;
        varying vec3 vWorldPosition;
        void main() {
          vColor = color;
          vec4 world = modelMatrix * vec4(position, 1.0);
          vWorldPosition = world.xyz;
          gl_Position = projectionMatrix * viewMatrix * world;
        }
      `,
    fragmentShader: /* glsl */ `
        ${FOG_GLSL}
        varying vec3 vColor;
        varying vec3 vWorldPosition;
        uniform float uDaylight;
        void main() {
          vec3 worldNormal = normalize(cross(dFdx(vWorldPosition), dFdy(vWorldPosition)));
          float faceLight = 0.64 + 0.36 * abs(dot(worldNormal, normalize(vec3(-0.4, 0.82, 0.3))));
          vec3 concrete = vColor * faceLight * mix(0.48, 0.88, uLights);
#ifdef WATER_CROSSING
          float detail = smoothstep(0.012, 0.19, max(vColor.r, max(vColor.g, vColor.b)));
          vec3 albedo = mix(vec3(0.24, 0.26, 0.29), vec3(0.54, 0.57, 0.61), detail);
          vec3 daylight = albedo * (uAmbient + uKeyColor * max(dot(worldNormal, uKeyDir), 0.0));
          concrete = mix(concrete, daylight, uDaylight);
#endif
          gl_FragColor = vec4(applyFog(concrete, vWorldPosition), 1.0);
        }
      `,
    side: THREE.DoubleSide,
    depthWrite: true,
    depthTest: true,
  });
}

/** Build deck slabs, parapets and road-safe piers under all raised local routes. */
export function buildViaducts(
  routes: Route[],
  groundRoutes: Route[],
  uniforms: SharedUniforms,
  daytime?: DayBridgeOptions,
): THREE.Group {
  const group = new THREE.Group();
  const material = viaductMaterial(uniforms);
  const cells = supportIndex(groundRoutes);
  type Chunk = { slabs: VertexData; supports: VertexData; piers: number };
  const chunks = new Map<string, Chunk>();
  const dayChunks = new Map<string, Chunk>();
  const getChunk = (collection: Map<string, Chunk>, key: string) => {
    let chunk = collection.get(key);
    if (!chunk) {
      chunk = {
        slabs: { positions: [], colors: [], indices: [] },
        supports: { positions: [], colors: [], indices: [] },
        piers: 0,
      };
      collection.set(key, chunk);
    }
    return chunk;
  };
  for (const route of routes) {
    const { path } = route;
    if (
      (path.direction && route.cls !== 1 && !path.compactDeck) ||
      (!path.generatedDeck && path.ys.some((height) => height > 30))
    )
      continue;
    const last = path.xs.length - 1;
    if (last < 1) continue;
    const dayCrossings = daytime?.crossings(path);
    let previousSlabs: VertexData | undefined;
    let previousEnd: SlabSegmentEnds | undefined;
    for (let i = 0; i < last; i++) {
      const midpoint = (path.along[i] + path.along[i + 1]) * 0.5;
      if (!raised(path, i) || (path.generatedDeck && !path.generatedDeck(midpoint))) {
        previousSlabs = undefined;
        previousEnd = undefined;
        continue;
      }
      const x = (path.xs[i] + path.xs[i + 1]) * 0.5;
      const z = (path.zs[i] + path.zs[i + 1]) * 0.5;
      const key = `${Math.floor(x / CHUNK_SIZE)},${Math.floor(z / CHUNK_SIZE)}`;
      const daytimeSegment = dayCrossings?.[i] === 1;
      const chunk = getChunk(daytimeSegment ? dayChunks : chunks, key);
      previousEnd = pushSlabSegment(
        chunk.slabs,
        route,
        i,
        previousSlabs === chunk.slabs ? previousEnd : undefined,
      );
      previousSlabs = chunk.slabs;
    }
    const length = path.along[last];
    let index = 1;
    for (let distance = PIER_SPACING / 2; distance < length; distance += PIER_SPACING) {
      while (index < last && path.along[index] < distance) index++;
      const y = THREE.MathUtils.lerp(
        path.ys[index - 1],
        path.ys[index],
        (distance - path.along[index - 1]) / (path.along[index] - path.along[index - 1]),
      );
      if (y < PIER_MIN_HEIGHT) continue;
      if (path.generatedDeck && !path.generatedDeck(distance)) continue;
      const x = THREE.MathUtils.lerp(
        path.xs[index - 1],
        path.xs[index],
        (distance - path.along[index - 1]) / (path.along[index] - path.along[index - 1]),
      );
      const z = THREE.MathUtils.lerp(
        path.zs[index - 1],
        path.zs[index],
        (distance - path.along[index - 1]) / (path.along[index] - path.along[index - 1]),
      );
      const key = `${Math.floor(x / CHUNK_SIZE)},${Math.floor(z / CHUNK_SIZE)}`;
      const daytimePier = dayCrossings?.[index - 1] === 1;
      const chunk = getChunk(daytimePier ? dayChunks : chunks, key);
      const generated = path.generatedDeck?.(distance) ?? false;
      chunk.piers += generated
        ? generatedSupportAt(chunk.supports, route, index, x, y, z, cells)
        : supportAt(chunk.supports, route, index, x, y, z, cells);
    }
  }

  function addChunks(
    collection: Map<string, Chunk>,
    target: THREE.Group,
    targetMaterial: THREE.Material,
  ) {
    for (const [key, chunk] of collection) {
      const deck = mesh(chunk.slabs, `Viaduct deck ${key}`, targetMaterial);
      if (deck) target.add(deck);
      const supports = mesh(chunk.supports, `Viaduct supports ${key}`, targetMaterial);
      if (supports) {
        supports.userData.pierCount = chunk.piers;
        target.add(supports);
      }
    }
  }
  addChunks(chunks, group, material);
  if (daytime) addChunks(dayChunks, daytime.group, viaductMaterial(uniforms, true));
  return group;
}
