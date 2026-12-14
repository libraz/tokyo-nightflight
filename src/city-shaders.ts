import {
  KIND_CITY_HALL,
  KIND_DOCOMO,
  KIND_OFFICE,
  KIND_REPLACED,
  KIND_SKYTREE,
  PROFILE_CENTER,
  PROFILE_CITY_HALL_TWO,
  PROFILE_FUJI,
  PROFILE_KEIO,
  PROFILE_MITSUI,
  PROFILE_NOMURA,
  PROFILE_OPERA,
  PROFILE_PARK_TOWER,
  PROFILE_STRIDE,
  PROFILE_SUMITOMO,
  SKYTREE,
} from './city-features.ts';
import { CITY_HALL_TWO_FACADE } from './city-hall-two.ts';
import { DOCOMO_GLSL } from './docomo-lighting.ts';
import { CLASS_METAL, FACADE_GLSL } from './facade.ts';
import { FUJI_OPENING } from './fuji-tv.ts';
import { GLASS_GLSL } from './glass.ts';
import { KEIO_FACADE } from './keio-plaza.ts';
import { LAMP_GLSL } from './lamp-light.ts';
import { LANDMARK_GLSL } from './landmark-lighting.ts';
import { MITSUI_FACADE } from './mitsui.ts';
import { NOMURA_FACADE } from './nomura.ts';
import { OCCLUSION_GLSL } from './occlusion.ts';
import { OPERA_FACADE } from './opera-city.ts';
import { PARK_FACADE } from './park-facade.ts';
import { ATMOSPHERE_GLSL, FOG_GLSL, HASH_GLSL, STREET_GLSL } from './shader-chunks.ts';
import { CENTER_FACADE } from './shinjuku-center.ts';
import { SKYTREE_GLSL } from './skytree-lighting.ts';
import { SUMITOMO_FACADE } from './sumitomo-facade.ts';

// Keep vertex math identical across variants. Compiling out the replacement
// branch on ordinary tiles shifts some building edges in Chrome.
export const buildingVertex = /* glsl */ `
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
  // Skip the original PLATEAU shells covered by dedicated landmark models.
  if (aInfo.w == ${KIND_REPLACED}.0) {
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

export const buildingFragment = /* glsl */ `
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
${FOG_GLSL}
${STREET_GLSL}
${LAMP_GLSL}
${OCCLUSION_GLSL}
${FACADE_GLSL}
${GLASS_GLSL}
#ifndef STANDARD_BUILDING
${SKYTREE_GLSL}
${DOCOMO_GLSL}
#endif

// Photograph brightness to albedo; the pictures were taken in full sun.
const float PHOTO_GAIN = 1.15;

// Filter each axis separately. At a shallow angle the mullions disappear
// long before the floor slabs. Keep the same storeys at every distance.
vec2 paneCoverage(vec2 f, vec2 fw, vec2 lo, vec2 hi) {
  vec2 width = max(fw, vec2(0.001));
  vec2 overlap = min(f + 0.5 * width, hi) - max(f - 0.5 * width, lo);
  return mix(clamp(overlap / width, 0.0, 1.0), hi - lo, smoothstep(0.38, 1.0, width));
}

#ifndef STANDARD_BUILDING
${LANDMARK_GLSL}
#endif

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

#ifndef STANDARD_BUILDING
// A stylised 32-second programme for the Metropolitan Government Building.
// Start each fade at the base of the crown, reaching the top 1.5 s later.
vec3 cityHallFlood(float below) {
  float delay = 1.5 * (1.0 - smoothstep(0.0, 54.0, below));
  float phase = mod(uTime - delay, 32.0);
  vec3 blue = vec3(0.052, 0.087, 0.15);
  vec3 violet = vec3(0.13, 0.092, 0.16);
  vec3 champagne = vec3(0.23, 0.15, 0.086);
  vec3 ice = vec3(0.15, 0.19, 0.24);
  vec3 tint = mix(blue, violet, smoothstep(3.0, 8.0, phase));
  tint = mix(tint, champagne, smoothstep(11.0, 16.0, phase));
  tint = mix(tint, ice, smoothstep(19.0, 24.0, phase));
  tint = mix(tint, blue, smoothstep(27.0, 32.0, phase));
  return tint;
}

// A solid pier occupies the middle bay of each three-bay module.
float hallPierDistance(float bay) {
  return abs(fract(bay / 3.0) - 0.5) * 3.0;
}

