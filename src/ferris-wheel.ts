/**
 * @file Ferris wheels with programmed night lighting: the hubless ring at Tokyo Dome
 * City, the Kasai Rinkai Park wheel, and the Palette Town wheel that stood in Aomi
 * until 2022, on a lot the city model still shows empty.
 *
 * Wheel space is metres with x along the wheel plane, y up and z along the axle. The
 * rotor turns in the vertex shader, so nothing is updated per frame. Lamps are drawn
 * on one additive disc per wheel as filtered lines, which keeps the spokes stable when
 * they are far thinner than a pixel.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { SharedUniforms } from './environment.ts';
import { projectLonLat } from './geo.ts';
import { ATMOSPHERE_GLSL, HASH_GLSL } from './shader-chunks.ts';
import { cullWhenDark } from './visibility.ts';

/** Lighting programmes: a full-colour LED face, a pale neon face, and a rim alone. */
const STYLE_SPECTRUM = 0;
const STYLE_PASTEL = 1;
const STYLE_RING = 2;

export interface WheelSite {
  name: string;
  lon: number;
  lat: number;
  /** Compass bearing of the wheel plane, in degrees. */
  bearing: number;
  diameter: number;
  /** Top of the rim above the ground. */
  height: number;
  gondolas: number;
  /** Minutes per revolution. */
  period: number;
  /** A hubless ring stays still and carries the cars round its track. */
  hubless: boolean;
  /** Lit spokes on the face; none on a hubless ring. */
  spokes: number;
  style: number;
}

export const WHEEL_SITES: WheelSite[] = [
  {
    name: 'Palette Town Ferris wheel',
    lon: 139.7822,
    lat: 35.6263,
    bearing: 57,
    diameter: 100,
    height: 115,
    gondolas: 64,
    period: 16,
    hubless: false,
    spokes: 64,
    style: STYLE_SPECTRUM,
  },
  {
    name: 'Big O',
    lon: 139.75381,
    lat: 35.70611,
    bearing: 130,
    diameter: 60,
    height: 80,
    gondolas: 40,
    period: 15,
    hubless: true,
    spokes: 0,
    style: STYLE_RING,
  },
  {
    name: 'Diamond and Flower Ferris wheel',
    lon: 139.85725,
    lat: 35.64394,
    bearing: 0,
    diameter: 111,
    height: 117,
    gondolas: 68,
    period: 17,
    hubless: false,
    spokes: 34,
    style: STYLE_PASTEL,
  },
];

/** Distance from the rim to the pivot a car hangs from, and from there to its centre. */
const PIVOT_OFFSET = 0.9;
const CAR_DROP = 2.3;
const HUB_RADIUS = 3;
/** Tube radius of a hubless wheel's fixed ring. */
const RING_TUBE = 1.25;
const UP = new THREE.Vector3(0, 1, 0);

function beam(a: THREE.Vector3, b: THREE.Vector3, radius: number): THREE.BufferGeometry {
  const direction = new THREE.Vector3().subVectors(b, a);
  const length = direction.length();
  const geometry = new THREE.CylinderGeometry(radius, radius, length, 6, 1, true);
  geometry.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, direction.normalize()));
  return geometry.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
}

function ring(radius: number, tube: number, z: number): THREE.BufferGeometry {
  return new THREE.TorusGeometry(radius, tube, 6, 96).translate(0, 0, z);
}

function merged(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const plain = parts.map((part) => {
    part.deleteAttribute('uv');
    return part.index ? part.toNonIndexed() : part;
  });
  const geometry = mergeGeometries(plain, false);
  for (const part of parts) part.dispose();
  for (const part of plain) part.dispose();
  if (!geometry) throw new Error('Could not merge Ferris wheel geometry');
  return geometry;
}

