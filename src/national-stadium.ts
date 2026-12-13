/** Japan National Stadium in Meiji Jingu Gaien, with subdued evening lighting. */
import * as THREE from 'three';
import type { SharedUniforms } from './environment.ts';
import { Surface as S, stadiumGeometry } from './national-stadium-geometry.ts';
import { ATMOSPHERE_GLSL, HASH_GLSL, STREET_GLSL } from './shader-chunks.ts';
import { STADIUM_FIELD_GLSL } from './stadium-field.ts';

const vertexShader = /* glsl */ `
attribute float aPart;
flat varying float vPart;
varying vec2 vBand;
varying vec3 vLocal;
varying vec3 vWorld;
varying vec3 vNormal;
void main() {
  vPart = aPart;
  vBand = uv;
  vLocal = position;
  vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
  vNormal = mat3(modelMatrix) * normal;
  gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
}
`;

const fragmentShader = /* glsl */ `
uniform mat4 modelMatrix;
flat varying float vPart;
varying vec2 vBand;
varying vec3 vLocal;
varying vec3 vWorld;
varying vec3 vNormal;
${ATMOSPHERE_GLSL}
${HASH_GLSL}
${STREET_GLSL}
${STADIUM_FIELD_GLSL}

// Fade repeated details into their average coverage at flight distances.
float slats(float cycle, float width) {
  float pixel = max(fwidth(cycle), 0.0001);
  float d = abs(fract(cycle + 0.5) - 0.5);
  float line = clamp((0.5 * (width + pixel) - d) / pixel, 0.0, min(width / pixel, 1.0));
  return mix(line, width, smoothstep(0.4, 1.0, pixel));
}

void main() {
  vec3 n = normalize(vNormal);
  float dist = distance(cameraPosition, vWorld);
  float u = vBand.x;
  float v = vBand.y;
  float h = vLocal.y;
  vec2 p = vLocal.xz;
  float radius = length(vec2(p.x, max(0.0, abs(p.y) - 34.8)));
  vec3 warm = vec3(1.0, 0.74, 0.52);
  vec3 cool = vec3(0.88, 0.94, 1.0);
  vec3 paint = vec3(0.48, 0.46, 0.42);
  // Give the entrances and paving a common falloff so the brightest
  // parts of the concourse lead onto the paths outside.
  float gate = pow(max(0.0, cos(u * 37.699)), 6.0);
  vec3 emit = warm * 0.005;
  float shade = 1.0;
  if (vPart == ${S.Roof}.0) {
    // Radial sheet joints and the stepped bank of daylight panels over
    // the south stand. The stadium is open over the entire running track.
    float joint = slats(u * 240.0, 0.044);
    float lap = slats(radius / 11.5, 0.033);
    float sector = abs(u - 0.30);
    float edge = 92.0 - 6.0 * floor(sector * 39.0);
    float panel = step(sector, 0.109) * (1.0 - smoothstep(edge - 0.3, edge + 0.3, radius));
    float ribs = max(slats(u * 120.0, 0.115), slats(radius * 0.52, 0.12));
    float sheet = (1.0 - 0.44 * joint - 0.28 * lap) * (0.97 + 0.03 * cos(u * 150.796));
    paint = mix(vec3(0.57, 0.58, 0.57), vec3(0.22, 0.31, 0.34) * (1.0 - ribs * 0.7), panel) * sheet;
    float spill = exp(-0.22 * max(0.0, radius - 53.5));
    emit = mix(vec3(0.008, 0.010, 0.014) * sheet, vec3(0.018, 0.021, 0.024) * (1.0 - 0.78 * ribs), panel);
    emit *= 0.42 + 0.58 * (1.0 - smoothstep(66.0, 120.0, radius));
    emit += cool * 0.023 * spill;
    float gutter = smoothstep(117.1, 117.6, radius) * (1.0 - smoothstep(118.4, 118.9, radius));
    emit *= 1.0 - 0.78 * gutter;
    paint *= 1.0 - 0.65 * gutter;
    float innerCoping = smoothstep(53.2, 53.8, radius)
      * (1.0 - smoothstep(55.2, 55.8, radius)) * smoothstep(47.24, 47.39, h);
    paint = mix(paint, vec3(0.40, 0.45, 0.47), innerCoping * 0.32);
    emit += cool * innerCoping * 0.024;
  } else if (vPart == ${S.Gallery}.0) {
    float bay = u * 120.0;
    float col = slats(bay, 0.108);
    float brace = slats(bay + 0.6 * (v - 0.5), 0.047);
    float frame = max(col, brace);
    float light = 0.26 + 0.74 * hash21(vec2(floor(bay), floor(h / 8.0)));
    float sector = valueNoise(vec2(u * 36.0, floor(h / 8.0)));
    light *= h < 8.0 ? 0.34 + 0.83 * gate : 0.11 + 0.37 * sector;
    float wash = 0.14 + 0.86 * pow(abs(cos(bay * 3.14159)), 4.0);
    float glass = smoothstep(0.09, 0.15, v) * (1.0 - smoothstep(0.61, 0.74, v));
    paint = mix(vec3(0.046, 0.044, 0.038), vec3(0.59, 0.53, 0.46), frame);
    shade = 0.6;
    emit = warm * (0.005 + 0.42 * wash * light * (1.0 - v * v) + 0.22 * light * glass) * (1.0 - frame * 0.8);
    emit += vec3(1.6, 1.46, 1.24) * slats(bay * 2.0, 0.18) * (1.0 - frame)
      * (1.0 - smoothstep(0.03, 0.14, abs(v - 0.66))) * light;
  } else if (vPart == ${S.Eaves}.0) {
    float timber = (0.74 + 0.26 * valueNoise(vec2(u * 230.0, 1.0))) * (1.0 - 0.46 * slats(u * 840.0, 0.36));
    paint = vec3(0.61, 0.37, 0.18) * timber;
    emit = warm * timber * (0.009 + 0.061 * (1.0 - v));
  } else if (vPart == ${S.Planting}.0) {
    paint = vec3(0.064, 0.102, 0.038) * (0.45 + valueNoise(p * 0.81));
    emit = paint * (0.022 + 0.064 * valueNoise(p * 0.26));
  } else if (vPart == ${S.Plaza}.0) {
    // Carry the local street lighting into the forecourt. The eaves
    // occlude the sky at the wall and the spill fades before the kerb.
    vec2 ground = vWorld.xz;
    vec3 street = streetLightMap(ground);
    vec3 bounce = streetLampColor(ground) * street.r * 0.052
      + districtLight(street) * (0.035 + 0.24 * street.r);
    float paving = 0.78 + 0.22 * valueNoise(ground * 0.7);
    paint = vec3(0.28, 0.28, 0.26) * paving;
    shade = 1.0 - 0.78 * smoothstep(0.16, 0.95, v);
    float pool = exp(-9.0 * (v - 0.60) * (v - 0.60));
    float path = 0.15 + 0.85 * valueNoise(ground * 0.12);
    emit = paint * bounce * shade + warm * paving * smoothstep(0.0, 0.42, v)
      * pool * (0.026 * path + 0.070 * gate);
  } else if (vPart == ${S.Column}.0) {
    paint = vec3(0.70, 0.67, 0.61);
    emit = warm * (0.014 + 0.055 * v * v) * (0.7 + 0.3 * n.x);
  } else if (vPart == ${S.Soffit}.0) {
    float web = max(slats(u * 120.0, 0.12), slats(u * 120.0 + v * 11.0, 0.06));
    paint = mix(vec3(0.13), vec3(0.68, 0.51, 0.31), web);
    emit = warm * (0.009 + 0.045 * web);
  } else if (vPart == ${S.Floodlights}.0) {
    float bank = slats(u * 40.0, 0.62);
    paint = vec3(0.32);
    emit = cool * (0.045 + 0.94 * bank * (0.52 + slats(u * 480.0, 0.54)));
  } else if (vPart == ${S.Seats}.0) {
    // Five seat colours, with the upper tiers catching more pale tones.
    float rows = h * 2.12;
    vec2 seat = vec2(u * 960.0, rows);
    float choice = hash21(floor(seat)) + (h - 17.0) * 0.012;
    vec3 tint = choice < 0.14 ? vec3(0.12, 0.075, 0.045)
      : choice < 0.30 ? vec3(0.07, 0.16, 0.12)
      : choice < 0.50 ? vec3(0.43, 0.52, 0.27)
      : choice < 0.72 ? vec3(0.39, 0.42, 0.42) : vec3(0.87, 0.87, 0.81);
    tint = mix(tint, vec3(0.29, 0.32, 0.27) + 0.006 * h + 0.20 * (valueNoise(seat * 0.19) - 0.5), smoothstep(0.6, 2.4, fwidth(seat.x)));
    float stairs = slats(u * 48.0, 0.115);
    float portal = slats(u * 24.0, 0.14) * (1.0 - smoothstep(0.08, 0.13, abs(v - 0.34)));
    paint = mix(tint * (1.0 - 0.44 * slats(rows, 0.32)), vec3(0.66), stairs) * (1.0 - 0.94 * portal);
    // Dark display boards interrupt the highest seats behind each goal.
    float board = step(24.5, h) * step(abs(p.x), 16.0) * step(117.0, abs(p.y));
    paint = mix(paint, vec3(0.018, 0.026, 0.034), board);
    shade = 0.59;
    emit = paint * cool * (0.255 - 0.004 * h);
  } else if (vPart == ${S.Ribbon}.0) {
    paint = vec3(0.045, 0.13, 0.22);
    emit = vec3(0.027, 0.088, 0.15) * (0.70 + 0.3 * slats(u * 100.0, 0.55));
  } else if (vPart == ${S.Screen}.0) {
    paint = vec3(0.058);
    emit = vec3(0.004);
  } else if (vPart == ${S.Field}.0) {
    paint = stadiumField(p);
    float wash = 1.0 - 0.42 * smoothstep(32.0, 54.0, radius);
    // Diffuse light reflected by the stands softens the grass and track colours.
    emit = (paint * 0.30 + vec3(0.012, 0.014, 0.016)) * cool * wash;
    // The cantilever shades part of the pitch in daylight.
    vec3 sun = normalize(vec3(dot(uSunDir, modelMatrix[0].xyz), uSunDir.y, dot(uSunDir, modelMatrix[2].xyz)));
    vec2 opening = p + sun.xz * (46.0 / max(0.1, sun.y));
    float r = length(vec2(opening.x, max(0.0, abs(opening.y) - 34.8)));
    shade = 1.0 - 0.65 * smoothstep(51.0, 56.0, r);
  }
  vec3 daylight = uAmbient * (0.55 + 0.45 * max(n.y, 0.0)) + uKeyColor * max(dot(n, uKeyDir), 0.0);
  vec3 color = mix(paint * daylight * shade, hazeColor(vWorld), surfaceFog(dist));
  gl_FragColor = vec4(color + emit * uLights * lightFog(dist), 1.0);
}
`;

export function createNationalStadium(uniforms: SharedUniforms): THREE.Mesh {
  const material = new THREE.ShaderMaterial({ uniforms, vertexShader, fragmentShader });
  const mesh = new THREE.Mesh(stadiumGeometry(), material);
  mesh.name = 'Japan National Stadium';
  mesh.position.set(-3390.4, 0, -646.7);
  mesh.rotation.y = THREE.MathUtils.degToRad(-22);
  return mesh;
}