// Floodlight pools follow the stone piers. Their seams and shaded faces stay
// dark enough for the paired crowns to read as masonry instead of solid lamps.
vec3 cityHallLight(float below, vec2 g, vec2 fw, float glass, float pier, vec3 n) {
  float east = dot(n.xz, vec2(0.93, -0.37));
  float facing = 0.55 + 0.45 * smoothstep(-0.32, 0.55, east);
  float dx = hallPierDistance(g.x);
  float rise = clamp(52.0 - below, 0.0, 52.0);
  float radius = 0.18 + rise * 0.014;
  float pool = exp(-dx * dx / (radius * radius));
  pool = mix(pool, 0.38, smoothstep(0.35, 1.35, fw.x));

  float crown = smoothstep(1.5, 6.0, below) * smoothstep(0.0, 10.0, rise);
  float falloff = exp(-max(below - 5.0, 0.0) * 0.018);
  float bounce = smoothstep(27.0, 34.0, below) * exp(-0.035 * rise);
  float upper = (1.0 - smoothstep(21.0, 27.0, below))
    * exp(-0.065 * max(0.0, 23.0 - below));
  float stone = (0.082 + 0.53 * pool + 0.24 * pier) * (1.0 - 0.94 * glass);
  vec3 light = cityHallFlood(below) * crown * falloff * stone * facing
    * (0.17 + 0.79 * bounce + 0.92 * upper);

  // Occupied office suites remain occasional. A weak wall wash also reveals
  // the unlit lower floors without turning the full facade into a screen.
  vec2 suite = floor(g / vec2(3.0, 2.0));
  float occupied = step(0.73, hash21(suite + floor(n.xz * 8.0)));
  float room = hash21(floor(g));
  float office = mix(occupied * (0.16 + 0.31 * room), 0.095,
    smoothstep(0.5, 1.5, max(fw.x, fw.y)));
  float deck = floorZone(g.y * 4.5, 201.0, 208.0);
  float lounge = mix(0.16 + 0.12*room, 0.22, smoothstep(0.3,1.0,fw.x));
  float lower = smoothstep(138.0, 194.0, below);
  float wallTexture = 0.44 + 0.56 * valueNoise(g * vec2(0.23, 0.11));
  light += vec3(0.010, 0.013, 0.019) * lower * wallTexture
    * (1.0 - 0.32 * glass) * (0.62 + 0.38 * pier);
  light += vec3(0.71, 0.81, 1.0) * glass
    * office * smoothstep(48.0, 55.0, below);
  light += vec3(1.0,0.87,0.69)*glass*deck*lounge;

  // Occasional subdued projection drift over ENE-facing stone below the crowns.
  // Its moving ribbons leave broad parts of the twin towers unlit.
  float projectionTime = mod(uTime, 36.0);
  float projectionPulse = smoothstep(4.0, 7.0, projectionTime)
    * (1.0 - smoothstep(19.0, 24.0, projectionTime));
  float zone = smoothstep(38.0, 54.0, g.y * 4.5)
    * (1.0 - smoothstep(146.0, 166.0, g.y * 4.5));
  float travel = g.y * 0.12 - projectionTime * 0.21
    + 0.9 * sin(g.x * 0.075 + projectionTime * 0.11);
  float wave = sin(travel);
  float ribbon = exp(-5.0 * wave * wave);
  float broken = 0.24 + 0.76 * smoothstep(0.05, 0.8,
    0.5 + 0.5 * sin(g.x * 0.19 + g.y * 0.065 - projectionTime * 0.17));
  float stoneFace = (1.0 - glass) * (0.22 + 0.78 * pier);
  light += vec3(0.052, 0.066, 0.092) * ribbon * broken * projectionPulse * zone
    * smoothstep(0.68, 0.93, east) * stoneFace;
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
  vec3 white = summer ? vec3(0.84, 0.91, 0.98) : vec3(0.92, 0.90, 0.88);
  float hue = 0.75 * (1.0 - smoothstep(0.0, 126.0, h));
  vec3 rainbow = clamp(abs(fract(hue + vec3(0.0,0.667,0.333))*6.0 - 3.0) - 1.0, 0.0, 1.0);
  float end = uTokyo.x == 12.0 ? 50.0 : 45.0;
  float show = smoothstep(34.0, 38.0, t) * (1.0 - smoothstep(end, end + 4.0, t));
  return mix(white * 0.88, 0.025 + 1.18 * rainbow, show);
}
#endif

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
#ifdef STANDARD_BUILDING
  float kind = vInfo.w;
  const bool cityHall = false;
#else
  float profile = floor(vInfo.w / ${PROFILE_STRIDE}.0);
  if (profile == ${PROFILE_FUJI}.0) {
    ${FUJI_OPENING}
  }
  float kind = vInfo.w - profile * ${PROFILE_STRIDE}.0;
  bool cityHall = kind == ${KIND_CITY_HALL}.0;
  bool docomo = kind == ${KIND_DOCOMO}.0;
  if (cityHall || docomo) kind = ${KIND_OFFICE}.0;
  // Skytree Town and the tower share one feature ID in the streamed model.
  vec2 towerOffset = vPos.xz - vec2(${SKYTREE.x.toFixed(2)}, ${SKYTREE.z.toFixed(2)});
  if (kind == ${KIND_SKYTREE}.0 && vPos.y < 225.0 && length(towerOffset) > 43.0) kind = 2.0;
#endif
  float h = vPos.y;
#ifdef STANDARD_BUILDING
  bool genericFacade = kind < 9.5;
#else
  bool genericFacade = profile == 0.0 && !cityHall && !docomo && kind < 9.5;
#endif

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
#ifndef STANDARD_BUILDING
  if (cityHall) {
    pane = paneCoverage(f, fw, vec2(0.22, 0.23), vec2(0.78, 0.78));
    // Tall, paired panes across the two 45th-floor observation rooms.
    // The mechanical levels below them and the roof plant have no office grid.
    vec2 viewPane = paneCoverage(vec2(f.x,(h-202.0)/5.0), fw*vec2(1.0,0.9),
      vec2(0.06,0.06),vec2(0.94,0.93));
    float mullion = skyLine(g.x-0.5,0.024);
    float transom = skyLine((h-205.65)/5.0,0.021);
    viewPane *= vec2(1.0-mullion,1.0-transom);
    // Centre the crown windows between the stone lintels at 4.5 m spacing.
    vec2 upper = paneCoverage(fract(g-vec2(0.0,214.5/4.5)), fw,
      vec2(0.22,0.23),vec2(0.78,0.78));
    if (h >= 214.8) pane = upper*(1.0-step(241.5,h));
    else if (h >= 191.0) pane = viewPane*floorZone(h,201.0,208.0);
    float gap = hallPierDistance(g.x);
    float aa = clamp(0.5 * fw.x, 0.02, 0.4);
    hallPier = mix(1.0 - smoothstep(0.46 - aa, 0.46 + aa, gap), 0.31, smoothstep(0.5, 1.5, fw.x));
    pane.x *= 1.0 - hallPier;
  }