/** Rim trusses and spokes about the hub at the origin; they turn together. */
function rotorGeometry(site: WheelSite): THREE.BufferGeometry {
  const radius = site.diameter / 2;
  const parts = [ring(radius, 0.42, -1.9), ring(radius, 0.42, 1.9), ring(radius - 3.4, 0.3, 0)];
  for (let i = 0; i < site.gondolas; i++) {
    const angle = (i / site.gondolas) * Math.PI * 2;
    const x = Math.cos(angle);
    const y = Math.sin(angle);
    const outer = new THREE.Vector3(x * radius, y * radius, 0);
    const inner = new THREE.Vector3(x * (radius - 3.4), y * (radius - 3.4), 0);
    for (const side of [-1, 1]) {
      parts.push(beam(inner, outer.clone().setZ(side * 1.9), 0.16));
      // Spokes splay from the rim to the two flanges of the hub.
      if (i % 2 === 0) {
        const flange = new THREE.Vector3(x * HUB_RADIUS, y * HUB_RADIUS, side * 4.2);
        parts.push(beam(flange, inner, 0.13));
      }
    }
  }
  parts.push(new THREE.CylinderGeometry(HUB_RADIUS, HUB_RADIUS, 9.6, 16).rotateX(Math.PI / 2));
  return merged(parts);
}

/** Legs, axle and boarding deck of a spoked wheel, or the fixed ring of a hubless one. */
function frameGeometry(site: WheelSite): THREE.BufferGeometry {
  const radius = site.diameter / 2;
  const hub = site.height - radius;
  const parts: THREE.BufferGeometry[] = [];
  if (site.hubless) {
    parts.push(
      new THREE.TorusGeometry(radius, RING_TUBE, 8, 96).translate(0, hub, 0),
      ring(radius - 2.1, 0.3, -1.5).translate(0, hub, 0),
      ring(radius - 2.1, 0.3, 1.5).translate(0, hub, 0),
    );
    // Two raking trestles meet the ring below its centre line.
    for (const side of [-1, 1]) {
      const angle = -Math.PI / 2 + side * 0.86;
      const seat = new THREE.Vector3(Math.cos(angle) * radius, hub + Math.sin(angle) * radius, 0);
      for (const z of [-1, 1]) {
        parts.push(beam(new THREE.Vector3(seat.x + side * 9, 0, z * 7.5), seat, 0.85));
        parts.push(beam(new THREE.Vector3(seat.x - side * 5, 0, z * 5), seat, 0.6));
      }
    }
    return merged(parts);
  }
  const spread = hub * 0.36;
  for (const z of [-1, 1]) {
    const bearing = new THREE.Vector3(0, hub, z * 5.4);
    for (const x of [-1, 1]) {
      parts.push(beam(new THREE.Vector3(x * spread, 0, z * 9.5), bearing, 1.1));
    }
    parts.push(
      beam(
        new THREE.Vector3(-spread * 0.52, hub * 0.48, z * 7.5),
        new THREE.Vector3(spread * 0.52, hub * 0.48, z * 7.5),
        0.5,
      ),
    );
  }
  parts.push(
    new THREE.CylinderGeometry(1.3, 1.3, 12.4, 10).rotateX(Math.PI / 2).translate(0, hub, 0),
    new THREE.BoxGeometry(30, 4.6, 15).translate(0, 2.3, 0),
  );
  return merged(parts);
}

/** One car below its pivot, instanced round the rim by `aAngle`. */
function gondolaGeometry(site: WheelSite): THREE.InstancedBufferGeometry {
  const car = merged([
    new THREE.BoxGeometry(2.5, 2.5, 2.2).translate(0, -CAR_DROP, 0),
    new THREE.BoxGeometry(2.9, 0.22, 2.6).translate(0, -CAR_DROP + 1.36, 0),
    new THREE.BoxGeometry(0.2, 1.1, 0.2).translate(0, -0.55, 0),
  ]);
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute('position', car.getAttribute('position'));
  geometry.setAttribute('normal', car.getAttribute('normal'));
  const angles = new Float32Array(site.gondolas);
  for (let i = 0; i < site.gondolas; i++) angles[i] = (i / site.gondolas) * Math.PI * 2;
  geometry.setAttribute('aAngle', new THREE.InstancedBufferAttribute(angles, 1));
  geometry.instanceCount = site.gondolas;
  return geometry;
}

