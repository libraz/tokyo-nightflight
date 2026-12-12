/** Adjacent National Diet offices, library and low service wings. */
import * as THREE from 'three';
import type { SharedUniforms } from './environment.ts';
import { DIET_X, DIET_YAW, DIET_Z } from './national-diet.ts';
import { ATMOSPHERE_GLSL, HASH_GLSL } from './shader-chunks.ts';

type Building = {
  x: number;
  z: number;
  width: number;
  depth: number;
  height: number;
  floors: number;
  bay: number;
  style: number;
  seed: number;
  baseY?: number;
};

const buildings: Building[] = [
  // Three 12-storey members' office buildings west of the Diet grounds.
  { x: -182, z: -128, width: 94, depth: 34, height: 53, floors: 12, bay: 4.8, style: 0, seed: 11 },
  { x: -182, z: 0, width: 94, depth: 34, height: 53, floors: 12, bay: 4.8, style: 0, seed: 23 },
  { x: -182, z: 128, width: 94, depth: 34, height: 53, floors: 12, bay: 4.8, style: 0, seed: 37 },

  // Lower western connectors meet the office blocks and step away from the road.
  { x: -239, z: -153, width: 22, depth: 48, height: 19, floors: 4, bay: 5.2, style: 1, seed: 53 },
  { x: -239, z: -36, width: 22, depth: 84, height: 19, floors: 4, bay: 5.2, style: 1, seed: 61 },
  { x: -239, z: 153, width: 22, depth: 48, height: 19, floors: 4, bay: 5.2, style: 1, seed: 71 },

  // Four low wings inside the fenced Diet compound, north and south of the hall.
  { x: -49, z: -145, width: 34, depth: 22, height: 16, floors: 4, bay: 4.5, style: 2, seed: 83 },
  { x: 4, z: -145, width: 34, depth: 22, height: 19, floors: 5, bay: 4.5, style: 2, seed: 97 },
  { x: -49, z: 145, width: 34, depth: 22, height: 16, floors: 4, bay: 4.5, style: 2, seed: 109 },
  { x: 4, z: 145, width: 34, depth: 22, height: 19, floors: 5, bay: 4.5, style: 2, seed: 127 },

  // National Diet Library wings surround an open courtyard and raised stack.
  { x: -32, z: -285, width: 18, depth: 68, height: 18, floors: 4, bay: 5.4, style: 3, seed: 139 },
  { x: 50, z: -285, width: 18, depth: 68, height: 18, floors: 4, bay: 5.4, style: 3, seed: 149 },
  { x: 9, z: -243, width: 100, depth: 16, height: 18, floors: 4, bay: 5.4, style: 3, seed: 151 },
  { x: 9, z: -327, width: 100, depth: 16, height: 18, floors: 4, bay: 5.4, style: 3, seed: 157 },
  {
    x: 9,
    z: -285,
    width: 43,
    depth: 42,
    height: 31,
    floors: 7,
    bay: 5.4,
    style: 3,
    seed: 167,
  },
  { x: 9, z: -346, width: 84, depth: 18, height: 14, floors: 3, bay: 5.2, style: 3, seed: 163 },
];

const vertexShader = /* glsl */ `
attribute vec3 aSize;
attribute vec4 aFacade;
attribute float aSeed;
varying vec3 vWorld;
varying vec3 vLocal;
varying vec3 vNormal;
varying vec3 vFace;
varying vec4 vFacade;
varying float vSeed;

void main() {
  vLocal = position * aSize;
  vFace = normal;
  vFacade = aFacade;
  vSeed = aSeed;
  vec4 instancePosition = instanceMatrix * vec4(position, 1.0);
  vWorld = (modelMatrix * instancePosition).xyz;
  vNormal = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * (normal / aSize));
  gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
}
`;