#endif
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
  vec3 oppositeStreet = vec3(0.0);
  vec3 district = vec3(0.0);
  if (uLights > 0.0) {
    streetMap = streetLightMap(vPos.xz + n.xz * 7.0);
    oppositeStreet = streetLightMap(vPos.xz - n.xz * 7.0);
    district = districtLight(streetMap);
  }
  float spill = streetMap.r;
  float centre = max(streetMap.g, streetMap.b);
  // The map sample on the facade side is brighter when that wall faces a
  // nearby road, so blue station light follows the street-facing elevations.
  float streetFacing = smoothstep(-0.025, 0.055, streetMap.r - oppositeStreet.r);
  float coolDistrict = smoothstep(0.08, 0.46, streetMap.b);
  float districtActivity = smoothstep(0.05, 0.34, centre);
  float roadActivity = smoothstep(0.36, 0.9, spill);
  float localActivity = max(districtActivity, roadActivity * 0.72);
  float lowRise = 1.0 - smoothstep(14.0, 48.0, height);
  float quietLowRise = lowRise * (1.0 - smoothstep(0.035, 0.28, max(centre, spill * 0.72)));
  vec3 emissive = vec3(0.0);
  bool litWall = !cityHall && uLights > 0.0 && wall > 0.0 && kind < 9.5;
  float face = litWall ? floor(atan(n.z, n.x) * 2.54648 + 0.5) : 0.0;
  float toMid = smoothstep(0.55, 1.45, m);
  float roof = smoothstep(0.3, floorH * (0.9 + 1.5 * tall), height - h);
  // Access galleries have door lamps instead of the room and office lighting below.
  bool gallery = false;
  if (litWall && (isResidential > 0.5 || (other > 0.5 && r4 < 0.6 && height > 16.0))) {
    float quadrant = floor(face * 0.25 + 0.5);
    gallery = hash21(vec2(quadrant, seed * 91.0)) >= 0.70;
  }
  if (gallery) {
    float door = 0.036;
    if (toMid < 1.0) {
      vec2 d = (f - vec2(0.5, 0.80)) * vec2(bay, floorH);
      float radius2 = max(0.05, m * m * bay * bay * 0.5);
      door = exp(-dot(d, d) / radius2) * (0.05 / radius2) * 2.4 * step(hash21(cell + seed), 0.93);
    }
    emissive = vec3(0.88, 0.95, 1.0) * mix(door, 0.036, toMid) * wall * roof;
  } else if (litWall) {
    // Offices share lighting across a lease, sometimes spanning several floors.
    // Each face has its own lift cores and unglazed structural bays.
    float facade = hash21(vec2(face, seed * 107.0));
    float leaseFloors = 1.0 + floor(3.0 * r1);
    float tenant = floor(cell.y / leaseFloors);
    float zone = floor(cell.x / zoneBays);
    // Each lease spans a few bays and a small, irregular stack of floors.
    // Narrower suites keep occupied offices from reading as vertical stripes.
    float leaseAcross = max(2.0, zoneBays * 0.42);
    float leaseColumn = floor(cell.x / leaseAcross);
    // Most buildings have only a modest share of occupied rooms. Keep that
    // decision stable per building so a few busy blocks stand out naturally.
    float buildingActivity = smoothstep(0.12, 0.88, hash11(seed * 67.3 + 8.1));
    float activityScale = mix(0.56, 1.0, buildingActivity);
    // Tall offices keep a building-wide level of activity, so occupied
    // floors resolve as coherent towers when their individual windows merge.
    activityScale = mix(activityScale, mix(0.78, 1.22, buildingActivity), officeFacade);
    activityScale = mix(activityScale, 1.0, smoothstep(0.12, 0.55, centre));
    float coreAcross = fw.x / mix(1.0, zoneBays, ribbon);
    float glazing = 0.9;
    if (coreAcross < 1.4) {
      float core = hash21(vec2(zone, facade * 29.0));
      glazing = mix(1.0, smoothstep(0.05, 0.24, core), ribbon * tall);
      glazing = mix(glazing, 0.9, smoothstep(0.4, 1.4, coreAcross));
    }
    float activity = mix(0.21, 0.58, r3) + 0.12 * isHotel + 0.13 * isCommercial;
    float street = 1.0 - smoothstep(3.5, 6.0, h);
    float lobby = street * (0.12 + 0.75 * spill) * (0.25 + 0.75 * ribbon);
    // Above the shops, leave more rooms dark. Busy buildings retain more
    // occupied suites, and the same fraction applies to unresolved floors.
    float floorCentre = (cell.y + 0.5) * floorH;
    float upper = smoothstep(6.0, 14.0, floorCentre);
    float occupancy = mix(1.0, mix(0.58, 0.86, buildingActivity) + 0.07 * ribbon, upper);
    // Quiet low-rise blocks keep a few lit rooms, with more windows surviving
    // near station streets and in consistently busy buildings.
    occupancy *= mix(1.0, mix(0.46, 0.76, buildingActivity), quietLowRise);
    float across = smoothstep(0.48, 1.7, fw.x / mix(1.0, leaseAcross, ribbon));
    float distant = max(vertical, across);
    // As floors shrink below a few pixels, the window frame and the dark
    // reveal dilute the lamp. Narrow apartment panes lose the most contrast.
    float smallPanes = smoothstep(350.0, 1350.0, vDist);
    float lampGain = mix(1.54, mix(3.45, 2.42, ribbon), smallPanes);
    float mean = mix(activity * 0.26, (0.10 + 0.29 * r3) * 0.68, ribbon);
    // Apply the same occupancy and lamp gain when floors merge at distance.
    mean *= activityScale * lampGain * occupancy;
    // Keep individual roofs visible at middle distance while local stations
    // and well-lit streets lift the surrounding block average.
    mean *= 1.0 + 0.48 * districtActivity + 0.14 * roadActivity;
    // A positive floor softens the old bright-or-black house lottery while
    // retaining a stable, slightly varied level for each building.
    float house = 0.35 + 1.30 * hash11(seed * 3.7 + 1.9);
    mean *= mix(house, 1.0, smoothstep(12.0, 38.0, height));
    // Retain variation between suites when a pixel spans several storeys.
    // The remaining contrast fades with the projected size of each suite.
    float detail = tall * (1.0 - smoothstep(1.6, 5.0, fw.y)) * (1.0 - across);
    vec2 clusterSize = vec2(zoneBays, 3.0);
    if (vInfo.w < ${KIND_CITY_HALL}.0) {
      // Retain broad banks of windows after individual suites merge. Use
      // one field for both scales, fading to its mean at grazing angles.
      float farWall = smoothstep(1450.0, 4300.0, vDist);
      vec2 pixel = fw / clusterSize;
      float resolved = 1.0 - smoothstep(0.32, 1.0, max(pixel.x, pixel.y));
      detail = mix(detail, resolved, farWall);
      // Distant lights must survive the haze without washing out busy centres.
      float boost = 0.38 * buildingActivity + 0.15 * roadActivity;
      float energy = 1.0 + farWall * boost * (1.0 - 0.42 * districtActivity);
      lampGain *= energy;
      mean *= energy;
    }
    if (detail > 0.0 && vertical > 0.0) {
      float cluster = valueNoise(g / clusterSize + seed * 23.0);
      mean *= mix(1.0, 0.15 + 1.7 * smoothstep(0.26, 0.74, cluster), detail);
    }
    float light = 0.0;
    float officeWindows = ribbon * smoothstep(15.0, 52.0, height) * upper;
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
      // Even above a busy station, some floors close early. Keep the same
      // floor schedule around corners and fade it before floors alias.
      float closed = 1.0 - smoothstep(0.09, 0.24, floorRnd);
      open *= 1.0 - 0.90 * closed * officeWindows * (1.0 - smoothstep(0.38, 0.94, fw.y));
      open *= occupancy;
      float groupedSuite = step(suite, open);
      float occupied = mix(step(room, open), mix(groupedSuite, step(room, open), 0.18), ribbon);
      // A bright strip of ceiling above a dimmer interior. Partly lowered
      // blinds shade individual panes independently of the light switch.
      float fixture = hash21(vec2(tenant + seed * 9.1, leaseColumn + facade * 3.0));
      float ceilingBank = step(0.72, fixture);
      float ceiling = smoothstep(hi.y - 0.23, hi.y, f.y) * mix(0.28, 1.15, ceilingBank);
      float shade = smoothstep(blind - 0.12, blind + 0.12, f.y);
      float interior = mix(0.58 + 0.96 * ceiling, 0.76, smoothstep(0.1, 0.5, fw.y));
      interior *= mix(1.0 - shade * 0.64, 0.66, toMid);
      // Adjacent suites share a floor but have independent blinds and dimmers.
      float dimmer = mix(1.0, 0.38 + 1.24 * fixture, officeWindows * (1.0 - across));
      float power = mix(0.10 + 0.85 * blind * blind, (0.14 + 0.74 * work * work) * dimmer, ribbon);
      light = mix(occupied, open, across) * power * lampGain * interior;
      light *= mix(1.0, serviceBand, plantStyle * officeFacade);
    }
    light = mix(light, mean, vertical);
    float incidence = smoothstep(0.03, 0.68, abs(dot(n, view)));
    float gain = mix(0.42, 1.0, incidence) * (0.72 + 1.63 * r4 * r4);
    float stationGlass = coolDistrict * smoothstep(18.0, 55.0, height)
      * mix(0.42, 1.0, ribbon);
    // Dim broad station windows only while individual floors are resolved.
    gain *= 1.0 - 0.10 * stationGlass * ribbon * (1.0 - vertical);
    // Soften isolated bright panes more than continuous office windows.
    // Once floors merge, keep their area-averaged light unchanged.
    gain /= 1.0 + mix(0.62, 0.28, ribbon) * light * gain * (1.0 - vertical);
    float quiet = mix(0.16, 1.0, smoothstep(0.08, 0.19, hash11(seed * 5.1 + 0.9)));
    // Once panes merge, only the larger lease can still have an individual tint.
    float leaseDetail = 1.0 - smoothstep(0.35, 1.0, fw.y / leaseFloors);
    float tenantTint = (distant < 1.0 || leaseDetail > 0.0) ? hash21(vec2(tenant, seed * 19.0)) : 0.0;
    vec3 lamp = mix(vec3(1.0, 0.76, 0.44), vec3(0.63, 0.78, 1.0), 0.42 * ribbon + 0.55 * r2);
    if (distant < 1.0) {
      float kelvin = mix(hash21(cell * 3.1 + seed), tenantTint, ribbon);
      float cool = smoothstep(0.29, 0.68, 0.43 * kelvin + 0.57 * r2 + 0.105 * ribbon);
      vec3 pane = mix(vec3(1.0, 0.70, 0.34), vec3(0.65, 0.80, 1.0), cool);
      lamp = mix(pane, lamp, distant);
    }
    // Apartment towers keep a warm mix of occupied rooms even when the
    // panes merge. Offices retain the cooler colour of their ceiling lights.
    float apartments = (1.0 - ribbon) * smoothstep(16.0, 55.0, height);
    lamp = mix(lamp, vec3(1.0, 0.64, 0.26), apartments * (0.28 + 0.38 * r2));
    lamp = mix(lamp, district / max(0.001,centre), centre * 0.45);
    // Station offices read as cool white glazing amid the more saturated
    // blue spill on nearby walls and streets.
    lamp = mix(lamp, vec3(0.78, 0.88, 1.0), stationGlass * 0.48);
    // At aerial distances pale, averaged panes wash out the difference
    // between an active commercial block and its quieter side streets.
    // Use the same street map as the ground and a stable bias per building.
    if (vInfo.w < ${KIND_CITY_HALL}.0) {
      float reach = smoothstep(420.0, 1900.0, vDist);
      float local = mix(0.82, 1.0, localActivity);
      // Busy centres already get a boost from signs and street spill.
      // Reserve the extra contrast for distant, otherwise quiet facades.
      float litBlock = mix(0.48, 1.48, buildingActivity) + 0.26 * localActivity;
      litBlock = mix(litBlock, 0.86, districtActivity * 0.70);
      litBlock += 1.10 * apartments * buildingActivity * (1.0 - districtActivity)
        * (1.0 - quietLowRise);
      litBlock = mix(litBlock, 0.48, quietLowRise);
      gain *= mix(local, litBlock, reach);
      // Keep the hue of each building as panes merge, including the
      // occasional warm apartment block across the bay.
      float white = smoothstep(0.17, 0.60, r2 + 0.32 * ribbon - 0.18 * apartments);
      vec3 tungsten = mix(vec3(0.95, 0.74, 0.51), vec3(1.0, 0.49, 0.15), apartments);
      vec3 bank = mix(tungsten, vec3(0.36, 0.58, 1.0), white);
      lamp = mix(lamp, bank, reach * (0.50 + 0.36 * distant));
      // A tenant's colour survives after individual panes merge. Fade to
      // the building colour once the whole lease is smaller than a pixel.
      vec3 ceilingLight = mix(vec3(1.0, 0.72, 0.32), vec3(0.55, 0.73, 1.0),
        smoothstep(0.22, 0.43, tenantTint));
      lamp = mix(lamp, ceilingLight, 0.75 * officeWindows * leaseDetail);
    }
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

    // A few brighter rooms survive after the regular pane grid averages out.
    // Anchor them to the facade, widening their footprint as they recede
    // while conserving the light contributed by each room.
    if (vInfo.w < ${KIND_CITY_HALL}.0 && vDist > 1100.0) {
      const vec2 rooms = vec2(7.0, 4.0);
      vec2 group = g / rooms;
      vec2 span = fw / rooms;
      float resolved = 1.0 - smoothstep(0.24, 0.68, max(span.x, span.y));
      vec2 key = floor(group) + vec2(seed, facade) * 57.0;
      float power = resolved > 0.0 ? hash21(key) : 0.0;
      float bright = smoothstep(0.46, 0.98, power) * (0.42 + 0.58 * buildingActivity);
      if (bright > 0.0 && roof > 0.0 && incidence > 0.0) {
        vec2 centreUV = vec2(0.5) + (vec2(hash21(key + 3.4), hash21(key + 6.7)) - 0.5)
          * vec2(0.46, 0.42);
        vec2 uv = fract(group);
        vec2 offset = uv - centreUV;
        const vec2 roomVariance = vec2(0.005, 0.0036);
        vec2 variance = roomVariance + 0.13 * span * span;
        float spot = exp(-0.5 * dot(offset, offset / variance))
          * sqrt((roomVariance.x * roomVariance.y) / (variance.x * variance.y));
        // Fade the tail before the neighbouring group picks a different room.
        spot *= 1.0 - smoothstep(0.41, 0.50, max(abs(uv.x - 0.5), abs(uv.y - 0.5)));
        float reach = smoothstep(1100.0, 2500.0, vDist) * resolved;
        vec3 tint = mix(vec3(1.0, 0.58, 0.23), vec3(0.46, 0.70, 1.0),
          smoothstep(0.20, 0.64, r2 + 0.27 * ribbon - 0.20 * apartments));
        emissive += tint * (1.12 * spot * bright * reach * wall * roof * incidence * quiet);
      }
    }

    // A few taller properties pick out a cornice or upper restaurant level.
    float crown = abs(height - h - floorH * 1.45);
    float width = max(0.35, fw.y * floorH);
    float strip = (1.0 - smoothstep(0.0, width, crown)) * min(1.0, 0.55 / width);
    emissive += mix(vec3(0.48, 0.65, 1.0), vec3(1.0, 0.66, 0.27), r2)
      * strip * tall * wall * step(0.75, hash11(seed * 47.3)) * 1.45;

    // Tall storefront and office lobby panes form larger, quieter light banks.
    // Their stable spacing and filtered edges vary with the frontage lights.
    if ((isCommercial > 0.5 || isOffice > 0.5) && glass > 0.0 && h > 1.2 && h < 15.0) {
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

    // Small static shop signs. Large screens are placed by building ID.
    if (isCommercial > 0.5 && h < 12.0 && m < 1.35) {
      vec2 sg = vec2(u / 5.5, h / 7.0);
      vec2 sc = floor(sg);
      vec2 sf = fract(sg);
      float sr = hash21(sc + seed * 3.1);
      float signLit = step(0.86, sr) * (1.0 - smoothstep(7.0, 12.0, h)) * wall
        * (1.0 - smoothstep(0.45, 1.35, m));
      vec2 d = abs(sf - vec2(0.5, 0.65));
      vec2 aa = max(vec2(0.001), m / vec2(5.5, 7.0));
      vec2 mask = 1.0 - smoothstep(vec2(0.4, 0.09) - aa, vec2(0.4, 0.09) + aa, d);
      emissive += signColor(hash21(sc.yx + seed)) * signLit * mask.x * mask.y;
    }
  }

  // Finishes: concrete and tile in a range of greys, the odd brick or metal panel.
  vec3 concrete = mix(vec3(0.30, 0.295, 0.28), vec3(0.60, 0.58, 0.54), r2);
  vec3 accent = mix(vec3(0.42, 0.29, 0.22), vec3(0.42, 0.47, 0.53), r1);
  vec3 wallAlbedo = mix(concrete, accent, step(0.74, r3) * 0.8);
  // Detail fades to its mean beyond uDetailFar; the palette applies at any distance.
  float detailFade = 1.0 - smoothstep(0.75 * uDetailFar, uDetailFar, vDist);
  bool metalClass = false;
  vec2 fwUH = fw * vec2(bay, floorH);
  if (genericFacade) {
#ifndef USE_PHOTO
    int facadeCls = facadeClass(kind, height, seed);
    metalClass = facadeCls == ${CLASS_METAL};
    wallAlbedo = facadePalette(facadeCls, seed);
    wallAlbedo *= mix(1.0, facadeDetail(facadeCls, vec2(u, h), fwUH, floorH, f.y, lo.y, seed), detailFade);
#endif
  }
