/** Instanced foliage and low park lighting in local east/south metres. */
import * as THREE from 'three';
import { DIET_GROUNDS, DIET_PATH_PATCHES } from './diet-grounds.ts';
import type { SharedUniforms } from './environment.ts';
import { DIET_X, DIET_Z } from './national-diet.ts';
import {
  ATMOSPHERE_GLSL,
  BACKGROUND_DEPTH_GLSL,
  BACKGROUND_ORDER,
  HASH_GLSL,
  STREET_GLSL,
} from './shader-chunks.ts';
import { cullWhenDark, MAIN_VIEW_LAYER } from './visibility.ts';

interface Samples {
  trees: number[];
  lamps: number[];
  surfaces?: ParkSurface[];
  relief?: Record<string, number[]>;
}

interface ParkSurface {
  x: number;
  z: number;
  size: number;
  step: number;
  runs: number[];
}

const surfaceVertex = /* glsl */ `
varying vec3 vPos;
varying vec2 vUv;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vPos = world.xyz;
  vUv = uv;
  gl_Position = projectionMatrix * viewMatrix * world;
  ${BACKGROUND_DEPTH_GLSL}
}
`;

const surfaceFragment = /* glsl */ `
${ATMOSPHERE_GLSL}
${HASH_GLSL}
${STREET_GLSL}
uniform float uNightSky;
uniform sampler2D uParkSurface;
uniform sampler2D uParkRelief;
uniform float uParkExtent;
varying vec3 vPos;
varying vec2 vUv;

float relief(vec2 uv) {
  int segments = textureSize(uParkRelief, 0).x - 1;
  vec2 grid = clamp(uv, 0.0, 1.0) * float(segments);
  ivec2 cell = min(ivec2(floor(grid)), ivec2(segments - 1));
  vec2 f = grid - vec2(cell);
  float a = texelFetch(uParkRelief, cell, 0).r;
  float b = texelFetch(uParkRelief, cell + ivec2(0, 1), 0).r;
  float c = texelFetch(uParkRelief, cell + ivec2(1, 1), 0).r;
  float d = texelFetch(uParkRelief, cell + ivec2(1, 0), 0).r;

  // PlaneGeometry splits each cell along the southwest-to-northeast diagonal.
  float height = f.x + f.y <= 1.0
    ? a * (1.0 - f.x - f.y) + b * f.y + d * f.x
    : b * (1.0 - f.x) + c * (f.x + f.y - 1.0) + d * (1.0 - f.y);
  return height * (255.0 / 128.0);
}

// Look back towards the moon through progressively wider bands of canopy.
// Red minus alpha isolates actual tree shade, excluding holes and ponds.
float canopy(vec2 uv, float lod) {
  vec4 sampleLand = textureLod(uParkSurface, uv, lod);
  return sampleLand.r - sampleLand.a;
}

void main() {
  if (uNightSky <= 0.0) discard;
  vec4 land = texture2D(uParkSurface, vUv);
  float road = smoothstep(0.04, 0.34, streetLightMap(vPos.xz).r);
  if (land.r <= 0.0) discard;

  // Normalize filtered channels at pond edges and narrow strips of grass.
  vec3 cover = land.gba / land.r;
  vec2 edge = min(vUv, 1.0 - vUv);
  float dist = distance(cameraPosition, vPos);
  if (dist >= 5200.0) discard;
  float fade = smoothstep(0.0, 0.03, min(edge.x, edge.y))
    * (1.0 - smoothstep(1800.0, 5200.0, dist));
  float grain = 0.73 + 0.36 * valueNoise(vPos.xz / 36.0)
    + 0.18 * valueNoise(vPos.xz / 7.0);
  vec3 turf = mix(vec3(0.84, 1.02, 0.61), vec3(0.38, 0.49, 0.34), cover.x);
  vec3 material = mix(turf, vec3(2.35, 1.95, 1.30), cover.y);
  vec2 ray = uKeyDir.xz / (max(uKeyDir.y, 0.12) * uParkExtent);
  float shade = 0.25 * canopy(vUv + ray * 3.0, 1.5)
              + 0.50 * canopy(vUv + ray * 6.0, 2.0)
              + 0.25 * canopy(vUv + ray * 9.0, 2.5);
  float moon = smoothstep(0.70, 1.0, uNightSky);
  vec3 reflected = uAmbient * material * grain * cover.z
    * mix(1.0, relief(vUv) * (1.0 - 0.78 * shade), moon);
  gl_FragColor = vec4(reflected, 0.46 * land.r * fade * uNightSky * (1.0 - road));
}
`;

