/** Grass, running track and pitch markings inside the National Stadium. */
export const STADIUM_FIELD_GLSL = /* glsl */ `
float stadiumBox(vec2 p, vec2 halfSize) {
  vec2 d = abs(p) - halfSize;
  return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
}

float stadiumPaint(float distanceToLine, float width) {
  float aa = max(fwidth(distanceToLine), 0.018);
  return clamp(0.5 + (width - abs(distanceToLine)) / aa, 0.0, min(1.0, 2.0 * width / aa));
}

vec3 stadiumField(vec2 p) {
  const float straight = 42.195;
  const float innerRadius = 36.5;
  const float laneWidth = 1.22;
  vec2 endOffset = vec2(0.0, clamp(p.y, -straight, straight));
  float radial = length(p - endOffset);
  float capsule = radial - innerRadius;
  vec3 ground = vec3(0.12, 0.15, 0.105);

  float apron = smoothstep(10.9, 11.3, capsule);
  ground = mix(ground, vec3(0.19, 0.205, 0.155), apron * 0.44);

  // Nine lanes on an IAAF-sized oval. Lane lines resolve to their area
  // coverage as the stadium becomes a small part of the view.
  float track = smoothstep(-0.20, 0.18, capsule)
    * (1.0 - smoothstep(10.75, 11.15, capsule));
  float laneCoordinate = (capsule + 0.61) / laneWidth;
  float laneDistance = abs(fract(laneCoordinate) - 0.5) * laneWidth;
  float laneAA = max(fwidth(capsule), 0.025);
  float laneCoverage = 1.0 - smoothstep(0.035 - laneAA, 0.035 + laneAA, laneDistance);
  laneCoverage = mix(laneCoverage, 0.055, smoothstep(0.32, 1.35, fwidth(capsule)));
  vec3 trackColor = vec3(0.34, 0.062, 0.047);
  float trackWear = valueNoise(p * 0.17) - 0.5;
  trackColor *= 0.96 + 0.12 * trackWear;
  trackColor = mix(trackColor, vec3(0.61, 0.59, 0.51), laneCoverage * 0.78);
  ground = mix(ground, trackColor, track);

  // Alternating cuts leave a restrained mowing pattern on the natural grass.
  vec2 pitchHalfSize = vec2(34.0, 52.5);
  float pitch = 1.0 - smoothstep(0.0, max(fwidth(stadiumBox(p, pitchHalfSize)), 0.025),
    stadiumBox(p, pitchHalfSize));
  float mowing = sin(p.y * 0.47872);
  float mowingAA = exp(-0.22 * fwidth(p.y));
  vec3 grass = vec3(0.055, 0.24, 0.053) * (1.0 + 0.11 * mowing * mowingAA);
  grass *= 0.98 + 0.035 * (valueNoise(p * 0.27) - 0.5);
  ground = mix(ground, grass, pitch);

  vec3 chalk = vec3(0.48, 0.49, 0.43);
  float lines = stadiumPaint(stadiumBox(p, pitchHalfSize), 0.105);
  lines = max(lines, stadiumPaint(p.y, 0.095));
  lines = max(lines, stadiumPaint(length(p) - 9.15, 0.095));

  // Mirror the two goal areas and all four corner arcs.
  vec2 q = abs(p);
  lines = max(lines, stadiumPaint(stadiumBox(q - vec2(0.0, 44.25), vec2(20.16, 8.25)), 0.095));
  lines = max(lines, stadiumPaint(stadiumBox(q - vec2(0.0, 49.75), vec2(9.16, 2.75)), 0.09));
  float penalty = length(q - vec2(0.0, 41.5));
  lines = max(lines, stadiumPaint(penalty, 0.22));
  lines = max(lines, stadiumPaint(penalty - 9.15, 0.09) * (1.0 - step(36.0, q.y)));
  lines = max(lines, stadiumPaint(length(q - pitchHalfSize) - 1.0, 0.075));
  ground = mix(ground, chalk, lines * pitch);

  // One staggered start mark per lane.
  float lane = clamp(floor(capsule / laneWidth), 0.0, 8.0);
  float stagger = stadiumPaint(p.y + straight - 2.6 - 0.92 * lane, 0.10);
  float finish = stadiumPaint(p.y - straight, 0.07) * step(p.x, 0.0);
  ground = mix(ground, chalk, max(stagger * 0.58, finish * 0.75) * track);
  return ground;
}
`;