#ifndef STANDARD_BUILDING
  if (cityHall) {
    float joints = max(skyLine(g.x*2.0,0.024),skyLine(g.y*3.0,0.023));
    float louver = floorZone(h,191.0,201.0)+floorZone(h,208.0,214.0);
    float slots = louver*(1.0-hallPier)*skyLine(h/0.48,0.21);
    wallAlbedo = vec3(0.38,0.39,0.41)*(0.78+0.31*hallPier)
      *(1.0-0.24*joints)*(1.0-0.66*slots);
    wallAlbedo *= 1.0-step(243.2,h)*(0.28+0.32*skyLine(h/0.65,0.16));
  }
#endif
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
  vec3 atlas = texture2D(uMap, vUv).rgb * PHOTO_GAIN;
  // Keep the measured deck, louvers and window grid under the crown frames.
  albedo = mix(atlas,albedo,float(cityHall)*wall*smoothstep(189.0,191.0,h));
  if (genericFacade) {
    albedo *= mix(1.0, mix(1.0, facadeGrime(vec2(u, h), fwUH, seed), detailFade), wall);
  }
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

  // Walls lose sky light to the street canyon and at their foot; roofs only at the foot.
  float canyon = 1.0;
  if (wall > 0.0 && kind < 9.5) canyon = canyonOpen(h, height, openWidth(vPos.xz, n.xz));
  vec3 occ = multiBounce(canyon * contactShade(h), wallAlbedo);
  float ndl = max(dot(n, uKeyDir), 0.0);
  vec3 groundBounce = uKeyColor * max(uKeyDir.y, 0.0) * GROUND_ALBEDO * 0.5 * (1.0 - n.y) * canyon;
  vec3 lighting = uAmbient * (0.45 + 0.55 * max(n.y, 0.0)) * occ
    + uKeyColor * ndl * mix(vec3(1.0), occ, 0.7) + groundBounce;