/** The colour of one lamp at a point in the lighting programme; shared by lamps and steel. */
const PROGRAMME_GLSL = /* glsl */ `
uniform float uTime;
uniform float uRadius;
uniform float uRate;
uniform float uSpokes;
uniform float uStyle;
uniform float uPhase;
const float TAU = 6.28318530718;

vec3 spectrum(float h) {
  vec3 pure = clamp(abs(fract(h + vec3(0.0, 0.6667, 0.3333)) * 6.0 - 3.0) - 1.0, 0.0, 1.0);
  return mix(pure, mix(vec3(1.0, 0.93, 0.82), pure, 0.42), step(0.5, uStyle));
}

// s runs from hub to rim, turn is the rotor angle in revolutions.
vec3 wheelLamp(float s, float turn, float spoke) {
  float t = uTime + uPhase;
  if (uStyle > 1.5) {
    // A rim alone: bands of colour chase round a slow change of hue.
    float chase = 0.5 + 0.5 * cos(TAU * (turn * 5.0 - t * 0.11));
    return spectrum(t * 0.021 + turn * 0.34) * (0.42 + 0.58 * chase * chase);
  }
  float scene = t / 13.0;
  float kind = mod(floor(scene), 4.0);
  float part = fract(scene);
  float fade = smoothstep(0.0, 0.07, part) * (1.0 - smoothstep(0.93, 1.0, part));
  vec3 colour;
  if (kind < 0.5) {
    // Pinwheel: hue follows the angle and brightens toward the rim.
    colour = spectrum(turn * 2.0 + t * 0.045) * (0.30 + 0.70 * s);
  } else if (kind < 1.5) {
    // Rings travel from the hub to the rim.
    float wave = 0.5 + 0.5 * cos(TAU * (s * 2.4 - t * 0.33));
    colour = spectrum(0.56 + 0.10 * s + 0.19 * floor(scene)) * (0.10 + 0.90 * wave * wave);
  } else if (kind < 2.5) {
    // Flower: petals breathe in and out over a dim field.
    float swell = 0.86 + 0.14 * sin(t * 0.9);
    float reach = swell * (0.36 + 0.64 * pow(abs(cos(3.14159265 * turn * 6.0)), 1.3));
    float petal = 1.0 - smoothstep(reach - 0.05, reach, s);
    colour = mix(vec3(0.62, 0.07, 0.26), vec3(0.60, 0.36, 0.20), s / reach) * petal
      + vec3(0.02, 0.07, 0.20) * (1.0 - petal);
  } else {
    // Alternate spokes swap between two colours.
    float swap = mod(spoke + floor(t * 1.4), 2.0);
    colour = mix(vec3(0.10, 0.36, 1.0), vec3(1.0, 0.93, 0.80), swap) * (0.28 + 0.72 * s);
  }
  return colour * fade;
}
`;

const structureVertex = /* glsl */ `
uniform float uTime;
uniform float uRadius;
uniform float uRate;
#ifdef GONDOLA
attribute float aAngle;
varying float vCar;
#endif
varying vec3 vWorld;
varying vec3 vLocal;
varying vec3 vNormal;
void main() {
  vec3 p = position;
  vec3 n = normal;
  float spin = uTime * uRate;
#ifdef ROTOR
  float c = cos(spin);
  float s = sin(spin);
  p.xy = mat2(c, s, -s, c) * p.xy;
  n.xy = mat2(c, s, -s, c) * n.xy;
#endif
  vLocal = p;
#ifdef GONDOLA
  // Cars keep upright: only the pivot they hang from goes round.
  float angle = aAngle + spin;
  p.xy += vec2(cos(angle), sin(angle)) * (uRadius + ${PIVOT_OFFSET.toFixed(2)});
  vCar = aAngle;
#endif
  vNormal = normalize(mat3(modelMatrix) * n);
  vWorld = (modelMatrix * vec4(p, 1.0)).xyz;
  gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
}
`;

