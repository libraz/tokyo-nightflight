/**
 * @file Sea and river surface with real reflections.
 *
 * The scene is rendered a second time from a camera mirrored in the water plane; the
 * surface shader samples that image through the wave slope. Slope tilts the reflected
 * ray by twice its angle in the plane of incidence but far less sideways, which is what
 * stretches every light into a vertical streak. Waves too small to resolve at a given
 * distance widen that streak instead of vanishing.
 */
import * as THREE from 'three';
import type { SharedUniforms } from './environment.ts';
import { projectLonLat } from './geo.ts';
import {
  ATMOSPHERE_GLSL,
  BACKGROUND_DEPTH_GLSL,
  BACKGROUND_ORDER,
  HASH_GLSL,
} from './shader-chunks.ts';

/** Reflection buffer size relative to the drawing buffer. */
const REFLECTION_SCALE = 0.5;
/** The mirrored view is redrawn once every this many frames. */
const REFLECTION_INTERVAL = 2;
/** Side of the cells that record where water is, in metres. */
const CELL_SIZE = 400;
/** Below this share of the view the water falls back to reflecting plain sky. */
const MIN_VIEW_SHARE = 0.003;

/**
 * Tokyo Bay beyond the detailed data, as `[lon, lat]`. It only has to read correctly
 * through ten kilometres of haze, so the coastline is coarse.
 */
const OUTER_BAY: [number, number][] = [
  [139.8562, 35.632],
  [139.9, 35.615],
  [139.93, 35.64],
  [139.99, 35.67],
  [140.06, 35.64],
  [140.11, 35.59],
  [140.07, 35.52],
  [139.95, 35.42],
  [139.88, 35.33],
  [139.8, 35.25],
  [139.7, 35.25],
  [139.66, 35.33],
  [139.65, 35.42],
  [139.69, 35.47],
  [139.74, 35.51],
  [139.77, 35.54],
  [139.795, 35.5682],
  [139.8562, 35.5682],
];

const vertex = /* glsl */ `
varying vec3 vPos;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vPos = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
  ${BACKGROUND_DEPTH_GLSL}
}
`;