#ifdef USE_PHOTO
  // The photograph is already shaded by the sun it was taken in.
  lighting = mix(lighting, uAmbient + uKeyColor * 0.6, 0.6);
#endif
  if (uLights > 0.0 && !cityHall && kind < 9.5) {
    // Let quiet residential blocks fall into the night while station areas
    // retain the ambient lift that makes their larger buildings stand out.
    lighting *= 1.0 - 0.34 * quietLowRise * uLights;
  }

  // Soft light from nearby streets and towers reveals the face behind the windows.
  float wash = 0.0;
  if (uLights > 0.0) {
    wash = valueNoise(vPos.xz / 47.0 + seed * 5.0);
    if (wall > 0.0) {
      vec3 legacy = mix(streetLampColor(vPos.xz), vec3(0.54, 0.68, 1.0), 0.76)
        * spill * exp(-max(h, 0.0) / 22.0);
      lighting += lampBounce(vPos, n, h, legacy) * 0.40 * wall * uLights
        * (1.0 - 0.62 * quietLowRise);
    }
  }
  vec3 reflection = vec3(0.0);
#ifndef STANDARD_BUILDING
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
    float outward = 0.43 + 0.68 * max(face, 0.0) + 0.56 * abs(dot(n.xz, axis));
    float leg = smoothstep(10.8, 12.8, width);
    float westPylon = 1.0 - smoothstep(0.0, 18.0, abs(span + 285.0));
    float low = 0.74 * exp(-max(h - 3.0, 0.0) / 36.0) * (1.0 - smoothstep(37.0, 47.0, h));
    float high = smoothstep(54.0, 60.0, h) * exp(-max(h - 60.0, 0.0) / 83.0);
    float crown = smoothstep(116.5, 123.0, h);
    float deckAttenuation = 1.0 - 0.30 * westPylon * exp(-0.5 * (h - 61.0) * (h - 61.0) / 64.0);
    float flood = pier * (0.24 + 0.76 * wall) * outward
      * (leg * (low * mix(1.0, 0.76, westPylon) + 1.04 * high)
        + crown * (0.60 - 0.27 * leg)) * deckAttenuation;

    // Narrow seams break up the painted steel plates. The shaft courses
    // turn the corners, while the crossbeam is divided along its length.
    float steel = pier * wall * smoothstep(3.0, 5.0, h);
    float plateShade = 1.0;
    if (steel > 0.0) {
      vec2 pitch = vec2(7.5, 3.8);
      vec2 joint = fract(vec2(h - 58.0, crossSpan) / pitch + 0.5);
      vec2 footprint = vec2(fw.y * floorH, roofPixel) / pitch;
      vec2 seam = paneCoverage(joint, footprint, vec2(0.49), vec2(0.51));
      float beam = (1.0 - leg) * smoothstep(115.0, 118.0, h);
      float lip = 1.0 - smoothstep(0.25, 0.85, abs(h - 119.0));
      float jointShadow = mix(seam.x, seam.y, beam);
      plateShade -= steel * (0.54 * jointShadow + 0.38 * beam * lip);
      // The centre of each shaft receives less light than its two edges.
      float across = mix(width - 15.3, toPier, abs(face));
      float edges = smoothstep(0.45, 2.3, abs(across));
      flood *= plateShade * (1.0 - 0.36 * leg * (1.0 - edges));
    }

    // A row of fixtures at the foot of each shaft spills onto the concrete apron.
    float apron = (1.0 - smoothstep(2.6, 3.4, h)) * max(n.y, 0.0);
    vec2 foot = vec2(toPier, width - 15.4);
    vec2 fixture = abs(foot) - vec2(4.8, 4.4);
    flood += apron * (0.22 * exp(-dot(foot, foot) / 96.0)
      + 0.64 * exp(-dot(fixture, fixture) / 2.2));

    // Only the main cable and backstays carry lamps. Filter the repeated bulbs
    // along the cable, preserving their energy when several fit in one pixel.
    // Fit the centre of the PLATEAU cable, sampled at 15 m intervals on
    // both faces. The backstays descend at different rates on either bank.
    float ratio = run / 285.0;
    float cableY = 67.42 + 58.25 * ratio * ratio - 0.001 * span;
    float backstay = smoothstep(289.0, 296.0, run) * (1.0 - smoothstep(374.0, 390.0, run));
    if (run > 285.0) {
      float d = run - 285.0;
      cableY = 125.2 - d * (span < 0.0 ? 0.726 - 0.0008 * d : 0.674 - 0.00045 * d);
    }
    float bulb = abs(fract(span / 10.5 + 0.5) - 0.5) * 10.5;
    float cable = smoothstep(10.0, 12.0, width) * (1.0 - smoothstep(15.0, 17.0, width))
      * (1.0 - smoothstep(0.55, 1.05, abs(h - cableY)))
      * (1.0 - smoothstep(274.0, 281.0, run) + 0.78 * backstay);
    vec2 cableAxis = roofRotation * axis;
    float pixel = abs(dot(roofDx, cableAxis)) + abs(dot(roofDy, cableAxis));
    // The existing vertical hangers pick up a little of the deck lighting.
    float hangers = smoothstep(56.0, 66.0, h) * (1.0 - smoothstep(cableY - 2.2, cableY, h))
      * (1.0 - smoothstep(270.0, 281.0, run)) * (1.0 - smoothstep(15.0, 17.0, width));
    float variance = 0.38 + pixel * pixel / 7.0;
    float spot = exp(-bulb * bulb / variance) * sqrt(0.38 / variance);
    float lamp = cable * (0.018 + 1.38 * mix(spot, 0.104, smoothstep(4.0, 10.5, pixel)));
    albedo = mix(vec3(0.70, 0.72, 0.74), vec3(0.20, 0.20, 0.21), step(0.7, n.y)) * plateShade;
    // Light falls away behind the fascia and between the deck cross-members.
    float crossing = (1.0 - smoothstep(385.0, 430.0, run)) * (1.0 - smoothstep(17.0, 23.0, width));
    float loop = 1.0 - smoothstep(150.0, 205.0, length(vPos.xz - vec2(389.0,3850.0)));
    float soffit = smoothstep(37.0, 46.0, h) * (1.0 - smoothstep(51.0, 56.0, h));
    float spillLight = 0.48 + 0.52 * pow(abs(cos(span * 0.083)), 2.0);
    vec3 girder = vec3(0.72,0.82,1.0) * 0.033 * wall;
    float approach = (1.0 - smoothstep(395.0, 480.0, run)) * (1.0 - smoothstep(24.0, 48.0, width));
    girder *= 1.0 - 0.78 * max(approach, loop);
    girder += vec3(0.023,0.018,0.014) * wall * approach * (1.0 - smoothstep(3.0, 26.0, h)) * wash;
    float deck = crossing * soffit * wall;
    girder += vec3(0.77, 0.87, 1.0) * deck * 0.024 * spillLight;
    float lampPool = abs(fract(span / 38.0 + 0.5) - 0.5) * 38.0;
    float warmSpill = 0.030 * exp(-lampPool * lampPool / 34.0)
      + 0.105 * exp(-toPier / 21.0);
    girder += vec3(1.0, 0.73, 0.48) * deck * warmSpill;
    // Keep the solid anchorage below the deck darker than the open span.
    float anchor = smoothstep(346.0, 374.0, run) * (1.0 - smoothstep(401.0, 423.0, run))
      * (1.0 - smoothstep(20.0, 25.0, width)) * (1.0 - smoothstep(32.0, 42.0, h));
    girder *= 1.0 - 0.76 * anchor;
    girder += vec3(1.0, 0.58, 0.29) * loop * wall * (0.009 + 0.022 * wash) * smoothstep(8.0, 26.0, h);
    emissive = (girder + bridgeFlood(h,cycle) * flood + cableLight(span,cycle) * lamp
      + vec3(0.018, 0.029, 0.048) * hangers * wall) * uLights;
  } else if (kind > 10.5) {
    // Centre of the deck and antenna rings in the Sumida LOD2 mesh.
    vec2 axis = towerOffset - vec2(1.15, 2.0);
    // The lighting masks use survey elevations. The mast tip is stable
    // across LODs even when the feature's lowest vertex changes.
    float surveyY = h + (height > 620.0 ? 631.56 - height : vInfo.x);
    emissive = skytreeLight(surveyY, axis, view, n, mod(uTokyoSeconds, 180.0), albedo) * uLights;
  } else
