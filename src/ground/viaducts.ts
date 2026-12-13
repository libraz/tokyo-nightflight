import * as THREE from 'three';
import type { SharedUniforms } from '../environment.ts';
import { ATMOSPHERE_GLSL } from '../shader-chunks.ts';
import { ROAD_WIDTH } from './data.ts';
import { miterOffset, type Polyline } from './roads.ts';
import { atShinagawaCrossing } from './shinagawa-crossings.ts';

const CHUNK_SIZE = 2500;
const SUPPORT_CELL_SIZE = 50;
const PIER_SPACING = 32;
const PIER_MIN_HEIGHT = 4.2;

interface Route {
  path: Polyline;
  cls: number;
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
  return ROAD_WIDTH[route.cls] / 2;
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

function pushFace(data: VertexData, color: THREE.Color, points: [number, number, number][]): void {
  const base = data.positions.length / 3;
  for (const point of points) {
    data.positions.push(point[0], point[1], point[2]);
    data.colors.push(color.r * 255, color.g * 255, color.b * 255);
  }
  data.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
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
  pushFace(data, color, [e, f, g, h]);
  pushFace(data, color, [a, d, c, b]);
  pushFace(data, color, [a, b, f, e]);
  pushFace(data, color, [b, c, g, f]);
  pushFace(data, color, [c, d, h, g]);
  pushFace(data, color, [d, a, e, h]);
}

function pushSlabSegment(data: VertexData, route: Route, index: number): void {
  const { path, cls } = route;
  const rail = cls >= 4;
  const topColor = rail ? railTop : slabTop;
  const sideColor = rail ? railSide : slabSide;
  const edgeColor = rail ? railEdge : slabEdge;
  const w = halfWidth(route) + 0.7;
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
  const top = [
    offsetAt(path, index, -w),
    offsetAt(path, index, w),
    offsetAt(path, index + 1, w),
    offsetAt(path, index + 1, -w),
  ];
  const topY0 = path.ys[index] - 0.08;
  const topY1 = path.ys[index + 1] - 0.08;
  const bottomY0 = Math.max(0.04, topY0 - 0.92);
  const bottomY1 = Math.max(0.04, topY1 - 0.92);
  const topPoints = top.map(
    ([x, z], i) => [x, i < 2 ? topY0 : topY1, z] as [number, number, number],
  );
  const bottomPoints = top.map(
    ([x, z], i) => [x, i < 2 ? bottomY0 : bottomY1, z] as [number, number, number],
  );
  pushFace(data, topColor, [topPoints[0], topPoints[1], topPoints[2], topPoints[3]]);
  pushFace(data, sideColor, [topPoints[0], topPoints[3], bottomPoints[3], bottomPoints[0]]);
  pushFace(data, sideColor, [topPoints[1], topPoints[2], bottomPoints[2], bottomPoints[1]]);
  pushFace(data, sideColor, [bottomPoints[0], bottomPoints[1], bottomPoints[2], bottomPoints[3]]);

  // Sloped fascia girders follow the real deck corners instead of stacking
  // horizontal boxes when a bridge climbs or falls.
  const span = endAlong - startAlong;
  const meanY = (path.ys[index] + path.ys[index + 1]) * 0.5;
  if (meanY > 2.5) {
    for (const side of [-1, 1]) {
      const outer0 = offsetAt(path, index, side * (w - 0.18));
      const inner0 = offsetAt(path, index, side * (w - 0.82));
      const outer1 = offsetAt(path, index + 1, side * (w - 0.18));
      const inner1 = offsetAt(path, index + 1, side * (w - 0.82));
      const top0 = Math.max(0.04, path.ys[index] - 0.94);
      const top1 = Math.max(0.04, path.ys[index + 1] - 0.94);
      const base0 = Math.max(0.04, path.ys[index] - 1.58);
      const base1 = Math.max(0.04, path.ys[index + 1] - 1.58);
      pushFace(data, beamColor, [
        [outer0[0], top0, outer0[1]],
        [outer1[0], top1, outer1[1]],
        [outer1[0], base1, outer1[1]],
        [outer0[0], base0, outer0[1]],
      ]);
      pushFace(data, edgeColor, [
        [outer0[0], base0, outer0[1]],
        [outer1[0], base1, outer1[1]],
        [inner1[0], base1, inner1[1]],
        [inner0[0], base0, inner0[1]],
      ]);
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
        const [markerNx, markerNz] = normalAt(path, index);
        const [tx, tz] = [markerNz, -markerNx];
        for (const side of [-1, 1]) {
          const x = mx + markerNx * side * (halfWidth(route) + 0.59);
          const z = mz + markerNz * side * (halfWidth(route) + 0.59);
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

  if (!hasParapet) return;
  const parapetOffset = halfWidth(route) + 0.57;
  for (const side of [-1, 1]) {
    const p0 = offsetAt(path, index, side * parapetOffset);
    const p1 = offsetAt(path, index + 1, side * parapetOffset);
    const base0 = path.ys[index] - 0.05;
    const base1 = path.ys[index + 1] - 0.05;
    const railWidth = 0.18;
    const q0 = offsetAt(path, index, side * (parapetOffset + railWidth));
    const q1 = offsetAt(path, index + 1, side * (parapetOffset + railWidth));
    pushFace(data, sideColor, [
      [q0[0], base0, q0[1]],
      [q1[0], base1, q1[1]],
      [q1[0], base1 + 0.76, q1[1]],
      [q0[0], base0 + 0.76, q0[1]],
    ]);
    pushFace(data, edgeColor, [
      [p0[0], base0 + 0.76, p0[1]],
      [q0[0], base0 + 0.76, q0[1]],
      [q1[0], base1 + 0.76, q1[1]],
      [p1[0], base1 + 0.76, p1[1]],
    ]);
  }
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
      ROAD_WIDTH[cls] / 2 + 2.2
    )
      return false;
  }
  return true;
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
  const tangent: [number, number] = [nz, -nx];
  const across: [number, number] = [nx, nz];
  if (!atShinagawaCrossing(x, z) && clearSupport(x, y, z, route, cells)) {
    pushBox(data, [x, y / 2, z], tangent, across, 0.9, 0.9, 0.04, y - 0.95, pierColor);
    pushBox(data, [x, y - 1.2, z], tangent, across, 1.9, 1.9, y - 1.65, y - 0.86, capColor);
    return 1;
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
  result.name = name;
  result.renderOrder = 0.25;
  result.userData.pierCount = 0;
  return result;
}

function viaductMaterial(uniforms: SharedUniforms): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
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
        ${ATMOSPHERE_GLSL}
        varying vec3 vColor;
        varying vec3 vWorldPosition;
        void main() {
          float dist = distance(cameraPosition, vWorldPosition);
          vec3 worldNormal = normalize(cross(dFdx(vWorldPosition), dFdy(vWorldPosition)));
          float faceLight = 0.64 + 0.36 * abs(dot(worldNormal, normalize(vec3(-0.4, 0.82, 0.3))));
          vec3 concrete = vColor * faceLight * mix(0.48, 0.88, uLights);
          gl_FragColor = vec4(mix(concrete, hazeColor(vWorldPosition), surfaceFog(dist)), 1.0);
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
): THREE.Group {
  const group = new THREE.Group();
  const material = viaductMaterial(uniforms);
  const cells = supportIndex(groundRoutes);
  const chunks = new Map<string, { slabs: VertexData; supports: VertexData; piers: number }>();
  for (const route of routes) {
    const { path } = route;
    if (path.direction || path.ys.some((height) => height > 30)) continue;
    const last = path.xs.length - 1;
    if (last < 1) continue;
    for (let i = 0; i < last; i++) {
      if (!raised(path, i)) continue;
      const x = (path.xs[i] + path.xs[i + 1]) * 0.5;
      const z = (path.zs[i] + path.zs[i + 1]) * 0.5;
      const key = `${Math.floor(x / CHUNK_SIZE)},${Math.floor(z / CHUNK_SIZE)}`;
      const chunk = chunks.get(key) ?? {
        slabs: { positions: [], colors: [], indices: [] },
        supports: { positions: [], colors: [], indices: [] },
        piers: 0,
      };
      pushSlabSegment(chunk.slabs, route, i);
      chunks.set(key, chunk);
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
      const chunk = chunks.get(key) ?? {
        slabs: { positions: [], colors: [], indices: [] },
        supports: { positions: [], colors: [], indices: [] },
        piers: 0,
      };
      chunk.piers += supportAt(chunk.supports, route, index, x, y, z, cells);
      chunks.set(key, chunk);
    }
  }

  for (const [key, chunk] of chunks) {
    const deck = mesh(chunk.slabs, `Viaduct deck ${key}`, material);
    if (deck) group.add(deck);
    const supports = mesh(chunk.supports, `Viaduct supports ${key}`, material);
    if (supports) {
      supports.userData.pierCount = chunk.piers;
      group.add(supports);
    }
  }
  return group;
}
