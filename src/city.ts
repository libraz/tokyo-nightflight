/**
 * @file Streams PLATEAU building tilesets and re-skins them for night.
 *
 * Every loaded tile gets a per-vertex `aInfo` (ground height, building height, seed, kind)
 * derived from its batch ids. The shader subtracts the ground height so buildings stand on
 * the flat y = 0 plane the roads use, and draws procedural lit windows from the rest.
 * Bridges keep their true elevation, which is already sea-level based.
 * Tall buildings also get red obstruction lights as a child `Points` of the tile scene.
 */
import { TilesRenderer, WGS84_ELLIPSOID } from '3d-tiles-renderer';
import { GLTFExtensionsPlugin } from '3d-tiles-renderer/plugins';
import * as THREE from 'three';
import { DRACO_GLTF_CONFIG, DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { BRIDGE_TILESETS, BUILDING_TILESETS, TEXTURED_TILESETS } from './datasets.ts';
import type { SharedUniforms } from './environment.ts';
import { GEOID_HEIGHT, ORIGIN_LAT, ORIGIN_LON, projectLonLat } from './geo.ts';
import { ATMOSPHERE_GLSL, HASH_GLSL, STREET_GLSL } from './shader-chunks.ts';
import { SKYTREE_GLSL } from './skytree-lighting.ts';

const KIND_OTHER = 0;
const KIND_OFFICE = 1;
const KIND_COMMERCIAL = 2;
const KIND_HOTEL = 3;
const KIND_RESIDENTIAL = 4;
const KIND_CITY_HALL = 5;
const KIND_TOKYO_TOWER = 10;
const KIND_SKYTREE = 11;
const KIND_BRIDGE = 12;

const USAGE_KIND: Record<string, number> = {
  業務施設: KIND_OFFICE,
  官公庁施設: KIND_OFFICE,
  商業施設: KIND_COMMERCIAL,
  商業系複合施設: KIND_COMMERCIAL,
  宿泊施設: KIND_HOTEL,
  住宅: KIND_RESIDENTIAL,
  共同住宅: KIND_RESIDENTIAL,
  店舗等併用住宅: KIND_RESIDENTIAL,
  店舗等併用共同住宅: KIND_RESIDENTIAL,
};

interface Landmark {
  kind: number;
  x: number;
  z: number;
  minHeight: number;
}

function landmark(kind: number, lon: number, lat: number, minHeight: number): Landmark {
  const [east, north] = projectLonLat(lon, lat);
  return { kind, x: east, z: -north, minHeight };
}

const SKYTREE = landmark(KIND_SKYTREE, 139.8107, 35.71006, 300);
const LANDMARKS: Landmark[] = [SKYTREE];
const LANDMARK_RADIUS = 90;

const UNKNOWN_TOWER_HEIGHT = 45;

/** Screen-space error in pixels a tile may show before its children are loaded. */
const ERROR_TARGET = 20;
const LOD_REFERENCE_HEIGHT = 900;
/** Tilesets are re-evaluated in rotation, this many frames per full round. */
const UPDATE_GROUPS = 3;

/** Buildings at or above this height carry aviation obstruction lights. */
const BEACON_MIN_HEIGHT = 60;

// PLATEAU has no per-lamp schedule. Use the feature seed for a stable mix
// across tiles and LODs, with one phase shared by all corners of a roof.
function beaconPhase(kind: number, seed: number): number {
  if (kind === KIND_BRIDGE || kind === KIND_SKYTREE) return seed;
  const flashingShare = 0.65;
  return seed < flashingShare ? seed / flashingShare : -1;
}

const buildingVertex = /* glsl */ `
attribute vec4 aInfo;
varying vec3 vPos;
varying vec3 vNormal;
flat varying vec4 vInfo;
varying float vDist;
#ifdef USE_PHOTO
varying vec2 vUv;
#endif

void main() {
#ifdef USE_PHOTO
  vUv = uv;
#endif
  // The open steel model replaces every primitive of the opaque PLATEAU shell.
  if (aInfo.w == ${KIND_TOKYO_TOWER}.0) {
    gl_Position = vec4(2.0, 0.0, 0.0, 1.0);
    return;
  }
  vec4 wp = modelMatrix * vec4(position, 1.0);
  wp.y -= aInfo.x;
  vPos = wp.xyz;
  vNormal = mat3(modelMatrix) * normal;
  vInfo = aInfo;
  vec4 mv = viewMatrix * wp;
  vDist = length(mv.xyz);
  gl_Position = projectionMatrix * mv;
}
`;

const buildingFragment = /* glsl */ `
uniform float uTime;
varying vec3 vPos;
varying vec3 vNormal;
flat varying vec4 vInfo;
varying float vDist;
#ifdef USE_PHOTO
uniform sampler2D uMap;
varying vec2 vUv;
#endif

${HASH_GLSL}
${ATMOSPHERE_GLSL}
${STREET_GLSL}
${SKYTREE_GLSL}

// Photograph brightness to albedo; the pictures were taken in full sun.
const float PHOTO_GAIN = 1.15;

// Filter each axis separately. At a shallow angle the mullions disappear
// long before the floor slabs. Keep the same storeys at every distance.
vec2 paneCoverage(vec2 f, vec2 fw, vec2 lo, vec2 hi) {
  vec2 width = max(fw, vec2(0.001));
  vec2 overlap = min(f + 0.5 * width, hi) - max(f - 0.5 * width, lo);
  return mix(clamp(overlap / width, 0.0, 1.0), hi - lo, smoothstep(0.38, 1.0, width));
}

vec3 signColor(float r) {
  vec3 a = vec3(1.0, 0.16, 0.22);
  vec3 b = vec3(0.15, 0.75, 1.0);
  vec3 c = vec3(1.0, 0.78, 0.25);
  vec3 d = vec3(0.95, 0.95, 1.0);
  vec3 e = vec3(0.9, 0.25, 0.95);
  if (r < 0.2) return a;
  if (r < 0.4) return b;
  if (r < 0.6) return c;
  if (r < 0.85) return d;
  return e;
}

// A stylised 32-second programme for the Metropolitan Government Building.
// Start each fade at the base of the crown, reaching the top 1.5 s later.
vec3 cityHallFlood(float below) {
  float delay = 1.5 * (1.0 - smoothstep(0.0, 54.0, below));
  float phase = mod(uTime - delay, 32.0);
  vec3 blue = vec3(0.055, 0.17, 0.95);
  vec3 violet = vec3(0.35, 0.105, 0.72);
  vec3 champagne = vec3(0.49, 0.23, 0.085);
  vec3 ice = vec3(0.11, 0.29, 0.48);
  vec3 tint = mix(blue, violet, smoothstep(3.0, 8.0, phase));
  tint = mix(tint, champagne, smoothstep(11.0, 16.0, phase));
  tint = mix(tint, ice, smoothstep(19.0, 24.0, phase));
  return mix(tint, blue, smoothstep(27.0, 32.0, phase));
}

// A solid pier occupies the middle bay of each three-bay module.
float hallPierDistance(float bay) {
  return abs(fract(bay / 3.0) - 0.5) * 3.0;
}

// Paired windows between stone piers. One bank of lights sits at the
// setback and another just above the observation floor, aimed up the stone.
vec3 cityHallLight(float below, vec2 g, vec2 fw, float glass, float pier, vec3 n) {
  float side = 0.5 + 0.5 * dot(n.xz, vec2(0.93, -0.37));
  float dx = hallPierDistance(g.x);
  float rise = clamp(52.0 - below, 0.0, 52.0);
  float radius = 0.25 + rise * 0.022;
  float pool = exp(-dx * dx / (radius * radius));
  pool = mix(pool, 0.55, smoothstep(0.35, 1.35, fw.x));
  float crown = smoothstep(0.8, 5.0, below) * smoothstep(0.0, 5.0, rise);
  float bounce = smoothstep(28.0, 32.0, below) * exp(-0.041 * rise);
  float upper = (1.0 - smoothstep(23.0, 27.0, below)) * exp(-0.055 * max(0.0, 24.0 - below));
  float stone = (0.17 + 0.53 * pool + 0.22 * pier) * (1.0 - 0.90 * glass);
  vec3 light = cityHallFlood(below) * crown * stone * (0.65 + 0.35 * side)
    * (0.12 + bounce + 0.84 * upper);

  // Stacks of occupied offices below the public observation floor.
  vec2 suite = floor(g / vec2(3.0, 2.0));
  float occupied = step(0.73, hash21(suite + floor(n.xz * 8.0)));
  float room = hash21(floor(g));
  float office = mix(occupied * (0.12 + 0.34 * room), 0.078, smoothstep(0.5, 1.5, max(fw.x, fw.y)));
  float deck = 1.0 - smoothstep(1.4, 3.5, abs(below - 28.0));
  light += vec3(0.71, 0.81, 1.0) * glass * (office * smoothstep(48.0, 55.0, below) + 0.42 * deck);
  return light;
}

// Condensed from Shutoko's weekday/weekend cable charts. On the hour
// the wave travels in from both ends. At half past it crosses from Shibaura.
vec3 cableLight(float span, float t) {
  float inward = 1.0 - clamp(abs(span) / 284.0, 0.0, 1.0);
  float fromWest = clamp(0.5 + span / 568.0, 0.0, 1.0);
  float off = smoothstep(0.0, 0.6, t - 3.0 * inward);
  float on = smoothstep(4.0, 4.6, t - 3.0 * inward);
  float reverse = on - smoothstep(13.0, 13.6, t - 3.0 * inward);
  reverse += smoothstep(25.0, 25.6, t - 4.0 * fromWest)
    - smoothstep(30.0, 30.6, t - 4.0 * (1.0 - fromWest));
  bool weekend = uTokyo.z == 0.0 || uTokyo.z == 6.0;
  float green = weekend ? 1.0 - reverse : reverse;
  return mix(vec3(1.0,0.92,0.81), vec3(0.24,0.82,0.48), green) * (1.0 - off + on);
}

// Seasonal whites and a short preview of the winter rainbow event.
// The coloured bands run from violet at the foot to red at the top.
vec3 bridgeFlood(float h, float t) {
  bool summer = uTokyo.x >= 4.0 && uTokyo.x <= 10.0;
  vec3 white = summer ? vec3(0.75,0.87,1.0) : vec3(1.0,0.85,0.69);
  float hue = 0.75 * (1.0 - smoothstep(0.0, 126.0, h));
  vec3 rainbow = clamp(abs(fract(hue + vec3(0.0,0.667,0.333))*6.0 - 3.0) - 1.0, 0.0, 1.0);
  float end = uTokyo.x == 12.0 ? 50.0 : 45.0;
  float show = smoothstep(34.0, 38.0, t) * (1.0 - smoothstep(end, end + 4.0, t));
  return mix(white, 0.025 + 1.18 * rainbow, show);
}

// Soft rectangular masks keep roof fixtures from crawling as the view moves.
float roofBox(vec2 p, vec2 halfSize, float aa) {
  float edge = max(abs(p.x) - halfSize.x, abs(p.y) - halfSize.y);
  return 1.0 - smoothstep(-aa, aa, edge);
}

void main() {
  // Degenerate triangles arrive with a zero normal.
  vec3 n = dot(vNormal, vNormal) > 1e-8 ? normalize(vNormal) : vec3(0.0, 1.0, 0.0);
  vec3 view = normalize(cameraPosition - vPos);
  float height = vInfo.y;
  float seed = vInfo.z;
  float kind = vInfo.w;
  bool cityHall = kind == ${KIND_CITY_HALL}.0;
  if (cityHall) kind = ${KIND_OFFICE}.0;
  // Skytree Town and the tower share one feature ID in the streamed model.
  vec2 towerOffset = vPos.xz - vec2(${SKYTREE.x.toFixed(2)}, ${SKYTREE.z.toFixed(2)});
  if (kind == ${KIND_SKYTREE}.0 && vPos.y < 225.0 && length(towerOffset) > 43.0) kind = 2.0;
  float h = vPos.y;

  float r1 = hash11(seed * 91.7 + 0.13);
  float r2 = hash11(seed * 13.3 + 2.1);
  float r3 = hash11(seed * 57.1 + 5.7);
  float r4 = hash11(seed * 29.3 + 7.7);

  float wall = 1.0 - smoothstep(0.45, 0.75, abs(n.y));
  float isOffice = float(kind > 0.5 && kind < 1.5);
  float isCommercial = float(kind > 1.5 && kind < 2.5);
  float isHotel = float(kind > 2.5 && kind < 3.5);
  float isResidential = float(kind > 3.5 && kind < 4.5);
  float tall = smoothstep(40.0, 110.0, height);
  // Keep the facade design tied to the building feature, even across tile seams.
  float facadeStyle = floor(hash11(seed * 83.17 + 29.4) * 3.0);
  float deepBayStyle = 1.0 - step(0.5, facadeStyle);
  float plantStyle = step(0.5, facadeStyle) * (1.0 - step(1.5, facadeStyle));
  float finStyle = step(1.5, facadeStyle);
  float officeFacade = tall * smoothstep(0.35, 0.8, isOffice + isCommercial * 0.8);

  // Facade grid: u runs along the wall, v is height above ground.
  vec2 tangent = normalize(vec2(-n.z, n.x) + 1e-5);
  float u = dot(vPos.xz, tangent) + seed * 53.0;
  // Anchor the pier grid to the centre of the PLATEAU feature across LODs.
  if (cityHall) u = dot(vPos.xz - vec2(-5457.0, -1946.0), tangent);
  float other = 1.0 - min(isOffice + isCommercial + isHotel + isResidential, 1.0);
  // Ribbon glazing is lit a zone of a floor at a time; separate windows room by room.
  float ribbon = clamp(isOffice + isCommercial + other * step(0.6, r4) * smoothstep(9.0, 18.0, height), 0.0, 1.0);
  float floorH = mix(mix(2.9, 3.3, r1), mix(3.6, 4.3, r1), ribbon);
  float bay = mix(mix(3.0, 4.4, r2), mix(1.5, 2.7, r2), ribbon);
  if (cityHall) {
    bay = 2.85;
    floorH = 4.5;
  }
  float zoneBays = floor(mix(4.0, 12.0, r1));
  vec2 g = vec2(u / bay, h / floorH);
  vec2 cell = floor(g);
  vec2 f = fract(g);
  vec2 fw = fwidth(g);
  float m = max(fw.x, fw.y);
  float vertical = smoothstep(0.56, 1.65, fw.y);

  vec2 lo = mix(vec2(0.16 + 0.12 * r3, 0.26), vec2(0.06 + 0.12 * r3, 0.31), ribbon);
  vec2 hi = mix(vec2(0.60 + 0.16 * r1, 0.80), vec2(1.0 - lo.x, 0.76 + 0.12 * r4), ribbon);
  vec2 pane = paneCoverage(f, fw, lo, hi);
  float hallPier = 0.0;
  if (cityHall) {
    pane = paneCoverage(f, fw, vec2(0.22, 0.23), vec2(0.78, 0.78));
    float gap = hallPierDistance(g.x);
    float aa = clamp(0.5 * fw.x, 0.02, 0.4);
    hallPier = mix(1.0 - smoothstep(0.46 - aa, 0.46 + aa, gap), 0.31, smoothstep(0.5, 1.5, fw.x));
    pane.x *= 1.0 - hallPier;
  }
  float glass = pane.x * pane.y * wall;
  // Choose one fixture orientation per building and measure its pixel size
  // before any varying branch. This lets small plant rooms fade cleanly at range.
  float roofAngle = r1 * 3.14159265;
  mat2 roofRotation = mat2(cos(roofAngle), -sin(roofAngle), sin(roofAngle), cos(roofAngle));
  vec2 roofCoords = roofRotation * (vPos.xz + vec2(seed * 71.0, seed * 29.0));
  vec2 roofDx = dFdx(roofCoords);
  vec2 roofDy = dFdy(roofCoords);
  float roofPixel = max(length(roofDx), length(roofDy));
  float upperFloors = smoothstep(height * 0.70, height * 0.96, h);
  float serviceBand = 1.0;
  float verticalFin = 0.0;
  float facadeUplight = 0.0;
  if (!cityHall && officeFacade > 0.0 && uLights > 0.0 && wall > 0.0) {
    if (deepBayStyle > 0.0) {
      // The deep-bay profile breaks the facade into darker three-storey leases.
      float lease = floor(cell.y / 3.0);
      float leaseLight = hash21(vec2(zoneBays + seed * 71.0, lease));
      float groupProgress = fract(h / (floorH * 3.0));
      float groupTop = min(groupProgress, 1.0 - groupProgress) * floorH * 3.0;
      float groupAA = max(0.25, fw.y * floorH);
      facadeUplight = (1.0 - smoothstep(0.25, 0.25 + groupAA, groupTop))
        * min(1.0, 0.65 / groupAA) * smoothstep(0.42, 0.82, leaseLight);
    } else if (plantStyle > 0.0 && vertical < 1.0) {
      // The plant profile interrupts ribbon glazing at service floors.
      float plantOffset = hash11(seed * 41.3 + 4.9) * 8.0;
      float plantLevel = mod(cell.y + plantOffset, 8.0);
      serviceBand = 1.0 - smoothstep(0.42, 0.72, 1.0 - abs(plantLevel - 7.5));
      serviceBand = mix(serviceBand, 0.875, smoothstep(0.45, 1.4, fw.y));
    } else if (finStyle > 0.0) {
      // The fin profile has narrow, reflective fins and a warmer crown.
      float finPhase = fract(g.x + 0.5);
      float finDistance = min(finPhase, 1.0 - finPhase);
      verticalFin = 1.0 - smoothstep(0.035, 0.035 + max(0.025, fw.x), finDistance);
    }
  }
  vec3 streetMap = vec3(0.0);
  vec3 district = vec3(0.0);
  if (uLights > 0.0) {
    streetMap = streetLightMap(vPos.xz + n.xz * 7.0);
    district = districtLight(streetMap);
  }
  float spill = streetMap.r;
  float centre = max(streetMap.g, streetMap.b);
  vec3 emissive = vec3(0.0);
  if (!cityHall && uLights > 0.0 && wall > 0.0 && kind < 9.5) {
    // Offices share lighting across a lease, sometimes spanning several floors.
    // Each face has its own lift cores and unglazed structural bays.
    float face = floor(atan(n.z, n.x) * 2.54648 + 0.5);
    float facade = hash21(vec2(face, seed * 107.0));
    float tenant = floor(cell.y / (1.0 + floor(3.0 * r1)));
    float zone = floor(cell.x / zoneBays);
    // Each lease spans a few bays and a small, irregular stack of floors.
    // Narrower suites keep occupied offices from reading as vertical stripes.
    float leaseAcross = max(2.0, zoneBays * 0.42);
    float leaseColumn = floor(cell.x / leaseAcross);
    float core = hash21(vec2(zone, facade * 29.0));
    // Most buildings have only a modest share of occupied rooms. Keep that
    // decision stable per building so a few busy blocks stand out naturally.
    float buildingActivity = smoothstep(0.12, 0.88, hash11(seed * 67.3 + 8.1));
    float activityScale = mix(0.56, 1.0, buildingActivity);
    // Tall offices keep a building-wide level of activity, so occupied
    // floors resolve as coherent towers when their individual windows merge.
    activityScale = mix(activityScale, mix(0.78, 1.22, buildingActivity), officeFacade);
    activityScale = mix(activityScale, 1.0, smoothstep(0.12, 0.55, centre));
    float glazing = mix(1.0, smoothstep(0.05, 0.24, core), ribbon * tall);
    float coreAcross = fw.x / mix(1.0, zoneBays, ribbon);
    glazing = mix(glazing, 0.9, smoothstep(0.4, 1.4, coreAcross));
    float activity = mix(0.14, 0.46, r3) + 0.12 * isHotel + 0.13 * isCommercial;
    float street = 1.0 - smoothstep(3.5, 6.0, h);
    float lobby = street * (0.12 + 0.75 * spill) * (0.25 + 0.75 * ribbon);
    float toMid = smoothstep(0.55, 1.45, m);
    float across = smoothstep(0.48, 1.7, fw.x / mix(1.0, leaseAcross, ribbon));
    float distant = max(vertical, across);
    const float lampGain = 1.42;
    float mean = mix(activity * 0.17, (0.08 + 0.27 * r3) * 0.61, ribbon);
    // Apply the same occupancy and lamp gain when floors merge at distance.
    mean *= activityScale * lampGain;
    // Keep individual roofs visible at middle distance while local stations
    // and well-lit streets lift the surrounding block average.
    float districtActivity = smoothstep(0.05, 0.34, centre);
    float roadActivity = smoothstep(0.36, 0.9, spill);
    mean *= 1.0 + 0.48 * districtActivity + 0.14 * roadActivity;
    // A positive floor softens the old bright-or-black house lottery while
    // retaining a stable, slightly varied level for each building.
    float house = 0.35 + 1.30 * hash11(seed * 3.7 + 1.9);
    mean *= mix(house, 1.0, smoothstep(12.0, 38.0, height));
    // Retain variation between suites when a pixel spans several storeys.
    // The remaining contrast fades with the projected size of each suite.
    float detail = tall * (1.0 - smoothstep(1.6, 5.0, fw.y)) * (1.0 - across);
    if (detail > 0.0 && vertical > 0.0) {
      float cluster = valueNoise(vec2(g.x / zoneBays, g.y / 3.0) + seed * 23.0);
      mean *= mix(1.0, 0.15 + 1.7 * smoothstep(0.26, 0.74, cluster), detail);
    }
    float light = 0.0;
    if (vertical < 1.0) {
      float work = hash21(vec2(tenant, seed * 123.0));
      float floorRnd = hash21(vec2(cell.y, seed * 73.0));
      float suite = hash21(vec2(leaseColumn + facade * 1.7, tenant + 51.0 * seed));
      float room = hash21(cell + vec2(facade * 71.0, seed * 37.0));
      float blind = hash21(cell * 1.71 + seed * 13.0);
      float office = smoothstep(0.24, 0.69, work * 0.55 + floorRnd * 0.25 + r3 * 0.34);
      float grouped = hash21(vec2(zone, floor(cell.y / 3.0) + seed * 37.0));
      float open = mix(activity, 0.05 + 0.88 * office, ribbon);
      open = mix(open, 0.05 + 0.78 * grouped, deepBayStyle * officeFacade);
      open = max(lobby, open * activityScale);
      open = mix(open, 0.84, centre * 0.52 * ribbon);
      float groupedSuite = step(suite, open);
      float occupied = mix(step(room, open), mix(groupedSuite, step(room, open), 0.18), ribbon);
      // A bright strip of ceiling above a dimmer interior. Partly lowered
      // blinds shade individual panes independently of the light switch.
      float ceilingBank = step(0.72, hash21(vec2(tenant + seed * 9.1, leaseColumn + facade * 3.0)));
      float ceiling = smoothstep(hi.y - 0.23, hi.y, f.y) * mix(0.28, 1.15, ceilingBank);
      float shade = smoothstep(blind - 0.12, blind + 0.12, f.y);
      float interior = mix(0.58 + 0.96 * ceiling, 0.76, smoothstep(0.1, 0.5, fw.y));
      interior *= mix(1.0 - shade * 0.64, 0.66, toMid);
      float power = mix(0.10 + 0.85 * blind * blind, 0.14 + 0.74 * work * work, ribbon);
      light = mix(occupied, open, across) * power * lampGain * interior;
      light *= mix(1.0, serviceBand, plantStyle * officeFacade);
    }
    light = mix(light, mean, vertical);
    float roof = smoothstep(0.3, floorH * (0.9 + 1.5 * tall), height - h);
    float incidence = smoothstep(0.03, 0.68, abs(dot(n, view)));
    float gain = mix(0.3, 1.0, incidence) * (0.72 + 1.63 * r4 * r4);
    float quiet = mix(0.09, 1.0, smoothstep(0.08, 0.19, hash11(seed * 5.1 + 0.9)));
    float kelvin = mix(hash21(cell * 3.1 + seed), hash21(vec2(tenant, seed * 19.0)), ribbon);
    float cool = smoothstep(0.29, 0.68, 0.43 * kelvin + 0.57 * r2 + 0.105 * ribbon);
    vec3 lamp = mix(vec3(1.0, 0.70, 0.34), vec3(0.65, 0.80, 1.0), cool);
    lamp = mix(lamp, mix(vec3(1.0, 0.76, 0.44), vec3(0.63, 0.78, 1.0), 0.42 * ribbon + 0.55 * r2), distant);
    lamp = mix(lamp, district / max(0.001,centre), centre * 0.45);
    float finDetail = 1.0 - smoothstep(0.65, 1.4, fw.x);
    vec3 finTint = mix(vec3(0.30, 0.42, 0.61), vec3(0.86, 0.66, 0.41), upperFloors);
    float finGlint = verticalFin * finDetail * (1.0 - glass * 0.7) * finStyle * officeFacade;
    float uplight = facadeUplight * deepBayStyle * officeFacade;
    float profileGlass = mix(1.0, 0.72, deepBayStyle * officeFacade);
    float styledGlass = glass * profileGlass;
    vec3 styledLamp = mix(lamp, vec3(1.0, 0.72, 0.48), upperFloors * finStyle * officeFacade);
    emissive = styledLamp * styledGlass * roof * (light * glazing * gain * quiet + lobby * 0.85)
      * (1.0 + centre * 0.78);
    emissive += finTint * finGlint * wall * roof * (0.035 + 0.10 * quiet);
    emissive += vec3(0.48, 0.63, 0.9) * uplight * wall * 0.22;
    emissive += vec3(1.0, 0.62, 0.38) * upperFloors * finStyle * officeFacade
      * glass * light * gain * 0.10;

    // A few taller properties pick out a cornice or upper restaurant level.
    float crown = abs(height - h - floorH * 1.45);
    float width = max(0.35, fw.y * floorH);
    float strip = (1.0 - smoothstep(0.0, width, crown)) * min(1.0, 0.55 / width);
    emissive += mix(vec3(0.48, 0.65, 1.0), vec3(1.0, 0.66, 0.27), r2)
      * strip * tall * wall * step(0.75, hash11(seed * 47.3)) * 1.45;

    // Tall storefront and office lobby panes form larger, quieter light banks.
    // Their stable spacing and filtered edges vary with the frontage lights.
    if ((isCommercial > 0.5 || isOffice > 0.5) && h < 16.0) {
      float frontage = smoothstep(0.04, 0.42, spill + 0.72 * centre);
      float bankSpacing = 26.0 + 10.0 * hash11(seed * 29.1 + face * 3.7);
      float bankCoord = u / bankSpacing;
      float bankCell = floor(bankCoord);
      float bankPos = fract(bankCoord);
      float bankHalf = mix(0.28, 0.43, hash21(vec2(bankCell + face * 13.0, seed * 17.0)));
      float bankAA = max(fw.x * bay / bankSpacing, 0.008);
      float bankShape = 1.0 - smoothstep(bankHalf - bankAA, bankHalf + bankAA, abs(bankPos - 0.5));
      float bankLevel = floor(h / 8.0);
      float bankPick = hash21(vec2(bankCell + face * 7.0, bankLevel + seed * 31.0));
      float bankChance = mix(0.08, 0.78, frontage);
      float lobbyBank = mix(bankShape * step(1.0 - bankChance, bankPick),
        0.71 * bankChance, smoothstep(0.45, 1.0, max(bankAA, fw.y * floorH / 8.0)))
        * smoothstep(1.2, 2.8, h) * (1.0 - smoothstep(11.0, 15.0, h));
      vec3 lobbyColor = mix(vec3(1.0, 0.72, 0.44), vec3(0.70, 0.83, 1.0),
        clamp(0.16 + 0.34 * centre + 0.10 * r2, 0.0, 0.52));
      emissive += lobbyColor * glass * wall * roof * lobbyBank * (0.22 + 0.78 * frontage);
    }

    // Flats open onto an access gallery on one side: a lamp by every front door.
    float quadrant = floor(face * 0.25 + 0.5);
    float gallery = (isResidential + other * (1.0 - step(0.6, r4)) * smoothstep(12.0, 20.0, height))
      * step(0.70, hash21(vec2(quadrant, seed * 91.0)));
    if (gallery > 0.5) {
      vec2 d = (f - vec2(0.5, 0.80)) * vec2(bay, floorH);
      float radius2 = max(0.05, m * m * bay * bay * 0.5);
      float door = exp(-dot(d, d) / radius2) * (0.05 / radius2) * 2.4 * step(hash21(cell + seed), 0.93);
      emissive = vec3(0.88, 0.95, 1.0) * mix(door, 0.012, toMid) * wall * roof;
    }

    // Billboards and neon on shopping streets.
    if (isCommercial > 0.5 && h < 42.0) {
      vec2 sg = vec2(u / 5.5, h / 7.0);
      vec2 sc = floor(sg);
      vec2 sf = fract(sg);
      float sr = hash21(sc + seed * 3.1);
      float signLit = step(0.86, sr) * (1.0 - smoothstep(18.0, 42.0, h)) * wall
        * (1.0 - smoothstep(0.45, 1.35, m));
      float signMask = step(0.1, sf.x) * step(sf.x, 0.9) * step(0.12, sf.y) * step(sf.y, 0.88);
      float flicker = 0.85 + 0.15 * sin(uTime * (1.0 + sr * 3.0) + sr * 40.0);
      emissive += signColor(hash21(sc.yx + seed)) * signLit * signMask * 2.0 * flicker;
    }
  }

  // Finishes: concrete and tile in a range of greys, the odd brick or metal panel.
  vec3 concrete = mix(vec3(0.30, 0.295, 0.28), vec3(0.60, 0.58, 0.54), r2);
  vec3 accent = mix(vec3(0.42, 0.29, 0.22), vec3(0.42, 0.47, 0.53), r1);
  vec3 wallAlbedo = mix(concrete, accent, step(0.74, r3) * 0.8);
  if (cityHall) wallAlbedo = vec3(0.38, 0.39, 0.41) * (0.78 + 0.31 * hallPier);
  vec3 roofAlbedo = mix(vec3(0.27, 0.28, 0.29), vec3(0.50, 0.50, 0.48), hash11(seed * 7.7 + 0.4));
  roofAlbedo = mix(roofAlbedo, vec3(0.22, 0.34, 0.27), step(0.92, r1) * (1.0 - tall));
  vec3 albedo = mix(roofAlbedo, wallAlbedo, wall);
  albedo = mix(albedo, vec3(0.035, 0.05, 0.065), glass * mix(0.85, 1.0, isOffice));

  // Flat roof plant and vents are sparse and share an orientation per building.
  // Every unit has a dark contact shadow, a metal casing and one lit edge.
  float roofTop = smoothstep(0.88, 0.97, n.y) * (1.0 - smoothstep(7.0, 19.0, height - h));
  float roofDetail = roofTop * smoothstep(28.0, 52.0, height)
    * (1.0 - smoothstep(700.0, 1900.0, vDist)) * (1.0 - smoothstep(1.2, 4.0, roofPixel));
  roofDetail *= (1.0 - float(cityHall)) * (1.0 - step(9.5, kind));
#ifdef USE_PHOTO
  roofDetail *= mix(0.10, 0.56, uLights);
  // The photograph carries its own windows and finishes; keep only a hint of gloss.
  albedo = texture2D(uMap, vUv).rgb * PHOTO_GAIN;
  // Pale sunlit concrete in the atlas is less likely to transmit room light.
  float masonry = smoothstep(0.13, 0.52, dot(albedo, vec3(0.25, 0.65, 0.10)));
  emissive *= 1.0 - 0.52 * masonry;
  glass *= mix(0.2, 0.92, uLights);
#endif

  if (roofDetail > 0.001) {
    vec2 roofCell = floor(roofCoords / vec2(28.0, 24.0));
    vec2 roofLocal = (fract(roofCoords / vec2(28.0, 24.0)) - 0.5) * vec2(28.0, 24.0);
    float roofSeed = hash21(roofCell + seed * 17.0);
    float plantUnit = step(0.48, roofSeed);
    vec2 unitHalf = mix(vec2(1.8, 1.45), vec2(3.6, 1.1), hash21(roofCell + seed * 31.0));
    unitHalf = mix(unitHalf, vec2(2.1, 2.1), step(0.84, roofSeed));
    float unitAA = max(0.12, roofPixel * 0.7);
    vec2 unitPos = roofLocal - vec2(-2.4, 1.4);
    float shadow = roofBox(unitPos - vec2(0.85, -0.95), unitHalf + 0.65, unitAA) * plantUnit;
    float cabinet = roofBox(unitPos, unitHalf, unitAA) * plantUnit;
    float fan = (1.0 - smoothstep(1.15, 1.15 + unitAA, length(unitPos - vec2(4.7, -3.6))))
      * step(0.76, roofSeed);
    float vent = roofBox(roofLocal - vec2(7.2, 5.0), vec2(1.9, 0.48), unitAA)
      * step(0.24, roofSeed) * (1.0 - step(0.76, roofSeed));
    float cabinetFace = smoothstep(-unitHalf.y, unitHalf.y, unitPos.y);
    float casing = mix(0.11, 0.22, cabinetFace) + 0.06 * step(unitPos.x, -unitHalf.x * 0.5);
    vec3 plantFinish = albedo * (1.0 - 0.77 * shadow);
    plantFinish = mix(plantFinish, vec3(casing), cabinet);
    float ventLines = 1.0 - smoothstep(0.055, 0.055 + roofPixel * 0.3,
      abs(fract((unitPos.y + unitHalf.y) * 1.9) - 0.5));
    plantFinish = mix(plantFinish, vec3(0.035, 0.046, 0.052), ventLines * cabinet * 0.38);
    plantFinish += vec3(0.12, 0.15, 0.17) * roofBox(unitPos - vec2(-unitHalf.x * 0.45, 0.0),
      vec2(max(0.06, unitHalf.x * 0.045), unitHalf.y * 0.74), unitAA) * cabinet;
    plantFinish = mix(plantFinish, vec3(0.035, 0.043, 0.045), fan);
    plantFinish += vec3(0.08, 0.10, 0.11) * smoothstep(0.12, 0.4, fan) * fan;
    plantFinish = mix(plantFinish, vec3(0.026, 0.036, 0.044), vent);
    float fixtures = clamp(shadow + cabinet + fan + vent, 0.0, 1.0);
    albedo = mix(albedo, plantFinish, roofDetail * fixtures);
    emissive += vec3(0.039, 0.049, 0.061) * roofDetail * (cabinet + fan + vent);
  }

  // Streets sit in each other's shadow; sun and open sky reach the upper floors.
  float open = mix(1.0, mix(0.4, 1.0, smoothstep(0.0, 24.0, h)), wall);
  float ndl = max(dot(n, uKeyDir), 0.0);
  vec3 lighting = uAmbient * (0.45 + 0.55 * max(n.y, 0.0)) * open
    + uKeyColor * (ndl * mix(1.0, open, 0.7) + 0.07 * wall);
#ifdef USE_PHOTO
  // The photograph is already shaded by the sun it was taken in.
  lighting = mix(lighting, uAmbient + uKeyColor * 0.6, 0.6);
#endif

  // Soft light from nearby streets and towers reveals the face behind the windows.
  float wash = 0.0;
  if (uLights > 0.0) {
    wash = valueNoise(vPos.xz / 47.0 + seed * 5.0);
    vec3 bounce = mix(streetLampColor(vPos.xz), vec3(0.54, 0.68, 1.0), 0.76);
    lighting += bounce * spill * exp(-max(h, 0.0) / 22.0) * 0.40 * wall * uLights;
  }
  vec3 reflection = vec3(0.0);
  if (kind > 11.5) {
    // Local axes through the centres of the two PLATEAU tower caps, 570 m apart.
    const vec2 axis = vec2(0.9317, 0.3633);
    const vec2 lateral = vec2(-axis.y, axis.x);
    vec2 offset = vPos.xz - vec2(1010.9, 3931.0);
    float span = dot(offset, axis);
    float crossSpan = dot(offset, lateral);
    float run = abs(span);
    float width = abs(crossSpan);
    float toPier = abs(run - 285.0);
    float pier = (1.0 - smoothstep(3.2, 5.4, toPier)) * (1.0 - smoothstep(18.8, 20.0, width));
    float cycle = mod(uTime + 18.0, 58.0);

    // Floodlights aim up the two shafts from the footings and the upper deck.
    // The chamfers catch both banks, while the inside faces stay in shadow.
    float face = dot(n.xz, lateral) * sign(crossSpan);
    float outward = 0.30 + 0.79 * max(face, 0.0) + 0.56 * abs(dot(n.xz, axis));
    float leg = smoothstep(10.8, 12.8, width);
    float low = exp(-max(h - 3.0, 0.0) / 36.0) * (1.0 - smoothstep(37.0, 47.0, h));
    float high = smoothstep(54.0, 60.0, h) * exp(-max(h - 60.0, 0.0) / 83.0);
    float crown = smoothstep(116.5, 123.0, h);
    float flood = pier * (0.24 + 0.76 * wall) * outward
      * (leg * (1.03 * low + 0.97 * high) + crown * (0.46 - 0.30 * leg));

    // A row of fixtures at the foot of each shaft spills onto the concrete apron.
    float apron = (1.0 - smoothstep(2.6, 3.4, h)) * max(n.y, 0.0);
    vec2 foot = vec2(toPier, width - 15.4);
    flood += apron * 0.67 * exp(-dot(foot, foot) / 26.0);

    // Only the main cable and backstays carry lamps. Filter the repeated bulbs
    // along the cable, preserving their energy when several fit in one pixel.
    float cableY = 67.8 + 55.5 * pow(min(run / 285.0, 1.0), 2.0);
    float backstay = smoothstep(289.0, 296.0, run) * (1.0 - smoothstep(374.0, 390.0, run));
    if (run > 285.0) cableY = 124.0 - (run - 285.0) * (span < 0.0 ? 0.68 : 0.62);
    float bulb = abs(fract(span / 10.5 + 0.5) - 0.5) * 10.5;
    float cable = smoothstep(10.0, 12.0, width) * (1.0 - smoothstep(15.0, 17.0, width))
      * (1.0 - smoothstep(0.65, 1.65 + 2.8 * backstay, abs(h - cableY)))
      * (1.0 - smoothstep(274.0, 281.0, run) + 0.78 * backstay);
    vec2 cableAxis = roofRotation * axis;
    float pixel = abs(dot(roofDx, cableAxis)) + abs(dot(roofDy, cableAxis));
    float variance = 0.55 + pixel * pixel / 6.0;
    float spot = exp(-bulb * bulb / variance) * sqrt(0.55 / variance);
    float lamp = cable * (0.048 + 2.18 * mix(spot, 0.125, smoothstep(4.0, 10.5, pixel)));
    albedo = mix(vec3(0.70, 0.72, 0.74), vec3(0.20, 0.20, 0.21), step(0.7, n.y));
    // Light falls away behind the fascia and between the deck cross-members.
    float crossing = (1.0 - smoothstep(385.0, 430.0, run)) * (1.0 - smoothstep(17.0, 23.0, width));
    float loop = 1.0 - smoothstep(150.0, 205.0, length(vPos.xz - vec2(389.0,3850.0)));
    float panel = abs(fract(span / 12.0) - 0.5);
    float brace = abs(panel - abs(h - 48.0) * 0.075);
    // Cross-bracing catches the deck lights against the recessed truss.
    // Average the diagonal members as the projected panels shrink.
    float aa = max(0.006, 0.5 * (pixel / 12.0 + fw.y * floorH * 0.075));
    float lattice = 1.0 - smoothstep(0.025 - aa, 0.025 + aa, brace);
    lattice = mix(lattice, 0.10, smoothstep(0.035, 0.19, aa));
    float soffit = smoothstep(37.0, 46.0, h) * (1.0 - smoothstep(51.0, 56.0, h));
    float spillLight = 0.48 + 0.52 * pow(abs(cos(span * 0.083)), 2.0);
    vec3 girder = vec3(0.72,0.82,1.0) * 0.033 * wall;
    float approach = (1.0 - smoothstep(395.0, 480.0, run)) * (1.0 - smoothstep(24.0, 48.0, width));
    girder *= 1.0 - 0.78 * max(approach, loop);
    girder += vec3(0.023,0.018,0.014) * wall * approach * (1.0 - smoothstep(3.0, 26.0, h)) * wash;
    float deck = crossing * soffit * wall;
    girder += vec3(0.77, 0.87, 1.0) * deck * (0.014 + 0.12 * lattice) * spillLight;
    girder += vec3(1.0, 0.82, 0.54) * deck * exp(-toPier / 24.0) * 0.074;
    // Keep the solid anchorage below the deck darker than the open span.
    float anchor = smoothstep(346.0, 374.0, run) * (1.0 - smoothstep(401.0, 423.0, run))
      * (1.0 - smoothstep(20.0, 25.0, width)) * (1.0 - smoothstep(32.0, 42.0, h));
    girder *= 1.0 - 0.76 * anchor;
    girder += vec3(1.0, 0.58, 0.29) * loop * wall * (0.009 + 0.022 * wash) * smoothstep(8.0, 26.0, h);
    emissive = (girder + bridgeFlood(h,cycle) * flood + cableLight(span,cycle) * lamp) * uLights;
  } else if (kind > 10.5) {
    float angle = atan(towerOffset.y, towerOffset.x);
    emissive = skytreeLight(h, angle, n, uTime, albedo) * uLights;
  } else {
    if (uLights > 0.0) {
      // Signage lights nearby podiums, with much less reaching the upper floors.
      float localLight = (0.24 + 0.76 * spill) * exp(-max(h,0.0) / 43.0);
      emissive += district * localLight * (0.10 + 0.85 * albedo) * (0.4 + wash);
      float side = 0.55 + 0.45 * dot(n.xz, vec2(-0.8, 0.6));
      float skyFill = (0.32 + 0.68 * side) * (0.42 + wash) * (0.34 + 0.66 * tall);
      vec3 reflected = vec3(0.37, 0.52, 1.0) * (0.007 + 0.083 * albedo);
      emissive += reflected * skyFill * wall * (1.0 - glass * 0.65);
      if (!cityHall && kind < 9.5) {
        // A faint urban bounce reaches blank facades and roof surfaces. Road
        // proximity and the local light map make brighter districts stand out.
        float roofSurface = smoothstep(0.48, 0.82, n.y);
        float cityBounce = (0.16 + 0.84 * wash) * (0.04 + 0.42 * spill + 1.2 * centre);
        vec3 bounceColor = mix(vec3(0.34, 0.43, 0.62), district / max(0.001, centre),
          smoothstep(0.08, 0.38, centre));
        float upperWall = wall * mix(0.38, 1.0, smoothstep(8.0, 62.0, h));
        emissive += bounceColor * (0.012 + 0.052 * albedo) * cityBounce
          * (upperWall * (1.0 - glass * 0.72) + roofSurface * 0.85);
      }
      if (cityHall) {
        // The two observation towers rise from a mostly dark office block.
        // The streamed model includes rooftop equipment above the 243 m cornice.
        float below = height - h - (height > 250.0 ? 18.0 : 1.5);
        emissive *= 0.24 + 0.60 * (1.0 - smoothstep(8.0, 30.0, h));
        emissive += wall * cityHallLight(below, g, fw, glass, hallPier, n);
      }
    }
    emissive *= uLights;
    // Glass mirrors the sky, and throws the sun back where the angle is right.
    if (glass > 0.0) {
      float fresnel = 0.06 + 0.94 * pow(1.0 - max(dot(n, view), 0.0), 5.0);
      vec3 refl = reflect(-view, n);
      vec3 sky = skyGradient(vec3(refl.x, abs(refl.y), refl.z));
      reflection = sky * fresnel * glass
        + uKeyColor * pow(max(dot(refl, uKeyDir), 0.0), 160.0) * glass * 2.5;
      // Follow the reflected ray to the street plane. A longer path spreads
      // the reflected light over more of the map on less polished glazing.
      if (uLights > 0.0 && !cityHall && kind < 9.5 && ribbon > 0.0 && vDist < 2600.0
        && refl.y < -0.06 && h > 0.0) {
        float path = h / -refl.y;
        vec2 hit = vPos.xz + refl.xz * path;
        vec2 uv = (hit - uStreetBounds.xy) / (uStreetBounds.zw - uStreetBounds.xy);
        vec2 edge = min(uv, 1.0 - uv);
        float edgeFade = smoothstep(0.0, 0.005, min(edge.x, edge.y));
        float lod = clamp(log2(1.0 + path * (0.002 + 0.003 * r2)), 0.4, 3.8);
        vec3 lights = textureLod(uStreetMap, uv, lod).rgb;
        // District colour tints the street image. A whole bright district
        // should not appear as a solid luminous panel in the glass.
        float road = smoothstep(0.08, 0.85, lights.r);
        vec3 streetImage = vec3(0.48, 0.67, 1.0) * (0.018 + 0.46 * road)
          + districtLight(lights) * (0.08 + 0.28 * road);
        float polish = (0.32 + 0.68 * r1) * (0.52 + 0.48 * wash);
        float weight = smoothstep(0.06, 0.38, -refl.y) * (1.0 - smoothstep(900.0, 2600.0, vDist));
        reflection += (streetImage * polish - sky) * min(fresnel, 0.32)
          * (glass * weight * edgeFade * uLights);
      }
    }
  }

  vec3 color = albedo * lighting + reflection;
  vec3 outColor = mix(color, hazeColor(vPos), surfaceFog(vDist)) + emissive * lightFog(vDist);
  gl_FragColor = vec4(clamp(outColor, 0.0, 24.0), 1.0);
}
`;

const beaconVertex = /* glsl */ `
attribute float aPhase;
uniform float uTime;
uniform float uPixelScale;
varying float vGlow;
${ATMOSPHERE_GLSL}

void main() {
  // Negative phase denotes a dim steady light. Flashing fixtures run at
  // 30 flashes per minute with a short rise and a longer extinguishing tail.
  float cycle = fract(uTime * 0.5 + aPhase);
  float pulse = aPhase < 0.0 ? 0.34 :
    smoothstep(0.0, 0.06, cycle) * (1.0 - smoothstep(0.37, 0.50, cycle));
  if (pulse == 0.0) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    gl_PointSize = 1.0;
    vGlow = 0.0;
    return;
  }
  vec4 mv = viewMatrix * modelMatrix * vec4(position, 1.0);
  float dist = length(mv.xyz);
  float px = uPixelScale * 3.1 / dist;
  gl_PointSize = 2.0 * clamp(px, 2.0, 7.0);
  float shrink = clamp(px / 1.6, 0.0, 1.0);
  vGlow = pulse * lightFog(dist) * max(shrink * shrink, 0.09) * uLights;
  if (cameraPosition.y < 0.0) vGlow *= 0.045;
  gl_Position = projectionMatrix * mv;
}
`;

const beaconFragment = /* glsl */ `
varying float vGlow;
void main() {
  float d = length(gl_PointCoord - 0.5);
  // Preserve the original core diameter inside a wider sprite for the halo.
  float core = 1.0 - smoothstep(0.025, 0.25, d);
  float halo = 1.0 - smoothstep(0.06, 0.5, d);
  gl_FragColor = vec4(vec3(1.0, 0.018, 0.005) * (3.8 * core + 0.10 * halo) * vGlow, 1.0);
}
`;

/**
 * glTF loader hook that answers every material with one placeholder, so source textures
 * are never fetched or decoded. The night shader replaces the material anyway, and the
 * textured bridge set alone would otherwise fill the tile cache.
 */
const placeholderMaterial = new THREE.MeshBasicMaterial();
const skipMaterials = {
  name: 'SKIP_MATERIALS',
  loadMaterial: () => Promise.resolve(placeholderMaterial),
};

/** Longest side a photo atlas keeps; full size would fill the tile cache several times over. */
const MAX_ATLAS_SIDE = 512;
/** Walls are seen at a slant far more often than face on. */
const ATLAS_ANISOTROPY = 8;

/** glTF loader plugin: filters atlases for slanted views and shrinks oversized ones before the tile's memory is counted. */
const shrinkAtlases = {
  name: 'SHRINK_ATLASES',
  afterRoot(gltf: { scene: THREE.Object3D }): Promise<void> | null {
    const resized: Promise<void>[] = [];
    gltf.scene.traverse((object) => {
      const map = ((object as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined)?.map;
      const image = map?.image as ImageBitmap | undefined;
      if (!map || !image) return;
      map.anisotropy = ATLAS_ANISOTROPY;
      const ratio = MAX_ATLAS_SIDE / Math.max(image.width, image.height);
      if (ratio >= 1) return;
      // Resized off the main thread; the loader waits for it before handing the tile over.
      const resize = createImageBitmap(image, {
        resizeWidth: Math.round(image.width * ratio),
        resizeHeight: Math.round(image.height * ratio),
        resizeQuality: 'medium',
        premultiplyAlpha: 'none',
      }).then((small) => {
        image.close?.();
        map.image = small;
        map.needsUpdate = true;
      });
      resized.push(resize);
    });
    return resized.length > 0 ? Promise.all(resized).then(() => undefined) : null;
  },
};

/** Deterministic [0, 1) value from a feature id so a building keeps its look across LODs. */
function hashString(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967296;
}

interface BatchTableLike {
  count: number;
  getData(key: string, count: number): unknown;
}

interface StructuralMetadataLike {
  getPropertyTableData(table: number, id: number): Record<string, unknown>;
  dispose(): void;
}

/** The part of a loaded tile's renderer state that keeps the loader's parse result. */
interface LoadedTile {
  engineData: { metadata: unknown };
}

/** Per-feature attributes, read the same way from either tile generation. */
type FeatureSource = (id: number) => {
  gmlId: string | undefined;
  usage: string | undefined;
};

type FeatureIdAttribute = THREE.BufferAttribute | THREE.InterleavedBufferAttribute;

interface FeatureStats {
  minY: number;
  maxY: number;
  sumX: number;
  sumZ: number;
  count: number;
  gmlId: string | undefined;
  usage: string | undefined;
  seed: number;
  kind: number;
  /** West, east, north and south vertices on the feature's highest four metres. */
  extremes?: ([number, number, number] | undefined)[];
}

interface MeshFeatureData {
  mesh: THREE.Mesh;
  meshLocal: THREE.Matrix4;
  batchId: FeatureIdAttribute | undefined;
  statsById: (FeatureStats | undefined)[];
  metadata: StructuralMetadataLike | undefined;
}

const TOKYO_TOWER_GML_ID = 'bldg_7aff4a51-be8b-405b-abe4-ac489697cbc8';
const CITY_HALL_GML_ID = 'bldg_94caaf2f-dec2-41a7-8b0f-06ecd0fac6c7';

/** 3D Tiles 1.0: a b3dm batch table attached to the tile scene. */
function batchTableSource(table: BatchTableLike): FeatureSource {
  const ids = table.getData('gml_id', table.count) as string[] | null;
  const usages = table.getData('bldg:usage', table.count) as (string | null)[] | null;
  return (id) => ({ gmlId: ids?.[id], usage: usages?.[id] ?? undefined });
}

/** 3D Tiles 1.1: decoding a property table row reads all its columns at once. */
function structuralSource(metadata: StructuralMetadataLike): FeatureSource {
  return (id) => {
    const row = metadata.getPropertyTableData(0, id);
    const usage = row['bldg:usage'];
    return {
      gmlId: typeof row.gml_id === 'string' ? row.gml_id : undefined,
      usage: typeof usage === 'string' ? usage : undefined,
    };
  };
}

export class City {
  readonly group = new THREE.Group();
  private readonly tilesets: TilesRenderer[] = [];
  private readonly failedRoots = new Set<TilesRenderer>();
  private readonly frame = new THREE.Matrix4();
  private readonly buildingMaterial: THREE.ShaderMaterial;
  private readonly beaconMaterial: THREE.ShaderMaterial;
  private readonly beacons = new WeakMap<THREE.Object3D, THREE.Points>();
  /** Centre of each loaded tile in the local frame. */
  private readonly centres = new WeakMap<THREE.Object3D, THREE.Vector3>();
  private readonly uniforms: SharedUniforms;
  private tick = 0;
  private visibilityRevision = 0;

  /** `photos` selects photo textures where a ward has them; without, every ward is procedural. */
  constructor(camera: THREE.PerspectiveCamera, uniforms: SharedUniforms, photos: boolean) {
    this.uniforms = uniforms;
    this.buildingMaterial = new THREE.ShaderMaterial({
      vertexShader: buildingVertex,
      fragmentShader: buildingFragment,
      uniforms,
    });
    this.beaconMaterial = new THREE.ShaderMaterial({
      vertexShader: beaconVertex,
      fragmentShader: beaconFragment,
      uniforms,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    // ECEF -> local frame with x = east, y = up, z = south.
    const DEG = Math.PI / 180;
    const enu = WGS84_ELLIPSOID.getEastNorthUpFrame(
      ORIGIN_LAT * DEG,
      ORIGIN_LON * DEG,
      GEOID_HEIGHT,
      new THREE.Matrix4(),
    );
    const enuToLocal = new THREE.Matrix4().set(1, 0, 0, 0, 0, 0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 1);
    this.frame.multiplyMatrices(enuToLocal, enu.invert());

    const draco = new DRACOLoader().setDecoderPath(DRACO_GLTF_CONFIG);
    const sources = [
      ...BUILDING_TILESETS.map((url) => ({ url, bridge: false, textured: false })),
      ...TEXTURED_TILESETS.map((url) => ({ url, bridge: false, textured: photos })),
      ...BRIDGE_TILESETS.map((url) => ({ url, bridge: true, textured: false })),
    ];
    for (const { url, bridge, textured } of sources) {
      const tiles = new TilesRenderer(url);
      tiles.registerPlugin(
        new GLTFExtensionsPlugin({
          dracoLoader: draco,
          plugins: [() => (textured ? shrinkAtlases : skipMaterials)],
        }),
      );
      tiles.errorTarget = ERROR_TARGET;
      tiles.setCamera(camera);
      tiles.addEventListener('load-model', (event) => {
        this.onLoadModel(event.scene, bridge);
        // The parse result holds the tile file and every parsed property, uncounted by the cache.
        (event.tile as unknown as LoadedTile).engineData.metadata = null;
      });
      tiles.addEventListener('dispose-model', (event) => this.onDisposeModel(event.scene));
      tiles.addEventListener('load-error', (event) => {
        if (event.tile === null) this.failedRoots.add(tiles);
      });
      tiles.addEventListener('tile-visibility-change', () => {
        this.visibilityRevision += 1;
      });
      this.frame.decompose(tiles.group.position, tiles.group.quaternion, tiles.group.scale);
      this.group.add(tiles.group);
      this.tilesets.push(tiles);
    }
    // Tile selection needs the local transform even before the first render.
    this.group.updateMatrixWorld(true);
    // The cache is shared by every tileset and its defaults are sized for one.
    const cache = this.tilesets[0].lruCache;
    cache.minSize = 40000;
    cache.maxSize = 60000;
    cache.minBytesSize = 1.6 * 2 ** 30;
    cache.maxBytesSize = 2.4 * 2 ** 30;

    // With no root yet, update only starts the tileset.json request. Overlap
    // these requests with GPU setup; keep geometry traversal staggered below.
    for (const tiles of this.tilesets) tiles.update();
  }

  /**
   * Detail is chosen as if the view were always `LOD_REFERENCE_HEIGHT` pixels tall, so
   * a high-density display does not multiply the geometry it asks for.
   */
  setAspect(camera: THREE.PerspectiveCamera): void {
    const width = Math.round(LOD_REFERENCE_HEIGHT * camera.aspect);
    for (const tiles of this.tilesets) tiles.setResolution(camera, width, LOD_REFERENCE_HEIGHT);
  }

  /** Re-evaluates one group of tilesets; the rest keep what they are showing. */
  update(): void {
    this.beaconMaterial.visible = this.uniforms.uLights.value > 0;
    const group = this.tick++ % UPDATE_GROUPS;
    this.tilesets.forEach((tiles, i) => {
      if (i % UPDATE_GROUPS === group) tiles.update();
    });
  }

  /** A failed source cannot hold up the remaining districts. */
  get rootProgress(): number {
    let settled = 0;
    for (const tiles of this.tilesets) {
      if (tiles.root !== null || this.failedRoots.has(tiles)) settled++;
    }
    return settled / this.tilesets.length;
  }

  /** Empty districts report 1 even before the first traversal. */
  get tileProgress(): number {
    let slowest = 1;
    let visible = false;
    for (const tiles of this.tilesets) {
      slowest = Math.min(slowest, tiles.loadProgress);
      if (tiles.visibleTiles.size) visible = true;
    }
    return visible ? slowest : 0;
  }

  /** Whether network, parsing, and tile traversal have no work in flight. */
  get queuesIdle(): boolean {
    return this.tilesets.every(
      (tiles) =>
        !tiles.downloadQueue.running &&
        !tiles.parseQueue.running &&
        !tiles.processNodeQueue.running,
    );
  }

  /** Number of complete renderer-update rounds since startup. */
  get updateCycle(): number {
    return this.tick / UPDATE_GROUPS;
  }

  /** Monotonic counter for visible tile changes while the camera is held still. */
  get visibilityVersion(): number {
    return this.visibilityRevision;
  }

  /**
   * Tiles on show whose centre lies further than `radius` from `origin` on the ground.
   * The tile renderer does its own culling, so a pass with a shorter reach than the main
   * view has to hide these itself. Append them to the caller's exclusion list.
   */
  appendBeyond(origin: THREE.Vector3, radius: number, target: THREE.Object3D[]): void {
    const radiusSquared = radius * radius;
    for (const tiles of this.tilesets) {
      for (const scene of tiles.group.children) {
        const centre = this.centres.get(scene);
        if (centre && (centre.x - origin.x) ** 2 + (centre.z - origin.z) ** 2 > radiusSquared) {
          target.push(scene);
        }
      }
    }
  }

  private onLoadModel(scene: THREE.Object3D, bridge: boolean): void {
    const batchTable = (scene as { batchTable?: BatchTableLike }).batchTable;
    const sceneSource = batchTable && batchTableSource(batchTable);
    const sceneLocal = new THREE.Matrix4();
    const meshLocal = new THREE.Matrix4();
    const meshes: MeshFeatureData[] = [];
    const features = new Map<string, FeatureStats>();

    scene.updateMatrix();
    sceneLocal.multiplyMatrices(this.frame, scene.matrix);

    scene.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh) return;
      meshLocal.identity();
      for (let o: THREE.Object3D | null = mesh; o && o !== scene; o = o.parent) {
        o.updateMatrix();
        meshLocal.premultiply(o.matrix);
      }
      meshLocal.premultiply(sceneLocal);
      const metadata = mesh.userData.structuralMetadata as StructuralMetadataLike | undefined;
      const source = sceneSource ?? (metadata && structuralSource(metadata));
      const position = mesh.geometry.getAttribute('position');
      const batchId = (mesh.geometry.getAttribute('_batchid') ??
        mesh.geometry.getAttribute('_feature_id_0')) as FeatureIdAttribute | undefined;
      const data: MeshFeatureData = {
        mesh,
        meshLocal: meshLocal.clone(),
        batchId,
        statsById: [],
        metadata,
      };
      meshes.push(data);

      // A feature can span several glTF meshes. Accumulate its true footprint and height
      // by CityGML identity so every mesh receives the same ground datum and height.
      const e = meshLocal.elements;
      for (let i = 0; i < position.count; i++) {
        const x = position.getX(i);
        const y = position.getY(i);
        const z = position.getZ(i);
        const lx = e[0] * x + e[4] * y + e[8] * z + e[12];
        const ly = e[1] * x + e[5] * y + e[9] * z + e[13];
        const lz = e[2] * x + e[6] * y + e[10] * z + e[14];
        const id = batchId ? batchId.getX(i) : 0;
        let stats = data.statsById[id];
        if (!stats) {
          const row = source?.(id);
          const gmlId = batchId ? row?.gmlId : undefined;
          const key = gmlId ? `gml:${gmlId}` : `mesh:${meshes.length - 1}:${id}`;
          stats = features.get(key);
          if (!stats) {
            stats = {
              minY: Number.POSITIVE_INFINITY,
              maxY: Number.NEGATIVE_INFINITY,
              sumX: 0,
              sumZ: 0,
              count: 0,
              gmlId,
              usage: row?.usage,
              seed: 0,
              kind: KIND_OTHER,
            };
            features.set(key, stats);
          }
          data.statsById[id] = stats;
        }
        stats.minY = Math.min(stats.minY, ly);
        stats.maxY = Math.max(stats.maxY, ly);
        stats.sumX += lx;
        stats.sumZ += lz;
        stats.count++;
      }
    });

    for (const stats of features.values()) {
      const height = stats.maxY - (bridge ? 0 : stats.minY);
      stats.seed = hashString(
        stats.gmlId ??
          `${Math.round(stats.sumX / stats.count)}:${Math.round(stats.sumZ / stats.count)}`,
      );
      stats.kind = USAGE_KIND[stats.usage ?? ''] ?? KIND_OTHER;
      if (stats.kind === KIND_OTHER && height > UNKNOWN_TOWER_HEIGHT) stats.kind = KIND_OFFICE;
      if (bridge) stats.kind = KIND_BRIDGE;
      else if (stats.gmlId === TOKYO_TOWER_GML_ID) stats.kind = KIND_TOKYO_TOWER;
      else if (stats.gmlId === CITY_HALL_GML_ID) stats.kind = KIND_CITY_HALL;
      else {
        for (const mark of LANDMARKS) {
          if (
            height >= mark.minHeight &&
            Math.hypot(stats.sumX / stats.count - mark.x, stats.sumZ / stats.count - mark.z) <
              LANDMARK_RADIUS
          ) {
            stats.kind = mark.kind;
          }
        }
      }
    }

    // Three uploads every geometry attribute, even those absent from the shader.
    // Keep UVs throughout a textured tile in case meshes share a geometry.
    const hasPhotos = meshes.some(({ mesh }) => (mesh.material as THREE.MeshStandardMaterial).map);
    for (const data of meshes) {
      const geometry = data.mesh.geometry;
      this.decorate(geometry, data, bridge);
      geometry.deleteAttribute('_batchid');
      geometry.deleteAttribute('_feature_id_0');
      if (!hasPhotos) geometry.deleteAttribute('uv');
      if (data.metadata) {
        data.metadata.dispose();
        data.mesh.userData.structuralMetadata = undefined;
      }
    }

    const beaconPositions: number[] = [];
    const beaconPhases: number[] = [];
    for (const stats of features.values()) {
      if (!stats.extremes) continue;
      const phase = beaconPhase(stats.kind, stats.seed);
      const emitted: [number, number, number][] = [];
      for (const point of stats.extremes) {
        if (
          !point ||
          emitted.some(
            (other) =>
              Math.hypot(other[0] - point[0], other[1] - point[1], other[2] - point[2]) < 0.1,
          )
        )
          continue;
        emitted.push(point);
        beaconPositions.push(point[0], point[1] - (bridge ? 0 : stats.minY) + 2, point[2]);
        beaconPhases.push(phase);
      }
    }

    if (beaconPositions.length > 0) {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(beaconPositions, 3));
      geometry.setAttribute('aPhase', new THREE.Float32BufferAttribute(beaconPhases, 1));
      const points = new THREE.Points(geometry, this.beaconMaterial);
      points.frustumCulled = false;
      points.matrixAutoUpdate = false;
      points.matrix.copy(sceneLocal).invert();
      scene.add(points);
      this.beacons.set(scene, points);
    }

    for (const data of meshes) {
      const mesh = data.mesh;
      if (!this.centres.has(scene)) {
        if (!mesh.geometry.boundingSphere) mesh.geometry.computeBoundingSphere();
        const centre = (mesh.geometry.boundingSphere as THREE.Sphere).center.clone();
        this.centres.set(scene, centre.applyMatrix4(data.meshLocal));
      }
      const map = (mesh.material as THREE.MeshStandardMaterial).map;
      if (mesh.material !== placeholderMaterial) (mesh.material as THREE.Material).dispose();
      mesh.material = map ? this.photoMaterial(map) : this.buildingMaterial;
    }

    // Nothing reads the attribute tables once the tile is decorated.
    const tables = scene as { batchTable?: unknown; featureTable?: unknown };
    tables.batchTable = undefined;
    tables.featureTable = undefined;
    scene.userData.structuralMetadata = undefined;
  }

  /**
   * The building material reading its finishes from a tile's photo atlas. The texture
   * is also set as `map` so the tile cache counts and frees it with the tile.
   */
  private photoMaterial(map: THREE.Texture): THREE.ShaderMaterial {
    const material = new THREE.ShaderMaterial({
      vertexShader: buildingVertex,
      fragmentShader: buildingFragment,
      uniforms: { ...this.uniforms, uMap: { value: map } },
      defines: { USE_PHOTO: '' },
    });
    (material as THREE.ShaderMaterial & { map: THREE.Texture }).map = map;
    return material;
  }

  private onDisposeModel(scene: THREE.Object3D): void {
    const points = this.beacons.get(scene);
    if (!points) return;
    points.geometry.dispose();
    this.beacons.delete(scene);
  }

  /** Adds `aInfo` to a tile geometry and collects obstruction-light positions. */
  private decorate(geometry: THREE.BufferGeometry, data: MeshFeatureData, bridge: boolean): void {
    const position = geometry.getAttribute('position');
    const vertexCount = position.count;
    const info = new Float32Array(vertexCount * 4);
    const batchId = data.batchId;
    const e = data.meshLocal.elements;
    for (let i = 0; i < vertexCount; i++) {
      const id = batchId ? batchId.getX(i) : 0;
      const stats = data.statsById[id];
      if (!stats) continue;
      const groundY = bridge ? 0 : stats.minY;
      const height = stats.maxY - groundY;
      info[i * 4] = groundY;
      info[i * 4 + 1] = height;
      info[i * 4 + 2] = stats.seed;
      info[i * 4 + 3] = stats.kind;

      if (stats.kind === KIND_TOKYO_TOWER || height < BEACON_MIN_HEIGHT) continue;
      const x = position.getX(i);
      const y = position.getY(i);
      const z = position.getZ(i);
      const lx = e[0] * x + e[4] * y + e[8] * z + e[12];
      const ly = e[1] * x + e[5] * y + e[9] * z + e[13];
      const lz = e[2] * x + e[6] * y + e[10] * z + e[14];
      if (ly < stats.maxY - 4) continue;
      stats.extremes ??= [];
      const edges = stats.extremes;
      let point = edges[0];
      if (!point) edges[0] = [lx, ly, lz];
      else if (lx < point[0]) {
        point[0] = lx;
        point[1] = ly;
        point[2] = lz;
      }
      point = edges[1];
      if (!point) edges[1] = [lx, ly, lz];
      else if (lx > point[0]) {
        point[0] = lx;
        point[1] = ly;
        point[2] = lz;
      }
      point = edges[2];
      if (!point) edges[2] = [lx, ly, lz];
      else if (lz < point[2]) {
        point[0] = lx;
        point[1] = ly;
        point[2] = lz;
      }
      point = edges[3];
      if (!point) edges[3] = [lx, ly, lz];
      else if (lz > point[2]) {
        point[0] = lx;
        point[1] = ly;
        point[2] = lz;
      }
    }
    geometry.setAttribute('aInfo', new THREE.BufferAttribute(info, 4));
  }
}