#endif
  {
    if (uLights > 0.0) {
      // Signage lights nearby podiums, with much less reaching the upper floors.
      float localLight = (0.24 + 0.76 * spill) * exp(-max(h,0.0) / 43.0);
      float podium = (1.0 - smoothstep(25.0, 75.0, h)) * mix(0.32, 1.0, wall);
      // Cool station light reaches the glass above the shopfronts, fading up the towers.
      float stationWash = streetMap.b * (0.35 + 0.65 * wash) * exp(-max(h, 0.0) / 96.0)
        * mix(0.42, 1.12, streetFacing);
      emissive += vec3(0.035, 0.095, 0.30) * stationWash * wall * (0.50 + 0.75 * spill);
      emissive += district * localLight * (0.10 + 0.85 * albedo) * (0.4 + wash) * podium;
      float side = 0.55 + 0.45 * dot(n.xz, vec2(-0.8, 0.6));
      float skyFill = (0.32 + 0.68 * side) * (0.42 + wash) * (0.34 + 0.66 * tall);
      vec3 reflected = vec3(0.37, 0.52, 1.0) * (0.007 + 0.083 * albedo);
      emissive += reflected * skyFill * wall * (1.0 - glass * 0.65)
        * (1.0 - 0.58 * quietLowRise);
      if (!cityHall && kind < 9.5) {
        // A faint urban bounce reaches blank facades and roof surfaces. Road
        // proximity and the local light map make brighter districts stand out.
        float roofSurface = smoothstep(0.48, 0.82, n.y);
        float podiumRoof = roofSurface * (1.0 - smoothstep(12.0, 30.0, h));
        emissive += vec3(0.032, 0.052, 0.12) * stationWash * podiumRoof;
        float cityBounce = (0.16 + 0.84 * wash) * (0.04 + 0.42 * spill + 1.2 * centre)
          * (1.0 - 0.70 * quietLowRise);
        vec3 bounceColor = mix(vec3(0.34, 0.43, 0.62), district / max(0.001, centre),
          smoothstep(0.08, 0.38, centre));
        float upperWall = wall * mix(0.38, 1.0, smoothstep(8.0, 62.0, h));
        emissive += bounceColor * (0.012 + 0.052 * albedo) * cityBounce
          * (upperWall * (1.0 - glass * 0.72) + roofSurface * mix(0.85, 0.10, quietLowRise));
      }
#ifndef STANDARD_BUILDING
      if (cityHall) {
        // The two observation towers rise from a mostly dark office block.
        // The streamed model includes rooftop equipment above the 243 m cornice.
        float below = 243.1 - h;
        emissive *= 0.24 + 0.60 * (1.0 - smoothstep(8.0, 30.0, h));
        emissive += wall * cityHallLight(below, g, fw, glass, hallPier, n);
      }
#endif
    }
    emissive *= uLights;
    // Glass mirrors the sky, and throws the sun back where the angle is right.
    if (glass > 0.0) {
      float fresnel = 0.06 + 0.94 * pow(1.0 - max(dot(n, view), 0.0), 5.0);
      vec3 refl = reflect(-view, n);
      vec3 sky = skyGradient(vec3(refl.x, abs(refl.y), refl.z));
      reflection = sky * fresnel * glass
        + uKeyColor * pow(max(dot(refl, uKeyDir), 0.0), 160.0) * glass * 2.5;
      // Where the ray meets the opposite wall before the street, show that wall instead.
      float hit = 0.0;
      vec3 hitColor = vec3(0.0);
      if (genericFacade) {
        hitColor = glassReflection(refl, vPos.xz, h, height, hit);
      }
      reflection += fresnel * hit * hitColor * glass;
      // Follow the reflected ray to the street plane. A longer path spreads
      // the reflected light over more of the map on less polished glazing.
      if (uLights > 0.0 && !cityHall && kind < 9.5 && ribbon > 0.0 && vDist < 2600.0
        && refl.y < -0.06 && h > 0.0) {
        float path = h / -refl.y;
        vec2 streetHit = vPos.xz + refl.xz * path;
        vec2 uv = (streetHit - uStreetBounds.xy) / (uStreetBounds.zw - uStreetBounds.xy);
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
          * (glass * weight * edgeFade * uLights * (1.0 - hit));
      }
    }
  }