const fragment = /* glsl */ `
uniform float uTime;
uniform sampler2D uReflection;
uniform mat4 uReflectionMatrix;
uniform vec2 uFov;
uniform float uMirror;
uniform vec3 uWaterBody;
uniform float uDaylight;
uniform float uNightSky;
varying vec3 vPos;

${HASH_GLSL}
${ATMOSPHERE_GLSL}

const int WAVES = 7;
const int TAPS = 10;

// Sum of wind waves. Returns the resolved slope in xy and the variance of the
// slope that fell below the pixel footprint in z.
vec3 waveField(vec2 p, float footprint) {
  // Small, fairly even wind waves with broader, low swells underneath them.
  // Gentle changes over a few hundred metres stop the surface from reading as a grid.
  float gust = 0.72 + 0.50 * valueNoise(p / 240.0 + vec2(uTime * 0.002, -uTime * 0.001));
  vec2 slope = vec2(0.0);
  float unresolved = 0.0;
  float wavelength = 25.0;
  float windAngle = 0.52;
  for (int i = 0; i < WAVES; i++) {
    float fi = float(i);
    // A wave contributes a normal only after it spans several pixels. Finer ripples
    // add a little roughness to the reflection instead of aliasing as bright specks.
    float resolved = 1.0 - smoothstep(0.20, 0.46, footprint / wavelength);
    float shortWave = 1.0 - smoothstep(1.0, 25.0, wavelength);
    float steep = mix(0.006, 0.026, shortWave) * gust;
    if (resolved > 0.0) {
      // A dominant wind direction with a few oblique crossing ripples. Slow noise
      // bends and breaks the crests so they do not form regular diamond patterns.
      float directionOffset = (hash11(fi * 5.73 + 1.4) - 0.5) * 1.45;
      vec2 dir = vec2(cos(windAngle + directionOffset), sin(windAngle + directionOffset));
      vec2 q = p / (wavelength * 2.6);
      vec2 bend = vec2(valueNoise(q + fi * 7.3), valueNoise(q.yx - fi * 5.1 + 3.0)) - 0.5;
      float group = 0.28 + 1.28 * valueNoise(p / (wavelength * 3.0) + fi * 13.7);
      float k = 6.2831853 / wavelength;
      float phase = dot(dir, p + bend * wavelength * 1.05) * k
        + sqrt(9.81 * k) * uTime + fi * 2.39;
      slope += dir * steep * group * cos(phase) * resolved;
    }
    unresolved += 0.36 * steep * steep * (1.0 - resolved * resolved);
    wavelength *= 0.61;
  }
  return vec3(slope, unresolved);
}

// Soft, locally bounded reflections from bridge piers and the lit Shibaura quay.
// The reflected view of the lamp selects the facets. Short spatial masks keep
// these glints tied to the real shoreline instead of painting a stripe on the bay.
vec3 quayReflection(vec2 centre, float height, vec3 sourceColor, float radius, vec2 p,
                    vec3 view, vec3 n, float dist) {
  vec2 offset = p - centre;
  if (dot(offset, offset) > radius * radius * 5.0) return vec3(0.0);
  float footprint = exp(-dot(offset, offset) / (radius * radius));
  vec3 toSource = vec3(centre.x - p.x, height, centre.y - p.y);
  float sourceDistance = length(toSource);
  vec3 sourceDir = toSource / max(sourceDistance, 1.0);
  // A wider range of slopes contributes along the sight line than across it.
  vec3 ray = reflect(-view, n);
  vec2 side = normalize(vec2(-view.z,view.x) + 1e-6);
  float offAxis = dot(ray.xz - sourceDir.xz, side);
  float reflection = pow(max(dot(ray, sourceDir), 0.0), 10.0) * exp(-38.0*offAxis*offAxis);
  float ripple = 0.72 + 0.28 * valueNoise(p / 5.5 + vec2(uTime * 0.11, -uTime * 0.07));
  float attenuation = exp(-sourceDistance / 95.0) * exp(-dist / 18000.0);
  return sourceColor * footprint * reflection * ripple * attenuation;
}

void main() {
  vec3 toCamera = cameraPosition - vPos;
  float dist = length(toCamera);
  vec3 view = toCamera / dist;
  vec2 texel = fwidth(vPos.xz);
  float footprint = max(texel.x, texel.y);

  vec3 field = waveField(vPos.xz, footprint);
  vec2 slope = field.xy;
  float roughness = sqrt(field.z + 2.5e-5);
  vec3 n = normalize(vec3(-slope.x, 1.0, -slope.y));

  // Slope split into the plane of incidence (along) and across it.
  vec2 forward = normalize(-view.xz + 1e-6);
  float along = dot(slope, forward);
  float across = dot(slope, vec2(-forward.y, forward.x));
  float grazing = clamp(view.y, 0.02, 1.0);

  vec3 mirror;
  if (uMirror > 0.5) {
    vec4 clip = uReflectionMatrix * vec4(vPos.x, 0.0, vPos.z, 1.0);
    vec2 uv = clip.xy / clip.w;
    // Project the tangent of the reflected ray into the mirror image. Unlike
    // screen vertical this follows the plane of incidence as the aircraft banks.
    vec2 rise = vec2(0.0, 1.0 / uFov.y);
    vec2 blurAxis = rise;
    vec2 side = vec2(1.0 / uFov.x, 0.0);
    if (uNightSky > 0.0) {
      vec3 tangent = vec3(-forward.x * view.y, length(view.xz), -forward.y * view.y);
      vec4 upRay = uReflectionMatrix * vec4(tangent, 0.0);
      vec4 sideRay = uReflectionMatrix * vec4(forward.y, 0.0, -forward.x, 0.0);
      vec2 projected = (upRay.xy - uv * upRay.w) * (dist / clip.w);
      // The mirror camera is upside down. A symmetric blur has no sign;
      // align its axes before interpolating so it never collapses at dusk.
      blurAxis = mix(rise, projected.y < 0.0 ? -projected : projected, uNightSky);
      rise = mix(rise, projected, uNightSky);
      side = mix(side, (sideRay.xy - uv * sideRay.w) * (dist / clip.w), uNightSky);
    }
    uv += 2.0 * (rise * along + side * across * grazing);

    // Unresolved waves smear the mirror image along the plane of incidence.
    vec2 spread = blurAxis * roughness * (2.0 + 0.55 * uNightSky);
    float spacing = 2.0 * length(spread * vec2(textureSize(uReflection, 0))) / float(TAPS);
    float lod = clamp(log2(max(spacing, 1.0)) - 0.5, 0.0, 4.0);
    // The same fine ripple patch breaks up a whole stretch of reflected light.
    float ripple = valueNoise(vPos.xz / 8.0 + vec2(uTime * 0.24, 0.0)) - 0.5;
    uv += rise * (ripple * roughness * uFov.y * (1.0 - smoothstep(3.0, 12.0, footprint)));
    float jitter = (hash21(gl_FragCoord.xy) - 0.5) * (1.0 - 0.45 * uNightSky);
    // Short crests moving through a light path break its reflection into
    // bright fragments. Filter the crests away when they become subpixel.
    float crest = 0.0;
    if (uNightSky > 0.0 && footprint < 8.0) {
      vec2 wind = vec2(0.87, 0.49);
      vec2 windUV = vec2(dot(vPos.xz, wind), dot(vPos.xz, vec2(-wind.y, wind.x)));
      crest = (valueNoise(windUV / vec2(2.8, 9.0) + vec2(uTime * 0.68, 0.0)) - 0.5)
        * (1.0 - smoothstep(1.0, 8.0, footprint)) * uNightSky;
      uv += spread * (0.36 * crest);
    }
    mirror = vec3(0.0);
    float weightSum = 0.0;
    for (int i = 0; i < TAPS; i++) {
      float t = (float(i) + 0.5 + jitter) / float(TAPS) * 2.0 - 1.0;
      float w = exp(-3.5 * t * t);
      vec2 tap = uv + t * spread;
      // A bright lamp at the edge must not repeat along the entire streak.
      vec2 margin = min(tap, 1.0 - tap);
      float coverage = mix(1.0, smoothstep(0.0, 0.012, min(margin.x, margin.y)), uNightSky);
      mirror += textureLod(uReflection, clamp(tap, 0.001, 0.999), lod).rgb * (w * coverage);
      weightSum += w;
    }
    mirror /= weightSum;
    float glint = smoothstep(0.024, 0.16, max(mirror.r, max(mirror.g, mirror.b)));
    mirror *= 1.0 + glint * (uNightSky * 0.34 + crest * 1.25);
  } else {
    // Too little water in view to be worth a mirrored render: reflect open sky.
    vec3 r = reflect(-view, n);
    mirror = skyGradient(vec3(r.x, abs(r.y), r.z));
  }

  float cosTheta = max(dot(n, view), 0.0);
  float fresnel = 0.022 + 0.978 * pow(1.0 - cosTheta, 5.0);
  // Rough water at grazing angles reflects less than a mirror would.
  fresnel *= mix(1.0, 0.55, smoothstep(0.0, 0.12, roughness) * pow(1.0 - grazing, 4.0));

  // Glitter: the fraction of facets tilted to mirror the sun or moon.
  vec3 halfway = normalize(view + uKeyDir);
  float tilt = (1.0 - max(dot(n, halfway), 0.0)) / (roughness * roughness + 4e-4);
  vec3 glitter = uKeyColor * exp(-tilt) * mix(2.2, 12.0, uDaylight);

  // Deep water stays almost black at night, while daylight retains its blue body.
  vec3 body = uWaterBody * mix(0.46, 1.0, uDaylight) * (1.0 - fresnel);
  // Keep the streaks under quay lights visible against the dim reflected sky.
  float highlight = smoothstep(0.022, 0.19, max(mirror.r, max(mirror.g, mirror.b)));
  mirror *= mix(1.0, mix(0.79, 1.23, highlight), uNightSky);
  vec2 bridgeUV = vPos.xz;
  float bridgeBay = exp(-dot(bridgeUV - vec2(920.0, 3895.0),
                            bridgeUV - vec2(920.0, 3895.0)) / 480000.0);
  vec3 localReflections = vec3(0.0);
  if (uNightSky > 0.0 && bridgeBay > 0.23) {
    localReflections =
      quayReflection(vec2(744.0,3827.0), 24.0, vec3(0.56,0.70,0.93), 115.0, vPos.xz, view, n, dist) * 0.34
    + quayReflection(vec2(1274.0,4033.0), 22.0, vec3(0.60,0.72,0.92), 110.0, vPos.xz, view, n, dist) * 0.32
    + quayReflection(vec2(475.0,3710.0), 11.0, vec3(1.0,0.54,0.25), 82.0, vPos.xz, view, n, dist) * 0.20
    + quayReflection(vec2(568.0,3760.0), 10.0, vec3(1.0,0.60,0.32), 78.0, vPos.xz, view, n, dist) * 0.18
    + quayReflection(vec2(693.0,3850.0), 12.0, vec3(1.0,0.66,0.40), 74.0, vPos.xz, view, n, dist) * 0.17
    + quayReflection(vec2(750.0,3880.0), 13.0, vec3(1.0,0.68,0.42), 68.0, vPos.xz, view, n, dist) * 0.16;
  }
  vec3 bayColor = vec3(0.003,0.006,0.014) * bridgeBay * (0.84 + 3.5 * along);
  vec3 color = body + mirror * fresnel * 1.12 + glitter
    + (bayColor + localReflections * (1.0 - uDaylight)) * uNightSky;
  gl_FragColor = vec4(mix(color, hazeColor(vPos), surfaceFog(dist)), 1.0);
}
`;

