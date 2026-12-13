import * as THREE from 'three';
import type { SharedUniforms } from '../environment.ts';
import { ATMOSPHERE_GLSL, HASH_GLSL, STREET_GLSL } from '../shader-chunks.ts';
import { createDrawRangeCuller } from '../visibility.ts';
import { CLASS_MOTORWAY, CLASS_RAIL, type GroundData, HEADER, ROAD_WIDTH } from './data.ts';
import { junctions } from './junctions.ts';
import { buildShibuyaCrossing } from './shibuya-crossing.ts';
import { buildUnderpassLights } from './underpasses.ts';
import { buildViaducts } from './viaducts.ts';

const SCRAMBLE_X = -4657;
const SCRAMBLE_Z = 1387.5;

// Move only the four intermediate bends at the station fork. The source
// centre lines clip opposite landings of the southern zebra crossing. Shared
// junctions stay fixed, and both lane offsets and lamp distances use this fit.
const stationBends = new Map<number, readonly [number, number, number]>([
  // source X → [source Z, fitted X, fitted Z]
  [-4657, [1406, -4663, 1406.5]],
  [-4678, [1401.5, -4672, 1404]],
  [-4680.5, [1406, -4676, 1408]],
  [-4682, [1410, -4680, 1411]],
]);

export const ROAD_Y = 0.3;

/** Deck height of an elevated motorway on OSM layer `level`. */
function deckHeight(level: number): number {
  return level > 0 ? 6 + 3.5 * level : ROAD_Y;
}

/** Roads are grouped into square chunks of this side so those out of view are culled. */
const ROAD_CHUNK = 2500;

// The same shops light both the pavement and the surrounding ground.
// Use world coordinates so the pools continue across road segment boundaries.
export const SHOP_LIGHT_GLSL = /* glsl */ `
vec3 shopLight(vec2 p, vec3 street, float dist) {
  float level = street.g + street.b;
  if (level <= 0.025 || dist >= 4200.0) return vec3(0.0);
  float activeShops = smoothstep(0.025, 0.21, level);
  vec3 tint = mix(vec3(0.78, 0.86, 1.0), districtLight(street) / level, 0.58 * activeShops);
  float coolCore = smoothstep(0.20, 0.58, street.b - street.g * 0.45)
    * smoothstep(0.08, 0.28, street.b);
  tint = mix(tint, vec3(0.9, 0.95, 1.0), 0.72 * coolCore);
  float pattern = smoothstep(0.34, 0.72, valueNoise(p / vec2(15.0, 21.0) + 7.3));
  return tint * activeShops * pattern * (1.0 - smoothstep(1300.0, 4200.0, dist));
}
`;

const roadVertex = /* glsl */ `
attribute vec4 aRoad;
attribute vec2 aJunction;
flat varying vec2 vJunction;
attribute float aLampSeed;
varying vec4 vRoad;
flat varying float vLampSeed;
varying vec3 vPos;
void main() {
  vRoad = aRoad;
  vJunction = aJunction;
  vLampSeed = aLampSeed;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vPos = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

// Evaluate the same fixtures on asphalt and passing vehicles. Only the
// pavement shows the small, bright image of the lamp itself.
export const ROAD_LIGHT_GLSL = /* glsl */ `
#ifndef NO_BRIDGE_LIGHTS
float rainbowBridgeDeck(vec3 pos) {
  vec2 offset = pos.xz - vec2(1009.0, 3930.0);
  float span = dot(offset, vec2(0.9325, 0.3612));
  float across = dot(offset, vec2(-0.3612, 0.9325));
  return (1.0 - smoothstep(12.0, 17.0, abs(across)))
    * (1.0 - smoothstep(400.0, 470.0, abs(span)))
    * smoothstep(38.0, 45.0, pos.y);
}
#endif