function createSurfaceTexture(surface: ParkSurface, trees: number[]): THREE.DataTexture | null {
  const { size, runs, step } = surface;
  if (!Number.isSafeInteger(size) || size <= 0 || !(step > 0) || !runs.length) return null;
  const rgba = new Uint8Array(size * size * 4);
  let offset = 0;
  for (const encoded of runs) {
    const length = Math.floor(encoded / 4);
    const kind = encoded % 4;
    const end = offset + length;
    if (!Number.isSafeInteger(encoded) || length <= 0 || end > size * size) return null;
    for (let i = offset; kind !== 0 && i < end; i++) {
      const p = i * 4;
      rgba[p] = 255;
      rgba[p + 1] = kind === 2 ? 255 : 0;
      rgba[p + 2] = kind === 3 ? 255 : 0;
      rgba[p + 3] = 255;
    }
    offset = end;
  }
  if (offset !== size * size) return null;

  // Bake soft canopy occlusion into alpha once. Overlapping crowns keep
  // the darkest shade so dense woods still receive some ambient light.
  const radius = 10 / step;
  for (let i = 0; i < trees.length; i += 2) {
    const cx = (trees[i] - surface.x) / step;
    const cz = (trees[i + 1] - surface.z) / step;
    if (cx < -radius || cx >= size + radius || cz < -radius || cz >= size + radius) continue;
    for (let z = Math.max(0, Math.ceil(cz - radius)); z <= cz + radius && z < size; z++) {
      for (let x = Math.max(0, Math.ceil(cx - radius)); x <= cx + radius && x < size; x++) {
        const falloff = 1 - ((x - cx) ** 2 + (z - cz) ** 2) / (radius * radius);
        if (falloff <= 0) continue;
        const a = (z * size + x) * 4 + 3;
        rgba[a] = Math.min(rgba[a], Math.round(255 * (1 - 0.68 * falloff ** 2)));
      }
    }
  }

  const texture = new THREE.DataTexture(rgba, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

function createParkSurfaces(
  uniforms: SharedUniforms,
  { surfaces, trees, relief }: Samples,
): THREE.Mesh[] {
  if (!surfaces?.length) return [];
  const meshes: THREE.Mesh[] = [];
  for (const surface of surfaces) {
    const texture = createSurfaceTexture(surface, trees);
    if (!texture) continue;

    const extent = surface.size * surface.step;
    const segments = Math.ceil(extent / 10);
    const samples = relief?.[[surface.x, surface.z, surface.size, surface.step].join(',')];
    const validRelief =
      Array.isArray(samples) &&
      samples.length === (segments + 1) ** 2 &&
      samples.every((sample) => Number.isInteger(sample) && sample >= 79 && sample <= 167);
    const reliefSegments = validRelief ? segments : 1;
    const reliefSamples = validRelief ? samples : [128, 128, 128, 128];
    const reliefTexture = new THREE.DataTexture(
      new Uint8Array(reliefSamples),
      reliefSegments + 1,
      reliefSegments + 1,
      THREE.RedFormat,
      THREE.UnsignedByteType,
    );
    reliefTexture.unpackAlignment = 1;
    reliefTexture.needsUpdate = true;

    const geometry = new THREE.PlaneGeometry(extent, extent);
    geometry.rotateX(-Math.PI / 2);
    const uv = geometry.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i));
    const material = new THREE.ShaderMaterial({
      uniforms: {
        ...uniforms,
        uParkSurface: { value: texture },
        uParkRelief: { value: reliefTexture },
        uParkExtent: { value: extent },
      },
      vertexShader: surfaceVertex,
      fragmentShader: surfaceFragment,
      side: THREE.FrontSide,
      transparent: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.SrcAlphaFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      blendEquation: THREE.AddEquation,
      blendSrcAlpha: THREE.OneFactor,
      blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
      blendEquationAlpha: THREE.AddEquation,
      depthFunc: THREE.LessEqualDepth,
      depthWrite: false,
      stencilWrite: true,
      stencilRef: 1,
      stencilFunc: THREE.NotEqualStencilFunc,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(
      surface.x + ((surface.size - 1) * surface.step) / 2,
      0,
      surface.z + ((surface.size - 1) * surface.step) / 2,
    );
    mesh.renderOrder = BACKGROUND_ORDER.park;
    mesh.layers.set(MAIN_VIEW_LAYER);
    cullWhenDark(mesh, uniforms.uNightSky);
    meshes.push(mesh);
  }
  return meshes;
}

const vertex = /* glsl */ `
uniform float uNightSky;
varying vec3 vPos;
varying vec3 vNormal;
flat varying vec3 vFace;
varying vec3 vColor;
varying vec2 vUv;
void main(){
  vPos = (instanceMatrix * vec4(position,1.0)).xyz;
  vNormal = normalize(mat3(instanceMatrix) * normal);
  // Round the light across crowns without adding geometry.
  mat3 basis = mat3(instanceMatrix);
  float radialWeight = 0.87 * uNightSky;
  vFace = vNormal * (1.0 - radialWeight);
  vNormal = vec3(0.0);
  if (radialWeight > 0.0) {
    vec3 scale2 = vec3(dot(basis[0],basis[0]), dot(basis[1],basis[1]), dot(basis[2],basis[2]));
    vec3 radial = normalize(basis * (position / scale2));
    vNormal = radial * radialWeight;
  }
  vColor = instanceColor;
  vUv = uv;
  gl_Position = projectionMatrix * viewMatrix * vec4(vPos,1.0);
}
`;

// Upright cylinders need just their base X/Z, height and a lamp flag.
const stemVertex = /* glsl */ `
attribute vec4 aStem;
varying vec3 vPos;
varying vec3 vNormal;
flat varying vec3 vFace;
varying vec3 vColor;
void main(){
  bool lamp = aStem.w > 0.5;
  float width = lamp ? 0.35 : 1.0;
  vec3 scale = vec3(width, aStem.y, width);
  vPos = position * scale + vec3(aStem.x, aStem.y * 0.5, aStem.z);
  vNormal = normalize(normal * scale);
  vFace = vec3(0.0);
  vColor = vec3(0.12, lamp ? 0.13 : 0.08, 0.0);
  gl_Position = projectionMatrix * viewMatrix * vec4(vPos,1.0);
}
`;

// Park vertices are already in city space. A 900 m cell's sphere extends
// hundreds of metres above the trees, especially wasteful in the mirror.
function cullParkCell(mesh: THREE.Mesh, bounds: THREE.Box3): void {
  mesh.intersectsFrustum = (frustum) =>
    frustum.intersectsObject(mesh) && frustum.intersectsBox(bounds);
}

function stemGeometry(
  cylinder: THREE.CylinderGeometry,
  data: Float32Array,
): THREE.InstancedBufferGeometry {
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setIndex(cylinder.index);
  geometry.setAttribute('position', cylinder.getAttribute('position'));
  geometry.setAttribute('normal', cylinder.getAttribute('normal'));
  const stems = new THREE.InstancedBufferAttribute(data, 4);
  geometry.setAttribute('aStem', stems);
  geometry.instanceCount = stems.count;
  // Three cannot infer the cell bounds from a custom instance attribute.
  const bounds = new THREE.Box3().setFromBufferAttribute(stems);
  bounds.min.y = 0;
  geometry.boundingBox = bounds.expandByScalar(cylinder.parameters.radiusBottom + 0.01);
  geometry.boundingSphere = bounds.getBoundingSphere(new THREE.Sphere());
  return geometry;
}

const foliage = /* glsl */ `
${ATMOSPHERE_GLSL}
${HASH_GLSL}
${STREET_GLSL}
uniform float uNightSky;
varying vec3 vPos;
varying vec3 vNormal;
flat varying vec3 vFace;
varying vec3 vColor;
void main(){
  vec3 n = normalize(vFace + vNormal);
  float grain = valueNoise(vPos.xz * 0.67 + vPos.y * 0.3);
  vec3 light = uAmbient * (0.48 + 0.45 * n.y) + uKeyColor * max(dot(n,uKeyDir),0.0);
  // The blue channel stores lamp exposure separately from leaf colour.
  vec3 leaves = vec3(vColor.rg, 0.33 * vColor.g) * light * (0.62 + 0.66 * grain);
  if (uNightSky > 0.0) {
    // Upper branches catch diffuse sky light, while gaps and lower leaves
    // stay in shade. Vary the density across a stand, not just per tree.
    grain = mix(grain, 0.5, uNightSky * smoothstep(1.0, 3.5, length(fwidth(vPos))));
    float height = smoothstep(3.0, 13.0, vPos.y);
    float sky = height * (0.25 + 0.75 * max(n.y, 0.0));
    float density = valueNoise(vPos.xz / 32.0);
    float foliage = (0.56 + 0.88 * grain) * (0.38 + density) * vColor.g;
    vec3 fill = vec3(0.066, 0.087, 0.108) * sky;
    // Look toward the facing side of the crown. A filtered patch of the
    // street map lets light reach the verge without filling the entire park.
    vec2 p = vPos.xz + n.xz * 18.0;
    vec2 uv = (p - uStreetBounds.xy) / (uStreetBounds.zw - uStreetBounds.xy);
    vec3 street = textureLod(uStreetMap, uv, 2.2).rgb;
    vec3 spill = streetLampColor(p) * street.r + 0.25 * districtLight(street);
    fill += spill * (0.58 - 0.32 * height);
    leaves += fill * foliage * uNightSky;
  }
  // Soft highlights from path lamps on the lower branches.
  leaves += vec3(1.0,0.60,0.19) * vColor.b * (1.0 - n.y) * grain * uLights;
  gl_FragColor = vec4(mix(leaves,hazeColor(vPos),surfaceFog(distance(cameraPosition,vPos))),1.0);
}
`;

const pool = /* glsl */ `
${ATMOSPHERE_GLSL}
varying vec3 vPos;
varying vec3 vColor;
varying vec2 vUv;
void main(){
  vec2 p = vUv - 0.5;
  float spot = exp(-dot(p,p) * 24.0);
  gl_FragColor = vec4(vColor * spot * 0.16 * uLights * lightFog(distance(cameraPosition,vPos)),1.0);
}
`;

/** Index crown vertices while keeping each face's provoking vertex normal. */
function createCanopyGeometry(): THREE.BufferGeometry {
  const source = new THREE.IcosahedronGeometry(1, 0);
  const position = source.getAttribute('position');
  const normal = source.getAttribute('normal');
  if (
    source.index ||
    position.count % 3 !== 0 ||
    normal.count !== position.count ||
    position.count / 3 > 65535
  )
    return source;

  const faceCount = position.count / 3;
  const indexedPositions = new THREE.BufferAttribute(new Float32Array(faceCount * 3), 3);
  const indexedNormals = new THREE.BufferAttribute(new Float32Array(faceCount * 3), 3);
  const representative = new Map<string, number>();
  const positionKey = (index: number) =>
    `${position.getX(index)},${position.getY(index)},${position.getZ(index)}`;

  // One vertex per triangle, taken from its last corner. Every icosahedron
  // position occurs as a last corner, so the first two corners can reuse a
  // position-equivalent vertex while the last retains that triangle's normal.
  for (let face = 0; face < faceCount; face++) {
    const sourceIndex = face * 3 + 2;
    indexedPositions.copyAt(face, position as THREE.BufferAttribute, sourceIndex);
    indexedNormals.copyAt(face, normal as THREE.BufferAttribute, sourceIndex);
    const key = positionKey(sourceIndex);
    if (!representative.has(key)) representative.set(key, face);
  }

  const indices = new Uint16Array(position.count);
  for (let face = 0; face < faceCount; face++) {
    const sourceIndex = face * 3;
    const a = representative.get(positionKey(sourceIndex));
    const b = representative.get(positionKey(sourceIndex + 1));
    if (a === undefined || b === undefined) return source;
    indices[sourceIndex] = a;
    indices[sourceIndex + 1] = b;
    indices[sourceIndex + 2] = face;
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', indexedPositions);
  geometry.setAttribute('normal', indexedNormals);
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  geometry.computeBoundingSphere();
  return geometry;
}

const lampVertex = /* glsl */ `
${ATMOSPHERE_GLSL}
uniform float uPixelScale;
attribute vec3 tint;
varying vec3 vGlow;
void main(){
  float d = distance(cameraPosition,position);
  float size = uPixelScale * 3.2 / max(d,1.0);
  gl_PointSize = clamp(size,2.0,10.0);
  vGlow = tint * uLights * lightFog(d) * min(1.0, size * size * 0.25);
  gl_Position = projectionMatrix * viewMatrix * vec4(position,1.0);
}
`;
const lampFragment = /* glsl */ `
varying vec3 vGlow;
void main(){
  vec2 p = gl_PointCoord - 0.5;
  float r = dot(p,p);
  gl_FragColor = vec4(vGlow * (3.4 * exp(-44.0*r) + 0.24 * exp(-12.0*r)),1.0);
}
`;

// Approximate the approaches and busier walks, not a surveyed lamp inventory.
// Centres and half-widths match the sampling squares in scripts/parks.ts.
// Each patch is [east, south, falloff radius] in metres from the park centre.
const parkLights: {
  centre: [number, number];
  radius: number;
  power: number;
  patches: [number, number, number][];
}[] = [
  // Yoyogi: southern promenade and the west and Harajuku approaches.
  // The northern woodland and the paths within Meiji Jingu stay dark.
  {
    centre: [-4907, 65],
    radius: 780,
    power: 0.63,
    patches: [
      [-562, 12, 112],
      [-490, 204, 95],
      [-270, 250, 126],
      [-38, 238, 115],
      [184, 219, 108],
      [303, 251, 88],
      [22, 548, 157],
    ],
  },
  // Ueno: station approach, central walk and the path beside Shinobazu Pond.
  {
    centre: [1900, -4771],
    radius: 560,
    power: 0.68,
    patches: [
      [392, -185, 124],
      [277, -122, 126],
      [158, -179, 105],
      [126, -10, 117],
      [70, 153, 99],
      [-42, 343, 143],
      [-221, 372, 82],
    ],
  },
  // Hamarikyu: leave the interior and the tidal pond in shadow.
  {
    centre: [996, 1331],
    radius: 480,
    power: 0.46,
    patches: [
      [22, -276, 83],
      [-119, -14, 78],
      [-203, 115, 74],
    ],
  },
  // Hibiya, Shinjuku Central and Shiba have shorter urban walks.
  {
    centre: [362, -111],
    radius: 370,
    power: 0.58,
    patches: [
      [-18, -288, 109],
      [210, -243, 98],
      [113, -64, 87],
      [-137, 85, 122],
    ],
  },
  {
    centre: [-5585, -2010],
    radius: 340,
    power: 0.46,
    patches: [
      [-174, -106, 107],
      [-42, -38, 100],
      [-15, 105, 89],
      [25, 253, 92],
    ],
  },
  {
    centre: [-272, 1775],
    radius: 460,
    power: 0.55,
    patches: [
      [128, -410, 127],
      [-155, -37, 89],
      [128, -25, 114],
      [112, 143, 84],
    ],
  },
  {
    centre: [DIET_X, DIET_Z],
    radius: 205,
    power: 0.48,
    patches: DIET_PATH_PATCHES,
  },
  // Imperial Palace East Gardens.
  {
    centre: [453, -1553],
    radius: 510,
    power: 0.38,
    patches: [
      [72, -387, 86],
      [287, 3, 86],
      [274, 243, 86],
      [162, 458, 86],
    ],
  },
];

function pathLight(x: number, z: number): number {
  for (const { centre, radius, power, patches } of parkLights) {
    const dx = x - centre[0],
      dz = z - centre[1];
    if (Math.abs(dx) > radius || Math.abs(dz) > radius) continue;
    let exposure = 0;
    for (const [east, south, reach] of patches) {
      const distance = Math.hypot(dx - east, dz - south);
      exposure = Math.max(exposure, 1 - THREE.MathUtils.smoothstep(distance, 12, reach));
    }
    return exposure * power;
  }
  return 1;
}

export function createPark(uniforms: SharedUniforms, data: Samples): THREE.Group {
  const group = new THREE.Group();
  const canopy = createCanopyGeometry();
  const trunk = new THREE.CylinderGeometry(0.18, 0.31, 1, 5, 1, true);
  const plane = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const trees = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: vertex,
    fragmentShader: foliage,
  });
  const stemMaterial = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: stemVertex,
    fragmentShader: foliage,
  });
  const glow = { uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending };
  const pavement = new THREE.ShaderMaterial({
    ...glow,
    vertexShader: vertex,
    fragmentShader: pool,
  });
  const bulb = new THREE.ShaderMaterial({
    ...glow,
    vertexShader: lampVertex,
    fragmentShader: lampFragment,
  });
  // Small spatial batches keep parks outside the camera frustum off the GPU.
  const cells = new Map<string, Samples>();
  for (const key of ['trees', 'lamps'] as const) {
    for (let i = 0; i < data[key].length; i += 2) {
      const x = data[key][i],
        z = data[key][i + 1];
      const id = `${Math.floor(x / 900)},${Math.floor(z / 900)}`;
      let cell = cells.get(id);
      if (!cell) {
        cell = { trees: [], lamps: [] };
        cells.set(id, cell);
      }
      cell[key].push(x, z);
    }
  }
  // The small garden at the Shibaura tower is absent from the park survey.
  // Keep it in its own final batch so the other parks retain their seeded sizes.
  cells.set('shibaura', {
    trees: [
      715, 3816, 706, 3811, 700, 3823, 714, 3828, 726, 3835, 709, 3845, 718, 3851, 725, 3859, 737,
      3864, 744, 3858, 748, 3872, 724, 3802, 735, 3796, 714, 3793,
    ],
    lamps: [721, 3810, 707, 3835, 732, 3850, 741, 3872, 691, 3814, 682, 3777, 650, 3745],
  });
  cells.set('diet', DIET_GROUNDS);
  // Index lit lamps by their reach, independently of the 900 m draw batches.
  // The closest pole may be switched off, or across a batch boundary.
  const lamps = new Map<string, { x: number; z: number; power: number }[]>();
  const lampPowers = new Map<Samples, number[]>();
  const reach = 30;
  for (const cell of cells.values()) {
    const powers: number[] = [];
    for (let i = 0; i < cell.lamps.length; i += 2) {
      const x = cell.lamps[i],
        z = cell.lamps[i + 1];
      const power = pathLight(x, z);
      powers.push(power);
      if (!power) continue;
      const lamp = { x, z, power };
      const cx = Math.floor(x / reach),
        cz = Math.floor(z / reach);
      for (let a = cx - 1; a <= cx + 1; a++) {
        for (let b = cz - 1; b <= cz + 1; b++) {
          const key = `${a},${b}`;
          const nearby = lamps.get(key);
          if (nearby) nearby.push(lamp);
          else lamps.set(key, [lamp]);
        }
      }
    }
    lampPowers.set(cell, powers);
  }
  const obj = new THREE.Object3D();
  const tint = new THREE.Color();
  const dietGroup = new THREE.Group();
  dietGroup.name = 'Diet gardens';
  let state = 8283;
  function random() {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return state / 4294967296;
  }
  for (const [id, cell] of cells) {
    const cellGroup = id === 'diet' ? dietGroup : group;
    // Preserve the placement RNG sequence for all other parks and daylight.
    const n = cell.lamps.length / 2;
    const power = lampPowers.get(cell) ?? [];
    const count = cell.trees.length / 2;
    // Tree trunks and lamp poles share the same geometry and opaque material.
    const stemData = new Float32Array(4 * (count + n));
    if (count) {
      const crowns = new THREE.InstancedMesh(canopy, trees, count);
      for (let i = 0; i < count; i++) {
        const x = cell.trees[2 * i],
          z = cell.trees[2 * i + 1];
        const scale = id === 'shibaura' ? 0.71 : 1;
        const r = (3.2 + random() * 3.3) * scale;
        const y = 3.5 * scale + r * (0.7 + 0.55 * random());
        stemData[4 * i] = x;
        stemData[4 * i + 1] = y;
        stemData[4 * i + 2] = z;
        obj.position.set(x, y, z);
        obj.scale.set(r, r * (0.75 + random() * 0.51), r * (0.77 + random() * 0.45));
        obj.rotation.set(random() * 0.45, random() * 6.28, random() * 0.3);
        obj.updateMatrix();
        crowns.setMatrixAt(i, obj.matrix);
        let exposure = 0;
        const nearby = lamps.get(`${Math.floor(x / reach)},${Math.floor(z / reach)}`);
        if (nearby) {
          for (const lamp of nearby) {
            const d2 = (lamp.x - x) ** 2 + (lamp.z - z) ** 2;
            if (d2 < reach * reach) exposure += lamp.power * Math.exp(-d2 / 145);
          }
        }
        crowns.setColorAt(
          i,
          tint.setRGB(
            0.043 + random() * 0.058,
            0.085 + random() * 0.092,
            0.11 * Math.min(1, exposure),
          ),
        );
      }
      crowns.computeBoundingBox();
      if (crowns.boundingBox) cullParkCell(crowns, crowns.boundingBox.expandByScalar(0.01));
      if (id === 'diet') crowns.name = 'Diet garden trees';
      cellGroup.add(crowns);
    }
    for (let i = 0; i < n; i++) {
      const offset = 4 * (count + i);
      stemData[offset] = cell.lamps[2 * i];
      stemData[offset + 1] = 3.6;
      stemData[offset + 2] = cell.lamps[2 * i + 1];
      stemData[offset + 3] = 1;
    }
    const stems = new THREE.Mesh(stemGeometry(trunk, stemData), stemMaterial);
    if (stems.geometry.boundingBox) cullParkCell(stems, stems.geometry.boundingBox);
    if (id === 'diet') stems.name = 'Diet garden trunks and lamps';
    cellGroup.add(stems);
    if (!n) continue;
    const litCount = power.reduce((sum, value) => sum + Number(value > 0), 0);
    const pools = litCount ? new THREE.InstancedMesh(plane, pavement, litCount) : null;
    const positions: number[] = [],
      colors: number[] = [];
    let litIndex = 0;
    for (let i = 0; i < n; i++) {
      const x = cell.lamps[i * 2],
        z = cell.lamps[i * 2 + 1];
      obj.position.set(x, 0.12, z);
      obj.rotation.set(0, random() * 6.28, 0);
      obj.scale.set(23 + random() * 13, 1, 19 + random() * 12);
      // Even dark lamps consume the same random samples, keeping later cells stable.
      tint
        .setRGB(1, 0.56 + random() * 0.2, 0.22 + random() * 0.16)
        .multiplyScalar(0.46 + random() * 0.54);
      if (pools && power[i] > 0) {
        obj.updateMatrix();
        pools.setMatrixAt(litIndex, obj.matrix);
        colors.push(tint.r * power[i], tint.g * power[i], tint.b * power[i]);
        pools.setColorAt(litIndex, tint.multiplyScalar(power[i] ** 2));
        positions.push(x, 3.6, z);
        litIndex++;
      }
    }
    if (!pools) continue;
    const lights = new THREE.BufferGeometry();
    lights.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    lights.setAttribute('tint', new THREE.Float32BufferAttribute(colors, 3));
    const bulbs = new THREE.Points(lights, bulb);
    pools.layers.set(MAIN_VIEW_LAYER);
    cullWhenDark(pools, uniforms.uLights);
    cullWhenDark(bulbs, uniforms.uLights);
    if (id === 'diet') {
      pools.name = 'Diet garden lamp pools';
      bulbs.name = 'Diet garden path lamps';
    }
    cellGroup.add(pools, bulbs);
  }
  for (const mesh of createParkSurfaces(uniforms, data)) group.add(mesh);
  for (const mesh of createParkSurfaces(uniforms, DIET_GROUNDS)) {
    mesh.name = 'Diet garden ground';
    dietGroup.add(mesh);
  }
  if (dietGroup.children.length) group.add(dietGroup);
  return group;
}
