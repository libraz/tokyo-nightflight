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
/** Stable night clouds drift slowly enough to reuse a bake for several frames. */
const NIGHT_BAKE_SECONDS = 0.15;
/** Extra columns on either side for camera motion between bakes. */
const PANORAMA_GUARD = 32;
/** Extra rows around the highest visible sky pixel. */
const PANORAMA_VERTICAL_GUARD = 10;
const COLUMNS_PER_RADIAN = PANORAMA_WIDTH / (2 * Math.PI);
const DOME_COLUMNS = 48;
const DOME_ROWS = 24;
/** North pole through the first latitude band below the horizon. */
const DOME_GROUND_INDEX_COUNT = DOME_COLUMNS * 3 + (DOME_ROWS / 2) * DOME_COLUMNS * 6;
const GROUND_DISC_GUARD = 250;
const HORIZON_BAND_ANGLE = Math.PI / DOME_ROWS;
const IDENTITY_MATRIX = new THREE.Matrix4();

const PANORAMA_DIRECTION_GLSL = /* glsl */ `
vec3 panoramaDirection(vec2 uv) {
  float h = uv.y * uv.y;
  float azimuth = (uv.x - 0.5) * 6.2831853;
  float planar = sqrt(max(1.0 - h * h, 0.0));
  return vec3(cos(azimuth) * planar, h, sin(azimuth) * planar);
}
vec2 cloudPosition(vec3 dir) {
  return dir.xz / (dir.y + 0.09);
}
vec2 cloudWarp(vec2 cp) {
  return vec2(fbm(cp * 0.8 + 3.1), fbm(cp * 0.8 - 1.7));
}
`;

/** Panorama rows follow sqrt(sin(altitude)) to spend resolution near the horizon. */
const bakeVertex = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const warpFragment = /* glsl */ `
varying vec2 vUv;
${HASH_GLSL}
${PANORAMA_DIRECTION_GLSL}

void main() {
  vec3 dir = panoramaDirection(vUv);
  vec2 cp = cloudPosition(dir);
  vec2 warp = cloudWarp(cp);
  gl_FragColor = vec4(warp, 0.0, 1.0);
}
`;