vec3 roadLight(vec3 pos, float cls, float along, float x, float halfWidth, bool divided,
               float seed, float alongPixel, float fwx, bool vehicle) {
  float isMotorway = 1.0 - step(0.5, cls);
  float isMajor = step(0.5, cls) * (1.0 - step(1.5, cls));
  float isMid = step(1.5, cls) * (1.0 - step(2.5, cls));
  float isMinor = step(2.5, cls);
  float wide = isMotorway + isMajor;

  float spacing = isMotorway * 38.0 + isMajor * 32.0 + isMid * 36.0 + isMinor * 44.0;
  // Roads stay mostly dark. The fixture pools provide the light visible from the air.
  float base = isMotorway * 0.072 + isMajor * 0.059 + isMid * 0.041 + isMinor * 0.005;
  float power = isMotorway * 0.40 + isMajor * 0.29 + isMid * 0.19 + isMinor * 0.14;
  vec3 lamp;
  if (isMotorway > 0.5) {
    lamp = SODIUM;
  } else if (isMajor > 0.5) {
    lamp = vec3(0.78, 0.85, 1.0);
  } else if (isMid > 0.5) {
    lamp = streetLampColor(pos.xz);
  } else {
    float district = valueNoise(pos.xz / 720.0 + 17.3);
    lamp = mix(vec3(0.94, 0.76, 0.56), vec3(0.82, 0.91, 1.0), smoothstep(0.22, 0.68, district));
  }

  // Evaluate the two lights bracketing this piece of pavement. Each light
  // keeps its kerb and brightness as the nearest fixture changes.
  if (divided) spacing = mix(36.0, 38.0, isMotorway);
  float alias = smoothstep(0.45, 1.15, max(alongPixel / spacing, fwx / max(2.0, halfWidth * 0.9)));
#ifdef NO_BRIDGE_LIGHTS
  const float loopRoad = 0.0;
  const float bridgeDeck = 0.0;
  const float approach = 0.0;
#else
  vec2 loopLocal = (pos.xz - vec2(390.0, 3850.0)) / vec2(150.0, 145.0);
  float loopMetres = (length(loopLocal) - 1.0) * 147.5;
  float loopRoad = exp(-0.5 * loopMetres * loopMetres / (31.0 * 31.0));
  float bridgeDeck = rainbowBridgeDeck(pos);
  float approach = max(bridgeDeck, loopRoad) * (divided ? 1.0 : 0.0);
#endif
  float litChance = isMotorway * 0.82 + isMajor * 0.78 + isMid * 0.63 + isMinor * 0.42;
  float average = litChance * mix(0.09, 0.15, wide + 0.5 * isMid);
  float lamps = average;
  float deckLight = 0.34;

  // Once the pixel covers several fixtures, only their average contributes.
  if (alias < 1.0) {
    float slot = along / spacing - 0.5;
    vec2 index = floor(slot) + vec2(0.0, 1.0);
    vec2 delta = slot - index;
    vec2 dAlong = delta * spacing;
    vec2 lampX = mix(vec2(0.8), (mod(index, 2.0) * 2.0 - 1.0) * 0.86, wide) * halfWidth;
    if (divided) lampX = vec2(-sign(seed) * mix(3.2, 4.5, isMotorway));
    vec2 dSide = x - lampX;
    vec2 d2 = dAlong * dAlong;
    vec2 side2 = dSide * dSide;
    vec2 rnd = vec2(hash21(vec2(index.x, seed)), hash21(vec2(index.y, seed)));
    vec2 strength = 0.55 + 0.8 * vec2(hash11(rnd.x * 91.7 + 0.31), hash11(rnd.y * 91.7 + 0.31));
    vec2 weight = (1.0 - smoothstep(0.72, 1.0, abs(delta))) * step(0.0, index);
    vec2 pool = exp(-d2 / (84.0 + 62.0 * wide) - side2 / (18.0 + 16.0 * wide));
    float alongVariance = 0.55 + alongPixel * alongPixel / 12.0;
    float sideVariance = 0.28 + fwx * fwx / 12.0;
    vec2 head = vehicle ? vec2(0.0) : exp(-d2 / alongVariance - side2 / sideVariance)
      * 2.8 * sqrt(0.55 * 0.28 / (alongVariance * sideVariance));
    vec2 activeLamps = weight * step(1.0 - litChance, rnd) * strength;
    lamps = mix(dot(activeLamps, pool * 0.68 + head), average, alias);
    if (approach > 0.0) {
      vec2 beam = exp(-d2 / 164.0 - side2 / 85.0);
      deckLight = mix(0.12 + dot(weight * (0.50 + 0.06 * strength), beam), 0.34, alias);
    }
  }
  if (approach > 0.0) lamps = mix(lamps, deckLight, approach);
  float outputGain = 0.70 + 0.48 * valueNoise(pos.xz / 145.0 + 9.1);

  // The lower loop reflects amber fixtures from the nearby quay. Keep the
  // tint on the road surface and let the individual lamp pools set its rhythm.
  lamp = mix(lamp, vec3(1.0, 0.47, 0.19), loopRoad * 0.68);
  power += loopRoad * 0.055;

  // Cool white luminaires follow the raised bridge deck across the bay.
  float raisedMotorway = isMotorway * smoothstep(39.0, 54.0, pos.y);
  float coolDeck = max(bridgeDeck, raisedMotorway);
  lamp = mix(lamp, vec3(0.72, 0.81, 1.0), coolDeck);
  // Keep the Rainbow Bridge asphalt a little darker and less saturated than
  // the generic elevated-road lighting above.
  lamp = mix(lamp, vec3(0.66, 0.73, 0.85), bridgeDeck);
  vec3 roadbed = isMotorway * (1.0 - coolDeck) * vec3(0.023, 0.0075, 0.0018)
    + isMajor * vec3(0.003, 0.0045, 0.007)
    + isMid * vec3(0.0015, 0.0018, 0.0022);
  float vehicleGain = mix(1.0, 0.70, bridgeDeck * (vehicle ? 1.0 : 0.0));
  return (lamp * power * (base + lamps) + (vehicle ? vec3(0.0) : roadbed))
    * outputGain * vehicleGain;
}
`;

const roadFragment = /* glsl */ `
flat varying vec2 vJunction;
varying vec4 vRoad;
flat varying float vLampSeed;
varying vec3 vPos;
${HASH_GLSL}
${ATMOSPHERE_GLSL}
${STREET_GLSL}
${SHOP_LIGHT_GLSL}

${ROAD_LIGHT_GLSL}
const float RAIL_HALF_WIDTH = ${(ROAD_WIDTH[CLASS_RAIL] / 2).toFixed(2)};

// Dark ballast, timber sleepers and two narrow rails that catch a cool glint.
vec3 track(float along, float side) {
  float x = side * RAIL_HALF_WIDTH;
  float footprint = max(fwidth(along), 0.02);
  float rail = 1.0 - smoothstep(0.09, 0.09 + fwidth(x), abs(abs(x) - 0.72));
  rail = mix(rail, 0.13, smoothstep(0.35, 1.0, fwidth(x) * 2.0));
  float bed = 1.0 - smoothstep(0.72, 1.0, abs(side));

  // Timber cross-ties remain dark, with a subdued repeating rhythm under the steel.
  float sleeperDistance = abs(mod(along + 0.31, 0.62) - 0.31);
  float sleeper = 1.0 - smoothstep(0.13, 0.13 + footprint * 0.5, sleeperDistance);
  sleeper = mix(sleeper, 0.32, smoothstep(0.22, 0.8, footprint));
  float sleeperBed = (1.0 - smoothstep(0.62, 0.78, abs(side))) * sleeper;
  vec3 color = vec3(0.004, 0.006, 0.009) * bed
    + vec3(0.020, 0.018, 0.015) * sleeperBed
    + vec3(0.075, 0.087, 0.10) * rail;

  // Signals are sparse along the right-of-way, mostly red, with occasional green.
  float slot = floor(along / 230.0);
  float pick = hash11(slot * 7.3 + floor(vPos.x / 900.0));
  float dAlong = mod(along + 115.0, 230.0) - 115.0;
  float dSide = x - 1.9;
  float lamp = exp(-(dAlong * dAlong + dSide * dSide) / 0.34) * step(0.73, pick);
  vec3 signal = pick > 0.94 ? vec3(0.035, 0.30, 0.10) : vec3(0.5, 0.025, 0.009);
  return color + signal * lamp * 0.95;
}

