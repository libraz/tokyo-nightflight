/** Tokyo Dome's translucent air-supported roof and illuminated concourse. */
import * as THREE from 'three';
import type { SharedUniforms } from './environment.ts';
import { ATMOSPHERE_GLSL, HASH_GLSL, STREET_GLSL } from './shader-chunks.ts';
import {
  createDomeGeometry,
  DOME_BLUE_BAND,
  DOME_ENTRANCE,
  DOME_FASCIA,
  DOME_GLAZING,
  DOME_MEMBRANE,
  DOME_STRUCTURE,
} from './tokyo-dome-geometry.ts';

const vertexShader = /* glsl */ `
attribute float aPart;
flat varying float vPart;
varying vec3 vLocal;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec2 vPanel;
void main() {
  vPart = aPart;
  vLocal = position;
  vPanel = uv;
  vNormal = mat3(modelMatrix) * normal;
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

const fragmentShader = /* glsl */ `
uniform sampler2D uLetters;
flat varying float vPart;
varying vec3 vLocal;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec2 vPanel;

${ATMOSPHERE_GLSL}
${HASH_GLSL}
${STREET_GLSL}

// Fraction of each pixel covered by regularly spaced framing. At long range
// use its mean coverage so the narrow ribs don't flicker during the flight.
vec2 frame(vec2 p, vec2 width) {
  vec2 pixel = max(fwidth(p), vec2(0.001));
  vec2 d = abs(fract(p + 0.5) - 0.5);
  vec2 line = clamp((0.5 * (width + pixel) - d) / pixel, vec2(0.0), min(width / pixel, 1.0));
  return mix(line, width, smoothstep(0.45, 1.0, pixel));
}

