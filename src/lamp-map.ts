/**
 * @file Generation side of the lamp map: a HalfFloat render target over a square window
 * 1 km ahead of the camera, redrawn at night when the window moves by an eighth of its span.
 * Red holds street-lamp pool luminance from the `LAMP_MAP` road materials; green holds
 * Gaussian sign splats. Consumers sample it through `LAMP_GLSL` in `lamp-light.ts`, whose
 * uv convention the overhead camera here reproduces (u along +x, v along -z).
 */
import * as THREE from 'three';
import type { SharedUniforms } from './environment.ts';
import { roadLampMaterial, roadSurfaces } from './ground/roads.ts';
import { type NeonSignSite, neonSites } from './neon-sites.ts';
import type { TierSettings } from './quality.ts';

/** Distance in metres from the camera to the window centre along the horizontal view. */
export const LAMP_LEAD = 1000;
/** Below this horizontal view length the window centres on the camera. */
export const LAMP_MIN_FORWARD = 0.05;
/** Share of the span the snapped centre must move before a redraw. */
export const LAMP_REDRAW_SHARE = 1 / 8;
/** Seconds `uLampFade` takes to ramp between 0 and 1. */
export const LAMP_FADE_SECONDS = 2;
/** Sign splat radius, its shift towards the road and the height giving full strength, in metres. */
export const SIGN_RADIUS = 15;
export const SIGN_OFFSET = 4;
export const SIGN_FULL_HEIGHT = 35;
export const SIGN_MIN = 0.3;
/** Target ratio of street-map red to lamp-map pool, scaled into `calib`. */
export const CALIB_SCALE = 0.4;
/** Altitude of the overhead camera; the far plane reaches twice as far. */
const CAMERA_HEIGHT = 1000;

export type Point = readonly [number, number];

export function snapToTexel(value: number, texel: number): number {
  return Math.round(value / texel) * texel;
}

/** Snapped window centre for a camera at (x, z) with view direction (dx, ·, dz). */
export function lampCenter(x: number, z: number, dx: number, dz: number, texel: number): Point {
  const forward = Math.hypot(dx, dz);
  if (forward >= LAMP_MIN_FORWARD) {
    x += (dx / forward) * LAMP_LEAD;
    z += (dz / forward) * LAMP_LEAD;
  }
  return [snapToTexel(x, texel), snapToTexel(z, texel)];
}

export function needsRedraw(drawn: Point | null, next: Point, span: number): boolean {
  return (
    drawn === null || Math.hypot(next[0] - drawn[0], next[1] - drawn[1]) >= span * LAMP_REDRAW_SHARE
  );
}

export function stepFade(fade: number, on: boolean, dt: number): number {
  const step = dt / LAMP_FADE_SECONDS;
  return on ? Math.min(1, fade + step) : Math.max(0, fade - step);
}

export interface LampFrame {
  /** Whether the map must be redrawn around `next` this frame. */
  redraw: boolean;
  fade: number;
  /** The w component of `uLampWindow`. */
  enabled: boolean;
}

/**
 * One frame of the window rule: update only at night, ramp the fade towards 1 once a map
 * exists and back to 0 by day, and stay disabled before the first draw or once faded out.
 */
export function planLampFrame(
  drawn: Point | null,
  fade: number,
  night: boolean,
  next: Point,
  span: number,
  dt: number,
): LampFrame {
  const redraw = night && needsRedraw(drawn, next, span);
  const hasMap = drawn !== null || redraw;
  const nextFade = stepFade(fade, night && hasMap, dt);
  return { redraw, fade: nextFade, enabled: hasMap && nextFade > 0 };
}

/** Unit normal of a passer-by's left-to-right wall path, pointing to the road side. */
export function roadSideNormal(path: readonly (readonly [number, number])[]): Point {
  const [[x1, z1], [x2, z2]] = path;
  const length = Math.hypot(x2 - x1, z2 - z1);
  return [-(z2 - z1) / length, (x2 - x1) / length];
}

/** Centre and strength of the splat for one sign site. */
export function signSplat(site: NeonSignSite): { x: number; z: number; intensity: number } {
  const [[x1, z1], [x2, z2]] = site.path;
  const [nx, nz] = roadSideNormal(site.path);
  return {
    x: (x1 + x2) / 2 + nx * SIGN_OFFSET,
    z: (z1 + z2) / 2 + nz * SIGN_OFFSET,
    intensity: THREE.MathUtils.clamp(site.height / SIGN_FULL_HEIGHT, SIGN_MIN, 1),
  };
}

export interface DrawRange {
  start: number;
  count: number;
}

/** Saves each geometry's draw range, as left by the frustum culler, and opens it fully. */
export function openDrawRanges(geometries: readonly THREE.BufferGeometry[]): DrawRange[] {
  return geometries.map((geometry) => {
    const saved = { ...geometry.drawRange };
    geometry.setDrawRange(0, Infinity);
    return saved;
  });
}