const structureFragment = /* glsl */ `
uniform float uHub;
varying vec3 vWorld;
varying vec3 vLocal;
varying vec3 vNormal;
#ifdef GONDOLA
varying float vCar;
#endif
${HASH_GLSL}
${ATMOSPHERE_GLSL}
${PROGRAMME_GLSL}
void main() {
  vec3 n = normalize(vNormal);
  float direct = max(dot(n, uKeyDir), 0.0);
  vec3 paint = vec3(0.80, 0.82, 0.84);
  vec3 lit = vec3(0.0);
#ifdef ROTOR
  // The lamps on the face spill their own colour onto the steel behind them.
  float spin = uTime * uRate;
  float turn = (atan(vLocal.y, vLocal.x) - spin) / TAU;
  lit = wheelLamp(clamp(length(vLocal.xy) / uRadius, 0.0, 1.0), turn, 0.0) * 0.085;
#elif defined(GONDOLA)
  float tint = hash11(vCar * 37.1 + uPhase);
  paint = mix(vec3(0.84), spectrum(tint), 0.55 * step(uStyle, 0.5));
  // A lit cabin behind glazing on the four sides.
  float glass = (1.0 - smoothstep(0.5, 0.7, abs(n.y)))
    * smoothstep(-0.55, -0.35, vLocal.y + ${CAR_DROP.toFixed(2)})
    * (1.0 - smoothstep(0.75, 0.95, vLocal.y + ${CAR_DROP.toFixed(2)}));
  paint = mix(paint, vec3(0.05, 0.07, 0.09), glass);
  lit = vec3(0.30, 0.22, 0.13) * glass + vec3(0.012);
#else
  // Ground floods fade up the legs; a fixed ring takes the colour of its lamps.
  lit = vec3(0.060, 0.062, 0.066) * exp(-vLocal.y * 0.035);
  if (uStyle > 1.5) {
    float turn = atan(vLocal.y - uHub, vLocal.x) / TAU;
    float onRing = 1.0 - smoothstep(2.5, 5.0, abs(length(vec2(vLocal.x, vLocal.y - uHub)) - uRadius));
    lit += wheelLamp(1.0, turn, 0.0) * 0.11 * onRing;
  }
#endif
  float dist = distance(cameraPosition, vWorld);
  vec3 color = paint * (uAmbient + uKeyColor * (0.14 + 0.86 * direct));
  gl_FragColor = vec4(mix(color, hazeColor(vWorld), surfaceFog(dist))
    + lit * uLights * lightFog(dist), 1.0);
}
`;

const lampVertex = /* glsl */ `
varying vec2 vDisc;
varying vec3 vWorld;
void main() {
  vDisc = position.xy;
  vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
  gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
}
`;

const lampFragment = /* glsl */ `
varying vec2 vDisc;
varying vec3 vWorld;
${ATMOSPHERE_GLSL}
${PROGRAMME_GLSL}

// Share of a pixel footprint covered by a strip of the given half width. A strip
// thinner than a fifth of the footprint is held there, as glare holds a distant lamp.
float strip(float d, float halfWidth, float footprint) {
  float w = max(halfWidth, 0.2 * footprint);
  return clamp((min(d + 0.5 * footprint, w) - max(d - 0.5 * footprint, -w)) / footprint, 0.0, 1.0);
}

void main() {
  float r = length(vDisc);
  vec2 radial = vDisc / max(r, 0.001);
  vec2 tangent = vec2(-radial.y, radial.x);
  vec2 dx = dFdx(vDisc);
  vec2 dy = dFdy(vDisc);
  float acrossRim = max(length(vec2(dot(dx, radial), dot(dy, radial))), 0.001);
  float acrossSpoke = max(length(vec2(dot(dx, tangent), dot(dy, tangent))), 0.001);
  float turn = (atan(vDisc.y, vDisc.x) - uTime * uRate) / TAU;

  // Rim lamps sit a metre apart.
  float lamps = floor(TAU * uRadius);
  float rimTurn = (floor(turn * lamps) + 0.5) / lamps;
  vec3 light = wheelLamp(1.0, rimTurn, floor(turn * uSpokes + 0.5))
    * strip(r - uRadius, 0.34, acrossRim) * 1.35;

  if (uSpokes > 0.0) {
    float k = turn * uSpokes;
    float spoke = floor(k + 0.5);
    float spacing = TAU * r / uSpokes;
    float line = strip((k - spoke) * spacing, 0.24, acrossSpoke);
    // Near the hub and in the distance neighbouring spokes share a pixel.
    float mean = min(0.62, 0.48 * max(1.0, 0.4 * acrossSpoke) / spacing);
    line = mix(line, mean, smoothstep(0.45, 1.0, acrossSpoke / spacing));
    float span = smoothstep(${HUB_RADIUS.toFixed(1)}, ${HUB_RADIUS.toFixed(1)} + acrossRim + 0.5, r)
      * (1.0 - smoothstep(uRadius - 3.4 - acrossRim, uRadius - 3.4, r));
    // Lamps are grouped into two-metre fittings along each spoke.
    float s = (floor(r * 0.5) + 0.5) * 2.0 / uRadius;
    light += wheelLamp(s, spoke / uSpokes, spoke) * line * span;
  }
  float dist = distance(cameraPosition, vWorld);
  gl_FragColor = vec4(light * 2.6 * uLights * lightFog(dist), 1.0);
}
`;