void main() {
  vec3 n = normalize(vNormal);
  vec3 view = normalize(cameraPosition - vWorld);
  float dist = distance(cameraPosition, vWorld);
  vec3 paint = vec3(0.46, 0.45, 0.42);
  vec3 emit = vec3(0.0);
  float s = vPanel.x;
  float h = vLocal.y;
  // The same gates light the lower panes, the canopy edge and the paving.
  float front = 1.0 - smoothstep(108.0, 245.0, abs(s));
  float gate = abs(fract(s / 32.8 + 0.5) - 0.5) * 32.8;
  float spill = exp(-0.055 * gate * gate) * front;
  if (vPart == ${DOME_MEMBRANE}.0) {
    // Fourteen cables each way. Outside the central grid only the long
    // direction of each strip continues to the compression ring.
    vec2 axis = vec2(0.779, -0.627);
    vec2 p = vec2(dot(vLocal.xz, axis), dot(vLocal.xz, vec2(-axis.y, axis.x))) / 8.5;
    vec2 activeCable = 1.0 - smoothstep(6.65, 7.0, abs(p));
    vec2 cables = frame(p + 0.5, vec2(0.043)) * activeCable;
    vec2 seams = frame(4.0 * p, vec2(0.025)) * activeCable;
    vec2 resolved = (1.0 - smoothstep(0.22, 0.8, fwidth(p))) * activeCable;
    // Inflated panels turn down on either side of the tension cables.
    vec2 slope = sin(p * 6.2831853) * resolved;
    n.xz += 0.12 * (axis * slope.x + vec2(-axis.y, axis.x) * slope.y);
    n = normalize(n);
    float quilt = dot(cos(p * 6.2831853) * resolved, vec2(0.055));
    float fabric = (0.94 + quilt + 0.06 * valueNoise(p * 0.56))
      * (1.0 - 0.72 * max(cables.x, cables.y)) * (1.0 - 0.18 * max(seams.x, seams.y));
    paint = vec3(0.80, 0.81, 0.79) * fabric;
    float glow = 0.45 + 0.55 * max(dot(n, normalize(vec3(-0.5, 0.75, 0.4))), 0.0);
    float rim = 1.0 - smoothstep(0.0, 0.10, vPanel.y);
    // The membrane diffuses light from the concourse. Keep the pools broad
    // enough to read from the flight path, with a darker garden side.
    float towardGate = dot(vLocal.xz, vec2(0.63, 0.78));
    float entrance = smoothstep(-80.0, 98.0, towardGate);
    float ring = smoothstep(0.0, 0.16, vPanel.y) * (1.0 - smoothstep(0.16, 0.72, vPanel.y));
    float transmitted = (0.005 + 0.033 * entrance) * ring;
    emit = fabric * (vec3(0.019, 0.019, 0.020) * glow
      + vec3(1.0, 0.88, 0.70) * transmitted + vec3(0.0, 0.005, 0.028) * rim);
  } else if (vPart == ${DOME_STRUCTURE}.0) {
    if (h <= 0.24 && n.y > 0.9) {
      vec2 ground = vWorld.xz;
      vec3 street = streetLightMap(ground);
      vec3 bounce = streetLampColor(ground) * street.r * 0.052
        + districtLight(street) * (0.035 + 0.24 * street.r);
      float apron = clamp(h / 0.24, 0.0, 1.0);
      float paving = 0.78 + 0.22 * valueNoise(ground * 0.7);
      paint = vec3(0.28, 0.28, 0.26) * paving * (1.0 - 0.7 * apron);
      emit = paint * bounce + vec3(1.0, 0.74, 0.52) * paving
        * smoothstep(0.0, 0.68, apron) * (0.009 * front + 0.068 * spill);
    } else {
      emit = vec3(0.022, 0.017, 0.012) * (0.22 + spill) * max(0.15, n.y);
    }
  } else if (vPart == ${DOME_GLAZING}.0 || vPart == ${DOME_ENTRANCE}.0) {
    bool entry = vPart == ${DOME_ENTRANCE}.0;
    vec2 pane = vec2(s, h) / (entry ? vec2(1.6, 3.6) : vec2(2.05, 2.3));
    vec2 bars = frame(pane, vec2(0.115, 0.09));
    vec2 structure = frame(pane / vec2(4.0, 3.0), vec2(0.066, 0.085));
    float glass = (1.0 - max(bars.x, bars.y)) * (1.0 - max(structure.x, structure.y));
    // Lattice braces span several panes, in front of the lit concourse.
    vec2 diagonal = frame(vec2(s + h, s - h) / 8.2, vec2(0.018));
    if (!entry) glass *= 1.0 - 0.84 * max(diagonal.x, diagonal.y);
    float bay = 0.66 + 0.34 * cos(s * 0.21);
    float variation = mix(hash21(floor(pane)), 0.5, smoothstep(0.4, 1.0, fwidth(pane.x)));
    // Group occupied windows by concourse bay, leaving the garden side dim.
    float occupancy = valueNoise(vec2(s / 13.0, floor(h / 6.9)));
    float light = (0.16 + 0.84 * front) * (0.24 + 0.76 * bay) * (0.40 + 0.94 * variation);
    light *= (0.25 + 0.75 * occupancy) * (1.0 - 0.58 * smoothstep(18.0, 38.0, h));
    float pool = spill * exp(-0.042 * (h - 9.0) * (h - 9.0));
    vec3 reflection = skyGradient(reflect(-view, n));
    paint = mix(vec3(0.42), vec3(0.057, 0.087, 0.114), glass);
    emit = mix(vec3(0.97, 0.71, 0.40), vec3(1.0, 0.91, 0.73), variation)
      * (0.006 + 0.16 * glass) * light * (entry ? 1.5 : 1.0);
    emit += vec3(0.24, 0.19, 0.12) * pool * (0.12 + glass);
    paint += reflection * glass * 0.51;
  } else if (vPart == ${DOME_FASCIA}.0) {
    vec2 label = vec2(s / 32.0 + 0.5, vPanel.y / 4.5);
    float letters = texture2D(uLetters, label).r * (1.0 - step(16.0, abs(s)));
    paint = mix(vec3(0.065, 0.087, 0.097), vec3(0.05, 0.47, 0.26), letters);
    emit = vec3(0.002, 0.005, 0.009) + letters * vec3(0.018, 0.50, 0.25);
  } else if (vPart == ${DOME_BLUE_BAND}.0) {
    paint = vec3(0.32, 0.51, 0.66);
    emit = vec3(0.009, 0.135, 0.82);
  } else {
    if (vPanel.y < -1.5) {
      paint = vec3(0.48, 0.36, 0.22);
      emit = vec3(0.08, 0.036, 0.012);
    } else if (vPanel.y < -0.5) {
      paint = vec3(0.16, 0.10, 0.042);
      emit = vec3(0.78, 0.34, 0.07);
    } else if (vPanel.y < 0.5) {
      paint = mix(vec3(0.18, 0.16, 0.13), vec3(0.43, 0.39, 0.32), smoothstep(0.2, 0.9, n.y));
      emit = vec3(0.06, 0.03, 0.01);
    } else {
      emit = vec3(0.21, 0.14, 0.08) * (0.16 + 0.28 * front + spill);
    }
  }
  vec3 lighting = uAmbient * (0.61 + 0.39 * max(n.y, 0.0))
       + uKeyColor * max(dot(n, uKeyDir), 0.0);
  vec3 color = mix(paint * lighting, hazeColor(vWorld), surfaceFog(dist));
  gl_FragColor = vec4(color + emit * uLights * lightFog(dist), 1.0);
}
`;

function entranceSign(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (!ctx) return new THREE.CanvasTexture(canvas);
  ctx.fillStyle = 'white';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 54px Arial, sans-serif';
  ctx.fillText('TOKYO DOME', 256, 34);
  return new THREE.CanvasTexture(canvas);
}

export function createTokyoDome(uniforms: SharedUniforms): THREE.Mesh {
  const material = new THREE.ShaderMaterial({
    uniforms: { ...uniforms, uLetters: { value: entranceSign() } },
    vertexShader,
    fragmentShader,
  });
  const mesh = new THREE.Mesh(createDomeGeometry(), material);
  mesh.name = 'Tokyo Dome';
  // Centre of the Bunkyo PLATEAU shell in the city's local metre grid.
  mesh.position.set(-9.35, 0, -3726.8);
  return mesh;
}
