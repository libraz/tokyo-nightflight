/**
 * A grounded, lightweight reconstruction of Tokyo Tower's open steel frame.
 * Coordinates in the group are metres, with the tower centre at the origin.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { SharedUniforms } from './environment.ts';
import { projectLonLat } from './geo.ts';
import { ATMOSPHERE_GLSL } from './shader-chunks.ts';

const HEIGHT = 333;
const ORIENTATION = THREE.MathUtils.degToRad(-12.5);
const CORNER_ANGLES = [0, 1, 2, 3].map((i) => ORIENTATION + (i * Math.PI) / 2);
const FOOT_HEIGHT = 4;
const FOOT_RADIUS = 60;
const PLINTH_CENTRE = FOOT_RADIUS - 2;
const PODIUM_RADIUS = 48;
const CORNER_CUT = 0.12;
const UP = new THREE.Vector3(0, 1, 0);

type Beam = { a: THREE.Vector3; b: THREE.Vector3; radius: number };

function pointAt(radius: number, angle: number, y: number): THREE.Vector3 {
  return new THREE.Vector3(Math.cos(angle) * radius, y, Math.sin(angle) * radius);
}

/** A square footprint with clipped corners, extruded vertically in tower space. */
function chamferedPrism(
  radius: number,
  height: number,
  y: number,
  topRadius = radius,
): THREE.BufferGeometry {
  const corners = CORNER_ANGLES.map((angle) => pointAt(radius, angle, 0));
  const outline = new THREE.Shape();
  const cut = CORNER_CUT;
  const points = corners.flatMap((corner, i) => {
    const before = corner.clone().lerp(corners[(i + 3) % 4], cut);
    const after = corner.clone().lerp(corners[(i + 1) % 4], cut);
    return [before, after];
  });
  outline.moveTo(points[0].x, -points[0].z);
  for (let i = 1; i < points.length; i++) outline.lineTo(points[i].x, -points[i].z);
  outline.closePath();
  const geometry = new THREE.ExtrudeGeometry(outline, { depth: height, bevelEnabled: false })
    .rotateX(-Math.PI / 2)
    .translate(0, y, 0);
  // Keep the bottom ring on the steel bearings and flare the upper ring out to the glazing.
  if (topRadius !== radius) {
    const position = geometry.getAttribute('position');
    const scale = topRadius / radius;
    for (let i = 0; i < position.count; i++) {
      if (position.getY(i) > y + height / 2) {
        position.setX(i, position.getX(i) * scale);
        position.setZ(i, position.getZ(i) * scale);
      }
    }
    geometry.computeVertexNormals();
  }
  return geometry;
}

function taperedShaft(
  bottom: number,
  top: number,
  height: number,
  y: number,
): THREE.BufferGeometry {
  return new THREE.CylinderGeometry(top, bottom, height, 12, 1, false)
    .rotateY(ORIENTATION)
    .translate(0, y + height / 2, 0);
}

/** Footprint radius follows the surveyed four tower corners and the curved legs. */
function towerRadius(y: number): number {
  const profile: [number, number][] = [
    [FOOT_HEIGHT, FOOT_RADIUS],
    [12, 51],
    [24, 44],
    [42, 37],
    [60, 26],
    [78, 19],
    [100, 15],
    [120, 13],
    [145, 10.5],
    [165, 9],
    [195, 7.2],
    [225, 5.6],
    [250, 4],
    [258, 2.7],
  ];
  for (let i = 1; i < profile.length; i++) {
    const [yb, rb] = profile[i];
    if (y <= yb) {
      const [ya, ra] = profile[i - 1];
      const t = (y - ya) / (yb - ya);
      // A restrained curve gives the familiar inward-sweeping legs.
      const smooth = t * t * (3 - 2 * t);
      return THREE.MathUtils.lerp(ra, rb, smooth);
    }
  }
  return 2.7;
}

function addBeam(
  beamSets: Beam[][],
  type: number,
  a: THREE.Vector3,
  b: THREE.Vector3,
  radius: number,
): void {
  if (a.distanceToSquared(b) < 0.001) return;
  beamSets[type].push({ a, b, radius });
}