#ifndef STANDARD_BUILDING
  if (docomo) {
    // Only the lower offices have occupied rooms. The equipment floors and
    // antenna must not inherit the generic window grid or roof strips.
    float offices = 1.0 - smoothstep(59.0, 65.0, h);
    vec3 towerLight = docomoLight(vPos, n, wall, offices, albedo);
    emissive = emissive * (0.26 * offices) + towerLight * uLights;
    reflection *= mix(0.08, 1.0 - 0.62 * uLights, offices);
  }
  if (profile == ${PROFILE_CITY_HALL_TWO}.0) {
    ${CITY_HALL_TWO_FACADE}
  } else if (profile == ${PROFILE_PARK_TOWER}.0) {
    ${PARK_FACADE}
  } else if (profile == ${PROFILE_OPERA}.0) {
    ${OPERA_FACADE}
  } else if (profile == ${PROFILE_NOMURA}.0) {
    ${NOMURA_FACADE}
  } else if (profile == ${PROFILE_CENTER}.0) {
    ${CENTER_FACADE}
  } else if (profile == ${PROFILE_KEIO}.0) {
    ${KEIO_FACADE}
  } else if (profile > 0.0 && uLights > 0.0) {
    landmarkLight(profile, vPos, n, height, wall, emissive, reflection);
  }
  if (profile == ${PROFILE_SUMITOMO}.0) {
    ${SUMITOMO_FACADE}
  }
  if (profile == ${PROFILE_MITSUI}.0) {
    ${MITSUI_FACADE}
  }
