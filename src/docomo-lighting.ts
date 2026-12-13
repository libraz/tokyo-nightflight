import { DOCOMO } from './city-features.ts';

/** Facade and night lighting for the NTT Docomo Yoyogi Building. The colour programmes
 * follow Panasonic's installation photos. Dates and fades are approximations.
 * https://www2.panasonic.biz/jp/lighting/control/enshutsu/cases/062ntt_docomo_yoyogi.html
 */
export const DOCOMO_GLSL = /* glsl */ `
uniform float uTokyoSeconds;

float docomoHand(vec2 p, float angle, float reach, float width, float pixel) {
  vec2 axis = vec2(sin(angle), cos(angle));
  float d = length(p - axis * clamp(dot(p, axis), -0.55, reach));
  float taper = smoothstep(0.0, reach, dot(p, axis));
  return skyBand(d, width * (1.2 - 0.45 * taper), pixel);
}

float docomoClock(vec2 p, float pixel, float seconds, inout vec3 albedo) {
  // Looking south from Shinjuku, west is to the viewer's right.
  float angle = atan(p.x, p.y + 0.0001);
  float sector = floor(angle * 1.9098593 + 0.5) * 0.5235988;
  vec2 axis = vec2(sin(sector), cos(sector));
  float ticks = skyBand(dot(p, axis) - 6.68, 0.80, pixel)
              * skyBand(dot(p, vec2(axis.y, -axis.x)), 0.31, pixel);
  float minute = seconds * 0.00174532925;
  float hands = max(docomoHand(p, minute, 5.85, 0.18, pixel),
                    docomoHand(p, minute / 12.0, 4.1, 0.26, pixel));
  float radius = length(p);
  float detail = 1.0 - smoothstep(0.28, 0.88, pixel);
  // Angular distance to the nearest minute tick, converted to metres at the rim.
  float minuteOffset = (fract(angle * 9.549297 + 0.5) - 0.5) * 0.72;
  float minutes = skyBand(minuteOffset, 0.057, pixel) * skyBand(radius - 7.02, 0.31, pixel);
  float bezel = skyBand(radius - 7.89, 0.12, pixel) + 0.52 * skyBand(radius - 7.58, 0.045, pixel);
  float pin = skyBand(radius, 0.43, pixel);
  float marks = max(ticks, max(hands, pin));
  albedo = mix(albedo, vec3(0.014, 0.024, 0.043), skyBand(radius, 7.83, pixel));
  albedo = mix(albedo, vec3(0.47, 0.54, 0.61), max(minutes, bezel) * detail);
  albedo = mix(albedo, vec3(0.89, 0.91, 0.94), marks);
  float glow = exp(-abs(radius - 6.7) * 0.95);
  return 0.62 * marks + 0.012 * glow + detail * (0.15 * minutes + 0.05 * bezel);
}

vec3 docomoFlood(float h, float across, float seconds) {
  vec3 ice = vec3(0.54, 0.72, 1.0);
  vec3 blue = vec3(0.055, 0.24, 0.94);
  vec3 red = vec3(1.0, 0.025, 0.048);
  vec3 gold = vec3(1.0, 0.43, 0.075);
  float m = uTokyo.x, d = uTokyo.y;
  float stripe = 1.0 - smoothstep(0.65, 2.75, abs(across));
  vec3 tint = mix(ice, blue, 0.32 * stripe);
  if (m == 1.0 && d <= 3.0) tint = h > 203.6 ? red : mix(red, ice, stripe);
  else if ((m == 4.0 && d >= 29.0) || (m == 5.0 && d <= 5.0)) tint = gold;
  else if (m == 7.0 && d >= 15.0 && d <= 21.0 && uTokyo.z == 1.0) tint = mix(blue, ice, stripe);
  else if (m == 10.0 && d == 1.0) tint = vec3(1.0, 0.055, 0.42);
  else if (m == 10.0 && d == 31.0) tint = mix(vec3(0.22, 0.045, 0.73), gold, stripe);
  else if (m == 12.0 && d <= 25.0) tint = mix(vec3(0.025, 0.71, 0.18), red, h < 203.55 ? stripe : 0.0);

  // A brief upward wave on the hour, staggered across the three setbacks.
  float time = mod(seconds, 3600.0);
  float wave = 0.5 + 0.5 * cos(time * 0.86 - (h - 173.5) * 0.096);
  float show = smoothstep(0.0, 1.5, time) * (1.0 - smoothstep(21.0, 25.0, time));
  return mix(tint, mix(blue, ice, wave), 0.62 * show);
}

vec3 docomoLight(vec3 p, vec3 n, float wall, float offices, inout vec3 albedo) {
  vec2 offset = p.xz - vec2(${DOCOMO.x.toFixed(2)}, ${DOCOMO.z.toFixed(2)});
  vec2 east = vec2(0.9779, -0.209);
  vec2 south = vec2(-east.y, east.x);
  vec2 q = vec2(dot(offset, east), dot(offset, south));
  float h = p.y;
  float seconds = uTokyoSeconds;
  float pixel = max(0.06, max(fwidth(q.x), fwidth(h)));
  float across = abs(dot(n.xz, south)) > 0.7 ? q.x : q.y;
  float pitch = max(fwidth(across), 0.001);
  float mastPixel = max(pitch, fwidth(h));
  float face = 0.39 + 0.61 * abs(dot(n.xz, south));
  vec3 light = vec3(0.0);

  // The vertical recesses catch cool uplight from the street.
  float edge = abs(abs(q.x) - 11.8);
  float pier = exp(-edge * edge * 0.42) * smoothstep(16.5, 19.5, abs(q.y));
  light += vec3(0.012, 0.052, 0.108) * pier * exp(-h / 82.0);
  float seam = skyLine(across / 2.15, 0.052);
  float panel = (0.45 + 0.55 * cos(across * 0.74)) * (1.0 - seam);
  light += vec3(0.004, 0.008, 0.016) * (0.34 + panel) * face
    * (1.0 - smoothstep(162.0, 173.5, h));
  // Keep the office glass below the equipment levels. On photographed
  // tiles retain the broad shadows of the atlas beneath the panel joints.
  float course = skyLine((h - 148.6) / 1.5, 0.018);
  vec3 stone = vec3(0.42, 0.43, 0.45) * (0.88 + 0.12 * panel - 0.24 * seam - 0.19 * course);
#ifdef USE_PHOTO
  stone = mix(stone, albedo, 0.42);
#endif
  albedo = mix(albedo, mix(vec3(0.19, 0.20, 0.22), stone, wall), 1.0 - offices);
  // Centre the 15 m dial on the projecting north panel above the 148.6 m ledge.
  if (q.y < -17.5 && dot(n.xz, south) < -0.85 && abs(h - 159.0) < 12.0) {
    vec2 dial = vec2(0.2 - q.x, h - 159.0);
    float frame = max(abs(dial.x), abs(dial.y - 1.0));
    float trim = skyBand(frame - 10.1, 0.16, pixel);
    vec3 backing = vec3(0.047, 0.064, 0.087) * (1.0 - 0.55 * seam) + 0.24 * trim;
    albedo = mix(albedo, backing, skyBand(frame, 10.35, pixel));
    float clockLight = docomoClock(dial, pixel, seconds, albedo);
    light += vec3(0.58, 0.78, 1.0) * (clockLight + 0.014 * trim);
  }
  if (h >= 173.45 && h < 218.2) {
    float base = h < 188.55 ? 173.5 : (h < 203.55 ? 188.55 : 203.55);
    float rise = max(h - base, 0.0);
    float r = base < 180.0 ? 13.3 : (base < 200.0 ? 10.1 : 6.9);
    // Fixed spacing on each setback. A narrower tier has fewer fixtures.
    float count = base < 180.0 ? 7.0 : (base < 200.0 ? 5.0 : 3.0);
    float cell = across * count / (2.0 * r);
    float fixture = floor(cell + 0.5);
    float aim = hash21(vec2(fixture, base)) - 0.5;
    float x = cell - fixture;
    float z = (rise - 5.0 - aim * 1.8) / 3.9;
    // The beams spread as they climb. Filter towards the row average in the distance.
    float width = 0.13 + 0.018 * rise;
    float beam = exp(-x * x / (width * width));
    float footprint = pitch * count / (2.0 * r);
    beam = mix(beam, min(1.0, 1.77 * width), smoothstep(0.18, 0.85, footprint));
    float pool = beam * exp(-z * z) * (0.49 + 0.20 * aim);
    float wash = 0.032 + 0.185 * exp(-rise / 8.0);
    float shade = smoothstep(0.0, 1.7, rise) * (1.0 - smoothstep(12.4, 15.0, rise));
    shade *= 1.0 - 0.79 * smoothstep(r - 1.8, r, abs(across));
    float joint = skyBand(abs(x) - 0.5, 0.025, max(0.01, footprint));
    // Recessed joints and a shadow line above each stone ledge.
    float sill = skyBand(rise - 0.42, 0.40, max(fwidth(h), 0.01));
    albedo *= 1.0 - wall * (0.44 * joint + 0.33 * sill);
    vec3 tint = docomoFlood(h, across, seconds);
    // Some neutral light remains on the panel at the centre of each pool.
    light += (tint * wash + mix(tint, vec3(0.72, 0.80, 0.91), 0.16) * pool)
      * shade * face * (1.0 - 0.5 * joint);
  }
  if (h >= 218.2) {
    // Cross braces, corner uprights and a small illuminated collar beneath the mast.
    float y = h - 218.2;
    float upright = abs(fract(across / 3.6) - 0.5);
    float diagonal = abs(fract(y / 3.2) - 0.5);
    float width = max(0.005, mastPixel / 3.4);
    float steel = max(skyBand(upright - diagonal, 0.039, width),
                      skyBand(upright - 0.5, 0.046, width));
    steel = mix(steel, 0.20, smoothstep(0.24, 0.85, width));
    float white = step(0.5, fract((y - 4.5) / 9.0));
    vec3 paint = mix(vec3(0.58, 0.022, 0.012), vec3(0.34, 0.29, 0.27), white);
    vec3 enamel = mix(vec3(0.72, 0.069, 0.038), vec3(0.78, 0.79, 0.78), white);
    albedo = mix(vec3(0.038, 0.055, 0.078), enamel, steel);
    float falloff = (0.18 + 0.82 * exp(-y / 10.0)) * face;
    light += paint * (0.036 + 0.36 * steel) * falloff;
    light += vec3(0.32, 0.23, 0.21) * exp(-pow(abs(y - 2.0) / 1.25, 2.0)) * (0.3 + steel);
  }
  return light * wall;
}
`;