const bakeFragment = /* glsl */ `
uniform float uTime;
uniform vec3 uCloudShade;
uniform vec3 uCloudLit;
uniform float uCloudDiffuse;
uniform sampler2D uCloudWarp;
uniform bool uUseCloudWarp;
varying vec2 vUv;
${HASH_GLSL}
${ATMOSPHERE_GLSL}
${PANORAMA_DIRECTION_GLSL}

void main() {
  vec3 dir = panoramaDirection(vUv);
  float h = dir.y;
  float m = max(dot(dir, uKeyDir), 0.0);

  vec3 sky = skyGradient(dir);

  // Low broken cloud on a plane above the camera, flattened toward the horizon.
  vec2 cp = cloudPosition(dir);
  vec2 wind = vec2(uTime * 0.0045, uTime * 0.0017);
  vec2 warp = uUseCloudWarp
    ? texelFetch(uCloudWarp, ivec2(gl_FragCoord.xy), 0).rg
    : cloudWarp(cp);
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

  vec3 stars = vec3(0.0);
  vec3 moon = vec3(0.0);
  vec3 moonHalo = vec3(0.0);
  if (uNightSky > 0.0) {
    // City glow drowns all but the brightest stars, and only well above the horizon.
    if (h > 0.10) {
      vec3 p = dir * 210.0;
      vec3 cell = floor(p);
      float r = hash21(cell.xy + cell.z * 17.13);
      if (r >= 0.9972) {
        float starShape = 1.0 - smoothstep(0.0, 0.3, length(fract(p) - 0.5));
        float twinkle = 0.75 + 0.25 * sin(uTime * (1.0 + r * 30.0) + r * 100.0);
        vec3 starTint = mix(vec3(1.0, 0.86, 0.72), vec3(0.75, 0.85, 1.0), hash11(r * 917.0));
        stars = starTint * starShape * twinkle * 0.42 * smoothstep(0.10, 0.55, h);
      }
    }

    // Moon: maria, limb darkening, and the warm cast of a low moon seen through haze.
    float mm = dot(dir, uMoonDir);
    float moonAngle = acos(clamp(mm, -1.0, 1.0));
    vec3 mx = normalize(cross(uMoonDir, vec3(0.0, 1.0, 0.0)));
    vec3 my = cross(mx, uMoonDir);
    vec2 mp = vec2(dot(dir, mx), dot(dir, my)) / MOON_RADIUS;
    float mpLength2 = dot(mp, mp);
    if (mm > 0.0 && mpLength2 < 1.0) {
      float limb = sqrt(max(1.0 - mpLength2, 0.0));
      float maria = smoothstep(0.38, 0.62, fbm(mp * 1.7 + 4.3));
      float moonDisc = 1.0 - smoothstep(0.93, 1.0, sqrt(mpLength2));
      moon = vec3(1.0, 0.90, 0.74) * moonDisc * (0.5 + 0.5 * limb) * mix(0.55, 1.0, maria) * 1.55;
    }
    moonHalo = vec3(0.42, 0.46, 0.56) * (0.015 / (1.0 + pow(moonAngle / 0.04, 2.0)) + 0.004 * exp(-moonAngle * 5.0));
  }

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
  private readonly uniforms: SharedUniforms;
  private ground: THREE.Mesh | null = null;
  private groundInradius = 0;
  private readonly panorama: THREE.WebGLRenderTarget;
  private readonly bakeScene = new THREE.Scene();
  private readonly bakeCamera = new THREE.Camera();
  // The two warp fields are fixed in panorama space. Only the later noise layers drift.
  private readonly warpTarget = new THREE.WebGLRenderTarget(PANORAMA_WIDTH, PANORAMA_HEIGHT, {
    format: THREE.RGFormat,
    type: THREE.FloatType,
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
    depthBuffer: false,
  });
  private readonly warpQuad: THREE.Mesh;
  private readonly cloudWarp = { value: null as THREE.Texture | null };
  private readonly useCloudWarp = { value: false };
  private warpCanvas: HTMLCanvasElement | null = null;
  private frame = 0;
  private lastBakeFrame = Number.NaN;
  private lastBakeTime = Number.NaN;
  private wasFullNight = false;
  private bakedCentre = 0;
  private bakedHalfWidth = 0;
  private bakedHeight = 0;

  private readonly handleContextRestored = (): void => {
    this.warpCanvas = null;
    this.frame = 0;
    this.lastBakeFrame = Number.NaN;
    this.lastBakeTime = Number.NaN;
    this.bakedHalfWidth = 0;
    this.bakedHeight = 0;
  };

  constructor(uniforms: SharedUniforms) {
    this.uniforms = uniforms;
    this.panorama = new THREE.WebGLRenderTarget(PANORAMA_WIDTH, PANORAMA_HEIGHT, {
      type: THREE.HalfFloatType,
      depthBuffer: false,
      wrapS: THREE.RepeatWrapping,
      wrapT: THREE.ClampToEdgeWrapping,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
    });

    this.panorama.scissorTest = true;

    const bakeQuad = new THREE.Mesh(
      new THREE.PlaneGeometry(2, 2),
      new THREE.ShaderMaterial({
        vertexShader: bakeVertex,
        fragmentShader: bakeFragment,
        uniforms: {
          ...uniforms,
          uCloudWarp: this.cloudWarp,
          uUseCloudWarp: this.useCloudWarp,
        },
        depthTest: false,
        depthWrite: false,
      }),
    );
    bakeQuad.frustumCulled = false;
    this.bakeScene.add(bakeQuad);

    this.warpQuad = new THREE.Mesh(
      bakeQuad.geometry,
      new THREE.ShaderMaterial({
        vertexShader: bakeVertex,
        fragmentShader: warpFragment,
        depthTest: false,
        depthWrite: false,
      }),
    );
    this.warpQuad.frustumCulled = false;

    this.dome = new THREE.Mesh(
      new THREE.SphereGeometry(1000, DOME_COLUMNS, DOME_ROWS),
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
    this.dome.onBeforeRender = (_renderer, _scene, camera) => {
      const ground = this.ground;
      let canUseGround = false;
      if (
        ground?.visible &&
        // The wireframe view draws meshes as line segments for a frame.
        ground.isMesh &&
        !Array.isArray(ground.material) &&
        ground.material.visible &&
        ground.material.colorWrite &&
        !('wireframe' in ground.material && ground.material.wireframe) &&
        !ground.material.transparent &&
        ground.material.opacity >= 1 &&
        ground.material.alphaTest === 0 &&
        !ground.material.alphaHash &&
        !ground.material.alphaToCoverage &&
        ground.material.blending === THREE.NormalBlending &&
        ground.material.side !== THREE.BackSide &&
        ground.geometry.groups.length === 0 &&
        ground.geometry.drawRange.start === 0 &&
        ground.geometry.drawRange.count >=
          (ground.geometry.index?.count ?? ground.geometry.getAttribute('position').count) &&
        camera.layers.test(ground.layers)
      ) {
        const world = camera.matrixWorld.elements;
        const radialDistance = Math.hypot(world[12], world[14]);
        const cameraHeight = world[13];
        canUseGround =
          ground.matrixWorld.equals(IDENTITY_MATRIX) &&
          camera instanceof THREE.PerspectiveCamera &&
          cameraHeight > camera.near &&
          radialDistance + cameraHeight / Math.tan(HORIZON_BAND_ANGLE) <
            this.groundInradius - GROUND_DISC_GUARD;
      }
      this.dome.geometry.setDrawRange(
        0,
        canUseGround ? DOME_GROUND_INDEX_COUNT : (this.dome.geometry.index?.count ?? Infinity),
      );
    };
  }

  /** Sets the opaque, circular ground that covers the lower sky at the horizon. */
  setGround(ground: THREE.Mesh | null): void {
    this.ground = ground;
    this.groundInradius = 0;
    if (ground?.geometry.type !== 'CircleGeometry') return;
    const { radius, segments, thetaLength } = (ground.geometry as THREE.CircleGeometry).parameters;
    if (
      !Number.isFinite(radius) ||
      !Number.isInteger(segments) ||
      segments < 3 ||
      Math.abs(thetaLength - Math.PI * 2) > 1e-6
    )
      return;
    const position = ground.geometry.getAttribute('position');
    for (let i = 0; i < position.count; i++) {
      if (Math.abs(position.getY(i)) > 1e-4) return;
    }
    this.groundInradius = radius * Math.cos(Math.PI / segments);
  }

  /** Refreshes the cloud panorama when it is due. Call once per frame. */
  update(renderer: THREE.WebGLRenderer, force = false, camera?: THREE.PerspectiveCamera): void {
    if (force) this.frame = 0;
    const frame = this.frame++;
    const time = this.uniforms.uTime.value;
    const fullNight = this.uniforms.uNightSky.value === 1;
    const transitioned = fullNight !== this.wasFullNight;
    this.wasFullNight = fullNight;
    const scheduled =
      frame === 0 ||
      transitioned ||
      (fullNight
        ? frame - this.lastBakeFrame >= BAKE_INTERVAL &&
          time - this.lastBakeTime >= NIGHT_BAKE_SECONDS
        : frame % BAKE_INTERVAL === BAKE_INTERVAL - 1);
    let centre = 0;
    let halfWidth = PANORAMA_WIDTH / 2;
    let neededHeight = PANORAMA_HEIGHT;
    const projection = camera?.projectionMatrix.elements;
    if (camera && projection && projection[8] === 0 && projection[9] === 0) {
      // Bound the camera frustum by the horizontal angles of its four corners.
      // Mirroring the camera flips Y but keeps the same azimuth and absolute elevation.
      const matrix = camera.matrixWorld.elements;
      const tanX = Math.abs(1 / projection[0]);
      const tanY = Math.abs(1 / projection[5]);
      const forwardX = -matrix[8];
      const forwardZ = -matrix[10];
      const forwardLength = Math.hypot(forwardX, forwardZ);
      if (forwardLength > 1e-6 && Number.isFinite(tanX) && Number.isFinite(tanY)) {
        const azimuth = Math.atan2(forwardZ, forwardX);
        let maxAngle = 0;
        for (let xSign = -1; xSign <= 1; xSign += 2) {
          for (let ySign = -1; ySign <= 1; ySign += 2) {
            const rayX = forwardX + matrix[0] * xSign * tanX + matrix[4] * ySign * tanY;
            const rayZ = forwardZ + matrix[2] * xSign * tanX + matrix[6] * ySign * tanY;
            const dot = forwardX * rayX + forwardZ * rayZ;
            const cross = forwardX * rayZ - forwardZ * rayX;
            if (dot <= 0 || Math.hypot(rayX, rayZ) <= 1e-6) {
              maxAngle = Math.PI;
              break;
            }
            maxAngle = Math.max(maxAngle, Math.atan2(Math.abs(cross), dot));
          }
          if (maxAngle === Math.PI) break;
        }
        if (maxAngle < Math.PI) {
          centre = Math.round(PANORAMA_WIDTH / 2 + azimuth * COLUMNS_PER_RADIAN);
          // Account for rounding and linear filtering at the panorama seam.
          halfWidth = Math.ceil(maxAngle * COLUMNS_PER_RADIAN) + 2;

          // Bound the vertical component for every ray in the frustum. Horizontal
          // displacement only increases the ray length, so omitting it is safe.
          const b = Math.abs(matrix[9]) + Math.abs(matrix[1]) * tanX;
          const a = Math.abs(matrix[5]);
          const verticalSlope = b > 0 ? Math.min(tanY, a / b) : tanY;
          const maxAbsY = Math.min(1, (b + a * verticalSlope) / Math.hypot(1, verticalSlope));
          // Include the filtering footprint even when reusing a previous bake.
          neededHeight = Math.min(
            PANORAMA_HEIGHT,
            Math.ceil(Math.sqrt(maxAbsY) * PANORAMA_HEIGHT) + 2,
          );
        }
      }
    }

    if (!scheduled) {
      const distance = Math.abs(centre - this.bakedCentre);
      const horizontalCovered =
        this.bakedHalfWidth === PANORAMA_WIDTH / 2 ||
        Math.min(distance, PANORAMA_WIDTH - distance) + halfWidth <= this.bakedHalfWidth;
      if (horizontalCovered && neededHeight <= this.bakedHeight) return;
    }

    const previousTarget = renderer.getRenderTarget();
    try {
      if (this.warpCanvas !== renderer.domElement) this.prepareCloudWarp(renderer);
      const radius = Math.min(halfWidth + PANORAMA_GUARD, PANORAMA_WIDTH / 2);
      const width = 2 * radius;
      const height = Math.min(PANORAMA_HEIGHT, neededHeight + PANORAMA_VERTICAL_GUARD);
      // Keep the full viewport so the texel centres match the cached warp field.
      const start =
        width === PANORAMA_WIDTH ? 0 : (centre - radius + PANORAMA_WIDTH) % PANORAMA_WIDTH;
      const first = Math.min(width, PANORAMA_WIDTH - start);
      this.renderPanoramaSpan(renderer, start, first, height);
      if (first < width) this.renderPanoramaSpan(renderer, 0, width - first, height);
      this.bakedCentre = centre;
      this.bakedHalfWidth = radius;
      this.bakedHeight = height;
      this.lastBakeFrame = frame;
      this.lastBakeTime = time;
    } finally {
      renderer.setRenderTarget(previousTarget);
    }
  }

  private renderPanoramaSpan(
    renderer: THREE.WebGLRenderer,
    x: number,
    width: number,
    height: number,
  ): void {
    this.panorama.scissor.set(x, 0, width, height);
    renderer.setRenderTarget(this.panorama);
    renderer.render(this.bakeScene, this.bakeCamera);
  }

  private prepareCloudWarp(renderer: THREE.WebGLRenderer): void {
    const supported = renderer.extensions.has('EXT_color_buffer_float');
    if (supported) {
      renderer.setRenderTarget(this.warpTarget);
      renderer.render(this.warpQuad, this.bakeCamera);
    }
    this.cloudWarp.value = supported ? this.warpTarget.texture : null;
    this.useCloudWarp.value = supported;
    this.warpCanvas?.removeEventListener('webglcontextrestored', this.handleContextRestored);
    this.warpCanvas = renderer.domElement;
    this.warpCanvas.addEventListener('webglcontextrestored', this.handleContextRestored, {
      once: true,
    });
  }
}