export function restoreDrawRanges(
  geometries: readonly THREE.BufferGeometry[],
  saved: readonly DrawRange[],
): void {
  geometries.forEach((geometry, i) => {
    geometry.setDrawRange(saved[i].start, saved[i].count);
  });
}

/** Level of the 1×1 mip of a square target of side `size`. */
export function smallestMipLevel(size: number): number {
  return Math.round(Math.log2(size));
}

/**
 * Mean red (0..1) of an RGBA8 street-map image over the square window, counting the part
 * of the window outside `bounds` (minX, minZ, maxX, maxZ) as zero. Row 0 is the minimum-z edge.
 */
export function streetMean(
  pixels: ArrayLike<number>,
  width: number,
  height: number,
  bounds: readonly number[],
  center: Point,
  half: number,
): number {
  const [minX, minZ, maxX, maxZ] = bounds;
  const sx = width / (maxX - minX);
  const sz = height / (maxZ - minZ);
  const i0 = Math.max(0, Math.ceil((center[0] - half - minX) * sx - 0.5));
  const i1 = Math.min(width - 1, Math.floor((center[0] + half - minX) * sx - 0.5));
  const j0 = Math.max(0, Math.ceil((center[1] - half - minZ) * sz - 0.5));
  const j1 = Math.min(height - 1, Math.floor((center[1] + half - minZ) * sz - 0.5));
  let sum = 0;
  for (let j = j0; j <= j1; j++) {
    for (let i = i0; i <= i1; i++) sum += pixels[(j * width + i) * 4];
  }
  return sum / 255 / (2 * half * sx * (2 * half * sz));
}

export function calibration(street: number, pool: number): number | null {
  return pool > 0 ? (CALIB_SCALE * street) / pool : null;
}

/** Overhead orthographic camera for a window of `span` metres; screen up is -z. */
export function createLampCamera(span: number): THREE.OrthographicCamera {
  const half = span / 2;
  const camera = new THREE.OrthographicCamera(-half, half, half, -half, 1, 2 * CAMERA_HEIGHT);
  camera.up.set(0, 0, -1);
  return camera;
}

export function placeLampCamera(camera: THREE.OrthographicCamera, center: Point): void {
  camera.position.set(center[0], CAMERA_HEIGHT, center[1]);
  camera.lookAt(center[0], 0, center[1]);
  camera.updateMatrixWorld();
}