function addSquareRing(beamSets: Beam[][], y: number, radius: number, member: number): void {
  const corners = CORNER_ANGLES.map((angle) => pointAt(radius, angle, y));
  for (let i = 0; i < 4; i++)
    addBeam(beamSets, member, corners[i], corners[(i + 1) % 4], member === 0 ? 0.55 : 0.25);
}

function buildFrame(beamSets: Beam[][]): void {
  const ys = [FOOT_HEIGHT];
  for (let y = 10; y <= 250; y += 10) ys.push(y);
  ys.push(258);

  // Each leg stands on three shoes. The two inner chords converge toward
  // the deck, with diagonal ties on all three faces of the truss.
  for (const angle of CORNER_ANGLES) {
    const crossSection = (y: number) => {
      const r = towerRadius(y);
      const width = THREE.MathUtils.lerp(5.1, 1.15, (y - FOOT_HEIGHT) / (140 - FOOT_HEIGHT));
      const centre = pointAt(r - width, angle, y);
      const offset = pointAt(width * 0.83, angle + Math.PI / 2, 0);
      return [pointAt(r, angle, y), centre.clone().add(offset), centre.clone().sub(offset)];
    };
    let lower = crossSection(FOOT_HEIGHT);
    for (let i = 1; i < ys.length; i++) {
      const y = ys[i];
      const radius = THREE.MathUtils.lerp(1.18, 0.26, ys[i - 1] / 258);
      if (y > 140) {
        addBeam(
          beamSets,
          0,
          pointAt(towerRadius(ys[i - 1]), angle, ys[i - 1]),
          pointAt(towerRadius(y), angle, y),
          radius,
        );
        continue;
      }
      const upper = crossSection(y);
      for (let j = 0; j < 3; j++) {
        const next = (j + 1) % 3;
        addBeam(beamSets, j === 0 ? 0 : 1, lower[j], upper[j], j === 0 ? radius : 0.46 * radius);
        addBeam(beamSets, 2, upper[j], upper[next], 0.21);
        addBeam(beamSets, 2, lower[j], upper[next], 0.22);
        if (y <= 60) addBeam(beamSets, 2, lower[next], upper[j], 0.19);
      }
      lower = upper;
    }
  }

  // Perimeter rings, face struts, X braces and centre cross-members.
  for (let i = 0; i < ys.length - 1; i++) {
    const y0 = ys[i];
    const y1 = ys[i + 1];
    const r0 = towerRadius(y0);
    const r1 = towerRadius(y1);
    if (y0 < 40) continue;
    addSquareRing(beamSets, y0, r0, 1);
    if (i === ys.length - 2) addSquareRing(beamSets, y1, r1, 1);
    for (let side = 0; side < 4; side++) {
      const a0 = pointAt(r0, CORNER_ANGLES[side], y0);
      const b0 = pointAt(r0, CORNER_ANGLES[(side + 1) % 4], y0);
      const a1 = pointAt(r1, CORNER_ANGLES[side], y1);
      const b1 = pointAt(r1, CORNER_ANGLES[(side + 1) % 4], y1);
      const mid0 = a0.clone().lerp(b0, 0.5);
      const mid1 = a1.clone().lerp(b1, 0.5);
      addBeam(beamSets, 1, a0, mid1, 0.29);
      addBeam(beamSets, 1, b0, mid1, 0.29);
      addBeam(beamSets, 1, mid0, a1, 0.24);
      addBeam(beamSets, 1, mid0, b1, 0.24);
      addBeam(beamSets, 2, mid0, mid1, 0.13);
    }
  }

  // Curved lower chords span the open bays below the first horizontal ring.
  for (let side = 0; side < 4; side++) {
    const a = CORNER_ANGLES[side];
    const b = CORNER_ANGLES[(side + 1) % 4];
    const section = (t: number, y: number) =>
      pointAt(towerRadius(y), a, y).lerp(pointAt(towerRadius(y), b, y), t);
    let previous = section(0, 10);
    for (let j = 1; j <= 16; j++) {
      const t = j / 16;
      const arch = section(t, 10 + 26 * Math.sqrt(4 * t * (1 - t)));
      const top = section(t, 40);
      addBeam(beamSets, 0, previous, arch, 0.63);
      addBeam(beamSets, 1, previous, top, 0.29);
      addBeam(beamSets, 2, arch, top, 0.22);
      previous = arch;
    }
  }

  // Horizontal truss braces where the main legs draw together.
  for (const y of [52, 70, 88, 108, 130, 145, 166, 190, 215, 238, 250]) {
    const r = towerRadius(y);
    const inset = y < 80 ? 4.2 : 1.3;
    for (let i = 0; i < 4; i++) {
      const p = pointAt(r - inset, CORNER_ANGLES[i], y);
      const q = pointAt(r - inset, CORNER_ANGLES[(i + 1) % 4], y);
      addBeam(beamSets, 2, p, pointAt(r, CORNER_ANGLES[i], y), 0.21);
      addBeam(beamSets, 2, p, q, y < 80 ? 0.21 : 0.12);
    }
  }
}

