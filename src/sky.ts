/**
 * @file Sky: gradient, broken cloud and cirrus, with sun, moon and stars on top.
 *
 * The cloud field is the expensive part and changes slowly, so it is baked into a
 * panorama every few frames; the dome that follows the camera only samples that and
 * adds the sharp discs. Clouds are lit from below by the city at night and by the sun
 * by day.
 */
import * as THREE from 'three';
import { MOON_DIRECTION, type SharedUniforms } from './environment.ts';
import {
  ATMOSPHERE_GLSL,
  BACKGROUND_DEPTH_GLSL,
  BACKGROUND_ORDER,
  HASH_GLSL,
} from './shader-chunks.ts';

const PANORAMA_WIDTH = 2048;
const PANORAMA_HEIGHT = 640;
/** Frames between panorama refreshes. */
const BAKE_INTERVAL = 4;

/** Panorama rows follow sqrt(sin(altitude)) to spend resolution near the horizon. */
const bakeVertex = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const bakeFragment = /* glsl */ `
uniform float uTime;
uniform vec3 uCloudShade;
uniform vec3 uCloudLit;
uniform float uCloudDiffuse;
varying vec2 vUv;
${HASH_GLSL}
${ATMOSPHERE_GLSL}

void main() {
  float h = vUv.y * vUv.y;
  float azimuth = (vUv.x - 0.5) * 6.2831853;
  float planar = sqrt(max(1.0 - h * h, 0.0));
  vec3 dir = vec3(cos(azimuth) * planar, h, sin(azimuth) * planar);
  float m = max(dot(dir, uKeyDir), 0.0);

  vec3 sky = skyGradient(dir);

  // Low broken cloud on a plane above the camera, flattened toward the horizon.
  vec2 cp = dir.xz / (h + 0.09);
  vec2 wind = vec2(uTime * 0.0045, uTime * 0.0017);
  vec2 warp = vec2(fbm(cp * 0.8 + 3.1), fbm(cp * 0.8 - 1.7));
  float base = fbm(cp * 0.42 + wind + 0.7 * warp);
  float detail = fbm(cp * 2.1 + wind * 2.3 + 11.0);
  float cover = smoothstep(0.44, 0.70, base + 0.16 * (detail - 0.5));
  float density = clamp(cover * (0.7 + 0.5 * detail), 0.0, 1.0);
  float thin = cover * (1.0 - cover) * 4.0;

  // Shade is what reaches the underside: city glow at night, skylight by day.
  vec3 shade = uCloudShade * (0.72 + 0.5 * detail) * mix(1.2, 0.72, smoothstep(0.0, 0.5, h));
  // Direct light: diffuse on the body, strongly forward-scattered at thin edges.
  vec3 direct = uCloudLit * (
    uCloudDiffuse * (0.75 - 0.5 * density) * (0.6 + 0.4 * detail)
    + 0.10 * pow(m, 6.0)
    + 0.9 * pow(m, 90.0) * (0.25 + thin));
  vec3 cloud = shade + direct;

  // High cirrus: faint streaks picked out by the direct light.
  float cirrus = smoothstep(0.52, 0.82, fbm(vec2(cp.x * 0.35 + cp.y * 0.2, cp.y * 1.3) + wind * 0.6 + 40.0));
  sky += (uCloudShade * 0.45 + uCloudLit * uCloudDiffuse * 0.35) * cirrus * 0.35 * (0.5 + 1.5 * pow(m, 4.0));

  float amount = density * smoothstep(0.0, 0.11, h) * 0.94;
  // Alpha is how much of a disc or star behind the cloud still shows.
  float through = (1.0 - amount) * (1.0 - cirrus * 0.3) + amount * (1.0 - density) * 0.25;
  gl_FragColor = vec4(mix(sky, cloud, amount), through);
}
`;

const domeVertex = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0);
  ${BACKGROUND_DEPTH_GLSL}
}
`;

const domeFragment = /* glsl */ `
uniform float uTime;
uniform sampler2D uPanorama;
uniform vec3 uMoonDir;
uniform vec3 uSunDisc;
uniform float uNightSky;
varying vec3 vDir;
${HASH_GLSL}
${ATMOSPHERE_GLSL}

const float MOON_RADIUS = 0.0075;
const float SUN_RADIUS = 0.0085;