void main() {
  float along = vRoad.x;
  float side = vRoad.y;
  float cls = vRoad.z;
  float dist = distance(vPos, cameraPosition);

  if (cls > 3.5) {
    gl_FragColor = vec4(track(along, side) * lightFog(dist) * uLights, 1.0);
    return;
  }

  float isMotorway = 1.0 - step(0.5, cls);
  float isMajor = step(0.5, cls) * (1.0 - step(1.5, cls));
  float isMid = step(1.5, cls) * (1.0 - step(2.5, cls));
  float isMinor = step(2.5, cls);

  // Negative half-width marks a separate one-way carriageway.
  float halfWidth = abs(vRoad.w);
  float x = side * halfWidth;
  float fwx = fwidth(x);
  // Distances to the edges of the adjacent junctions, measured along this
  // path. Both triangles of a segment use the same pair of boundaries.
  float alongWidth = max(fwidth(along), 0.001);
  vec2 clearance = vec2(along - vJunction.x, vJunction.y - along);
  float approach = min(clearance.x, clearance.y);
  float aa = min(alongWidth * 0.5, 2.0);
  float openRoad = smoothstep(0.0, 2.0 + aa, approach);
  float through = smoothstep(4.0 - aa, 5.0 + aa, approach);
  float standard = 1.0;
  #ifdef SHIBUYA_CROSSING
  // These overlapping streets share one photo-traced set of crossings. Include
  // the station-side fork, where separate approach bars would intersect.
  vec2 shibuya = vPos.xz - vec2(${SCRAMBLE_X.toFixed(1)}, ${SCRAMBLE_Z.toFixed(1)});
  vec2 box = abs(shibuya - vec2(-9.0, 8.0)) - vec2(32.0, 34.0);
  if (vPos.y < 1.0 && isMotorway < 0.5) standard = smoothstep(0.0, 3.0, max(box.x, box.y));
  through *= standard;
  #endif
  // Skip the pattern only after its existing pixel fade reaches zero.
  float paint = 0.0;
  if (isMinor < 0.5 && fwx < 0.88 && through > 0.0) {
    float centre = 1.0 - smoothstep(0.08, 0.12 + fwx, abs(x));
    float laneX = abs(fract(x / 3.3 + 0.5) - 0.5) * 3.3;
    float dashDistance = abs(fract(along / 11.0) - 0.5) * 11.0;
    float dash = 1.0 - smoothstep(2.4 - aa, 2.4 + aa, dashDistance);
    dash = mix(dash, 0.44, smoothstep(2.0, 7.0, alongWidth));
    float lanes = (1.0 - smoothstep(0.07, 0.10 + fwx, laneX)) * dash
      * step(abs(x), halfWidth * 0.72);
    if (vRoad.w < 0.0) {
      centre = 0.0;
      lanes *= isMotorway * (1.0 - step(1.65, abs(x)));
    }
    float shoulder = abs(abs(x) - halfWidth * mix(0.70, 0.89, isMotorway));
    float margin = 1.0 - smoothstep(0.08, 0.12 + fwx, shoulder);
    paint = max(max(centre, lanes), margin * 0.80)
      * (1.0 - smoothstep(0.18, 0.88, fwx)) * through;
  }

  // Zebra markings across the carriageway, with a stop line only on the
  // approaching half in left-hand traffic. Resolve distant stripes to grey.
  // Even with maximum smoothing, the stop line ends at 4.5 + 0.22 + 2 m.
  // Beyond 7 m from both junctions neither marking can contribute.
  float marking = 0.0;
  if (isMajor + isMid > 0.0 && max(fwx, alongWidth) < 4.5 && approach < 7.0) {
    float stripe = abs(fract(x / 0.9) - 0.5) * 0.9;
    float stripeAA = max(0.005, fwx * 0.5);
    float zebra = 1.0 - smoothstep(0.22 - stripeAA, 0.22 + stripeAA, stripe);
    zebra = mix(zebra, 0.48, smoothstep(0.20, 0.65, fwx));
    float crossing = 1.0 - smoothstep(1.5 - aa, 1.5 + aa, abs(approach - 1.9));
    float stopAt = side < 0.0 ? clearance.y : clearance.x;
    float stopLine = (1.0 - smoothstep(0.22 - aa, 0.22 + aa, abs(stopAt - 4.5)))
      * min(1.0, 0.44 / alongWidth);
    // A short connector inside a compound junction has no room for two
    // separate sets of crossings and stop bars.
    marking = max(crossing * zebra, stopLine) * step(12.5, vJunction.y - vJunction.x)
      * (1.0 - smoothstep(0.66, 0.73, abs(side)))
      * (1.0 - smoothstep(1.0, 4.5, max(fwx, alongWidth)));

    #ifdef SHIBUYA_CROSSING
    // The station forecourt and its service entrances have no additional
    // striped crossings before the railway viaduct or the western bend.
    vec2 forecourt = abs(shibuya - vec2(-10.0, 13.0)) - vec2(62.0, 40.0);
    if (vPos.y < 1.0) marking *= smoothstep(0.0, 2.0, max(forecourt.x, forecourt.y));
    #endif
  }

  // The carriageway, with pavements a little brighter under the lamps.
  float edge = 1.0 - smoothstep(0.82, 1.0, abs(side));
  float pavement = smoothstep(0.70, 0.78, abs(side)) * (1.0 - isMotorway) * openRoad;
  pavement *= standard;
  // Worn asphalt: patches and tyre tracks keep the surface from reading as a flat band.
  float wear = 1.0;
  if (fwx < 3.0) {
    wear = 0.80 + 0.40 * valueNoise(vec2(along / 9.0, x / 2.2) + vLampSeed * 0.031);
    wear = mix(wear, 1.0, smoothstep(0.8, 3.0, fwx));
  }

  float kerb = smoothstep(0.88, 0.98, abs(side));
  float surface = (0.66 * wear + 0.22 * pavement + 0.68 * paint + 0.1 * kerb * openRoad) * edge;

  vec3 illumination = roadLight(vPos, cls, along, x, halfWidth, vRoad.w < 0.0,
    vLampSeed, alongWidth, fwx, false);
  // Several ribbons overlap inside a junction. Soften their additive
  // pools and keep the centre legible even between adjacent lamp posts.
  vec3 color = illumination * surface * mix(0.60, 1.0, openRoad);
  float junctionFill = 0.014 * (1.0 - openRoad);
  junctionFill *= standard;
  color += vec3(0.78, 0.83, 0.91) * edge * (junctionFill + 0.085 * marking);
  // A shop window throws a short pool across the pavement and onto the kerb.
  // Elevated decks and motorways have no adjoining shopfronts.
  vec3 street = streetLightMap(vPos.xz);
  if (dist < 4200.0 && isMotorway < 0.5 && vPos.y < 2.0 && street.g + street.b > 0.025) {
    float frontage = (along + vLampSeed * 28.0) / 28.0;
    float seed = hash21(vec2(floor(frontage), vLampSeed + step(0.0, side) * 31.0));
    float aa = max(0.02, alongWidth / 28.0);
    float band = 1.0 - smoothstep(0.26 - aa, 0.26 + aa, abs(fract(frontage) - 0.5));
    float opening = mix(band * smoothstep(0.16, 0.45, seed), 0.36, smoothstep(0.12, 0.45, aa));
    float crossRoad = (abs(side) - 0.80) / 0.20;
    float spill = exp(-0.5 * crossRoad * crossRoad) * (0.12 + 0.23 * pavement);
    color += shopLight(vPos.xz, street, dist) * opening * spill * edge * openRoad
      * (isMajor * 0.68 + isMid + isMinor * 0.48);
  }
  gl_FragColor = vec4(color * lightFog(dist) * uLights, 1.0);
}
`;

export interface Polyline {
  xs: number[];
  zs: number[];
  /** Distance from the first point, in metres. */
  along: number[];
  ys: number[];
  /** Travel direction when a divided carriageway has its own record. */
  direction?: number;
  /** Signed map from this record to a continuous run of motorway lights. */
  lighting?: { origin: number; sign: number; seed: number };
  /** Per segment, chainage at the near and far junction edges. */
  approaches?: Float32Array;
  /** Common endpoint tangents, oriented along this record's chainage. */
  startHeading?: [number, number];
  endHeading?: [number, number];
  /** Half-width at a transition to a separately mapped carriageway. */
  startHalfWidth?: number;
  endHalfWidth?: number;
}

export function roadHalfWidth(path: Polyline, cls: number): number {
  return path.direction ? (cls === CLASS_MOTORWAY ? 5.2 : 4) : ROAD_WIDTH[cls] / 2;
}

/** Use the same coordinate on the road ribbon and in the vehicle path atlas. */
export function roadLightDistance(path: Polyline, index: number): number {
  const along = path.along[index];
  return path.lighting ? path.lighting.origin + path.lighting.sign * along : along;
}

// Stable across chunks. The sign selects the kerb on divided bridge decks.
export function roadLampSeed(path: Polyline): number {
  if (path.lighting) return path.lighting.seed;
  return (
    (1 + (Math.abs(Math.round(path.xs[0] * 31 + path.zs[0] * 97)) % 32767)) * (path.direction ?? 1)
  );
}

/** Consecutive path segments assigned to the cell containing their midpoints. */
interface RoadRange {
  path: Polyline;
  cls: number;
  level: number;
  start: number;
  end: number;
}

/** Points of a road record in metres, without repeats. */
export function roadPoints(
  road: number[],
  inv: number,
  nodes?: ReadonlyMap<number, number>,
): Polyline {
  const xs: number[] = [];
  const zs: number[] = [];
  const along: number[] = [];
  const radii: number[] = [];
  for (let i = HEADER; i + 1 < road.length; i += 2) {
    let x = road[i] * inv;
    let z = road[i + 1] * inv;
    if (road[0] === 2 && road[1] === 0 && z >= 1401.5 && z <= 1410) {
      const bend = stationBends.get(x);
      if (bend && bend[0] === z) {
        x = bend[1];
        z = bend[2];
      }
    }
    const n = xs.length;
    if (nodes) radii[n] = nodes.get((i - HEADER) / 2) ?? 0;
    if (n > 0 && x === xs[n - 1] && z === zs[n - 1]) {
      if (nodes) radii[n - 1] = Math.max(radii[n - 1], radii[n]);
      continue;
    }
    along.push(n === 0 ? 0 : along[n - 1] + Math.hypot(x - xs[n - 1], z - zs[n - 1]));
    xs.push(x);
    zs.push(z);
  }
  const y = deckHeight(road[1]);
  const path: Polyline = { xs, ys: xs.map(() => y), zs, along };
  fitRainbowBridge(path, road[0], y);
  if (nodes && !path.direction) {
    // Index by the segment's final vertex, including across chunk boundaries.
    const limits = new Float32Array(xs.length * 2);
    // Virtual boundaries sit seven metres beyond each end. The
    // clearance test then requires room for a full crossing on short stubs.
    let previous = -7;
    let next = along[along.length - 1] + 7;
    for (let i = 1; i < xs.length; i++) {
      if (radii[i - 1]) previous = along[i - 1] + radii[i - 1];
      limits[2 * i] = previous;
    }
    for (let i = xs.length - 1; i > 0; i--) {
      if (radii[i]) next = along[i] - radii[i];
      limits[2 * i + 1] = next;
    }
    path.approaches = limits;
  }
  return path;
}

// Approximate PLATEAU deck heights by distance along each approach, in metres.
// A single X/Z height field cannot represent the Shibaura loop crossing itself.
// Heights sampled on the PLATEAU pavement, not the higher rail parapet.
const LOOP_PROFILE = [
  [0, 46],
  [110, 40.5],
  [275, 34.5],
  [490, 28],
  [700, 21.4],
  [910, 15.4],
  [1110, 11],
  [1340, 5],
];
// Yurikamome runs between the two ramps on a separate elevated structure.
const RAIL_PROFILE = [
  [0, 46],
  [110, 43],
  [275, 38],
  [490, 32],
  [700, 28],
  [930, 26],
  [1120, 23],
  [1400, 12],
];
const EXPRESS_PROFILE = [
  [0, 54.5],
  [85, 52.4],
  [230, 47],
  [520, 34],
];
// Distance along the suspended span from its centre, and upper road altitude.
// The source polylines skip the crest entirely, hiding cars inside the mesh.
const DECK_PROFILE = [
  [-350, 54.6],
  [-300, 56.3],
  [-250, 58.7],
  [-150, 62.6],
  [-75, 64.7],
  [0, 65.8],
  [75, 65.4],
  [150, 63.7],
  [225, 60.8],
  [300, 58],
  [350, 56.1],
];
function approachHeight(profile: number[][], distance: number, end: number, base: number): number {
  let [start, height] = profile[0];
  for (let i = 1; i < profile.length; i++) {
    const [next, y] = profile[i];
    if (distance <= next) return THREE.MathUtils.mapLinear(distance, start, next, height, y);
    start = next;
    height = y;
  }
  return THREE.MathUtils.lerp(height, base, Math.min(1, (distance - start) / (end - start)));
}

const ODAIBA_JOINS = [
  [1745.5, 4068, 38.7],
  [1723.5, 4109, 40.5],
];

export function upperDeckHeight(span: number): number {
  return approachHeight(DECK_PROFILE, Math.max(-350, span), 395, 54.5);
}

export function lowerDeckHeight(span: number): number {
  return 46 + 3.5 * (1 - Math.abs(span) / 400);
}

// PLATEAU's lower pavement slopes across the bridge. Sample each carriageway
// separately, with clearance for the lane edges. Distances start at midspan.
const LOWER_SOUTH = [
  [-390, 46],
  [-300, 49.7],
  [-125, 52.1],
  [0, 51.7],
  [75, 51.5],
  [250, 49.1],
  [300, 48.7],
  [385, 45.9],
  [475, 44.1],
  [560, 41.8],
  [625, 36.5],
];
const LOWER_NORTH = [
  [-390, 46],
  [-300, 47.2],
  [-125, 48.6],
  [0, 47.7],
  [150, 46.6],
  [300, 45.7],
  [395, 45.7],
  [475, 44],
  [535, 40.8],
  [575, 40],
  [625, 36.5],
];

function fitRainbowBridge(path: Polyline, cls: number, base: number): void {
  const { xs, zs, along, ys } = path;
  // The six through routes all have a long straight segment between anchorages.
  const i = xs.findIndex(
    (x, j) =>
      j > 0 &&
      Math.abs(x - xs[j - 1]) > 550 &&
      Math.abs(x - 1010) < 450 &&
      Math.abs(zs[j] - 3540 - 0.387 * x) < 25 &&
      Math.abs(zs[j - 1] - 3540 - 0.387 * xs[j - 1]) < 25,
  );
  if (i < 0) {
    // The Odaiba descent continues across an OSM layer boundary. Match
    // both carriageways at the shared vertices before easing back to grade.
    if (cls === CLASS_MOTORWAY && xs.length > 1) {
      for (const end of [0, xs.length - 1]) {
        const join = ODAIBA_JOINS.find(([x, z]) => Math.hypot(xs[end] - x, zs[end] - z) < 1);
        if (!join) continue;
        for (let j = 0; j < xs.length; j++) {
          const distance = Math.abs(along[j] - along[end]);
          ys[j] = THREE.MathUtils.lerp(join[2], base, Math.min(distance / 490, 1));
        }
      }
    }
    return;
  }
  const east = xs[i] > xs[i - 1] ? i : i - 1;
  const west = east === i ? i - 1 : i;
  const sign = east - west;
  const express = cls === CLASS_MOTORWAY;
  // The northern carriageway carries eastbound traffic. Rail directions are unchanged.
  const north = zs[east] < 3540 + 0.387 * xs[east];
  if (cls < CLASS_RAIL) path.direction = north ? sign : -sign;
  const westStart = along[west] + (sign * (645 - xs[west])) / 0.9325;
  const eastStart = along[east] + (sign * (1375 - xs[east])) / 0.9325;
  const eastEnd = sign > 0 ? xs.length - 1 : 0;
  const join = ODAIBA_JOINS.find(([x, z]) => Math.hypot(xs[eastEnd] - x, zs[eastEnd] - z) < 1);
  const grade = express && join ? (54.5 - join[2]) / Math.abs(along[eastEnd] - eastStart) : 0.039;
  // Interpolate the original plan coordinates and chainage at each new profile point.
  const lower = north ? LOWER_NORTH : LOWER_SOUTH;
  const centre = along[west] + (sign * (1009 - xs[west])) / 0.9325;
  const cuts = express
    ? DECK_PROFILE.map(([span]) => 1009 + span * 0.9325)
    : cls < CLASS_RAIL
      ? lower.map(([span]) => 1009 + span * 0.9325)
      : [645];
  for (const x of sign > 0 ? cuts.reverse() : cuts) {
    const t = (x - xs[i - 1]) / (xs[i] - xs[i - 1]);
    if (t <= 0 || t >= 1) continue;
    zs.splice(i, 0, THREE.MathUtils.lerp(zs[i - 1], zs[i], t));
    xs.splice(i, 0, x);
    along.splice(i, 0, THREE.MathUtils.lerp(along[i - 1], along[i], t));
    ys.splice(i, 0, base);
  }
  for (let j = 0; j < xs.length; j++) {
    const toWest = (westStart - along[j]) * sign;
    const toEast = (along[j] - eastStart) * sign;
    if (cls >= CLASS_RAIL) {
      ys[j] =
        toWest > 0
          ? approachHeight(RAIL_PROFILE, toWest, 1690, base)
          : THREE.MathUtils.lerp(46, base, THREE.MathUtils.clamp(toEast / 880, 0, 1));
    } else if (toWest > 0) {
      // Outer lane travels farther round the same turn before reaching the quay.
      const run = north ? toWest * 0.93 : toWest;
      ys[j] = express
        ? approachHeight(EXPRESS_PROFILE, toWest, 710, base)
        : approachHeight(LOOP_PROFILE, run, 1590, base);
    } else if (!express) {
      const span = (along[j] - centre) * sign;
      // Rejoin the ordinary descent after the Odaiba anchorage.
      const descent = Math.max(base, 45 - toEast * grade);
      ys[j] = approachHeight(lower, span, 650, descent);
    } else if (toEast > 0) {
      ys[j] = Math.max(base, 54.5 - toEast * grade);
    } else {
      const span = (xs[j] - 1009) / 0.9325;
      ys[j] = upperDeckHeight(span);
    }
  }
}

/** Shared road-edge/lane offset at a polyline join. Tight bends use a bounded miter. */
export function miterOffset(
  path: Polyline,
  index: number,
  distance: number,
  target: THREE.Vector2,
  miterLimit = 2,
): THREE.Vector2 {
  const { xs, zs } = path;
  const n = xs.length;
  const heading = index === 0 ? path.startHeading : index === n - 1 ? path.endHeading : undefined;
  if (heading) return target.set(-heading[1] * distance, heading[0] * distance);
  const a = Math.max(index - 1, 0);
  const b = Math.min(index + 1, n - 1);
  const inLength = Math.hypot(xs[index] - xs[a], zs[index] - zs[a]) || 1;
  const outLength = Math.hypot(xs[b] - xs[index], zs[b] - zs[index]) || 1;
  const outX = (xs[b] - xs[index]) / outLength;
  const outZ = (zs[b] - zs[index]) / outLength;
  const inX = index > 0 ? (xs[index] - xs[a]) / inLength : outX;
  const inZ = index > 0 ? (zs[index] - zs[a]) / inLength : outZ;
  let tx = index < n - 1 ? inX + outX : inX;
  let tz = index < n - 1 ? inZ + outZ : inZ;
  const tangentLength = Math.hypot(tx, tz);
  if (tangentLength < 1e-3) {
    tx = inX;
    tz = inZ;
  } else {
    tx /= tangentLength;
    tz /= tangentLength;
  }
  const stretch = distance / Math.max(tx * inX + tz * inZ, 1 / miterLimit);
  return target.set(-tz * stretch, tx * stretch);
}

export function lanePoint(
  path: Polyline,
  index: number,
  distance: number,
  target: THREE.Vector3,
  normal = new THREE.Vector2(),
): THREE.Vector3 {
  miterOffset(path, index, distance, normal, 1.5);
  return target.set(path.xs[index] + normal.x, path.ys[index], path.zs[index] + normal.y);
}

/** Streetlights follow the same chainage, kerb and elevation as the pavement pools. */
function bridgeFixtures(paths: Polyline[], uniforms: SharedUniforms): THREE.Group {
  const posts: number[] = [];
  const bulbs: number[] = [];
  const colors: number[] = [];
  function fixture(x: number, y: number, z: number, height: number, warm: boolean) {
    posts.push(x, y, z, x, y + height, z);
    bulbs.push(x, y + height, z);
    if (warm) colors.push(1.4, 0.73, 0.29);
    else colors.push(0.83, 0.9, 1.08);
  }
  for (const path of paths) {
    const { ys, along, direction } = path;
    if (!direction) continue;
    const upper = Math.max(...ys) > 55;
    const spacing = upper ? 38 : 36;
    const offset = -direction * (upper ? 4.5 : 3.2);
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    const normal = new THREE.Vector2();
    let i = 1;
    for (let s = spacing / 2; s < along[along.length - 1]; s += spacing) {
      while (along[i] < s) i++;
      lanePoint(path, i - 1, offset, a, normal);
      lanePoint(path, i, offset, b, normal);
      a.lerp(b, (s - along[i - 1]) / (along[i] - along[i - 1]));
      if (a.z < 3610 || a.x > (upper ? 1640 : 550)) continue;
      fixture(a.x, a.y, a.z, upper ? 7 : 5.5, !upper);
    }
  }
  for (const [x, z] of [
    [475, 3710],
    [568, 3760],
    [693, 3850],
    [750, 3880],
  ])
    fixture(x, 0, z, 11, true);
  const group = new THREE.Group();
  const poles = new THREE.BufferGeometry();
  poles.setAttribute('position', new THREE.Float32BufferAttribute(posts, 3));
  group.add(
    new THREE.LineSegments(
      poles,
      new THREE.LineBasicMaterial({
        color: 0x758092,
        transparent: true,
        opacity: 0.32,
        depthWrite: false,
      }),
    ),
  );
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(bulbs, 3));
  geometry.setAttribute('tint', new THREE.Float32BufferAttribute(colors, 3));
  const lights = new THREE.Points(
    geometry,
    new THREE.ShaderMaterial({
      uniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
      ${ATMOSPHERE_GLSL}
      attribute vec3 tint;
      uniform float uPixelScale;
      varying vec3 vLamp;
      void main(){
        vec4 mv = viewMatrix * vec4(position,1.0);
        float dist = length(mv.xyz);
        float size = uPixelScale * 2.8 / dist;
        vLamp = tint * uLights * lightFog(dist) * min(1.0,size*size*0.34);
        gl_PointSize = clamp(size, 2.8, 6.0);
        gl_Position = projectionMatrix * mv;
      }
    `,
      fragmentShader: /* glsl */ `
      varying vec3 vLamp;
      void main(){
        vec2 d = gl_PointCoord - 0.5;
        gl_FragColor = vec4(vLamp * exp(-dot(d,d)*19.0), 1.0);
      }
    `,
    }),
  );
  lights.renderOrder = 2;
  group.add(lights);
  return group;
}

