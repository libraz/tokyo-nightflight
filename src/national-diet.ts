/** A compact, night-lit model of the National Diet Building. */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { SharedUniforms } from './environment.ts';
import { projectLonLat } from './geo.ts';
import { ATMOSPHERE_GLSL, HASH_GLSL } from './shader-chunks.ts';

const [east, north] = projectLonLat(139.7447, 35.67586);
export const DIET_X = east;
export const DIET_Z = -north;
export const DIET_YAW = Math.atan2(34.5, 147);

const WIDTH = 88.63;
const LENGTH = 206.36;
const WALL_HEIGHT = 20.91;
const TOWER_HEIGHT = 65.45;
const STONE = 0;
const ROOF = 1;
const COLUMN = 2;
const TOWER = 3;
const CROWN = 4;
const SKYLIGHT = 5;

const palettes: Record<number, [THREE.Color, THREE.Vector3]> = {
  [STONE]: [new THREE.Color(0.57, 0.51, 0.4), new THREE.Vector3(0.067, 0.062, 0.054)],
  [ROOF]: [new THREE.Color(0.075, 0.098, 0.089), new THREE.Vector3(0, 0, 0)],
  [COLUMN]: [new THREE.Color(0.66, 0.59, 0.47), new THREE.Vector3(0.049, 0.054, 0.052)],
  [TOWER]: [new THREE.Color(0.63, 0.55, 0.42), new THREE.Vector3(0.44, 0.55, 0.52)],
  [CROWN]: [new THREE.Color(0.46, 0.42, 0.36), new THREE.Vector3(0.026, 0.037, 0.045)],
  [SKYLIGHT]: [new THREE.Color(0.52, 0.36, 0.2), new THREE.Vector3(0.16, 0.076, 0.026)],
};

function typed(geometry: THREE.BufferGeometry, type: number): THREE.BufferGeometry {
  if (geometry.index) {
    const indexed = geometry;
    geometry = indexed.toNonIndexed();
    indexed.dispose();
  }
  geometry.deleteAttribute('uv');
  const count = geometry.getAttribute('position').count;
  const [paint, emission] = palettes[type];
  const paints = new Float32Array(count * 3);
  const emissions = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    paints.set([paint.r, paint.g, paint.b], i * 3);
    emissions.set(emission.toArray(), i * 3);
  }
  geometry.setAttribute(
    'aType',
    new THREE.Float32BufferAttribute(new Float32Array(count).fill(type), 1),
  );
  geometry.setAttribute('aPaint', new THREE.Float32BufferAttribute(paints, 3));
  geometry.setAttribute('aEmission', new THREE.Float32BufferAttribute(emissions, 3));
  return geometry;
}

function box(
  geometries: THREE.BufferGeometry[],
  type: number,
  width: number,
  height: number,
  length: number,
  x: number,
  y: number,
  z: number,
): void {
  geometries.push(typed(new THREE.BoxGeometry(width, height, length).translate(x, y, z), type));
}

function roof(
  geometries: THREE.BufferGeometry[],
  type: number,
  width: number,
  length: number,
  height: number,
  x: number,
  y: number,
  z: number,
  ridgeShare = 0.62,
): void {
  const geometry = new THREE.BufferGeometry();
  const positions: number[] = [];
  const triangles = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3) => {
    positions.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
  };
  const quad = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3) => {
    triangles(a, b, c);
    triangles(a, c, d);
  };
  const x0 = x - width / 2;
  const x1 = x + width / 2;
  const z0 = z - length / 2;
  const z1 = z + length / 2;
  const rz = (length * ridgeShare) / 2;
  const ridge0 = new THREE.Vector3(x, y + height, z - rz);
  const ridge1 = new THREE.Vector3(x, y + height, z + rz);
  const a = new THREE.Vector3(x0, y, z0);
  const b = new THREE.Vector3(x1, y, z0);
  const c = new THREE.Vector3(x1, y, z1);
  const d = new THREE.Vector3(x0, y, z1);
  quad(b, ridge0, ridge1, c);
  quad(d, ridge1, ridge0, a);
  triangles(a, ridge0, b);
  triangles(c, ridge1, d);
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.computeVertexNormals();

  geometries.push(typed(geometry, type));
}

const vertexShader = /* glsl */ `
  attribute float aType;
  attribute vec3 aPaint;
  attribute vec3 aEmission;
  varying vec3 vWorld;
  varying vec3 vLocal;
  varying vec3 vNormal;
  flat varying float vType;
  varying vec3 vPaint;
  varying vec3 vEmission;
  void main() {
    vLocal = position;
    vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
    vNormal = normalize(mat3(modelMatrix) * normal);
    vType = aType;
    vPaint = aPaint;
    vEmission = aEmission;
    gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
  }
`;