#endif
  if (genericFacade && metalClass) {
    reflection += facadeMetalGlint(reflect(-view, n)) * wall * detailFade;
  }
  vec3 color = albedo * lighting + reflection;
  // The Shibaura anchorage appears in both the bridge and building tiles.
  // Shade both shells alike where they overlap below the expressway.
  if (uLights > 0.0 && abs(height - 56.4) < 1.0 && h < 48.0
      && abs(vPos.x - 614.0) < 56.0 && abs(vPos.z - 3775.0) < 48.0) {
    vec2 q = vPos.xz - vec2(610.0, 3775.0);
    float along = dot(q, vec2(0.9325, 0.3612));
    float cover = (1.0 - smoothstep(40.0, 48.0, h)) * uLights;
    cover *= 1.0 - smoothstep(50.0, 56.0, abs(vPos.x - 614.0));
    cover *= 1.0 - smoothstep(43.0, 48.0, abs(q.y));
    float across = dot(q, tangent);
    // Reuse the pixel footprint of the facade grid for the cladding seams.
    float seam = abs(fract(h / 3.2 + 0.5) - 0.5) * 3.2;
    float aa = max(0.10, fw.y * floorH);
    float line = exp(-seam * seam / (aa * aa)) * (0.10 / aa);
    float bayX = abs(fract(across / 16.0 + 0.5) - 0.5) * 16.0;
    float variance = 1.8 + fw.x * fw.x * bay * bay;
    float lamp = exp(-bayX * bayX / variance) * sqrt(1.8 / variance);
    float pool = exp(-max(h - 2.0, 0.0) / 9.0);
    float rib = cos(along * 1.45) * (1.0 - smoothstep(0.35, 2.0, roofPixel));
    vec3 siding = vec3(0.52, 0.65, 0.90) * (0.062 + 0.35 * pool)
      * (1.0 - 0.74 * line) * (0.36 + 0.64 * abs(dot(n.xz, vec2(-0.3612, 0.9325))));
    siding += vec3(0.65, 0.80, 1.0) * lamp * exp(-0.38 * (h - 3.0) * (h - 3.0));
    vec3 roof = vec3(0.047, 0.062, 0.093) * (1.0 + 0.18 * rib);
    color = mix(color, mix(roof, siding, wall), cover);
    emissive *= 1.0 - cover;
  }
  vec3 outColor = applyFog(color, vPos) + emissive * lightFog(vPos);
  gl_FragColor = vec4(clamp(outColor, 0.0, 24.0), 1.0);
}
`;

export const beaconVertex = /* glsl */ `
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
  vec3 world = (modelMatrix * vec4(position, 1.0)).xyz;
  vec4 mv = viewMatrix * modelMatrix * vec4(position, 1.0);
  float dist = length(mv.xyz);
  float px = uPixelScale * 3.1 / dist;
  gl_PointSize = 2.0 * clamp(px, 2.0, 7.0);
  float shrink = clamp(px / 1.6, 0.0, 1.0);
  vGlow = pulse * lightFog(world) * max(shrink * shrink, 0.09) * uLights;
  if (cameraPosition.y < 0.0) vGlow *= 0.045;
  gl_Position = projectionMatrix * mv;
}
`;

export const beaconFragment = /* glsl */ `
varying float vGlow;
void main() {
  float d = length(gl_PointCoord - 0.5);
  // Preserve the original core diameter inside a wider sprite for the halo.
  float core = 1.0 - smoothstep(0.025, 0.25, d);
  float halo = 1.0 - smoothstep(0.06, 0.5, d);
  gl_FragColor = vec4(vec3(1.0, 0.018, 0.005) * (3.8 * core + 0.10 * halo) * vGlow, 1.0);
}
`;
