import * as THREE from 'three';

/** Surface identifiers consumed by the Tokyo Dome shader. */
export const DOME_MEMBRANE = 0;
export const DOME_STRUCTURE = 1;
export const DOME_GLAZING = 2;
export const DOME_FASCIA = 3;
export const DOME_BLUE_BAND = 4;
export const DOME_ENTRANCE = 5;
export const DOME_TRIM = 6;

const SECTIONS = 192;
const EDGE_RADIUS = 96;
const HALF_SPAN = 102;
const ROUNDNESS = 2.75;
const ROTATION = THREE.MathUtils.degToRad(6);
const ENTRANCE_ANGLE = Math.atan2(0.78, 0.63) - ROTATION;
const BACK_ANGLE = ENTRANCE_ANGLE - Math.PI;
const MAX_HEIGHT = 56.19;
const TILT = 0.1;

function outline(angle: number): THREE.Vector3 {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const x = HALF_SPAN * Math.sign(c) * Math.abs(c) ** (2 / ROUNDNESS);
  const z = HALF_SPAN * Math.sign(s) * Math.abs(s) ** (2 / ROUNDNESS);
  const cos = Math.cos(ROTATION);
  const sin = Math.sin(ROTATION);
  return new THREE.Vector3(cos * x - sin * z, 0, sin * x + cos * z);
}

/** The shell uses one indexed draw. Neighbouring bands share positions but
 * have separate normals so eaves and ledges retain their hard edges. */