function buildRoadChunk(
  ranges: RoadRange[],
  material: THREE.Material,
  crossingMaterial?: THREE.Material,
  bridgeMaterial?: THREE.Material,
): THREE.Mesh {
  const pointCount = ranges.reduce((count, range) => count + range.end - range.start + 1, 0);

  const positions = new Float32Array(pointCount * 2 * 3);
  const attrs = new Float32Array(pointCount * 2 * 4);
  const lampSeeds = new Int16Array(pointCount * 2);
  const limits = new Float32Array(pointCount * 4);
  // WebGL2 reserves 0xffff as the primitive-restart index, so keep the largest
  // vertex index below it when a chunk fits in 16 bits.
  const IndexArray = pointCount * 2 <= 0xffff ? Uint16Array : Uint32Array;
  const indices = new IndexArray(pointCount * 6);
  let v = 0;
  let t = 0;
  const offset = new THREE.Vector2();

  for (const { path, cls, start, end } of ranges) {
    const nominal = roadHalfWidth(path, cls);
    const { xs, ys, zs, along } = path;
    const seed = roadLampSeed(path);
    for (let i = start; i <= end; i++) {
      lampSeeds[v] = seed;
      lampSeeds[v + 1] = seed;
      // Ease the highway shoulder into the narrower split bridge decks.
      let half = nominal;
      if (path.startHalfWidth !== undefined) {
        half = THREE.MathUtils.lerp(
          path.startHalfWidth,
          nominal,
          THREE.MathUtils.smoothstep(along[i], 0, 90),
        );
      }
      if (path.endHalfWidth !== undefined) {
        half = THREE.MathUtils.lerp(
          path.endHalfWidth,
          half,
          THREE.MathUtils.smoothstep(along[along.length - 1] - along[i], 0, 90),
        );
      }
      miterOffset(path, i, half, offset);
      const position = v * 3;
      // The ground-level motorway needs the same opaque bed as its
      // elevated continuation. Keep surface paint below both meshes.
      const y = cls === CLASS_MOTORWAY ? Math.max(ROAD_Y + 0.2, ys[i]) : ys[i];
      positions[position] = xs[i] - offset.x;
      positions[position + 1] = y;
      positions[position + 2] = zs[i] - offset.y;
      positions[position + 3] = xs[i] + offset.x;
      positions[position + 4] = y;
      positions[position + 5] = zs[i] + offset.y;
      const width = path.direction ? -half : half;
      const attribute = v * 4;
      const distance = roadLightDistance(path, i);
      const sign = path.lighting?.sign ?? 1;
      attrs[attribute] = distance;
      attrs[attribute + 1] = -sign;
      attrs[attribute + 2] = cls;
      attrs[attribute + 3] = width;
      attrs[attribute + 4] = distance;
      attrs[attribute + 5] = sign;
      attrs[attribute + 6] = cls;
      attrs[attribute + 7] = width;
      if (i > start) {
        // WebGL takes flat varyings from the last vertex. End each triangle
        // on the new pair, so a bend can share both vertices with the next.
        limits[v * 2] = limits[v * 2 + 2] = path.approaches?.[2 * i] ?? -1e5;
        limits[v * 2 + 1] = limits[v * 2 + 3] = path.approaches?.[2 * i + 1] ?? 1e5;
        indices[t] = v - 1;
        indices[t + 1] = v - 2;
        indices[t + 2] = v;
        indices[t + 3] = v - 1;
        indices[t + 4] = v;
        indices[t + 5] = v + 1;
        t += 6;
      }
      v += 2;
    }
  }

  const geometry = new THREE.BufferGeometry();
  const position = new THREE.BufferAttribute(positions.subarray(0, v * 3), 3);
  geometry.setAttribute('position', position);
  geometry.setAttribute('aLampSeed', new THREE.BufferAttribute(lampSeeds.subarray(0, v), 1));
  geometry.setAttribute('aJunction', new THREE.BufferAttribute(limits, 2));
  geometry.setAttribute('aRoad', new THREE.BufferAttribute(attrs.subarray(0, v * 4), 4));
  geometry.setIndex(new THREE.BufferAttribute(indices.subarray(0, t), 1));
  geometry.computeBoundingSphere();
  const bounds = new THREE.Box3().setFromBufferAttribute(position);
  // The crossing-specific shader work is only needed on nearby road surfaces.
  const crossingReach = 100;
  const nearCrossing =
    bounds.min.x <= SCRAMBLE_X + crossingReach &&
    bounds.max.x >= SCRAMBLE_X - crossingReach &&
    bounds.min.z <= SCRAMBLE_Z + crossingReach &&
    bounds.max.z >= SCRAMBLE_Z - crossingReach;
  // Cover the span and at least 700 m around the loop at (390, 3850).
  // Beyond that radius its Gaussian falloff rounds to zero in float32.
  const nearBridgeLighting =
    bounds.min.x <= 1550 && bounds.max.x >= -310 && bounds.min.z <= 4550 && bounds.max.z >= 3150;
  let selectedMaterial = material;
  if (bridgeMaterial && nearBridgeLighting) selectedMaterial = bridgeMaterial;
  if (crossingMaterial && nearCrossing) selectedMaterial = crossingMaterial;
  const mesh = new THREE.Mesh(geometry, selectedMaterial);
  // A sphere around a flat road chunk reaches far above and below the deck.
  // Check its actual extent against each camera, including the water mirror.
  const worldBounds = new THREE.Box3();
  const blockSize = 128 * 6;
  const cullDrawRange = t > blockSize ? createDrawRangeCuller(mesh, blockSize) : undefined;
  mesh.intersectsFrustum = (frustum) =>
    frustum.intersectsObject(mesh) &&
    frustum.intersectsBox(worldBounds.copy(bounds).applyMatrix4(mesh.matrixWorld)) &&
    (cullDrawRange === undefined || cullDrawRange(frustum));
  mesh.renderOrder = 1;
  return mesh;
}