function buildSignSplats(): THREE.Mesh {
  const positions: number[] = [];
  const splats: number[] = [];
  const indices: number[] = [];
  for (const site of neonSites) {
    const { x, z, intensity } = signSplat(site);
    const base = positions.length / 3;
    for (const [u, v] of [
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1],
    ]) {
      positions.push(x + u * SIGN_RADIUS, 0, z + v * SIGN_RADIUS);
      splats.push(u, v, intensity);
    }
    indices.push(base, base + 1, base + 2, base + 2, base + 1, base + 3);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('aSplat', new THREE.Float32BufferAttribute(splats, 3));
  geometry.setIndex(indices);
  const mesh = new THREE.Mesh(
    geometry,
    new THREE.ShaderMaterial({
      vertexShader: /* glsl */ `
        attribute vec3 aSplat;
        varying vec3 vSplat;
        void main() {
          vSplat = aSplat;
          gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0);
        }
      `,
      // A Gaussian with sigma = radius / 3, cut at the radius.
      fragmentShader: /* glsl */ `
        varying vec3 vSplat;
        void main() {
          float q2 = dot(vSplat.xy, vSplat.xy);
          if (q2 >= 1.0) discard;
          gl_FragColor = vec4(0.0, vSplat.z * exp(-4.5 * q2), 0.0, 0.0);
        }
      `,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
      depthTest: false,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  mesh.frustumCulled = false;
  return mesh;
}

export interface LampMapStats {
  redraws: number;
  center: Point | null;
  enabled: boolean;
  /** CPU milliseconds spent submitting the last redraw. */
  lastCost: number;
  /** `CALIB_SCALE * M_street / M_pool` over the current window; null before the first draw. */
  calib: number | null;
}

/** The lamp map render target, its scene and the per-frame window rule. */
export class LampMap {
  readonly target: THREE.WebGLRenderTarget;
  private readonly scene = new THREE.Scene();
  private readonly camera: THREE.OrthographicCamera;
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly size: number;
  private readonly span: number;
  private center: Point | null = null;
  private fade = 0;
  private enabled = false;
  private redraws = 0;
  private lastCost = 0;
  private readonly eye = new THREE.Vector3();
  private readonly direction = new THREE.Vector3();
  private readonly clearColor = new THREE.Color();
  private readonly pixel = new Float32Array(4);
  private readonly uniforms: SharedUniforms;

  /** `roads` is the group from `buildRoads`, built in world coordinates. */
  constructor(
    roads: THREE.Object3D,
    uniforms: SharedUniforms,
    settings: Pick<TierSettings, 'lampSize' | 'lampSpan'>,
  ) {
    this.uniforms = uniforms;
    this.size = settings.lampSize;
    this.span = settings.lampSpan;
    this.target = new THREE.WebGLRenderTarget(this.size, this.size, {
      type: THREE.HalfFloatType,
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearMipmapLinearFilter,
      magFilter: THREE.LinearFilter,
      generateMipmaps: true,
      depthBuffer: false,
    });
    this.camera = createLampCamera(this.span);
    for (const mesh of roadSurfaces(roads)) {
      const material = roadLampMaterial(mesh);
      if (!material) continue;
      const lamp = new THREE.Mesh(mesh.geometry, material);
      lamp.frustumCulled = false;
      this.scene.add(lamp);
      this.geometries.push(mesh.geometry);
    }
    this.scene.add(buildSignSplats());
    uniforms.uLampMap.value = this.target.texture;
  }

  /** Compiles the lamp programs with the target bound, since program keys depend on it. */
  warm(renderer: THREE.WebGLRenderer): Promise<THREE.Object3D> {
    const previous = renderer.getRenderTarget();
    const face = renderer.getActiveCubeFace();
    const level = renderer.getActiveMipmapLevel();
    renderer.setRenderTarget(this.target);
    try {
      return renderer.compileAsync(this.scene, this.camera);
    } finally {
      renderer.setRenderTarget(previous, face, level);
    }
  }

  /** Applies the window rule for this frame and redraws when it asks to. */
  update(renderer: THREE.WebGLRenderer, view: THREE.Camera, dt: number): void {
    view.getWorldPosition(this.eye);
    view.getWorldDirection(this.direction);
    const next = lampCenter(
      this.eye.x,
      this.eye.z,
      this.direction.x,
      this.direction.z,
      this.span / this.size,
    );
    const frame = planLampFrame(
      this.center,
      this.fade,
      this.uniforms.uLights.value > 0,
      next,
      this.span,
      dt,
    );
    if (frame.redraw) this.draw(renderer, next);
    this.fade = frame.fade;
    this.enabled = frame.enabled;
    this.uniforms.uLampFade.value = this.fade;
    const lampWindow = this.uniforms.uLampWindow.value;
    if (this.center) lampWindow.set(this.center[0], this.center[1], this.span / 2, +this.enabled);
    else lampWindow.set(0, 0, 0, 0);
  }

  /** Probe values; `calib` reads the GPU back, so call it only on demand. */
  stats(renderer: THREE.WebGLRenderer): LampMapStats {
    return {
      redraws: this.redraws,
      center: this.center,
      enabled: this.enabled,
      lastCost: this.lastCost,
      calib: this.calibrate(renderer),
    };
  }

  private draw(renderer: THREE.WebGLRenderer, center: Point): void {
    const start = performance.now();
    placeLampCamera(this.camera, center);
    const previous = renderer.getRenderTarget();
    const face = renderer.getActiveCubeFace();
    const level = renderer.getActiveMipmapLevel();
    const autoClear = renderer.autoClear;
    renderer.getClearColor(this.clearColor);
    const clearAlpha = renderer.getClearAlpha();
    const saved = openDrawRanges(this.geometries);
    try {
      renderer.autoClear = false;
      renderer.setClearColor(0x000000, 0);
      renderer.setRenderTarget(this.target);
      renderer.clear(true, false, false);
      renderer.render(this.scene, this.camera);
    } finally {
      restoreDrawRanges(this.geometries, saved);
      renderer.setRenderTarget(previous, face, level);
      renderer.setClearColor(this.clearColor, clearAlpha);
      renderer.autoClear = autoClear;
    }
    this.center = center;
    this.redraws++;
    this.lastCost = performance.now() - start;
  }

  private calibrate(renderer: THREE.WebGLRenderer): number | null {
    if (!this.center) return null;
    const street = this.streetMean(this.center);
    return street === null ? null : calibration(street, this.meanPool(renderer));
  }

  /** Mean pool over the window: the 1×1 mip, read as RGBA/FLOAT through a mip-level binding. */
  private meanPool(renderer: THREE.WebGLRenderer): number {
    const gl = renderer.getContext();
    const previous = renderer.getRenderTarget();
    const face = renderer.getActiveCubeFace();
    const level = renderer.getActiveMipmapLevel();
    try {
      renderer.setRenderTarget(this.target, 0, smallestMipLevel(this.size));
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.FLOAT, this.pixel);
    } finally {
      renderer.setRenderTarget(previous, face, level);
    }
    return this.pixel[0];
  }

  private streetMean(center: Point): number | null {
    const canvas = this.uniforms.uStreetMap.value?.image as HTMLCanvasElement | undefined;
    const context = canvas?.getContext?.('2d');
    if (!canvas || !context) return null;
    const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
    const b = this.uniforms.uStreetBounds.value;
    return streetMean(
      data,
      canvas.width,
      canvas.height,
      [b.x, b.y, b.z, b.w],
      center,
      this.span / 2,
    );
  }
}