void main() {
  vec3 dir = normalize(vDir);
  float h = dir.y;
  // The original horizon blend is exactly the horizon gradient below this point.
  // Return before sampling the cloud panorama or evaluating the night sky.
  if (h <= -0.01) {
    gl_FragColor = vec4(skyGradient(vec3(dir.x, 0.0, dir.z)), 1.0);
    return;
  }
  vec2 uv = vec2(atan(dir.z, dir.x) / 6.2831853 + 0.5, sqrt(clamp(h, 0.0, 1.0)));
  // Explicit LOD: the azimuth jumps at the seam, which would break implicit derivatives.
  vec4 baked = textureLod(uPanorama, uv, 0.0);

  // City glow drowns all but the brightest stars, and only well above the horizon.
  vec3 stars = vec3(0.0);
  if (uNightSky > 0.0 && h > 0.10) {
    vec3 p = dir * 210.0;
    vec3 cell = floor(p);
    float r = hash21(cell.xy + cell.z * 17.13);
    float starShape = 1.0 - smoothstep(0.0, 0.3, length(fract(p) - 0.5));
    float twinkle = 0.75 + 0.25 * sin(uTime * (1.0 + r * 30.0) + r * 100.0);
    vec3 starTint = mix(vec3(1.0, 0.86, 0.72), vec3(0.75, 0.85, 1.0), hash11(r * 917.0));
    stars = starTint * step(0.9972, r) * starShape * twinkle * 0.42 * smoothstep(0.10, 0.55, h);
  }

  // Moon: maria, limb darkening, and the warm cast of a low moon seen through haze.
  float mm = dot(dir, uMoonDir);
  float moonAngle = acos(clamp(mm, -1.0, 1.0));
  vec3 mx = normalize(cross(uMoonDir, vec3(0.0, 1.0, 0.0)));
  vec3 my = cross(mx, uMoonDir);
  vec2 mp = vec2(dot(dir, mx), dot(dir, my)) / MOON_RADIUS;
  float mpLength2 = dot(mp, mp);
  vec3 moon = vec3(0.0);
  if (mm > 0.0 && mpLength2 < 1.0) {
    float limb = sqrt(max(1.0 - mpLength2, 0.0));
    float maria = smoothstep(0.38, 0.62, fbm(mp * 1.7 + 4.3));
    float moonDisc = 1.0 - smoothstep(0.93, 1.0, sqrt(mpLength2));
    moon = vec3(1.0, 0.90, 0.74) * moonDisc * (0.5 + 0.5 * limb) * mix(0.55, 1.0, maria) * 1.55;
  }
  vec3 moonHalo = vec3(0.42, 0.46, 0.56) * (0.015 / (1.0 + pow(moonAngle / 0.04, 2.0)) + 0.004 * exp(-moonAngle * 5.0));

  vec3 sun = vec3(0.0);
  if (dot(uSunDisc, uSunDisc) > 0.0) {
    float sunAngle = acos(clamp(dot(dir, uSunDir), -1.0, 1.0));
    sun = uSunDisc * (1.0 - smoothstep(SUN_RADIUS * 0.85, SUN_RADIUS, sunAngle));
  }

  vec3 color = baked.rgb + moonHalo * uNightSky
    + ((stars + moon) * uNightSky + sun) * baked.a;

  gl_FragColor = vec4(color, 1.0);
}
`;

export class Sky {
  readonly dome: THREE.Mesh;
  private readonly panorama: THREE.WebGLRenderTarget;
  private readonly bakeScene = new THREE.Scene();
  private readonly bakeCamera = new THREE.Camera();
  private frame = 0;

  constructor(uniforms: SharedUniforms) {
    this.panorama = new THREE.WebGLRenderTarget(PANORAMA_WIDTH, PANORAMA_HEIGHT, {
      type: THREE.HalfFloatType,
      depthBuffer: false,
      wrapS: THREE.RepeatWrapping,
      wrapT: THREE.ClampToEdgeWrapping,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
    });

    const bakeQuad = new THREE.Mesh(
      new THREE.PlaneGeometry(2, 2),
      new THREE.ShaderMaterial({
        vertexShader: bakeVertex,
        fragmentShader: bakeFragment,
        uniforms,
        depthTest: false,
        depthWrite: false,
      }),
    );
    bakeQuad.frustumCulled = false;
    this.bakeScene.add(bakeQuad);

    this.dome = new THREE.Mesh(
      new THREE.SphereGeometry(1000, 48, 24),
      new THREE.ShaderMaterial({
        vertexShader: domeVertex,
        fragmentShader: domeFragment,
        uniforms: {
          ...uniforms,
          uPanorama: { value: this.panorama.texture },
          uMoonDir: { value: MOON_DIRECTION },
        },
        side: THREE.BackSide,
        depthFunc: THREE.LessEqualDepth,
        depthWrite: false,
      }),
    );
    this.dome.frustumCulled = false;
    this.dome.renderOrder = BACKGROUND_ORDER.sky;
  }

  /** Refreshes the cloud panorama when it is due. Call once per frame. */
  update(renderer: THREE.WebGLRenderer, force = false): void {
    if (force) this.frame = 0;
    const frame = this.frame++;
    // After the initial bake, use odd frames between the water reflection passes.
    if (frame !== 0 && frame % BAKE_INTERVAL !== BAKE_INTERVAL - 1) return;
    renderer.setRenderTarget(this.panorama);
    renderer.render(this.bakeScene, this.bakeCamera);
    renderer.setRenderTarget(null);
  }
}