function makeInstancedBeams(
  beams: Beam[],
  material: THREE.Material,
  geometry: THREE.BufferGeometry,
): THREE.InstancedMesh | null {
  if (beams.length === 0) return null;
  const mesh = new THREE.InstancedMesh(geometry, material, beams.length);
  const matrix = new THREE.Matrix4();
  const quaternion = new THREE.Quaternion();
  const midpoint = new THREE.Vector3();
  const direction = new THREE.Vector3();
  const scale = new THREE.Vector3();
  for (let i = 0; i < beams.length; i++) {
    const { a, b, radius } = beams[i];
    direction.subVectors(b, a);
    midpoint.addVectors(a, b).multiplyScalar(0.5);
    quaternion.setFromUnitVectors(UP, direction.clone().normalize());
    scale.set(radius, direction.length(), radius);
    matrix.compose(midpoint, quaternion, scale);
    mesh.setMatrixAt(i, matrix);
  }
  mesh.instanceMatrix.needsUpdate = true;
  mesh.computeBoundingSphere();
  return mesh;
}

function addContactShadow(group: THREE.Group, uniforms: SharedUniforms): void {
  const material = new THREE.ShaderMaterial({
    uniforms: { ...uniforms },
    vertexShader: /* glsl */ `
      varying vec2 vLocal;
      varying vec3 vWorld;
      void main() {
        vLocal = vec2(position.x, -position.y);
        vec4 world = modelMatrix * vec4(position, 1.0);
        vWorld = world.xyz;
        gl_Position = projectionMatrix * viewMatrix * world;
      }
    `,
    fragmentShader: /* glsl */ `

      varying vec2 vLocal;
      varying vec3 vWorld;
      ${ATMOSPHERE_GLSL}
      void main() {
        // Fold the four identical footings into the same local quadrant.
        const vec2 axis = vec2(${Math.cos(ORIENTATION)}, ${Math.sin(ORIENTATION)});
        vec2 local = abs(vec2(dot(vLocal, axis), dot(vLocal, vec2(-axis.y, axis.x))));
        vec2 p = vec2(max(local.x, local.y), min(local.x, local.y));
        vec2 foot = p - vec2(${PLINTH_CENTRE.toFixed(1)}, 0.0);
        float d = length(max(abs(foot) - 7.0, 0.0));
        // Match the clipped corners and long faces of the podium above.
        float edge = max((p.x + p.y - ${PODIUM_RADIUS.toFixed(1)}) * 0.707107,
          p.x - ${(PODIUM_RADIUS * (1 - CORNER_CUT)).toFixed(2)});
        float shadow = 0.73 * exp(-d * 0.46) + 0.58 * exp(-max(edge, 0.0) * 0.36);
        // The light pools lie inside the legs, leaving the outside of the plaza dark.
        vec2 lamp = (foot - vec2(-8.0, 5.0)) / vec2(11.0, 6.0);
        float spill = (0.13 * exp(-dot(lamp, lamp)) + 0.042 * exp(-abs(edge - 3.0) * 0.19))
          * smoothstep(0.0, 2.0, min(d, edge)) * uLights;
        vec3 tint = vec3(1.0, 0.24, 0.045) * spill / max(0.001, shadow + spill);
        float dist = distance(vWorld, cameraPosition);
        float alpha = min(1.0, shadow + spill) * (1.0 - surfaceFog(dist));
        gl_FragColor = vec4(tint, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
  });
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(170, 170), material);
  plane.rotation.x = -Math.PI / 2;
  plane.position.y = 0.14;
  plane.renderOrder = 2;
  group.add(plane);
}

// Use tower-space metres for paint bands and lighting across all the separate pieces.
function material(uniforms: SharedUniforms, part: string, gain = 1): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { ...uniforms, uGain: { value: gain } },
    defines: { [part]: 1 },
    vertexShader: /* glsl */ `
      varying vec3 vWorld, vLocal, vNormal;
      void main() {
        vec4 p = vec4(position, 1.0);
        vec3 n = normal;
        #ifdef USE_INSTANCING
          p = instanceMatrix * p;
          n = mat3(instanceMatrix) * n;
        #endif
        vLocal = p.xyz;
        vNormal = normalize(n);
        vWorld = (modelMatrix * p).xyz;
        gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vWorld, vLocal, vNormal;
      uniform float uGain;
      uniform float uTime;
      ${ATMOSPHERE_GLSL}
      vec3 diamondVeilColor(float month) {
        float m = month - 1.0;
        if (m < 0.5) return vec3(1.0, 0.55, 0.08); // Reborn Yellow
        if (m < 1.5) return vec3(1.0, 0.11, 0.20); // Lovely Red
        if (m < 2.5) return vec3(1.0, 0.31, 0.52); // Cherry Pink
        if (m < 3.5) return vec3(0.32, 0.82, 0.30); // Fresh Green
        if (m < 4.5) return vec3(0.20, 0.58, 1.0); // Sky Blue
        if (m < 5.5) return vec3(0.59, 0.31, 0.98); // Wisteria Violet
        if (m < 6.5) return vec3(0.08, 0.48, 0.92); // Sea Blue
        if (m < 7.5) return vec3(0.14, 0.67, 0.28); // Mountain Green
        if (m < 8.5) return vec3(0.64, 0.26, 0.58); // Autumn Purple
        if (m < 9.5) return vec3(1.0, 0.35, 0.12); // Sunset Orange
        if (m < 10.5) return vec3(0.92, 0.12, 0.09); // Maple Red
        return vec3(0.12, 0.49, 0.28); // Forever Green
      }
      float fixturePair(vec3 normal, float angle, float h, float slots, float radius,
        float fixtureY, float power) {
        const float TAU = 6.28318530718;
        float sector = TAU / slots;
        float relative = angle - ${ORIENTATION.toFixed(6)};
        float local = mod(relative + 0.5 * sector, sector) - 0.5 * sector;
        float nearest = angle - local;
        float second = nearest + (local < 0.0 ? -sector : sector);
        float width = 0.20 + max(h - fixtureY, 0.0) * 0.00105;
        vec3 sourceA = vec3(cos(nearest) * radius, fixtureY, sin(nearest) * radius);
        vec3 sourceB = vec3(cos(second) * radius, fixtureY, sin(second) * radius);
        float dA = abs(local);
        float dB = sector - dA;
        float cA = exp(-(dA * dA) / (width * width));
        float cB = exp(-(dB * dB) / (width * width));
        vec3 dirA = normalize(sourceA - vLocal);
        vec3 dirB = normalize(sourceB - vLocal);
        float faceA = 0.22 + 0.78 * max(dot(normal, dirA), 0.0);
        float faceB = 0.22 + 0.78 * max(dot(normal, dirB), 0.0);
        float distA = 1.0 / (1.0 + 0.000055 * dot(vLocal - sourceA, vLocal - sourceA));
        float distB = 1.0 / (1.0 + 0.000055 * dot(vLocal - sourceB, vLocal - sourceB));
        return power * (cA * faceA * distA + cB * faceB * distB);
      }
      float towerSpotlight(float h, float angle, vec3 normal) {
        float ground = fixturePair(normal, angle, h, 12.0, 57.0, 2.0, 1.0);
        float middle = fixturePair(normal, angle, h, 8.0, 25.0, 146.0, 0.88)
          * smoothstep(140.0, 190.0, h);
        float upper = fixturePair(normal, angle, h, 8.0, 11.0, 248.0, 0.68)
          * smoothstep(242.0, 275.0, h);
        return clamp(ground + middle + upper, 0.0, 1.0);
      }
      void main() {
        float h = vLocal.y;
        vec3 n = normalize(vNormal);
        float direct = max(dot(n, uKeyDir), 0.0);
        float angle = atan(vLocal.z, vLocal.x);
        float band = mod(floor(h / 47.6), 2.0);
        if (h > 258.0) band = mod(floor((333.0-h) / 10.7), 2.0);
        vec3 paint = mix(vec3(0.88,0.075,0.012), vec3(0.86), band);
        float flood = 0.32 + 1.04 * towerSpotlight(h, angle, n);
        vec3 lit = mix(vec3(1.0,0.14,0.009), vec3(1.0,0.34,0.045),band) * flood * uGain;
        bool summer = (uTokyo.x == 7.0 && uTokyo.y >= 7.0) || uTokyo.x == 8.0 || uTokyo.x == 9.0;
        if (summer) {
          vec3 silver = mix(vec3(0.83,0.25,0.11), vec3(0.68,0.81,0.94), band);
          lit = silver * flood * uGain * 0.82;
        }
        // Diamond Veil is a Monday/Thursday event. Its two half-hour designs,
        // 17 LED tiers and slow white transition are compressed into a short demo.
        float monday = 1.0 - step(0.5, abs(uTokyo.z - 1.0));
        float thursday = 1.0 - step(0.5, abs(uTokyo.z - 4.0));
        float veilDay = max(monday, thursday);
        float demo = mod(uTime + 38.0, 60.0);
        float veilDuration = mix(18.0, 30.0, veilDay);
        float veil = smoothstep(0.0, 1.5, demo)
          * (1.0 - smoothstep(veilDuration - 1.5, veilDuration, demo));
        float tier = clamp(floor(h * (17.0 / 333.0)), 0.0, 16.0);
        float slot = floor((atan(vLocal.z, vLocal.x) + 3.14159265) * 2.54648);
        float sparkle = 0.5 + 0.5 * sin(uTime * 1.7 + tier * 1.73 + slot * 0.91);
        float tierWave = 0.5 + 0.5 * sin(uTime * 0.58 - tier * 0.51);
        vec3 veilColor = diamondVeilColor(uTokyo.x);
        float middle = veilDuration * 0.5;
        float style = step(middle, demo);
        // First design moves a cool-to-bright shimmer up the tiers. The second
        // forms slow diagonal diamonds with small white points around each ring.
        float diamond = 1.0 - smoothstep(0.08, 0.32,
          abs(fract(slot / 16.0 - tier / 17.0 + uTime * 0.012 + 0.5) - 0.5));
        vec3 veilA = veilColor * (0.42 + 0.42 * tierWave) + vec3(0.38) * sparkle * 0.22;
        vec3 veilB = veilColor * (0.48 + 0.30 * diamond) + vec3(0.58) * diamond * sparkle * 0.42;
        vec3 veilLit = mix(veilA, veilB, style);
        float whiteTransition = smoothstep(middle - 1.4, middle - 0.4, demo)
          * (1.0 - smoothstep(middle + 0.4, middle + 1.4, demo));
        float tierPosition = fract(h * (17.0 / 333.0));
        float tierLight = 1.0 - smoothstep(0.13, 0.34, abs(tierPosition - 0.5));
        veilLit *= mix(0.72, 1.18, tierLight);
        veilLit = mix(veilLit, vec3(0.86, 0.91, 1.0) * (0.72 + 0.25 * sparkle), whiteTransition);
        lit = mix(lit, veilLit * flood * uGain, veil);
        #ifdef BASE
          float wall = 1.0 - abs(n.y);
          float podium = 1.0 - smoothstep(47.0, 50.0, length(vLocal.xz));
          float pane = step(3.0,h) * step(0.35,fract(h/4.0)) * step(0.21,fract((vLocal.x+vLocal.z)/3.4)) * wall * podium;
          paint = mix(vec3(0.34),vec3(0.04,0.07,0.09),pane);
          lit = vec3(1.0,0.56,0.26) * (0.019 + 0.29 * pane);
        #endif
        #ifdef DECK
          float wall = 1.0 - smoothstep(0.45, 0.72, abs(n.y));
          // Align the panes with each flat face and keep roof lips opaque.
          float along = dot(vLocal.xz, vec2(-n.z, n.x));
          vec2 grid = vec2(along / 1.85, h < 200.0 ? (h - 145.0) / 4.0 : (h - 245.0) / 2.75);
          vec2 pixel = max(fwidth(grid), vec2(0.001));
          vec2 d = abs(fract(grid) - 0.5);
          vec2 halfPane = vec2(0.38, 0.31);
          vec2 overlap = min(d + pixel * 0.5, halfPane) - max(d - pixel * 0.5, -halfPane);
          vec2 coverage = mix(clamp(overlap / pixel, 0.0, 1.0), 2.0 * halfPane, smoothstep(0.2, 0.7, pixel));
          float pane = coverage.x * coverage.y * wall * step(0.0, grid.y) * (1.0 - step(2.0, grid.y));
          float cell = floor(grid.x) + floor(grid.y) * 97.0;
          float occupied = mix(0.34, 1.0, fract(sin(cell * 12.9898) * 43758.5453));
          occupied = mix(occupied, 0.67, smoothstep(0.4, 1.0, pixel.x));
          paint = mix(vec3(0.19,0.22,0.24),vec3(0.018,0.032,0.045), pane);
          lit = vec3(0.018,0.014,0.010) + vec3(0.88,0.55,0.22) * (0.065 * wall + pane * occupied);
          // A fine warm reflection separates each observatory's glazed storey.
          float lowerRim = 1.0 - smoothstep(0.04, 0.15, abs(h - 149.0));
          float upperRim = 1.0 - smoothstep(0.04, 0.15, abs(h - 247.75));
          float rim = max(lowerRim, upperRim) * wall;
          lit += vec3(0.48, 0.26, 0.10) * rim * 0.42;
          // The outward sloping panels below each deck pick up the tower's uplights.
          float shoulder = float(n.y < -0.2 && n.y > -0.9);
          paint = mix(paint, vec3(0.35, 0.31, 0.27), shoulder * 0.72);
          lit += vec3(0.50, 0.22, 0.075) * shoulder * 0.24;
        #endif
        #ifdef CORE
          float shaftWall = 1.0 - smoothstep(0.45, 0.78, abs(n.y));
          float shaftBay = step(0.82, fract((vLocal.x + vLocal.z) * 0.55));
          float shaftFloor = step(0.28, fract(h / 3.9)) * (1.0 - step(0.76, fract(h / 3.9)));
          float shaftWindow = shaftWall * shaftBay * shaftFloor;
          paint = mix(vec3(0.065,0.075,0.082), vec3(0.015,0.025,0.035), shaftWindow);
          lit = vec3(0.48,0.26,0.12) * shaftWindow * 0.22;
        #endif
        #ifdef BEACON
          paint = vec3(0.45,0.01,0.0);
          lit = vec3(2.6,0.025,0.008) * (0.6 + 0.4*sin(uTime*2.1));
        #endif
        float dist = distance(cameraPosition, vWorld);
        vec3 color = paint * (uAmbient + uKeyColor * (0.12 + direct));
        gl_FragColor = vec4(mix(color,hazeColor(vWorld),surfaceFog(dist)) + lit*uLights*lightFog(dist),1.0);
      }
    `,
  });
}

export function createTokyoTower(uniforms: SharedUniforms): THREE.Group {
  const group = new THREE.Group();
  const [east, north] = projectLonLat(139.74543, 35.65858);
  group.position.set(east, 0, -north);
  const beams: Beam[][] = [[], [], []];
  buildFrame(beams);
  // Fan the cantilevers from a perimeter ring into the underside of each
  // deck. The corners are clipped so the bearings sit inboard of the rim.
  for (const [ringY, deckY, radius] of [
    [130, 142.5, 20.5],
    [230, 242.5, 8.5],
  ]) {
    const bearing = radius * (1 - CORNER_CUT) - 0.5;
    for (const angle of CORNER_ANGLES) {
      const start = pointAt(towerRadius(ringY), angle, ringY);
      const end = pointAt(bearing, angle, deckY);
      addBeam(beams, 0, start, end, 0.58);
      for (const side of [-1, 1]) {
        const neighbour = pointAt(bearing, angle + (side * Math.PI) / 2, deckY);
        addBeam(beams, 1, start, end.clone().lerp(neighbour, 0.36), 0.32);
      }
    }
  }
  // A dark elevator and service core sits inside the open lattice.
  const shaft = new THREE.Mesh(
    new THREE.BoxGeometry(3.8, 229, 3.8).translate(0, 130.5, 0),
    material(uniforms, 'CORE'),
  );
  group.add(shaft);

  const cylinder = new THREE.CylinderGeometry(1, 1, 1, 6);
  for (const [i, gain] of [1.85, 1.15, 0.64].entries()) {
    const mesh = makeInstancedBeams(beams[i], material(uniforms, 'STEEL', gain), cylinder);
    if (mesh) group.add(mesh);
  }

  // Broadcast antenna sections and their maintenance collars.
  const antenna = [
    taperedShaft(2.8, 2.35, 22, 258),
    taperedShaft(2.35, 1.42, 20, 280),
    taperedShaft(1.42, 0.78, 17, 300),
    taperedShaft(0.78, 0.16, 16, 317),
  ];
  for (const [height, radius] of [
    [271, 2.55],
    [286, 2.03],
    [300, 1.42],
    [309, 1.05],
    [317, 0.78],
    [326, 0.42],
  ]) {
    antenna.push(
      new THREE.TorusGeometry(radius, 0.13, 5, 16).rotateX(Math.PI / 2).translate(0, height, 0),
    );
  }
  const antennaMesh = new THREE.Mesh(mergeGeometries(antenna), material(uniforms, 'STEEL', 0.78));
  group.add(antennaMesh);

  const base = [chamferedPrism(PODIUM_RADIUS, 11, 0), chamferedPrism(36, 5, 11)];
  for (const angle of CORNER_ANGLES) {
    const p = pointAt(PLINTH_CENTRE, angle, 0);
    base.push(
      new THREE.BoxGeometry(14, 3, 14).toNonIndexed().rotateY(-angle).translate(p.x, 1.5, p.z),
      new THREE.BoxGeometry(11, FOOT_HEIGHT - 3, 11)
        .toNonIndexed()
        .rotateY(-angle)
        .translate(p.x, (FOOT_HEIGHT + 3) / 2, p.z),
    );
  }
  group.add(new THREE.Mesh(mergeGeometries(base), material(uniforms, 'BASE')));

  // The main observatory has a wide glazed storey and a projecting roof line.
  // Its smaller upper gallery and sloped support echo the taper of the tower.
  const decks = [
    chamferedPrism(20.5, 2.5, 142.5, 23),
    chamferedPrism(23, 8, 145),
    chamferedPrism(23.55, 0.38, 148.81),
    chamferedPrism(25, 0.75, 153),
    chamferedPrism(19.5, 3.5, 153.75),
    chamferedPrism(21.5, 0.7, 157.25),
    chamferedPrism(8.5, 2.5, 242.5, 10.5),
    chamferedPrism(10.5, 5.5, 245),
    chamferedPrism(10.85, 0.3, 247.6),
    chamferedPrism(12.2, 0.75, 250.5),
    chamferedPrism(9, 2, 251.25),
    chamferedPrism(9.8, 0.7, 253.25),
  ];
  group.add(new THREE.Mesh(mergeGeometries(decks), material(uniforms, 'DECK')));

  // Small red aviation beacons mark the upper structure without washing it out.
  const beacons: THREE.BufferGeometry[] = [];
  for (const [height, radius, size] of [
    [190, 7.8, 0.48],
    [258, 2.8, 0.52],
    [300, 1.42, 0.46],
  ]) {
    for (const angle of CORNER_ANGLES) {
      const p = pointAt(radius, angle, height);
      beacons.push(new THREE.SphereGeometry(size, 7, 5).translate(p.x, p.y, p.z));
    }
  }
  beacons.push(new THREE.SphereGeometry(0.75, 8, 6).translate(0, HEIGHT - 0.75, 0));
  group.add(new THREE.Mesh(mergeGeometries(beacons), material(uniforms, 'BEACON')));
  addContactShadow(group, uniforms);
  return group;
}