/** Road and track ribbons, grouped by the midpoint of each consecutive path segment. */
export function buildRoads(
  data: GroundData,
  uniforms: SharedUniforms,
  gradedPaths?: ReadonlyMap<number[], Polyline>,
  sharedNodes?: ReturnType<typeof junctions>,
): THREE.Group {
  const inv = 1 / data.scale;
  let hasShibuyaCrossing = false;
  const nodes = sharedNodes ?? junctions(data);
  const chunks = new Map<string, RoadRange[]>();
  const bridgePaths: Polyline[] = [];
  const allPaths: { path: Polyline; cls: number }[] = [];
  const appendRange = (key: string, range: RoadRange): void => {
    let chunk = chunks.get(key);
    if (!chunk) {
      chunk = [];
      chunks.set(key, chunk);
    }
    chunk.push(range);
  };
  for (const road of data.roads) {
    const path = gradedPaths?.get(road) ?? roadPoints(road, inv, nodes.get(road));
    allPaths.push({ path, cls: road[0] });
    if (path.direction) bridgePaths.push(path);
    if (path.approaches && path.xs.some((x, i) => x === SCRAMBLE_X && path.zs[i] === SCRAMBLE_Z)) {
      hasShibuyaCrossing = true;
    }
    if (path.xs.length < 2) continue;

    const keyAt = (segment: number): string => {
      const x = (path.xs[segment] + path.xs[segment + 1]) * 0.5;
      const z = (path.zs[segment] + path.zs[segment + 1]) * 0.5;
      return `${Math.floor(x / ROAD_CHUNK)},${Math.floor(z / ROAD_CHUNK)}`;
    };
    const cls = road[0];
    const level = road[1];
    let start = 0;
    let key = keyAt(start);
    for (let segment = 1; segment < path.xs.length - 1; segment++) {
      const nextKey = keyAt(segment);
      if (nextKey === key) continue;
      appendRange(key, { path, cls, level, start, end: segment });
      start = segment;
      key = nextKey;
    }
    appendRange(key, { path, cls, level, start, end: path.xs.length - 1 });
  }
  const createRoadMaterial = (defines: Record<string, number> = {}) =>
    new THREE.ShaderMaterial({
      vertexShader: roadVertex,
      fragmentShader: roadFragment,
      uniforms,
      defines,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
  const material = createRoadMaterial({ NO_BRIDGE_LIGHTS: 1 });
  const bridgeMaterial = createRoadMaterial();
  const crossingMaterial = hasShibuyaCrossing
    ? createRoadMaterial({ SHIBUYA_CROSSING: 1 })
    : undefined;
  // The bed continues across changes of level, including the foot of a ramp.
  const deck = new THREE.MeshBasicMaterial({
    color: 0x000000,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 4,
  });
  const group = new THREE.Group();
  if (hasShibuyaCrossing) group.add(buildShibuyaCrossing(uniforms));
  const structures = buildViaducts(allPaths, allPaths, uniforms);
  const lights = buildUnderpassLights(allPaths, uniforms);
  if (lights) structures.add(lights);
  group.add(structures);
  for (const ranges of chunks.values()) {
    group.add(buildRoadChunk(ranges, material, crossingMaterial, bridgeMaterial));
    const decks: RoadRange[] = [];
    for (const range of ranges) {
      if (range.level > 0 || range.cls === CLASS_MOTORWAY) {
        decks.push(range);
      } else if (range.path.direction && range.level === 0) {
        // Both lower carriageways are layer zero all the way through the
        // bridge. Keep the bed under the ramps but off the streets beyond.
        const { ys } = range.path;
        let start = range.start;
        let end = range.end;
        while (start < end && Math.max(ys[start], ys[start + 1]) <= ROAD_Y + 0.01) {
          start++;
        }
        while (end > start && Math.max(ys[end - 1], ys[end]) <= ROAD_Y + 0.01) {
          end--;
        }
        if (end > start) decks.push({ ...range, start, end });
      }
    }
    if (decks.length === 0) continue;
    const under = buildRoadChunk(decks, deck);
    under.renderOrder = 0.5;
    group.add(under);
  }
  group.add(bridgeFixtures(bridgePaths, uniforms));
  return group;
}
