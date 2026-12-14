import * as THREE from 'three';
import type { SharedUniforms } from '../environment.ts';
import { ATMOSPHERE_GLSL, HASH_GLSL, STREET_GLSL } from '../shader-chunks.ts';
import { createDrawRangeCuller } from '../visibility.ts';
import { CLASS_MOTORWAY, CLASS_RAIL, type GroundData, HEADER, ROAD_WIDTH } from './data.ts';
import { junctions } from './junctions.ts';
import { buildShibuyaCrossing } from './shibuya-crossing.ts';
import { buildUnderpassLights } from './underpasses.ts';
import { buildViaducts } from './viaducts.ts';
import { createWaterCrossings } from './water-crossings.ts';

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

/** Fixed pixel footprint in metres for the lamp map, which resolves each pool at 2–3 m/texel. */
export const LAMP_FOOTPRINT = 0.25;
/** Lamp map fragments above this height lie on elevated decks (`level > 0`) and are skipped. */
export const LAMP_MAX_Y = deckHeight(1) - 0.5;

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
    if (divided) {
      float kerb = isMotorway > 0.5 ? min(4.5, halfWidth - 0.25) : mix(3.2, 4.5, step(5.0, halfWidth));
      lampX = vec2(-sign(seed) * kerb);
    }
    vec2 dSide = x - lampX;
    vec2 d2 = dAlong * dAlong;
    vec2 side2 = dSide * dSide;
    vec2 rnd = vec2(hash21(vec2(index.x, seed)), hash21(vec2(index.y, seed)));
    vec2 strength = 0.55 + 0.8 * vec2(hash11(rnd.x * 91.7 + 0.31), hash11(rnd.y * 91.7 + 0.31));
    // Divided motorway ramps can run upstream of their shared lamp origin.
    vec2 weight = 1.0 - smoothstep(0.72, 1.0, abs(delta));
    if (!divided || isMotorway < 0.5) weight *= step(0.0, index);
    vec2 pool = exp(-d2 / (84.0 + 62.0 * wide) - side2 / (18.0 + 16.0 * wide));
#ifdef LAMP_MAP
    vec2 head = vec2(0.0);
#else
    float alongVariance = 0.55 + alongPixel * alongPixel / 12.0;
    float sideVariance = 0.28 + fwx * fwx / 12.0;
    vec2 head = vehicle ? vec2(0.0) : exp(-d2 / alongVariance - side2 / sideVariance)
      * 2.8 * sqrt(0.55 * 0.28 / (alongVariance * sideVariance));
#endif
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
#ifdef LAMP_MAP
  // Pool light only: no lamp image, roadbed or vehicle dimming.
  return lamp * power * (base + lamps) * outputGain;
#else
  vec3 roadbed = isMotorway * (1.0 - coolDeck) * vec3(0.023, 0.0075, 0.0018)
    + isMajor * vec3(0.003, 0.0045, 0.007)
    + isMid * vec3(0.0015, 0.0018, 0.0022);
  float vehicleGain = mix(1.0, 0.70, bridgeDeck * (vehicle ? 1.0 : 0.0));
  return (lamp * power * (base + lamps) + (vehicle ? vec3(0.0) : roadbed))
    * outputGain * vehicleGain;
#endif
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

#ifdef LAMP_MAP
  // Unfogged pool luminance of street-level roads; colour is added where it is sampled.
  if (cls > 3.5 || vPos.y > ${LAMP_MAX_Y.toFixed(1)}) discard;
  float lampHalfWidth = abs(vRoad.w);
  vec3 pool = roadLight(vPos, cls, along, side * lampHalfWidth, lampHalfWidth, vRoad.w < 0.0,
    vLampSeed, ${LAMP_FOOTPRINT.toFixed(2)}, ${LAMP_FOOTPRINT.toFixed(2)}, false);
  gl_FragColor = vec4(dot(pool, vec3(0.2126, 0.7152, 0.0722)), 0.0, 0.0, 0.0);
  return;