/** Cells per side of the grid that `accumulateArea` keys into. */
const CELL_SPAN = 1024;

/** Adds each triangle's area to the grid cells it covers, splitting large ones first. */
function accumulateArea(geometry: THREE.BufferGeometry, areas: Map<number, number>): void {
  const position = geometry.getAttribute('position');
  const index = geometry.getIndex();
  if (!index) return;
  const add = (ax: number, az: number, bx: number, bz: number, cx: number, cz: number): void => {
    const longest = Math.max(
      Math.hypot(bx - ax, bz - az),
      Math.hypot(cx - bx, cz - bz),
      Math.hypot(ax - cx, az - cz),
    );
    if (longest > CELL_SIZE) {
      const abx = (ax + bx) / 2;
      const abz = (az + bz) / 2;
      const bcx = (bx + cx) / 2;
      const bcz = (bz + cz) / 2;
      const cax = (cx + ax) / 2;
      const caz = (cz + az) / 2;
      add(ax, az, abx, abz, cax, caz);
      add(abx, abz, bx, bz, bcx, bcz);
      add(cax, caz, bcx, bcz, cx, cz);
      add(abx, abz, bcx, bcz, cax, caz);
      return;
    }
    const column = Math.floor((ax + bx + cx) / 3 / CELL_SIZE) + CELL_SPAN / 2;
    const row = Math.floor((az + bz + cz) / 3 / CELL_SIZE) + CELL_SPAN / 2;
    if (column < 0 || column >= CELL_SPAN || row < 0 || row >= CELL_SPAN) return;
    const area = Math.abs((bx - ax) * (cz - az) - (cx - ax) * (bz - az)) / 2;
    const key = row * CELL_SPAN + column;
    areas.set(key, (areas.get(key) ?? 0) + area);
  };
  for (let i = 0; i < index.count; i += 3) {
    const a = index.getX(i);
    const b = index.getX(i + 1);
    const c = index.getX(i + 2);
    add(
      position.getX(a),
      position.getZ(a),
      position.getX(b),
      position.getZ(b),
      position.getX(c),
      position.getZ(c),
    );
  }
}

