import {
  PROFILE_AZABUDAI,
  PROFILE_CENTER,
  PROFILE_CERULEAN,
  PROFILE_CITY_HALL_TWO,
  PROFILE_COCOON,
  PROFILE_COMFORIA,
  PROFILE_FUJI,
  PROFILE_HIBIYA,
  PROFILE_HIKARIE,
  PROFILE_KABUKI,
  PROFILE_KEIO,
  PROFILE_MARU,
  PROFILE_MARUNOUCHI_STATION,
  PROFILE_MIDTOWN,
  PROFILE_MITSUI,
  PROFILE_NOMURA,
  PROFILE_OPERA,
  PROFILE_PARK_TOWER,
  PROFILE_ROPPONGI,
  PROFILE_SCRAMBLE,
  PROFILE_SHIN_MARU,
  PROFILE_SOMPO,
  PROFILE_ST_LUKES,
  PROFILE_STATION,
  PROFILE_STREAM,
  PROFILE_SUMITOMO,
  PROFILE_TORANOMON,
  PROFILE_YAESU,
} from './city-features.ts';

/** Night-only accents on measured PLATEAU shells. Floor boundaries and
 * fixture positions are approximations in metres above each building's base. */
export const LANDMARK_GLSL = /* glsl */ `
float floorZone(float h, float lo, float hi) {
  return smoothstep(lo - 1.0, lo + 1.0, h) * (1.0 - smoothstep(hi - 1.0, hi + 1.0, h));
}

// Keep rooms grouped into suites. Average their contribution when individual
// bays are smaller than a pixel, including on walls seen at a grazing angle.
float roomBank(vec2 pos, vec2 footprint, vec2 spacing, float bays, float occupied) {
  vec2 grid = pos / spacing;
  vec2 pixel = footprint / spacing;
  vec2 pane = paneCoverage(fract(grid), pixel, vec2(0.08, 0.25), vec2(0.92, 0.82));
  vec2 suite = floor(grid / vec2(bays, 1.0));
  float tenant = hash21(suite);
  float lit = smoothstep(1.0 - occupied - 0.05, 1.0 - occupied + 0.05, tenant);
  float far = smoothstep(0.4, 1.5, max(pixel.x / bays, pixel.y));
  // Blinds and setbacks break up long rows, even within an occupied suite.
  float blinds = hash21(floor(grid) + 17.2);
  float level = 0.18 + 0.70 * hash21(suite + 3.8);
  float shade = mix(0.12, 1.0, smoothstep(0.05, 0.57, blinds));
  shade = mix(shade, 0.72, smoothstep(0.35, 1.0, pixel.x));
  return pane.x * pane.y * mix(lit * level * shade, 0.38 * occupied, far);
}

// The crown and podium of Tokyu Kabukicho Tower carry separate fountain lights.
// A pulse climbs the fins at staggered intervals over a quiet blue-white base.
vec3 fountain(float along, float below, float pixel, float spacing) {
  float fin = along / spacing;
  float index = floor(fin + 0.5);
  float randomPhase = hash11(index + 37.7);
  float depth = below - 1.35 * cos(along * 0.32) - 0.85 * randomPhase;
  float phase = fract(uTime / 11.0 + 0.035 * depth - 0.019 * index + 0.045 * randomPhase);
  float pulse = exp(-85.0 * (phase - 0.52) * (phase - 0.52));
  float beam = skyBand(fin - index, 0.115, pixel / spacing);
  beam = mix(beam, 0.23, smoothstep(0.4, 1.0, pixel / spacing));
  float falloff = exp(-abs(depth - 2.0) * 0.29) * smoothstep(-0.8, 1.1, depth);
  return mix(vec3(0.12, 0.39, 0.73), vec3(0.57, 0.85, 1.0), pulse)
    * (0.20 + 0.8 * beam) * (0.60 + 0.4 * randomPhase) * falloff * (0.65 + pulse);
}

void landmarkLight(float profile, vec3 p, vec3 n, float height, float wall,
                   inout vec3 emission, inout vec3 reflection) {
  float h = p.y;
  vec2 tangent = normalize(vec2(-n.z, n.x) + 0.00001);
  float along = dot(p.xz, tangent);
  vec2 pos = vec2(along, h);
  vec2 pixel = max(fwidth(pos), vec2(0.06));
  vec3 warm = vec3(1.0, 0.68, 0.36);
  vec3 neutral = vec3(0.74, 0.84, 1.0);
  vec3 accent = vec3(0.0);
  float retain = 1.0;
  float skyGain = 1.0;
  vec3 roofLight = vec3(0.0);

  if (profile == ${PROFILE_COMFORIA}.0) {
    // The projecting balconies and glazed pool pavilion have their own mesh.
    float lobby = floorZone(h, 1.0, 9.8);
    float homes = floorZone(h, 9.8, 104.3);
    float upperLounge = floorZone(h, 104.3, 110.5);
    float floors = skyLine((h - 9.8) / 3.15, 0.06);
    float mullions = skyLine(along / 2.45, 0.065);
    float structure = max(floors, mullions * 0.82);
    retain = (0.18 * lobby + 0.16 * homes) * (1.0 - 0.48 * structure);
    skyGain = 0.42;
    reflection *= 1.0 - 0.24 * structure * homes * uLights;
    float residentialRooms = roomBank(pos - vec2(0.0, 9.8), pixel,
      vec2(2.45, 3.15), 2.0, 0.43);
    accent += mix(warm, neutral, 0.08) * homes * residentialRooms
      * (1.0 - structure) * 0.54;
    accent += warm * lobby * 0.27 * roomBank(pos, pixel, vec2(2.4, 4.4), 4.0, 0.53);
    // Warm club windows occupy the stepped wing south of the pool.
    accent += warm * upperLounge * smoothstep(-2667.0, -2662.0, p.z)
      * roomBank(pos - vec2(0.0, 104.3), pixel, vec2(2.2, 6.2), 3.0, 0.56) * 0.34;
  } else if (profile == ${PROFILE_KABUKI}.0) {
    vec2 delta = p.xz - vec2(-4653.0, -2651.0);
    vec2 local = vec2(dot(delta, vec2(0.96, 0.28)), dot(delta, vec2(-0.28, 0.96)));
    float run = abs(dot(n.xz, vec2(0.96, 0.28))) > 0.7 ? local.y : local.x;
    // Cinema and theatre walls remain dark between the public foyers.
    float hotel = floorZone(h, 107.0, 199.0);
    retain = 0.07 + 0.27 * hotel + 0.24 * floorZone(h, 0.0, 23.0);
    float foyer = floorZone(h, 5.0, 26.0) + floorZone(h, 73.0, 84.0);
    float lounge = floorZone(h, 99.0, 106.0) + floorZone(h, 193.0, 202.0);
    accent += warm * roomBank(pos, pixel, vec2(2.2, 4.25), 4.0, 0.57)
      * (foyer * 0.37 + lounge * 0.53);
    float ridge = min(215.0, height - 0.5);
    float setback = local.x > 15.0 ? 96.0 : 104.0;
    accent += fountain(run, ridge - h, pixel.x, 1.6);
    accent += fountain(run, setback - h, pixel.x, 1.8) * 0.78;
    // Rounded heads link the vertical hotel mullions in two-storey groups.
    float bay = abs(fract(run / 2.2) - 0.5) * 2.2;
    float below = mod(205.8 - h, 8.5);
    float arch = length(vec2(bay, max(0.0, 1.1 - below)));
    float frame = skyBand(arch - 1.1, 0.095, pixel.x);
    frame = mix(frame, 0.09, smoothstep(0.7, 2.2, pixel.x));
    float floorRail = skyLine((205.8 - h) / 4.25, 0.025);
    accent += vec3(0.046, 0.075, 0.106) * max(frame, floorRail * 0.55) * hotel;
  } else if (profile == ${PROFILE_ROPPONGI}.0) {
    // The curved blue bays interrupt the warmer occupied office floors.
    vec2 q = p.xz - vec2(-2060.0, 1287.0);
    float theta = atan(q.y, q.x);
    float bay = smoothstep(0.81, 0.99, cos(4.0 * (theta - 0.22)));
    float office = floorZone(h, 32.0, 210.0);
    retain = (0.74 - 0.47 * bay * office) * (1.0 - smoothstep(209.0, 226.0, h));
    emission *= mix(vec3(1.0), vec3(1.12, 0.96, 0.76), office);
    float floorLine = skyLine((h - 1.0) / 4.25, 0.12);
    // Wide banks of warm-white office windows stop at the blue corner bays.
    float suites = roomBank(pos - vec2(0.0, 1.0), pixel, vec2(2.1, 4.25), 7.0, 0.64);
    accent += vec3(1.0, 0.91, 0.74) * suites * office * (1.0 - bay) * 0.62;
    accent += vec3(0.075, 0.16, 0.52) * bay * office * (0.055 + 0.49 * floorLine);
    accent += warm * roomBank(pos, pixel, vec2(2.1, 4.7), 6.0, 0.62)
      * floorZone(h, 210.0, 229.0) * 0.35;
    float dots = skyLine(theta * 16.0 / 3.141593, 0.09);
    accent += neutral * skyBand(h - 234.5, 0.56, pixel.y) * (0.14 + 0.65 * dots);
  } else if (profile == ${PROFILE_TORANOMON}.0) {
    // Residences, then the Andaz hotel, below the sloping unoccupied roof.
    retain = 0.12 + 0.66 * (1.0 - smoothstep(166.0, 176.0, h));
    float rooms = floorZone(h, 175.0, 230.0);
    accent += warm * roomBank(pos, pixel, vec2(3.7, 4.4), 1.6, 0.32) * rooms * 0.34;
    accent += warm * roomBank(pos, pixel, vec2(2.2, 4.4), 5.0, 0.66)
      * floorZone(h, 229.0, 235.0) * 0.39;
  } else if (profile == ${PROFILE_STATION}.0) {
    // PLATEAU labels the entire building as a hotel. Only the lower block
    // uses that pattern; the upper floor plates have wider leased offices.
    retain = 0.10 + 0.47 * floorZone(h, 49.0, 73.0);
    float offices = floorZone(h, 76.0, 225.0);
    float spandrel = skyLine((h - 0.18) / 4.55, 0.11);
    float mullion = skyLine(along / 1.7, 0.065);
    float glazing = (1.0 - 0.74 * spandrel) * (1.0 - 0.68 * mullion);
    float reflectedSky = 0.25 + 0.55 * valueNoise(p.xz / 34.0 + h * 0.008);
    accent += vec3(0.008, 0.014, 0.025) * offices * reflectedSky * glazing;
    accent += neutral * roomBank(pos, pixel, vec2(1.7, 4.55), 4.0, 0.42) * offices * 0.31;
    accent += warm * roomBank(pos, pixel, vec2(2.0, 5.0), 4.0, 0.53)
      * (floorZone(h, 7.0, 30.0) + floorZone(h, 231.0, 244.0)) * 0.31;
    // White, slowly changing points on the projecting east entrance canopy.
    float east = smoothstep(0.5, 0.9, n.x) * smoothstep(-438.0, -414.0, p.x);
    float shimmer = valueNoise(vec2(along * 0.19, h * 0.45 - uTime * 0.15));
    accent += vec3(1.0, 0.92, 0.81) * east * floorZone(h, 26.0, 35.0)
      * (0.07 + 0.62 * shimmer * skyLine(along / 0.82, 0.15));
  } else if (profile == ${PROFILE_MARUNOUCHI_STATION}.0) {
    // Warm the brick walls and occupied rooms while keeping the roofline quiet.
    // The two measured circular drums anchor the restored dome lighting.
    vec2 stationAxis = normalize(vec2(0.30, -0.954));
    float stationAlong = dot(p.xz - vec2(1273.0, -1040.0), stationAxis);
    float wallBody = floorZone(h, 0.3, 26.0);
    float windows = roomBank(vec2(stationAlong + 160.0, h),
      pixel, vec2(4.0, 4.2), 2.0, 0.44);
    float windowFloors = floorZone(h, 2.4, 21.8);
    retain = 0.075 + 0.11 * windows * windowFloors;
    reflection *= 1.0 + 0.42 * (1.0 - retain) * uLights;
    float courses = skyLine((h - 0.2) / 3.4, 0.07);
    float pier = skyLine(stationAlong / 5.6, 0.085);
    float masonry = wallBody * (0.075 + 0.075 * courses + 0.025 * pier);
    accent += vec3(1.0, 0.38, 0.15) * masonry;
    accent += warm * windows * windowFloors * 0.56;
    float entryFace = smoothstep(0.5, 0.84, abs(n.x));
    float centralEntry = (1.0 - smoothstep(10.0, 19.0, abs(stationAlong)))
      * floorZone(h, 0.4, 7.0);
    accent += vec3(1.0, 0.70, 0.39) * entryFace * centralEntry
      * (0.12 + 0.19 * skyLine(stationAlong / 1.6, 0.07));

    vec2 dome = p.xz - (stationAlong > 0.0 ? vec2(1302.0, -1135.0) : vec2(1244.0, -945.8));
    float radius = length(dome);
    float rib = skyLine(atan(dome.y, dome.x) * (12.0 / 6.283185), 0.095);
    float drum = skySpot((radius - 10.7) / 2.4) * floorZone(h, 26.7, 30.0);
    accent += mix(vec3(0.43, 0.26, 0.13), vec3(0.11, 0.086, 0.058), rib) * drum;
    float cap = clamp((h - 28.15) / 10.3, 0.0, 1.0);
    float shell = skySpot((radius - 12.0 * sqrt(1.0 - cap * cap)) / 2.83)
      * smoothstep(27.75, 28.65, h) * (1.0 - smoothstep(37.55, 38.55, h));
    vec3 copper = vec3(1.0, 0.58, 0.31) * shell;
    roofLight += copper * (0.07 + 0.09 * rib);
    accent += copper * rib * 0.045;
  } else if (profile == ${PROFILE_AZABUDAI}.0) {
    // Keep the upper residences sparse, with a soft wash following the petals.
    retain = 0.10 + 0.68 * (1.0 - smoothstep(251.0, 263.0, h));
    accent += warm * roomBank(pos, pixel, vec2(3.4, 4.9), 2.0, 0.28)
      * floorZone(h, 264.0, 314.0) * 0.32;
    float crown = floorZone(h, 316.0, 330.0);
    float rib = skyLine(along / 2.4, 0.12);
    accent += vec3(0.72, 0.81, 1.0) * crown * (0.042 + 0.11 * rib)
      * (0.3 + 0.7 * abs(n.z)) * exp(-abs(h - 322.0) * 0.14);
  } else if (profile == ${PROFILE_PARK_TOWER}.0) {
    // Three staggered blocks. The hotel occupies the upper floors, while
    // their glass lanterns begin at different heights in the PLATEAU mesh.
    vec2 q = p.xz - vec2(-5524.3, -1463.4);
    float north = -dot(q, vec2(0.207, 0.978));
    float block = clamp(floor(north / 38.4 + 0.5), 0.0, 2.0);
    float roof = block < 0.5 ? 216.7 : (block < 1.5 ? 195.5 : 173.5);
    // Each tower is offset about 20 m west as well as 35 m north.
    vec2 centre = q + block * vec2(20.0, 35.15);
    vec2 axis = vec2(0.981, -0.194);
    float across = abs(dot(n.xz, axis)) > 0.7
      ? dot(centre, vec2(-axis.y, axis.x)) : dot(centre, axis);
    float hotel = floorZone(h, 159.0, roof - 11.5);
    float lounge = floorZone(h, roof - 16.0, roof - 12.0);
    retain = 0.68 * (1.0 - smoothstep(155.0, 160.0, h));
    accent += warm * hotel * roomBank(pos, pixel, vec2(3.65, 4.2), 1.0, 0.35) * 0.38;
    accent += vec3(1.0, 0.77, 0.47) * lounge
      * roomBank(pos, pixel, vec2(1.85, 4.9), 4.0, 0.66) * 0.40;
    // The warm triangle behind the gridded glass sits below the cool roof truss.
    float depth = roof - h;
    float atrium = floorZone(depth, 1.1, 10.9);
    float edge = depth - 2.0 - abs(across) * 0.72;
    float aa = max(0.12, pixel.y + 0.72 * pixel.x);
    float skylight = smoothstep(-aa, aa, edge) * (1.0 - smoothstep(9.0, 10.2, depth));
    float panes = (1.0 - skyLine(across / 2.05, 0.058))
      * (1.0 - skyLine(depth / 2.4, 0.062));
    accent += atrium * (1.0 - smoothstep(10.0, 10.6, abs(across)))
      * panes * (neutral * 0.012 + warm * 0.118 * skylight);
    // Keep the structural ribs in shadow and avoid lighting horizontal plant decks.
    float ribs = max(skyLine(along / 2.05, 0.078), skyLine((h - roof) / 2.4, 0.062));
    float lantern = smoothstep(roof - 0.6, roof + 1.0, h)
      * exp(-max(0.0, h - roof) / 11.0) * (1.0 - smoothstep(0.78, 0.97, abs(n.y)));
    vec3 glow = vec3(0.68, 0.78, 0.89) * lantern * (0.18 - 0.145 * ribs)
      * (0.64 + 0.36 * abs(n.x));
    roofLight = glow;
    accent += glow;
  } else if (profile == ${PROFILE_COCOON}.0) {
    // The lattice is a separate mesh. Keep the classroom lights behind it
    // and let the lower annex retain its ordinary windows.
    vec2 q = p.xz - vec2(-4982.5, -2175.0);
    float sector = floor(atan(q.y, q.x) * (36.0 / 6.2831853));
    float glazing = floorZone(h, 22.0, 193.0);
    retain = mix(0.57, 0.08, smoothstep(16.0, 30.0, h));
    float room = hash21(vec2(sector, floor(h / 4.15)));
    float occupied = mix(smoothstep(0.70, 0.83, room), 0.24, smoothstep(1.2, 5.0, pixel.y));
    float strip = skyLine(h / 4.15, 0.25) * (1.0 - 0.83 * skyLine(along / 1.65, 0.07));
    accent += neutral * (0.010 + 0.17 * occupied * strip) * glazing;
  } else if (profile == ${PROFILE_SCRAMBLE}.0) {
    // East tower: commercial podium, offices, indoor gallery and open deck.
    float shops = floorZone(h, 4.0, 72.0);
    retain = (0.30 + 0.42 * smoothstep(71.0, 83.0, h)) * (1.0 - smoothstep(207.0, 215.0, h));
    accent += warm * shops * roomBank(pos, pixel, vec2(2.25, 5.0), 4.0, 0.59) * 0.34;
    float gallery = floorZone(h, 215.0, 222.0);
    accent += neutral * gallery * (0.024 + 0.34 * roomBank(pos, pixel, vec2(2.1, 5.6), 5.0, 0.59));
    // Warm light spilling across the walking surface below the raised lawn.
    roofLight = warm * (0.035 * floorZone(h, 224.8, 225.4) + 0.012 * floorZone(h, 227.6, 229.2));
  } else if (profile == ${PROFILE_SOMPO}.0) {
    // Project onto the fixed building axes. The outward flare below 78 m
    // changes the normal, but the rows on each long face stay aligned.
    vec2 q = p.xz - vec2(-5057.7, -2296.6);
    vec2 across = vec2(0.943, 0.333);
    float broad = abs(dot(n.xz, across));
    float run = dot(q, vec2(-0.333, 0.943));
    float crossAxis = dot(q, across);
    // The two projecting service cores have solid white cheeks and a dark
    // central strip. Only the broad, ribbed faces carry office windows.
    float front = smoothstep(0.7, 0.9, broad) * smoothstep(12.0, 14.0, abs(crossAxis));
    float core = smoothstep(31.0, 33.0, abs(run));
    float slit = 1.0 - smoothstep(1.8, 2.2, abs(crossAxis + (run > 0.0 ? 1.5 : 0.6)));
    vec2 footprint = vec2(max(fwidth(run), 0.06), pixel.y);
    float skirt = 1.0 - smoothstep(21.0, 78.0, h);
    float offices = front * floorZone(h, 22.0, 192.5);
    float pier = skyLine(run / 3.2, 0.10) * offices;
    retain = 0.035 * front + 0.11 * floorZone(h, 2.0, 20.0);
    accent += neutral * offices * (1.0 - pier) * (0.32 - 0.12 * skirt)
      * roomBank(vec2(run, h), footprint, vec2(1.6, 4.1), 4.0, 0.39);
    accent += vec3(0.012, 0.015, 0.019) * (pier + 0.42 * skirt * wall);
    accent += neutral * 0.036 * core * (1.0 - slit);
    reflection *= 1.0 - (0.47 * skirt + 0.46 * core) * uLights;
  } else if (profile == ${PROFILE_NOMURA}.0) {
    // The top two dining floors sit just below the plant enclosure.
    float offices = floorZone(h, 20.0, 194.0);
    float dining = floorZone(h, 199.0, 209.5);
    retain = 0.05 + 0.23 * offices + 0.32 * floorZone(h, 2.0, 18.5);
    skyGain = 0.62;
    accent += neutral * offices * 0.30 * roomBank(pos, pixel, vec2(1.85, 4.0), 6.0, 0.40);
    accent += warm * dining * 0.34 * roomBank(pos - vec2(0.0, 199.0),
      pixel, vec2(2.0, 5.25), 4.0, 0.58);
  } else if (profile == ${PROFILE_STREAM}.0) {
    // White vertical fins interrupt the glazing across the hotel and offices.
    float base = floorZone(h, 2.0, 23.0);
    float rooms = floorZone(h, 40.0, 60.0);
    float offices = floorZone(h, 63.0, 166.0);
    float fin = skyLine(along / 3.6, 0.064) * floorZone(h, 38.0, 167.0);
    retain = 0.045 + 0.28 * base + 0.19 * offices * (1.0 - fin);
    accent += warm * base * 0.26 * roomBank(pos, pixel, vec2(2.1, 5.1), 4.0, 0.58);
    accent += warm * rooms * 0.33 * roomBank(pos, pixel, vec2(1.8, 4.0), 2.0, 0.34);
    accent += neutral * offices * 0.32 * roomBank(pos, pixel, vec2(1.8, 4.68), 5.0, 0.44);
    accent *= 1.0 - fin;
    reflection *= 1.0 + uLights * (0.37 + 0.85 * fin);
    accent += vec3(0.011, 0.014, 0.018) * fin * (0.28 + 0.72 * abs(n.x));
  } else if (profile == ${PROFILE_HIBIYA}.0) {
    // Shops below the park terrace, then the 9F–10F lobby and 11F–34F offices.
    float shops = floorZone(h, 2.0, 32.0);
    float lobby = floorZone(h, 48.0, 58.0);
    float offices = floorZone(h, 62.0, 182.0);
    float park = smoothstep(0.4, 0.9, -n.x);
    retain = 0.04 + 0.16 * shops + 0.10 * offices;
    skyGain = 0.62;
    accent += warm * shops * (0.32 - 0.11 * park)
      * roomBank(pos, pixel, vec2(2.4, 4.6), 4.0, 0.54);
    accent += mix(neutral, warm, 0.42) * lobby * 0.23
      * roomBank(pos, pixel, vec2(2.1, 5.0), 5.0, 0.53);
    accent += neutral * offices * 0.33 * roomBank(pos - vec2(0.0, 62.0),
      pixel, vec2(1.8, 5.0), 6.0, 0.41);
  } else if (profile == ${PROFILE_ST_LUKES}.0) {
    // One shell includes both towers and the enclosed space under the link.
    float side = dot(p.xz - vec2(2398.0, 594.0), vec2(-0.312, 0.950));
    float tower = 1.0 - smoothstep(-16.0, -12.0, side);
    float residence = smoothstep(10.0, 14.0, side);
    float offices = tower * floorZone(h, 12.0, 183.6);
    float rooms = residence * floorZone(h, 14.0, 120.0);
    float lounge = tower * floorZone(h, 185.0, 190.0) + residence * floorZone(h, 120.5, 125.0);
    float link = (1.0 - tower - residence) * floorZone(h, 112.0, 116.0);
    retain = 0.025 + 0.14 * offices + 0.21 * floorZone(h, 1.0, 11.0);
    skyGain = 0.26 + 0.47 * (tower + residence);
    reflection *= 1.0 + uLights * 0.43 * (tower + residence);
    accent += warm * floorZone(h, 1.5, 10.5) * 0.18
      * roomBank(pos, pixel, vec2(2.4, 5.0), 4.0, 0.45);
    accent += neutral * offices * 0.32 * roomBank(pos - vec2(0.0, 12.0),
      pixel, vec2(1.75, 3.9), 5.0, 0.38);
    accent += warm * rooms * 0.30 * roomBank(pos, pixel, vec2(1.90, 3.55), 2.0, 0.30);
    accent += warm * lounge * 0.32 * roomBank(pos, pixel, vec2(2.3, 5.0), 4.0, 0.59);
    accent += neutral * link * (0.034 + 0.20 * roomBank(pos, pixel, vec2(2.0, 4.0), 3.0, 0.55));
  } else if (profile == ${PROFILE_HIKARIE}.0) {
    // The auditorium interrupts the glass frontage between the shops and
    // the high offices. The 11F foyer looks back toward Shibuya Station.
    float station = smoothstep(0.18, 0.86, -n.x);
    float shops = floorZone(h, 3.0, 43.0);
    float foyer = floorZone(h, 54.0, 61.0) * station;
    float transfer = floorZone(h, 86.0, 98.5);
    float offices = floorZone(h, 99.5, 173.0);
    retain = 0.045 + 0.27 * shops + 0.38 * offices;
    float theatre = floorZone(h, 44.0, 85.0);
    skyGain = 0.57 + 0.37 * theatre;
    reflection *= 1.0 + 0.72 * theatre * uLights;
    accent += vec3(0.004, 0.006, 0.010) * theatre * (0.30 + 0.70 * station);
    accent += mix(warm, neutral, 0.25) * shops * (0.23 + 0.12 * station)
      * roomBank(pos, pixel, vec2(2.25, 4.8), 4.0, 0.55);
    accent += warm * foyer * (0.022 + 0.36 * roomBank(pos, pixel, vec2(2.5, 6.0), 5.0, 0.67));
    // Recessed glazing behind the open frame below the office shaft.
    accent += neutral * transfer * (0.009 + 0.065 * station * skyLine(h / 4.3, 0.18));
    accent += neutral * offices * 0.29 * roomBank(pos, pixel, vec2(1.8, 4.36), 5.0, 0.46);
  } else if (profile == ${PROFILE_MARU}.0 || profile == ${PROFILE_SHIN_MARU}.0) {
    // Matching stone podiums facing Tokyo Station. Only Marunouchi Building
    // has the high restaurant floors. Shin-Marunouchi steps down to the south.
    bool shin = profile == ${PROFILE_SHIN_MARU}.0;
    float south = dot(p.xz - vec2(1143.7, -1152.2), vec2(-0.256, 0.967));
    float top = shin ? (south > 0.0 ? 158.0 : 188.0) : 152.0;
    float shops = floorZone(h, 2.0, 30.6);
    float offices = floorZone(h, 42.0, top);
    float dining = shin ? 0.0 : floorZone(h, 155.0, 164.4);
    float station = smoothstep(0.55, 0.95, n.x);
    retain = 0.055 + 0.30 * shops + (shin ? 0.29 : 0.36) * offices;
    skyGain = shin ? 0.46 : 0.72;
    accent += warm * shops * (0.27 + 0.12 * station)
      * roomBank(pos, pixel, vec2(2.35, shin ? 4.4 : 5.1), 4.0, 0.60);
    vec3 glass = mix(neutral, warm, shin ? 0.10 : 0.28);
    accent += glass * offices * 0.29
      * roomBank(pos, pixel, vec2(shin ? 1.65 : 1.90, 4.35), shin ? 6.0 : 4.0, 0.42);
    accent += warm * dining * 0.37
      * roomBank(pos - vec2(0.0, 155.0), pixel, vec2(2.0, 4.7), 4.0, 0.59);
  } else if (profile == ${PROFILE_FUJI}.0) {
    // The streamed shell fills the gaps between the two wings. Suppress
    // its office grid and suggest the skywalks in three pairs across the gap.
    vec3 q = p - vec3(2052.6, 107.5, 4993.45);
    float run = dot(q.xz, vec2(0.833, -0.553));
    float depth = dot(q.xz, vec2(0.553, 0.833));
    float span = floorZone(run, -70.0, 30.0) * floorZone(h, 32.0, 115.0);
    float wing = floorZone(h, 31.0, 106.0) * (1.0 - span);
    float base = floorZone(h, 1.0, 30.0);
    retain = 0.015 + 0.28 * wing + 0.23 * base;
    skyGain = 0.45 - 0.40 * span;
    reflection *= 1.0 - 0.78 * span * uLights;
    accent += neutral * wing * 0.23 * roomBank(pos, pixel, vec2(1.9, 4.25), 5.0, 0.39);
    accent += warm * base * 0.17 * roomBank(pos, pixel, vec2(2.3, 5.0), 4.0, 0.37);
    float mast = skyLine((run + 70.0) / 33.3, 0.045);
    float walks = floorZone(h, 61.0, 65.5) + floorZone(h, 77.0, 81.5) + floorZone(h, 93.0, 97.5);
    float panes = roomBank(vec2(run, h - 61.0), pixel, vec2(2.0, 4.0), 3.0, 0.52);
    vec3 wash = mix(vec3(0.25, 0.48, 0.78), vec3(0.50, 0.38, 0.74),
      0.5 + 0.5 * sin(run * 0.054 + h * 0.035 + uTime * 0.08));
    accent += span * wash * (0.028 * mast + walks * (0.042 + 0.23 * panes));
    // The cap is curved. Continue its lower half only over the sealed front.
    float cap = (1.0 - smoothstep(1.0, 2.6, abs(length(q) - 16.0))) * smoothstep(103.0, 108.0, h);
    float face = 1.0 - smoothstep(-5.0, 0.0, depth);
    vec2 disc = vec2(run, q.y) / 16.0;
    float radius = length(disc);
    float sphere = max(cap, face * (1.0 - smoothstep(0.94, 1.03, radius)));
    // Approximate the missing front normals, using the actual depth on the cap.
    float forward = sqrt(max(0.0, 1.0 - radius * radius));
    vec3 normal = normalize(vec3(disc, mix(forward, -depth / 16.0, cap)) + 0.00001);
    float light = max(0.0, dot(normal, vec3(-0.56, 0.46, 0.68)));
    float glint = max(0.0, dot(normal, vec3(-0.42, 0.68, 0.60)));
    float longitude = atan(normal.x, normal.z + 0.00001) * 5.093;
    float seams = max(skyLine(longitude, 0.035), skyLine(q.y / 2.4, 0.044));
    vec3 titanium = mix(wash, neutral, 0.26) * (0.017 + 0.13 * light * light);
    titanium += neutral * 0.16 * pow(glint, 20.0);
    titanium *= 1.0 - 0.32 * seams;
    titanium += neutral * 0.052 * floorZone(h, 107.0, 110.0) * (1.0 - skyLine(longitude, 0.10));
    accent = mix(accent, titanium, sphere);
    roofLight = titanium * cap;
  } else if (profile == ${PROFILE_CITY_HALL_TWO}.0) {
    // The three roof terraces rise southward along the building's long axis.
    float south = dot(p.xz - vec2(-5424.0, -1773.0), vec2(0.196, 0.981));
    float roof = south < -19.5 ? 112.0 : (south < 6.0 ? 133.0 : 148.0);
    float offices = floorZone(h, 11.0, roof - 1.8);
    float pier = skyLine(along / 6.4, 0.095);
    float foyer = floorZone(h, 2.0, 9.0);
    retain = 0.045 + 0.16 * foyer + 0.14 * offices * (1.0 - pier);
    skyGain = 0.56;
    accent += neutral * offices * (1.0 - pier) * 0.25
      * roomBank(pos, pixel, vec2(1.6, 4.15), 4.0, 0.31);
    accent += vec3(0.009, 0.010, 0.012) * pier * offices;
    accent += warm * foyer * 0.15 * roomBank(pos, pixel, vec2(2.4, 4.6), 4.0, 0.51);
  } else if (profile == ${PROFILE_KEIO}.0) {
    // Both wings share a GML ID. The main roof ends at local 42 m and
    // the south roof begins at 47 m. Only the main wing has high banquets.
    float south = dot(p.xz - vec2(-5230.0, -2015.0), vec2(0.196, 0.981));
    bool mainWing = south < 44.5;
    float first = mainWing ? 39.0 : 43.0;
    float rooms = floorZone(h, first, mainWing ? 144.6 : 129.4);
    float podium = floorZone(h, 3.0, 26.0);
    float events = mainWing ? floorZone(h, 145.0, 156.0) : 0.0;
    float lounge = mainWing ? floorZone(h, 156.0, 160.0) + floorZone(h, 163.0, 166.5) : 0.0;
    retain = 0.045 + 0.23 * rooms + 0.30 * podium;
    skyGain = 0.58;
    // Two panes share one room's switch but have independent curtain opacity.
    vec2 paneSize = mainWing ? vec2(1.775, 3.30) : vec2(1.90, 3.60);
    accent += mix(warm, neutral, 0.17) * rooms * 0.34
      * roomBank(pos - vec2(0.0, first), pixel, paneSize, 2.0, 0.37);
    accent += warm * (0.23 * events + 0.35 * lounge)
      * roomBank(pos - vec2(0.0, 145.0), pixel, vec2(2.2, 3.62), 5.0, 0.53);
    accent += warm * podium * 0.22 * roomBank(pos, pixel, vec2(2.5, 5.0), 4.0, 0.52);
  } else if (profile == ${PROFILE_OPERA}.0) {
    // The two restaurant floors sit below the broad 228 m roof slab.
    // Leave the low cultural complex on its existing lighting pattern.
    float tower = smoothstep(34.0, 42.0, h);
    float offices = floorZone(h, 40.0, 214.0);
    float dining = floorZone(h, 218.0, 227.0);
    retain = mix(1.0, 0.04 + 0.37 * offices, tower);
    skyGain = 0.68;
    accent += neutral * offices * 0.24 * roomBank(pos, pixel, vec2(1.8, 4.05), 6.0, 0.42);
    accent += warm * dining * 0.37 * roomBank(pos - vec2(0.0, 218.0),
      pixel, vec2(2.15, 4.5), 4.0, 0.62);
  } else if (profile == ${PROFILE_SUMITOMO}.0 || profile == ${PROFILE_MITSUI}.0
             || profile == ${PROFILE_CENTER}.0) {
    // Heights of the main roof slabs, excluding the stepped plant enclosures.
    bool sumitomo = profile == ${PROFILE_SUMITOMO}.0;
    bool mitsui = profile == ${PROFILE_MITSUI}.0;
    float slab = sumitomo ? 199.4 : (mitsui ? 207.0 : 212.5);
    float storey = sumitomo ? 3.78 : (mitsui ? 3.60 : 3.84);
    float occupied = floorZone(h, 13.0, slab - 0.8);
    float base = floorZone(h, 1.0, 12.0);
    // Align each tower's top row with the slab and vary tenancy by facade.
    vec2 grid = vec2(along, h - slab);
    float windows = roomBank(grid, pixel, vec2(mitsui ? 1.52 : 1.68, storey),
      sumitomo ? 4.0 : (mitsui ? 7.0 : 5.0), mitsui ? 0.36 : 0.43);
    retain = 0.07 + 0.42 * base + 0.22 * occupied;
    skyGain = mitsui ? 0.23 : 0.63;
    if (sumitomo) {
      // The three main faces and the narrow chamfers catch different parts of the sky.
      float facing = 0.5 + 0.5 * dot(n.xz, vec2(-0.72, -0.69));
      reflection *= 1.0 + uLights * (0.14 + 0.65 * facing);
      accent += vec3(0.005, 0.006, 0.008) * occupied * (0.12 + facing);
      accent += mix(neutral, warm, 0.24) * occupied * windows * 0.30;
    } else if (mitsui) {
      // The X braces cross only the two short ends of the black glass block.
      vec2 q = p.xz - vec2(-5259.0, -2211.1);
      float endFace = smoothstep(0.90, 0.98, abs(dot(n.xz, vec2(0.9814, -0.192))));
      float across = dot(q, vec2(0.192, 0.9814));
      float diagonal = abs(fract(grid.y / (storey * 9.0)) - 0.5);
      float dist = abs(across) - 42.0 * diagonal;
      float brace = endFace * skyBand(dist, 0.67, max(fwidth(dist), 0.08)) * occupied;
      retain *= 0.90 * (1.0 - brace);
      accent += neutral * occupied * windows * 0.34 * (1.0 - brace);
      reflection *= 1.0 - uLights * (0.18 + 0.45 * brace);
    } else {
      // Recess the window ribbons between warm concrete piers.
      vec2 q = p.xz - vec2(-5118.5, -2188.9);
      float pier = skyLine(dot(q, tangent) / 5.04 + 0.5, 0.087) * occupied;
      retain *= 1.0 - pier;
      accent += vec3(0.97, 0.91, 0.83) * occupied * windows * 0.32 * (1.0 - pier);
      accent += vec3(0.016, 0.009, 0.005) * (0.25 * occupied + pier);
      reflection *= 1.0 - uLights * 0.66 * pier;
    }
  } else if (profile == ${PROFILE_CERULEAN}.0 || profile == ${PROFILE_MIDTOWN}.0
             || profile == ${PROFILE_YAESU}.0) {
    // Approximate heights above grade. At Cerulean the restaurant is above
    // the rooms; at both Midtown towers the public hotel floor is below.
    bool cerulean = profile == ${PROFILE_CERULEAN}.0;
    bool yaesu = profile == ${PROFILE_YAESU}.0;
    vec2 officeRange = cerulean ? vec2(19.0, 78.0)
      : (yaesu ? vec2(37.0, 193.0) : vec2(34.0, 193.0));
    vec2 roomRange = cerulean ? vec2(86.0, 166.0)
      : (yaesu ? vec2(207.0, 230.0) : vec2(209.0, 239.0));
    float publicFloor = cerulean ? 175.0 : (yaesu ? 200.0 : 198.0);
    float offices = floorZone(h, officeRange.x, officeRange.y);
    float rooms = floorZone(h, roomRange.x, roomRange.y);
    float lounge = floorZone(h, publicFloor, publicFloor + 6.0);
    float podium = floorZone(h, 3.0, officeRange.x - 3.0);
    // Suppress the original full-height windows, especially on plant floors.
    retain = 0.05 + 0.24 * podium + 0.28 * offices + 0.16 * rooms;
    // Preserve reflections from the dark glass between occupied bays.
    reflection *= 1.0 + 0.65 * (1.0 - retain) * uLights;
    vec2 officeGrid = vec2(yaesu ? 1.85 : 1.65, cerulean ? 4.54 : (yaesu ? 4.88 : 4.30));
    vec2 roomGrid = vec2(cerulean ? 3.7 : 4.25, cerulean ? 4.21 : (yaesu ? 4.60 : 4.29));
    accent += neutral * offices * 0.32 * roomBank(pos - vec2(0.0, officeRange.x),
      pixel, officeGrid, yaesu ? 7.0 : 5.0, 0.43);
    accent += warm * rooms * 0.32 * roomBank(pos - vec2(0.0, roomRange.x),
      pixel, roomGrid, 1.0, 0.34);
    accent += warm * lounge * (0.009 + 0.30 * roomBank(pos - vec2(0.0, publicFloor),
      pixel, vec2(2.25, 6.0), 4.0, 0.62));
    accent += warm * podium * 0.24 * roomBank(pos, pixel, vec2(2.4, 5.2), 4.0, 0.52);
  }
  // Retain a little indirect skylight behind unoccupied panes.
  vec3 sky = vec3(0.006, 0.011, 0.020) * (0.32 + 0.68 * abs(n.z));
  emission = emission * retain + mix(roofLight, accent + sky * skyGain * (1.0 - retain), wall) * uLights;
  reflection *= 1.0 - 0.56 * (1.0 - retain) * uLights;
}
`;