#endif

  if (cls > 3.5) {
    gl_FragColor = vec4(track(along, side) * lightFog(vPos) * uLights, 1.0);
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
  // Keep the shoulder outside both moving lanes on narrow trackside roads.
  float shoulderRatio = mix(0.70, 0.89, isMotorway);
  if (isMid > 0.5 && vRoad.w > 0.0) shoulderRatio = max(shoulderRatio, 2.76 / halfWidth);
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
      lanes *= step(mix(5.0, 3.3, isMotorway), halfWidth) * (1.0 - step(1.65, abs(x)));
    }
    float shoulder = abs(abs(x) - halfWidth * shoulderRatio);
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
  float pavement = smoothstep(shoulderRatio, shoulderRatio + 0.08, abs(side)) * (1.0 - isMotorway) * openRoad;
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
  gl_FragColor = vec4(color * lightFog(vPos) * uLights, 1.0);
}
`;

export interface Polyline {
  xs: number[];
  zs: number[];
  /** Distance from the first point, in metres. */
  along: number[];
  ys: number[];
  /** Local carriageway changes after fitting the continuous street grade. */
  sections?: Polyline[];
  /** Fitted pavement extent where a separate track shares the corridor. */
  halfWidth?: number;
  /** Local pavement limits beside ground-level tracks. */
  halfWidths?: Float32Array;
  /** A narrow edge beam on a generated deck beside another route. */
  compactDeck?: boolean;
  /** Rail vertices with reduced overhang beside a ground-level street. */
  compactEdges?: Set<number>;
  /** Gap along the kerb where an elevated ramp branches off. */
  fork?: { side: number; start: number; end: number };
  /** Sections where the scene has no surveyed viaduct mesh. */
  generatedDeck?: (along: number) => boolean;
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
  /** Length beside the railway before the pavement widens. */
  narrowLength?: number;
}

/** Share fitted carriageways between road geometry and moving vehicles. */
export function* transportSections(
  data: GroundData,
  paths?: ReadonlyMap<number[], Polyline>,
  nodes?: ReturnType<typeof junctions>,
  classLimit = Infinity,
) {
  const inv = 1 / data.scale;
  for (const road of data.roads) {
    if (road[0] >= classLimit) continue;
    const path = paths?.get(road) ?? roadPoints(road, inv, nodes?.get(road));
    if (path.sections) {
      for (const section of path.sections) yield { road, path: section };
    } else yield { road, path };
  }
}

export function roadHalfWidth(path: Polyline, cls: number): number {
  if (path.halfWidth !== undefined) return path.halfWidth;
  return path.direction ? (cls === CLASS_MOTORWAY ? 5.2 : 4) : ROAD_WIDTH[cls] / 2;
}

/** Ease the shoulder into a narrower divided carriageway. */
export function taperedHalfWidth(path: Polyline, i: number, nominal: number) {
  const { along } = path;
  let half = nominal;
  const hold = path.narrowLength ?? 0;
  if (path.startHalfWidth !== undefined) {
    half = THREE.MathUtils.lerp(
      path.startHalfWidth,
      nominal,
      THREE.MathUtils.smoothstep(along[i], hold, hold + 90),
    );
  }
  if (path.endHalfWidth !== undefined) {
    half = THREE.MathUtils.lerp(
      path.endHalfWidth,
      half,
      THREE.MathUtils.smoothstep(along[along.length - 1] - along[i], hold, hold + 90),
    );
  }
  return path.halfWidths ? Math.min(half, path.halfWidths[i]) : half;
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

/** The rail-side lanes are narrower than the default for their road class. */
function fitTracksideStreet(path: Polyline, cls: number) {
  const { xs, zs, along } = path;
  const last = xs.length - 1;
  const at = (i: number, x: number, z: number) => xs[i] === x && zs[i] === z;
  if (cls === 2) {
    for (const i of [0, last]) {
      if (!at(i, -6555.5, 7348.5) || !at(last - i, -5197.5, 7793)) continue;
      // Retain both directions and return to full width after the tracks turn away.
      if (i === 0) path.startHalfWidth = 4;
      else path.endHalfWidth = 4;
      path.narrowLength = 315;
    }
  } else if (cls === 3) {
    for (const i of [0, last]) {
      if (at(i, -6441, 10725.5) && at(last - i, -7075.5, 9979)) path.halfWidth = 1.9;
      if (!at(i, -10054, 605.5) || !at(last - i, -10482, 550.5)) continue;
      path.halfWidth = 1.9;
      // This unconnected edge follows the track to the map boundary. Keep
      // the approach in place and shift only its parallel leg to the north.
      for (let j = 0; j <= last; j++) {
        if (xs[j] <= -10094) zs[j] -= 1.5;
        if (j) along[j] = along[j - 1] + Math.hypot(xs[j] - xs[j - 1], zs[j] - zs[j - 1]);
      }
    }
  }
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
  if (road[0] === 1 && road[1] === 0) fitTramStreet(path);
  if (road[1] === 0 && (road[0] === 2 || road[0] === 3)) fitTracksideStreet(path, road[0]);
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
// Signed metres along the Yurikamome tracks from the Shibaura anchorage.
// The loop passes under itself. Z alone cannot select the correct deck.
// In covered sections use the guideway below the roof, not the roof surface.
const RAIL_PROFILE = [
  [-4600, 19.9],
  [-4200, 19.9],
  [-3840, 14.2],
  [-3690, 17.1],
  [-3460, 18.9],
  [-3210, 16.7],
  [-3000, 14.2],
  [-2800, 14.9],
  [-2600, 15.5],
  [-2180, 15.5],
  [-2030, 12.2],
  [-1830, 12.2],
  [-1730, 14.9],
  [-1510, 20.5],
  [-1430, 20.8],
  [-1350, 20.8],
  [-1260, 24],
  [-1140, 25.6],
  [-950, 27.6],
  [-780, 28.1],
  [-500, 29.7],
  [-400, 30.8],
  [-280, 33.7],
  [-175, 36.8],
  [-65, 42.4],
  [0, 45.8],
  [50, 47.5],
  [180, 48.9],
  [275, 49.9],
  [400, 49.3],
  [500, 48.7],
  [600, 47.4],
  [725, 46.3],
  [775, 45.5],
  [865, 43.3],
  [920, 41.3],
  [1000, 36.6],
  [1150, 29.5],
  [1300, 21.4],
  [1400, 17.9],
  [1500, 16.4],
  [1750, 14.4],
  [1950, 11.8],
  [2190, 11.8],
  // The Odaiba guideway rises again above the shore roads.
  [2260, 15.2],
  [2360, 17.5],
  [2620, 17.5],
  [2840, 13.6],
  [3230, 18.6],
  [3330, 17.8],
  [3550, 12.9],
  [3800, 17.2],
  [4150, 15],
  [4220, 15.8],
  [5740, 17.6],
  [5950, 13.6],
  [6210, 19.4],
  [6450, 14.4],
  [6650, 14],
  [6810, 16.9],
  // Ariake to Toyosu shares the road alignment. Continue above the
  // elevated approaches across the canals and ease down to the terminus.
  [7350, 17],
  [8450, 17],
  [9000, 15],
  // Pass between the surface street and the expressway at Toyosu.
  [9360, 10],
  [9430, 10],
  [9700, 13],
  [10500, 13],
];

function fitRainbowRail(path: Polyline, origin: number, sign: number) {
  const { xs, ys, zs, along } = path;
  // The tracks run 3–4 m apart, with 2.9 m wide train bodies.
  path.halfWidth = 1.8;
  // Add grade changes even on the single 770 m segment over the bay.
  // Preserve every mapped vertex and the original distances used by trains.
  for (const [distance] of RAIL_PROFILE) {
    const s = origin + sign * distance;
    const i = along.findIndex((value) => value >= s);
    if (i <= 0 || along[i] - s < 0.01 || s - along[i - 1] < 0.01) continue;
    const t = (s - along[i - 1]) / (along[i] - along[i - 1]);
    xs.splice(i, 0, THREE.MathUtils.lerp(xs[i - 1], xs[i], t));
    zs.splice(i, 0, THREE.MathUtils.lerp(zs[i - 1], zs[i], t));
    along.splice(i, 0, s);
  }
  // Fill gaps in PLATEAU coverage without rebuilding the suspension bridge.
  path.generatedDeck = (s) => {
    const d = (s - origin) * sign;
    return (d >= 4220 && d <= 5740) || d >= 6810;
  };
  const start = RAIL_PROFILE[0][0];
  const end = RAIL_PROFILE[RAIL_PROFILE.length - 1][0];
  for (let i = 0; i < along.length; i++) {
    const d = THREE.MathUtils.clamp((along[i] - origin) * sign, start, end);
    ys[i] = approachHeight(RAIL_PROFILE, d, end, ROAD_Y);
  }
}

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

// On the Shibaura straight the outbound and inbound decks peel apart
// vertically. These knots follow PLATEAU pavement heights by local Z.
const SHIBAURA_WEST = [
  [2576.5, 13],
  [2786, 24.3],
  [2864.5, 27],
  [2939.5, 30.9],
  [2974.5, 32.1],
  [3130, 33.5],
  [3310, 35.2],
  [3579.5, 45.6],
  [3693.5, 51.5],
  [3740, 52.2],
];
const SHIBAURA_EAST = [
  [2608, 13],
  [2788.5, 13],
  [2876.5, 17.5],
  [2946.5, 20.5],
  [3010, 21.8],
  [3126.5, 26.7],
  [3476.5, 40.6],
  [3593.5, 45.1],
  [3687.5, 49.6],
  [3742.5, 52.1],
];

function fitShibauraDeck(path: Polyline, west: boolean): void {
  const { xs, zs, ys, along } = path;
  const profile = west ? SHIBAURA_WEST : SHIBAURA_EAST;
  // The western road has one unsampled 450 m straight across the bend in grade.
  if (west) {
    const i = zs.findIndex((z, j) => j > 0 && (z - 3310) * (zs[j - 1] - 3310) < 0);
    if (i > 0) {
      const t = (3310 - zs[i - 1]) / (zs[i] - zs[i - 1]);
      for (const values of [xs, along, ys]) {
        values.splice(i, 0, THREE.MathUtils.lerp(values[i - 1], values[i], t));
      }
      zs.splice(i, 0, 3310);
    }
  }
  for (let j = 0; j < zs.length; j++) {
    if (zs[j] < profile[0][0] || zs[j] > profile[profile.length - 1][0]) continue;
    ys[j] = approachHeight(profile, zs[j], 3800, 46);
  }
}

// The two mapped Arakawa carriageways flank a tram reservation. A full
// two-way arterial on each side would put the inside lanes on the tracks.
function fitTramStreet(path: Polyline) {
  const { xs, zs, along } = path;
  const last = xs.length - 1;
  const at = (i: number, x: number, z: number) => xs[i] === x && zs[i] === z;
  for (const [x, z, endX, endZ] of [
    [1851.5, -8267.5, 2582.5, -7855.5],
    [2589.5, -7868.5, 1867.5, -8267.5],
  ]) {
    const forward = at(0, x, z) && at(last, endX, endZ);
    if (!forward && !(at(last, x, z) && at(0, endX, endZ))) continue;
    const direction = forward ? -1 : 1;
    path.direction = direction;
    path.halfWidth = 3.2;
    const offset = new THREE.Vector2();
    const shifted = xs.map((_, i) => {
      // Preserve the shared side street endpoint.
      const scale = THREE.MathUtils.smoothstep(Math.hypot(xs[i] - 2582.5, zs[i] + 7855.5), 0, 30);
      return lanePoint(path, i, -direction * 1.9 * scale, new THREE.Vector3(), offset);
    });
    for (let i = 0; i <= last; i++) {
      xs[i] = shifted[i].x;
      zs[i] = shifted[i].z;
      if (i) along[i] = along[i - 1] + Math.hypot(xs[i] - xs[i - 1], zs[i] - zs[i - 1]);
    }
    return;
  }
}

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
    if (cls === CLASS_MOTORWAY) {
      const ends = [0, xs.length - 1];
      const at = (x: number, z: number) => ends.some((j) => xs[j] === x && zs[j] === z);
      const auxiliary = at(506.5, 2952.5) && at(518, 3219);
      const west = at(474, 2864.5) && at(546, 2576.5);
      const east = at(482.5, 2876.5) && (at(528.5, 3126.5) || at(551.5, 2608));
      if (auxiliary || west || east) {
        if (auxiliary) path.direction = zs[0] < zs[zs.length - 1] ? -1 : 1;
        fitShibauraDeck(path, !east);
        return;
      }
    }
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
  if (cls >= CLASS_RAIL) {
    fitRainbowRail(path, along[west], sign);
    return;
  }
  const express = cls === CLASS_MOTORWAY;
  // The northern carriageway carries eastbound traffic. Rail directions are unchanged.
  const north = zs[east] < 3540 + 0.387 * xs[east];
  path.direction = north ? sign : -sign;
  if (!express) path.halfWidth = 3.2;
  const westStart = along[west] + (sign * (645 - xs[west])) / 0.9325;
  const eastStart = along[east] + (sign * (1375 - xs[east])) / 0.9325;
  const eastEnd = sign > 0 ? xs.length - 1 : 0;
  const join = ODAIBA_JOINS.find(([x, z]) => Math.hypot(xs[eastEnd] - x, zs[eastEnd] - z) < 1);
  const grade = express && join ? (54.5 - join[2]) / Math.abs(along[eastEnd] - eastStart) : 0.039;
  // Interpolate the original plan coordinates and chainage at each new profile point.
  const lower = north ? LOWER_NORTH : LOWER_SOUTH;
  const centre = along[west] + (sign * (1009 - xs[west])) / 0.9325;
  const cuts = (express ? DECK_PROFILE : lower).map(([span]) => 1009 + span * 0.9325);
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
    if (toWest > 0) {
      // Outer lane travels farther round the same turn before reaching the quay.
      const run = north ? toWest * 0.93 : toWest;
      ys[j] = express
        ? approachHeight(EXPRESS_PROFILE, toWest, 710, base)
        : approachHeight(LOOP_PROFILE, run, 1590, base);
      if (north && !express) {
        // The outside carriageway remains higher through the lower turn.
        ys[j] +=
          THREE.MathUtils.smoothstep(run, 680, 900) *
          (1 - THREE.MathUtils.smoothstep(run, 1060, 1320));
      }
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
  if (express && join) fitShibauraDeck(path, !north);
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

// At a fork the inside kerb can cross a sibling ramp for several lamp
// intervals. Keep the outside row until there is pavement clearance.
function insideSiblingLane(point: THREE.Vector3, ramp: Polyline, ramps: Polyline[]): boolean {
  for (const other of ramps) {
    if (other === ramp) continue;
    if (point.x > 1400 && other.lighting?.seed !== ramp.lighting?.seed) continue;
    const { xs, ys, zs } = other;
    const half = roadHalfWidth(other, CLASS_MOTORWAY);
    for (let i = 1; i < xs.length; i++) {
      const dx = xs[i] - xs[i - 1];
      const dz = zs[i] - zs[i - 1];
      const x = point.x - xs[i - 1];
      const z = point.z - zs[i - 1];
      const t = (x * dx + z * dz) / (dx * dx + dz * dz);
      if (t < 0 || t > 1) continue;
      if ((x - t * dx) ** 2 + (z - t * dz) ** 2 > half ** 2) continue;
      if (Math.abs(point.y - THREE.MathUtils.lerp(ys[i - 1], ys[i], t)) < 4.5) return true;
    }
  }
  return false;
}

/** Streetlights follow the same chainage, kerb and elevation as the pavement pools. */
function bridgeFixtures(
  roads: { path: Polyline; cls: number }[],
  uniforms: SharedUniforms,
): THREE.Group {
  const ramps = roads
    .filter(({ path, cls }) => cls === CLASS_MOTORWAY && path.direction)
    .map(({ path }) => path);
  const posts: number[] = [];
  const bulbs: number[] = [];
  const colors: number[] = [];
  function fixture(x: number, y: number, z: number, height: number, coolness: number) {
    posts.push(x, y, z, x, y + height, z);
    bulbs.push(x, y + height, z);
    colors.push(
      THREE.MathUtils.lerp(1.4, 0.83, coolness),
      THREE.MathUtils.lerp(0.73, 0.9, coolness),
      THREE.MathUtils.lerp(0.29, 1.08, coolness),
    );
  }
  for (const { path, cls } of roads) {
    const { along, direction } = path;
    if (!direction || cls === 1) continue;
    const upper = cls === CLASS_MOTORWAY;
    const spacing = upper ? 38 : 36;
    // The Odaiba forks share pavement until their carriageways diverge.
    const odaibaBranch = upper && path.lighting !== undefined && path.xs[0] > 1400;
    const offset = -direction * (upper ? Math.min(4.5, roadHalfWidth(path, cls) - 0.25) : 3.2);
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    const normal = new THREE.Vector2();
    let i = 1;
    // Half-spacing is symmetric under reversal. Shift the first pole to
    // match the shader's inherited lamp grid, even for negative chainage.
    const phase = roadLightDistance(path, 0) * (path.lighting?.sign ?? 1);
    const first = THREE.MathUtils.euclideanModulo(spacing / 2 - phase, spacing);
    for (let s = first; s < along[along.length - 1]; s += spacing) {
      while (along[i] < s) i++;
      lanePoint(path, i - 1, offset, a, normal);
      lanePoint(path, i, offset, b, normal);
      a.lerp(b, (s - along[i - 1]) / (along[i] - along[i - 1]));
      // Keep one row of poles on the shared portion of each fork.
      if (odaibaBranch && a.x <= 1750) continue;
      if (path.fork && s >= path.fork.start && s <= path.fork.end) continue;
      if (path.compactDeck && a.y < 1) continue;
      if (!upper && (a.x > 620 || a.y < 4)) continue;
      const shibauraSplit = upper && a.x < 600 && a.z < 3225;
      if ((shibauraSplit || odaibaBranch) && insideSiblingLane(a, path, ramps)) continue;
      const coolness = upper ? THREE.MathUtils.smoothstep(a.y, 39, 54) : 0;
      fixture(a.x, a.y, a.z, upper ? 7 : 5.5, coolness);
    }
  }
  for (const [x, z] of [
    [475, 3710],
    [568, 3760],
    [693, 3850],
    [750, 3880],
  ])
    fixture(x, 0, z, 11, 0);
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
        vLamp = tint * uLights * lightFog(position) * min(1.0,size*size*0.34);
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
    const { xs, ys, zs } = path;
    const seed = roadLampSeed(path);
    for (let i = start; i <= end; i++) {
      lampSeeds[v] = seed;
      lampSeeds[v + 1] = seed;
      const half = taperedHalfWidth(path, i, nominal);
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
  dayBridges?: THREE.Group,
): THREE.Group {
  let hasShibuyaCrossing = false;
  const nodes = sharedNodes ?? junctions(data);
  const chunks = new Map<string, RoadRange[]>();
  const allPaths: { path: Polyline; cls: number }[] = [];
  const appendRange = (key: string, range: RoadRange): void => {
    let chunk = chunks.get(key);
    if (!chunk) {
      chunk = [];
      chunks.set(key, chunk);
    }
    chunk.push(range);
  };
  for (const { road, path } of transportSections(data, gradedPaths, nodes)) {
    allPaths.push({ path, cls: road[0] });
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
  const structures = buildViaducts(
    allPaths,
    allPaths,
    uniforms,
    dayBridges ? { group: dayBridges, crossings: createWaterCrossings(data) } : undefined,
  );
  const lights = buildUnderpassLights(allPaths, uniforms);
  if (lights) structures.add(lights);
  group.add(structures);
  for (const ranges of chunks.values()) {
    group.add(buildRoadChunk(ranges, material, crossingMaterial, bridgeMaterial));
    const decks: RoadRange[] = [];
    for (const range of ranges) {
      if (range.level > 0 || range.cls === CLASS_MOTORWAY) {
        decks.push(range);
      } else if (range.path.direction && range.cls !== 1 && range.level === 0) {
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
  group.add(bridgeFixtures(allPaths, uniforms));
  return group;
}

/** Defines of the lamp-map variant of a road surface material with `defines`. */
export function lampDefines(defines: Record<string, unknown> = {}): Record<string, unknown> {
  return { ...defines, LAMP_MAP: 1 };
}

/** Road surface ribbons in `roads`, the group built by `buildRoads`. */
export function roadSurfaces(roads: THREE.Object3D): THREE.Mesh[] {
  const meshes: THREE.Mesh[] = [];
  roads.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (mesh.isMesh && isRoadSurface(mesh.material)) meshes.push(mesh);
  });
  return meshes;
}

function isRoadSurface(material: THREE.Material | THREE.Material[]): boolean {
  return material instanceof THREE.ShaderMaterial && material.fragmentShader === roadFragment;
}

const lampMaterials = new WeakMap<THREE.Material, THREE.ShaderMaterial>();

/**
 * The `LAMP_MAP` variant of a road surface's material, one per source variant, writing pool
 * luminance to red with additive ONE/ONE blending. Null for anything but a road surface.
 */
export function roadLampMaterial(mesh: THREE.Mesh): THREE.ShaderMaterial | null {
  const source = mesh.material;
  if (!(source instanceof THREE.ShaderMaterial) || !isRoadSurface(source)) return null;
  let material = lampMaterials.get(source);
  if (!material) {
    material = new THREE.ShaderMaterial({
      vertexShader: roadVertex,
      fragmentShader: roadFragment,
      uniforms: source.uniforms,
      defines: lampDefines(source.defines),
      // Alpha is zero, so the source factor must be ONE rather than SRC_ALPHA.
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
      depthTest: false,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    lampMaterials.set(source, material);
  }
  return material;
}