interface WaterData {
  scale: number;
  water: { positions: number[]; indices: number[] };
}

/** Sample the land side of the shoreline. Rasterizing the union avoids placing
 * lights on the internal triangle edges and tile seams across the open bay. */
function quayLights(data: WaterData, uniforms: SharedUniforms): THREE.Points | null {
  const canvas = document.createElement('canvas');
  const size = 1536;
  const metres = 12;
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  const { positions, indices } = data.water;
  ctx.translate(size / 2, size / 2);
  ctx.scale(1 / (metres * data.scale), 1 / (metres * data.scale));
  ctx.beginPath();
  for (let i = 0; i < indices.length; i += 3) {
    const a = 2 * indices[i],
      b = 2 * indices[i + 1],
      c = 2 * indices[i + 2];
    ctx.moveTo(positions[a], positions[a + 1]);
    ctx.lineTo(positions[b], positions[b + 1]);
    ctx.lineTo(positions[c], positions[c + 1]);
    ctx.closePath();
  }
  ctx.fill();
  const mask = ctx.getImageData(0, 0, size, size).data;
  const lamps: number[] = [];
  for (let row = 1; row < size - 1; row++) {
    for (let col = 1; col < size - 1; col++) {
      const i = (row * size + col) * 4 + 3;
      if (mask[i] > 100) continue;
      if (Math.max(mask[i - 4], mask[i + 4], mask[i - size * 4], mask[i + size * 4]) < 150)
        continue;
      const x = (col + 0.5 - size / 2) * metres;
      const z = (row + 0.5 - size / 2) * metres;
      // Leave unlit stretches between groups of quay lamps.
      if (THREE.MathUtils.euclideanModulo(Math.sin(i * 0.73) * 43758, 1) < 0.24)
        lamps.push(x, 6, z);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(lamps, 3));
  return new THREE.Points(
    geometry,
    new THREE.ShaderMaterial({
      uniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
      uniform float uPixelScale;
      varying vec3 vLamp;
      ${HASH_GLSL}
      ${ATMOSPHERE_GLSL}
      void main(){
        vec4 mv = viewMatrix * vec4(position,1.0);
        float dist = length(mv.xyz);
        float px = uPixelScale * 3.2 / dist;
        float district = valueNoise(position.xz / 290.0);
        float strength = smoothstep(0.25,0.70,district);
        vec3 bulb = mix(vec3(0.55,0.72,1.0),vec3(1.0,0.46,0.11),smoothstep(0.54,0.63,valueNoise(position.xz / 530.0)));
        // Groups of cooler work lights break up the longer sodium-lit quays.
        float workLights = smoothstep(0.64, 0.84, valueNoise(position.xz / 125.0 + 7.8));
        bulb = mix(bulb, vec3(0.59, 1.0, 0.78), workLights * 0.84);
        // Give the subpixel source a footprint in the half-resolution mirror.
        float mirror = float(cameraPosition.y < 0.0);
        float reflected = mirror * uLights;
        gl_PointSize = clamp(px,2.0,7.0) + mirror * 1.5 + reflected * 0.8;
        vLamp = bulb * strength * uLights * lightFog(dist) * min(1.0,px*px)
          * (1.2 + 2.8*hash21(position.xz)) * (1.0 + reflected * 0.94);
        gl_Position = projectionMatrix * mv;
      }
    `,
      fragmentShader: /* glsl */ `
      varying vec3 vLamp;
      void main(){
        vec2 d = gl_PointCoord - 0.5;
        gl_FragColor = vec4(vLamp * exp(-dot(d,d)*18.0),1.0);
      }
    `,
    }),
  );
}

export class Water {
  readonly group = new THREE.Group();
  private readonly surface = new THREE.Group();
  private readonly target: THREE.WebGLRenderTarget;
  private readonly mirrorCamera = new THREE.PerspectiveCamera();
  private readonly material: THREE.ShaderMaterial;
  private readonly rotation = new THREE.Matrix4();
  private readonly lookAt = new THREE.Vector3();
  private readonly savedSkyPosition = new THREE.Vector3();
  /** Centres of the cells holding water as x, z, and the water area in each. */
  private readonly cells: Float32Array;
  private readonly frustum = new THREE.Frustum();
  private readonly viewProjection = new THREE.Matrix4();
  private readonly sphere = new THREE.Sphere(new THREE.Vector3(), CELL_SIZE * 0.75);
  private readonly hiddenVisibility: boolean[] = [];
  private frame = 0;
  private refresh = false;

  constructor(data: WaterData, uniforms: SharedUniforms) {
    this.target = new THREE.WebGLRenderTarget(4, 4, {
      type: THREE.HalfFloatType,
      generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter,
      magFilter: THREE.LinearFilter,
    });
    this.material = new THREE.ShaderMaterial({
      vertexShader: vertex,
      fragmentShader: fragment,
      uniforms: {
        ...uniforms,
        uReflection: { value: this.target.texture },
        uReflectionMatrix: { value: new THREE.Matrix4() },
        uFov: { value: new THREE.Vector2(1, 1) },
        uMirror: { value: 1 },
      },
      depthFunc: THREE.LessEqualDepth,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    const inv = 1 / data.scale;
    const source = data.water.positions;
    const positions = new Float32Array((source.length / 2) * 3);
    for (let i = 0; i < source.length / 2; i++) {
      positions[i * 3] = source[i * 2] * inv;
      positions[i * 3 + 2] = source[i * 2 + 1] * inv;
    }
    const detailed = new THREE.BufferGeometry();
    detailed.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    detailed.setIndex(data.water.indices);

    const outline = OUTER_BAY.map(([lon, lat]) => {
      const [east, north] = projectLonLat(lon, lat);
      return new THREE.Vector2(east, -north);
    });
    const outer = new THREE.BufferGeometry();
    outer.setAttribute(
      'position',
      new THREE.Float32BufferAttribute(
        outline.flatMap((p) => [p.x, 0, p.y]),
        3,
      ),
    );
    outer.setIndex(THREE.ShapeUtils.triangulateShape(outline, []).flat());

    const areas = new Map<number, number>();
    for (const geometry of [outer, detailed]) {
      const mesh = new THREE.Mesh(geometry, this.material);
      mesh.frustumCulled = false;
      mesh.renderOrder = BACKGROUND_ORDER.water;
      this.surface.add(mesh);
      accumulateArea(geometry, areas);
    }
    this.group.add(this.surface);
    const lights = quayLights(data, uniforms);
    if (lights) this.group.add(lights);
    this.cells = new Float32Array(areas.size * 3);
    let c = 0;
    for (const [key, area] of areas) {
      this.cells[c++] = ((key % CELL_SPAN) - CELL_SPAN / 2 + 0.5) * CELL_SIZE;
      this.cells[c++] = (Math.floor(key / CELL_SPAN) - CELL_SPAN / 2 + 0.5) * CELL_SIZE;
      this.cells[c++] = area;
    }
  }

  /** Whether the water in view covers enough solid angle to merit a mirrored render. */
  private hasVisibleWater(camera: THREE.PerspectiveCamera, reach: number): boolean {
    this.viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.viewProjection);
    const { x, y, z } = camera.position;
    const cells = this.cells;
    const reachSquared = reach * reach;
    const ySquared = y * y;
    const halfY = THREE.MathUtils.degToRad(camera.fov) / 2;
    const halfX = Math.atan(Math.tan(halfY) * camera.aspect);
    const viewSolidAngle = 4 * Math.asin(Math.sin(halfX) * Math.sin(halfY));
    let solidAngle = 0;
    for (let i = 0; i < cells.length; i += 3) {
      const dx = cells[i] - x;
      const dz = cells[i + 1] - z;
      const d2 = dx * dx + dz * dz + ySquared;
      if (d2 > reachSquared) continue;
      this.sphere.center.set(cells[i], 0, cells[i + 1]);
      if (!this.frustum.intersectsSphere(this.sphere)) continue;
      solidAngle += (cells[i + 2] * y) / (d2 * Math.sqrt(d2));
      // Every visible cell contributes positively above the water plane, so once
      // the existing threshold is crossed, the remaining cells cannot undo it.
      if (y > 0 && solidAngle / viewSolidAngle > MIN_VIEW_SHARE) return true;
    }
    return solidAngle / viewSolidAngle > MIN_VIEW_SHARE;
  }

  setSize(width: number, height: number): void {
    // Refresh once after resizing without shifting the regular frame cadence.
    this.refresh = true;
    this.target.setSize(
      Math.max(4, Math.round(width * REFLECTION_SCALE)),
      Math.max(4, Math.round(height * REFLECTION_SCALE)),
    );
  }

  /**
   * Renders the mirrored view when it is due. `getHidden` supplies objects that must
   * not appear in it (the surfaces lying in the water plane) only when a reflection
   * will be rendered. `sky` is re-centred on the mirror camera.
   */
  renderReflection(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    sky: THREE.Object3D,
    getHidden: () => THREE.Object3D[],
    reach: number,
    force = false,
  ): void {
    if (force) this.frame = 0;
    const scheduled = this.frame++ % REFLECTION_INTERVAL === 0;
    const refresh = this.refresh;
    this.refresh = false;
    if (!scheduled && !refresh) return;
    const inView = this.hasVisibleWater(camera, reach);
    this.material.uniforms.uMirror.value = inView ? 1 : 0;
    if (!inView) return;
    const hidden = getHidden();
    const visibility = this.hiddenVisibility;
    visibility.length = hidden.length;
    for (let i = 0; i < hidden.length; i++) visibility[i] = hidden[i].visible;

    const mirror = this.mirrorCamera;
    this.rotation.extractRotation(camera.matrixWorld);
    this.lookAt.set(0, 0, -1).applyMatrix4(this.rotation).add(camera.position);
    mirror.position.set(camera.position.x, -camera.position.y, camera.position.z);
    mirror.up.set(0, 1, 0).applyMatrix4(this.rotation);
    mirror.up.y *= -1;
    mirror.lookAt(this.lookAt.x, -this.lookAt.y, this.lookAt.z);
    mirror.near = camera.near;
    mirror.far = camera.far;
    mirror.updateMatrixWorld();
    mirror.projectionMatrix.copy(camera.projectionMatrix);
    mirror.projectionMatrixInverse.copy(camera.projectionMatrixInverse);

    const matrix = this.material.uniforms.uReflectionMatrix.value as THREE.Matrix4;
    matrix.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
    matrix.multiply(mirror.projectionMatrix).multiply(mirror.matrixWorldInverse);
    const fovY = THREE.MathUtils.degToRad(camera.fov);
    (this.material.uniforms.uFov.value as THREE.Vector2).set(
      2 * Math.atan(Math.tan(fovY / 2) * camera.aspect),
      fovY,
    );

    const surfaceVisible = this.surface.visible;
    const previousTarget = renderer.getRenderTarget();
    this.savedSkyPosition.copy(sky.position);
    try {
      for (const object of hidden) object.visible = false;
      this.surface.visible = false;
      sky.position.copy(mirror.position);

      renderer.setRenderTarget(this.target);
      renderer.clear();
      renderer.render(scene, mirror);
    } finally {
      sky.position.copy(this.savedSkyPosition);
      this.surface.visible = surfaceVisible;
      for (let i = 0; i < hidden.length; i++) hidden[i].visible = visibility[i];
      renderer.setRenderTarget(previousTarget);
    }
  }
}