const fragmentShader = /* glsl */ `
varying vec3 vWorld;
varying vec3 vLocal;
varying vec3 vNormal;
varying vec3 vFace;
varying vec4 vFacade;
varying float vSeed;
${HASH_GLSL}
${ATMOSPHERE_GLSL}

void main() {
  vec3 n = normalize(vNormal);
  float wall = 1.0 - smoothstep(0.25, 0.63, abs(n.y));
  float h = vLocal.y + 0.5 * vFacade.x;
  float floors = vFacade.y;
  float bayWidth = vFacade.z;
  float style = vFacade.w;
  float along = abs(vFace.x) > 0.5 ? vLocal.z : vLocal.x;
  float floorHeight = vFacade.x / floors;
  vec2 grid = vec2(along / bayWidth, (h - 1.1) / floorHeight);
  vec2 footprint = max(fwidth(grid), vec2(0.001));
  vec2 cell = abs(fract(grid + 0.5) - 0.5);
  vec2 aa = max(footprint * 0.48, vec2(0.014));
  vec2 windowMask = 1.0 - smoothstep(vec2(0.235, 0.28) - aa, vec2(0.295, 0.37) + aa, cell);
  float merged = smoothstep(0.62, 1.75, max(footprint.x, footprint.y));
  windowMask = mix(windowMask, vec2(0.37, 0.40), merged);
  float wallMask = smoothstep(0.4, 1.6, h) * (1.0 - smoothstep(vFacade.x - floorHeight, vFacade.x, h));
  float publicFloor = 1.0 - step(3.5, style);
  float occupied = smoothstep(0.34, 0.76, hash21(floor(grid / vec2(3.0, 2.0))
    + vec2(vSeed * 1.17, 31.7 + style)));
  float suite = 0.34 + 0.66 * hash21(floor(grid) + vec2(vSeed, 71.3));
  float lit = step(0.88 - 0.25 * occupied, suite);
  float pane = windowMask.x * windowMask.y * wall * wallMask * publicFloor;

  float floorLine = 1.0 - smoothstep(0.055, 0.055 + footprint.y * 0.5,
    abs(fract(grid.y + 0.5) - 0.5));
  float pierLine = 1.0 - smoothstep(0.045, 0.045 + footprint.x * 0.5,
    abs(fract(grid.x + 0.5) - 0.5));
  float band = max(floorLine * wall, pierLine * wall * (1.0 - pane));
  vec3 stone = style < 0.5 ? vec3(0.17, 0.20, 0.22)
    : style < 1.5 ? vec3(0.20, 0.20, 0.18)
    : style < 2.5 ? vec3(0.23, 0.22, 0.19) : vec3(0.18, 0.19, 0.18);
  vec3 glazing = style < 0.5 ? vec3(0.075, 0.11, 0.14)
    : style < 2.5 ? vec3(0.13, 0.14, 0.13) : vec3(0.10, 0.115, 0.12);
  vec3 daylight = uAmbient + uKeyColor * (0.17 + 0.83 * max(dot(n, uKeyDir), 0.0));
  vec3 color = mix(stone, glazing, pane * 0.38);
  color *= daylight;
  color *= 1.0 - 0.14 * band;
  float dist = distance(cameraPosition, vWorld);

  vec3 warm = vec3(1.0, 0.61, 0.31);
  vec3 neutral = vec3(0.76, 0.83, 0.91);
  float coolMix = hash21(floor(grid) + vec2(vSeed * 2.3, 9.7));
  vec3 interior = mix(warm, neutral, smoothstep(0.42, 0.85, coolMix));
  float activity = style < 0.5 ? 0.23 : style < 1.5 ? 0.16 : style < 2.5 ? 0.12 : 0.11;
  float suiteMean = 0.32 + 0.68 * occupied;
  float emissive = pane * mix(lit, suiteMean * 0.38, merged) * activity;
  color += interior * emissive * uLights * lightFog(dist);

  float roof = smoothstep(0.39, 0.48, vFace.y);
  float roofWear = hash21(vec2(vSeed, 4.1));
  vec3 nightRoof = vec3(0.016, 0.020, 0.026) * (0.68 + 0.2 * roofWear);
  vec3 dayRoof = vec3(0.31, 0.31, 0.29) * daylight;
  color = mix(color, mix(dayRoof, nightRoof, uLights), roof);
  float equipment = step(3.5, style);
  color = mix(color, vec3(0.09, 0.10, 0.10) * (uAmbient + uKeyColor * 0.24),
    equipment * (0.25 + 0.65 * roof));

  color = mix(color, hazeColor(vWorld), surfaceFog(dist));
  gl_FragColor = vec4(color, 1.0);
}
`;

/** Build the nearby members' offices, annexes and national library in one draw. */
export function createDietOffices(uniforms: SharedUniforms): THREE.InstancedMesh {
  const records = [...buildings];

  // Small rooftop service boxes bring a little relief to the large office roofs.
  for (const building of buildings.slice(0, 3)) {
    const n = Math.floor(building.seed % 3) + 2;
    for (let i = 0; i < n; i++) {
      records.push({
        x: building.x - building.width * 0.31 + (i / Math.max(1, n - 1)) * building.width * 0.62,
        z: building.z + (i % 2 ? 5.2 : -5.2),
        width: 6.0 + (i % 2) * 1.8,
        depth: 5.0,
        height: 1.7 + (i % 3) * 0.45,
        floors: 1,
        bay: 2.5,
        style: 4,
        seed: building.seed + 0.17 * i,
        baseY: building.height,
      });
    }
  }

  const geometry = new THREE.BoxGeometry(1, 1, 1);
  const mesh = new THREE.InstancedMesh(
    geometry,
    new THREE.ShaderMaterial({
      uniforms,
      vertexShader,
      fragmentShader,
      side: THREE.FrontSide,
    }),
    records.length,
  );
  const sizes = new Float32Array(records.length * 3);
  const facade = new Float32Array(records.length * 4);
  const seeds = new Float32Array(records.length);
  const matrix = new THREE.Matrix4();

  records.forEach((building, index) => {
    const { width, depth, height } = building;
    sizes.set([width, height, depth], index * 3);
    facade.set([height, building.floors, building.bay, building.style], index * 4);
    seeds[index] = building.seed;
    matrix.makeScale(width, height, depth);
    matrix.setPosition(building.x, (building.baseY ?? 0) + height / 2, building.z);
    mesh.setMatrixAt(index, matrix);
  });

  mesh.geometry.setAttribute('aSize', new THREE.InstancedBufferAttribute(sizes, 3));
  mesh.geometry.setAttribute('aFacade', new THREE.InstancedBufferAttribute(facade, 4));
  mesh.geometry.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 1));
  mesh.instanceMatrix.needsUpdate = true;
  mesh.position.set(DIET_X, 0, DIET_Z);
  mesh.rotation.y = DIET_YAW;
  mesh.name = 'National Diet offices and library';
  mesh.computeBoundingBox();
  mesh.computeBoundingSphere();
  return mesh;
}