function createWheel(uniforms: SharedUniforms, site: WheelSite, index: number): THREE.Group {
  const radius = site.diameter / 2;
  const hub = site.height - radius;
  const shared = {
    ...uniforms,
    uRadius: { value: radius },
    uRate: { value: (Math.PI * 2) / (site.period * 60) },
    uSpokes: { value: site.spokes },
    uStyle: { value: site.style },
    // Offset each wheel so their programmes do not change in step.
    uPhase: { value: index * 5.3 },
    uHub: { value: hub },
  };
  const structure = (part?: string) =>
    new THREE.ShaderMaterial({
      uniforms: shared,
      defines: part ? { [part]: '' } : {},
      vertexShader: structureVertex,
      fragmentShader: structureFragment,
    });
  const reach = new THREE.Sphere(new THREE.Vector3(), radius + 6);

  const group = new THREE.Group();
  group.name = site.name;
  const [east, north] = projectLonLat(site.lon, site.lat);
  group.position.set(east, 0, -north);
  // Local x runs along the wheel plane: bearing 0 is north, which is -z.
  group.rotation.y = Math.PI / 2 - THREE.MathUtils.degToRad(site.bearing);

  const frame = new THREE.Mesh(frameGeometry(site), structure());
  frame.name = 'frame';
  group.add(frame);

  if (!site.hubless) {
    const rotor = new THREE.Mesh(rotorGeometry(site), structure('ROTOR'));
    rotor.name = 'rotor';
    rotor.geometry.boundingSphere = reach.clone();
    rotor.position.y = hub;
    group.add(rotor);
  }

  const cars = new THREE.Mesh(gondolaGeometry(site), structure('GONDOLA'));
  cars.name = 'gondolas';
  cars.geometry.boundingSphere = reach.clone();
  cars.position.y = hub;
  group.add(cars);

  const lampMaterial = new THREE.ShaderMaterial({
    uniforms: shared,
    vertexShader: lampVertex,
    fragmentShader: lampFragment,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  // A fixed ring is a solid tube, so its lamps run along both faces instead of the middle.
  for (const z of site.hubless ? [-RING_TUBE - 0.15, RING_TUBE + 0.15] : [0]) {
    const lamps = new THREE.Mesh(
      new THREE.PlaneGeometry(site.diameter + 6, site.diameter + 6),
      lampMaterial,
    );
    lamps.name = 'lamps';
    lamps.position.set(0, hub, z);
    cullWhenDark(lamps, uniforms.uLights);
    group.add(lamps);
  }
  return group;
}

/** Every wheel in `WHEEL_SITES`, placed in city coordinates. */
export function createFerrisWheels(uniforms: SharedUniforms): THREE.Group {
  const group = new THREE.Group();
  group.name = 'Ferris wheels';
  WHEEL_SITES.forEach((site, index) => {
    group.add(createWheel(uniforms, site, index));
  });
  return group;
}