export function createDomeGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const parts: number[] = [];
  const indices: number[] = [];
  const columns = SECTIONS + 1;
  const outlinePoints = Array.from({ length: columns }, (_, j) =>
    outline(BACK_ANGLE + (j / SECTIONS) * Math.PI * 2),
  );
  // Start and end at the rear so the sign runs continuously across the entrance.
  const distance = new Float64Array(columns);
  for (let j = 1; j < columns; j++) {
    distance[j] = distance[j - 1] + outlinePoints[j].distanceTo(outlinePoints[j - 1]);
  }
  const sections = outlinePoints.map(({ x, z }, j) => {
    const u = distance[SECTIONS / 2] - distance[j];
    const front = 1 - THREE.MathUtils.smoothstep(Math.abs(u), 100, 215);
    const rim = 34 + TILT * (x * 0.63 + z * 0.78) * (EDGE_RADIUS / HALF_SPAN);
    return { x, z, u, front, rim, band: rim - 0.8, sign: rim - 5.3 };
  });

  // Cross-section from the doors to the roof. The south-east concourse
  // extends beyond the compression ring and tapers into the garden side.
  // Each profile gives the radius, height and optional extra radius in front.
  type Profile = [radius: number, height: number | 'rim' | 'sign' | 'band', extra?: number];
  function band(part: number, start: Profile, end: Profile): void {
    const first = parts.length;
    for (const [radius, height, extra = 0] of [start, end]) {
      for (const section of sections) {
        const scale = (radius + extra * section.front) / HALF_SPAN;
        const y = typeof height === 'number' ? height : section[height];
        positions.push(section.x * scale, y, section.z * scale);
        uvs.push(section.u, part === DOME_FASCIA ? y - section.sign : y);
        parts.push(part);
      }
    }
    for (let j = 0; j < SECTIONS; j++) {
      const a = first + j;
      const b = a + columns;
      indices.push(a, b, b + 1, a, b + 1, a + 1);
    }
  }

  // Seven shallow canopies follow the front eaves. The section distances use
  // the same perimeter coordinates as the entrance lighting in the shader.
  function sectionAt(u: number): THREE.Vector2 {
    for (let i = 0; i < sections.length - 1; i++) {
      const a = sections[i];
      const b = sections[i + 1];
      if (a.u >= u && b.u <= u) {
        const t = (a.u - u) / (a.u - b.u);
        return new THREE.Vector2(
          THREE.MathUtils.lerp(a.x, b.x, t),
          THREE.MathUtils.lerp(a.z, b.z, t),
        );
      }
    }
    throw new Error(`Dome perimeter has no section at ${u}`);
  }

  function quad(
    a: THREE.Vector3,
    b: THREE.Vector3,
    c: THREE.Vector3,
    d: THREE.Vector3,
    u: number,
    marker = 0,
  ): void {
    const first = parts.length;
    for (const point of [a, b, c, d]) {
      positions.push(point.x, point.y, point.z);
      uvs.push(u, marker);
      parts.push(DOME_TRIM);
    }
    indices.push(first, first + 1, first + 2, first, first + 2, first + 3);
  }

  for (let gateIndex = -3; gateIndex <= 3; gateIndex++) {
    const center = gateIndex * 32.8;
    const halfWidth = 5.8;
    const columns = 4;
    const innerTop: THREE.Vector3[] = [];
    const outerTop: THREE.Vector3[] = [];
    const innerBottom: THREE.Vector3[] = [];
    const outerBottom: THREE.Vector3[] = [];
    for (let i = 0; i <= columns; i++) {
      const t = i / columns;
      const u = center + (2 * t - 1) * halfWidth;
      const section = sectionAt(u);
      const boundary = (112 + 0.35 * Math.sin(Math.PI * t)) / HALF_SPAN;
      const outerScale = (118 - 0.55 * Math.abs(2 * t - 1)) / HALF_SPAN;
      const xz = (scale: number, y: number) =>
        new THREE.Vector3(section.x * scale, y, section.y * scale);
      const topY = (scale: number) => 6.72 - (scale * HALF_SPAN - 112) * 0.04;
      innerTop.push(xz(boundary, topY(boundary)));
      outerTop.push(xz(outerScale, topY(outerScale)));
      innerBottom.push(xz(boundary, topY(boundary) - 0.46));
      outerBottom.push(xz(outerScale, topY(outerScale) - 0.46));
    }
    for (let i = 0; i < columns; i++) {
      const u = center + (((i + 0.5) / columns) * 2 - 1) * halfWidth;
      // The top and underside are separate faces so their normals stay crisp.
      quad(innerTop[i], outerTop[i], outerTop[i + 1], innerTop[i + 1], u);
      quad(innerBottom[i], innerBottom[i + 1], outerBottom[i + 1], outerBottom[i], u);
      // Close the inner edge where the canopy tucks into the existing eaves.
      quad(innerTop[i], innerTop[i + 1], innerBottom[i + 1], innerBottom[i], u);
      quad(outerTop[i], outerBottom[i], outerBottom[i + 1], outerTop[i + 1], u, -1);
    }
    // Close each canopy end with a thin, illuminated fascia.
    for (const i of [0, columns]) {
      const u = center + (i === 0 ? -halfWidth : halfWidth);
      if (i === columns) quad(innerTop[i], outerTop[i], outerBottom[i], innerBottom[i], u, -1);
      else quad(innerTop[i], innerBottom[i], outerBottom[i], outerTop[i], u, -1);
    }

    // Two stone supports land in the paved apron and meet the canopy soffit.
    for (const supportU of [center - 4.55, center + 4.55]) {
      const section = sectionAt(supportU);
      const scale = 114 / HALF_SPAN;
      const x = section.x * scale;
      const z = section.y * scale;
      const sides = 6;
      const first = parts.length;
      for (const y of [0, 6.25]) {
        for (let side = 0; side < sides; side++) {
          const angle = (side / sides) * Math.PI * 2;
          positions.push(x + 0.24 * Math.cos(angle), y, z + 0.24 * Math.sin(angle));
          uvs.push(supportU, -2);
          parts.push(DOME_TRIM);
        }
      }
      for (let side = 0; side < sides; side++) {
        const next = (side + 1) % sides;
        const a = first + side;
        const b = first + sides + side;
        const c = first + sides + next;
        const d = first + next;
        indices.push(a, b, c, a, c, d);
      }
    }
  }

  // A shallow apron catches the door lighting, wider on the plaza side.
  band(DOME_STRUCTURE, [102, 0, 16], [96, 0.24, 11]);
  band(DOME_STRUCTURE, [96, 0.24, 11], [96, 1.2, 11]);
  band(DOME_ENTRANCE, [96, 1.2, 11], [96, 6, 11]);
  band(DOME_STRUCTURE, [96, 6, 11], [99, 6, 14]);
  band(DOME_TRIM, [99, 6, 14], [99, 6.32, 14]);
  band(DOME_STRUCTURE, [99, 6.32, 14], [98, 7, 13]);
  band(DOME_GLAZING, [98, 7, 13], [98, 14, 10]);
  band(DOME_STRUCTURE, [98, 14, 10], [98, 14.7, 10]);
  band(DOME_GLAZING, [98, 14.7, 10], [94, 'sign']);
  band(DOME_STRUCTURE, [94, 'sign'], [96, 'sign']);
  band(DOME_FASCIA, [96, 'sign'], [96, 'band']);
  band(DOME_BLUE_BAND, [96, 'band'], [EDGE_RADIUS, 'rim']);

  // A single fan at the crown avoids zero-area triangles. The rings curve
  // more sharply as the membrane approaches its tilted support.
  const rows = 32;
  const center = parts.length;
  positions.push(0, MAX_HEIGHT, 0);
  uvs.push(0, 1);
  parts.push(DOME_MEMBRANE);
  for (let i = 1; i <= rows; i++) {
    const radius = i / rows;
    const rise = (1 - radius * radius) ** 0.72;
    const scale = (EDGE_RADIUS / HALF_SPAN) * radius;
    const first = parts.length;
    for (const { x, z, u, rim } of sections) {
      positions.push(x * scale, rim + (MAX_HEIGHT - rim) * rise, z * scale);
      uvs.push(u, 1 - radius);
      parts.push(DOME_MEMBRANE);
    }
    for (let j = 0; j < SECTIONS; j++) {
      const a = first + j;
      if (i === 1) indices.push(center, a + 1, a);
      else {
        const b = a - columns;
        indices.push(b, b + 1, a, b + 1, a + 1, a);
      }
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute('aPart', new THREE.Float32BufferAttribute(parts, 1));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}