const fragmentShader = /* glsl */ `
  varying vec3 vWorld;
  varying vec3 vLocal;
  varying vec3 vNormal;
  flat varying float vType;
  varying vec3 vPaint;
  varying vec3 vEmission;
  ${HASH_GLSL}
  ${ATMOSPHERE_GLSL}

  void main() {
    vec3 n = normalize(vNormal);
    float wall = 1.0 - smoothstep(0.20, 0.62, abs(n.y));
    float direct = max(dot(n, uKeyDir), 0.0);
    vec3 paint = vPaint;
    float h = vLocal.y;
    float along = abs(n.x) > 0.70 ? vLocal.z : vLocal.x;
    float tower = float(vType == 3.0);
    // Stone joints disappear as the blocks get smaller than a pixel.
    vec2 joint = vec2(along / 2.1, h / 1.05);
    vec2 footprint = max(fwidth(joint), vec2(0.01));
    vec2 seam = (1.0 - smoothstep(vec2(0.0), footprint, abs(fract(joint + 0.5) - 0.5)))
      * min(vec2(1.0), 0.04 / footprint);
    float stone = 1.0 - 0.53 * max(seam.x, seam.y) * wall;
    float nosing = fract((h - 50.7) / 1.1);
    float lip = smoothstep(0.80, 0.95, nosing) * (1.0 - smoothstep(0.18, 0.6, fwidth(h)));
    vec2 grid = vec2(along / 4.35, (h - 3.2) / 5.05);
    vec2 cell = abs(fract(grid) - 0.5);
    vec2 aa = max(vec2(0.025), fwidth(grid) * 0.5);
    vec2 pane = 1.0 - smoothstep(vec2(0.19, 0.32) - aa, vec2(0.19, 0.32) + aa, cell);
    pane = mix(pane, vec2(0.38, 0.64), smoothstep(vec2(0.26), vec2(0.55), aa));
    float openings = pane.x * pane.y * wall * float(vType == 0.0)
      * (step(3.2, h) - step(18.35, h));
    float occupied = smoothstep(0.74, 0.98, hash21(floor(grid) + vec2(7.3, 19.1)));
    // Five vertical recesses between the six stone piers of the lantern.
    float bay = along / 3.0 + 0.5;
    float edge = clamp(fwidth(bay) * 0.45, 0.02, 0.48);
    float slit = 1.0 - smoothstep(0.25 - edge, 0.25 + edge, abs(fract(bay) - 0.5));
    float recess = slit * (1.0 - smoothstep(6.8, 7.4, abs(along))) * tower * wall
      * smoothstep(31.1, 31.6, h) * (1.0 - smoothstep(39.6, 40.1, h));
    paint *= 1.0 - 0.88 * max(openings, recess);

    // Grazing uplights alternate with the recesses between the piers.
    float beam = 0.5 + 0.5 * cos(along * 0.722);
    float pool = 0.21 + 0.65 * beam * beam + 0.16 * smoothstep(9.0, 19.0, h);
    float azimuth = 0.48 + 0.52 * max(dot(n, vec3(0.86, 0.0, -0.51)), 0.0);
    float flood = mix(pool, 0.62 + 0.38 * beam, tower) * azimuth;
    vec3 wash = vEmission * flood * (0.16 + 0.84 * wall) * (1.0 - 0.94 * openings);
    if (vType == 1.0) wash = vec3(0.014, 0.020, 0.023) * (0.73 + 0.27 * n.x);
    if (tower > 0.5) {
      float graze = 0.68 + 0.32 * cos(h * 0.41);
      float shadow = smoothstep(41.3, 42.2, h) * (1.0 - smoothstep(43.4, 44.0, h))
        * (1.0 - smoothstep(10.0, 10.6, abs(along)));
      wash *= (1.0 - 0.985 * recess) * graze * (0.50 + 0.50 * smoothstep(21.0, 30.0, h));
      wash *= 1.0 - 0.88 * shadow;
    }
    // Only the narrow nosings pick up light above the upper cornice.
    if (vType == 4.0) {
      wash = vEmission * azimuth * (0.32 + 0.67 * wall);
      wash += vec3(0.26, 0.26, 0.19) * lip * wall * float(h > 50.7 && h < 60.6);
    }
    if (vType == 5.0) wash = vEmission * (0.62 + 0.38 * wall);
    if (vType == 0.0 && vLocal.x > 43.0 && abs(vLocal.z) < 17.0) wash *= 0.34;
    vec3 windows = vec3(0.25, 0.15, 0.065) * openings * occupied;
    float dist = distance(cameraPosition, vWorld);
    vec3 color = stone * paint * (uAmbient + uKeyColor * (0.16 + direct * 0.84));
    gl_FragColor = vec4(mix(color, hazeColor(vWorld), surfaceFog(dist))
      + (stone * wash + windows) * uLights * lightFog(dist), 1.0);
  }
`;

/** Create a stone landmark with local east/up/south coordinates and a stepped stone crown. */
export function createNationalDiet(uniforms: SharedUniforms): THREE.Mesh {
  const geometries: THREE.BufferGeometry[] = [];
  const halfW = WIDTH / 2;
  // The four perimeter ranges enclose the chambers and light wells.
  box(geometries, STONE, WIDTH, 2.8, LENGTH, 0, 1.4, 0);
  function wing(x: number, z: number, w: number, length: number, top: number) {
    box(geometries, STONE, w, top - 2.8, length, x, (top + 2.8) / 2, z);
    box(geometries, STONE, w + 1, 0.58, length + 1, x, top, z);
    roof(geometries, ROOF, w + 1, length + 1, 2.4, x, top + 0.29, z);
  }
  for (const sign of [-1, 1]) {
    wing(sign * 34, 0, 14, LENGTH - 36, 18.7);
    wing(0, sign * (LENGTH / 2 - 10), WIDTH, 20, WALL_HEIGHT);
    wing(-5, sign * 51, 37, 42, 23);
    for (const end of [-1, 1]) {
      wing(end * 35, sign * 49, 18, 18, WALL_HEIGHT);
    }
  }
  wing(0, 0, WIDTH, 34, WALL_HEIGHT);

  // Each chamber has a raised, warm-lit monitor set along the roof ridge.
  for (const side of [-1, 1]) {
    const x = -5;
    const z = side * 51;
    box(geometries, CROWN, 5.4, 0.935, 24, x, 25.6675, z);
    box(geometries, SKYLIGHT, 4.4, 1.0, 22, x, 26.635, z);
    for (let i = 0; i < 9; i++) {
      box(geometries, CROWN, 4.55, 1.0, 0.12, x, 26.635, z + (i - 4) * 2.65);
    }
    roof(geometries, ROOF, 4.9, 23.5, 0.7, x, 27.135, z, 0.9);
  }

  // Recess the entrance behind the flat lintel and square piers.
  const porticoX = halfW + 4;
  box(geometries, STONE, 10, 6, 31, porticoX - 1.2, 3, 0);
  box(geometries, STONE, 10, 2, 31, porticoX - 1.2, 20, 0);
  for (let i = 0; i < 6; i++) {
    box(geometries, COLUMN, 2, 13, 2.2, porticoX, 12.5, (i - 2.5) * 4.5);
  }
  for (let i = 0; i < 13; i++) {
    const rise = ((13 - i) * 6) / 14;
    box(geometries, STONE, 1.0, rise, 22 + i * 0.55, porticoX + 4.3 + i, rise / 2, 0);
  }

  // Central lantern, flanking piers and the cornice beneath the dark roof.
  box(geometries, TOWER, 35, 7.5, 36, 0, 24.65, 0);
  box(geometries, TOWER, 28, 17, 28, 0, 36.9, 0);
  for (const side of [-1, 1]) {
    for (const end of [-1, 1]) {
      box(geometries, TOWER, 4.5, 14.5, 4.5, 13 * end, 35.4, 13 * side);
    }
    for (const h of [30.2, 41.7, 44.7]) {
      box(geometries, TOWER, 1.6, 1.2, 21, 14.4 * side, h, 0);
      box(geometries, TOWER, 21, 1.2, 1.6, 0, h, 14.4 * side);
    }
  }
  // Projecting stone piers break up the five recessed bays of the lantern.
  for (const along of [-7.5, -4.5, -1.5, 1.5, 4.5, 7.5]) {
    for (const side of [-1, 1]) {
      box(geometries, TOWER, 0.8, 8.3, 1.25, side * 14.25, 35.55, along);
      box(geometries, TOWER, 1.25, 8.3, 0.8, along, 35.55, side * 14.25);
    }
  }
  box(geometries, CROWN, 26, 1.5, 26, 0, 46.15, 0);
  box(geometries, TOWER, 25, 3.8, 25, 0, 48.8, 0);
  for (let i = 0; i < 9; i++) {
    const width = 24 - i * 2.05;
    box(geometries, CROWN, width, 1.1, width, 0, 51.25 + i * 1.1, 0);
  }
  // Small lantern at the apex, separated from the roof by a ledge.
  box(geometries, TOWER, 6.1, 0.55, 6.1, 0, 60.875, 0);
  box(geometries, CROWN, 4.6, 2.2, 4.6, 0, 62.25, 0);
  for (const side of [-1, 1]) {
    for (const offset of [-1.95, -0.65, 0.65, 1.95]) {
      box(geometries, TOWER, 0.5, 2.2, 0.5, side * 2.4, 62.25, offset);
      box(geometries, TOWER, 0.5, 2.2, 0.5, offset, 62.25, side * 2.4);
    }
  }
  box(geometries, TOWER, 5.7, 0.6, 5.7, 0, 63.65, 0);
  box(geometries, CROWN, 4.8, 0.8, 4.8, 0, 64.35, 0);
  box(geometries, CROWN, 2.2, 0.7, 2.2, 0, TOWER_HEIGHT - 0.35, 0);

  const merged = mergeGeometries(geometries, false);
  for (const geometry of geometries) geometry.dispose();
  if (!merged) throw new Error('Could not merge National Diet geometry');
  merged.computeBoundingBox();
  merged.computeBoundingSphere();
  const material = new THREE.ShaderMaterial({
    uniforms: { ...uniforms },
    vertexShader,
    fragmentShader,
  });
  const mesh = new THREE.Mesh(merged, material);
  mesh.position.set(DIET_X, 0, DIET_Z);
  mesh.rotation.y = DIET_YAW;
  mesh.name = 'National Diet Building';
  return mesh;
}
