/**
 * @file Entry point: renderer, scene assembly, input and the frame loop.
 *
 * `?at=<0..1>` starts the flight part-way round the route, `?paused` holds it there,
 * `?time=day` starts in daylight and `?photos=on` starts with photo textures on in the
 * wards that have them (off by default; the menu switches them).
 * `?probe` holds the resolution scale at 1 and exposes `window.__nightflightProbe` for
 * `scripts/capture.ts`; `?quality=low|high` overrides the device's rendering tier.
 */
import * as THREE from 'three';
import { City, DESKTOP_TILE_BUDGET, HANDHELD_TILE_BUDGET } from './city.ts';
import { buildingFragment } from './city-shaders.ts';
import { touchFirst } from './device.ts';
import { createDietOffices } from './diet-offices.ts';
import { createUniforms, Environment } from './environment.ts';
import { createFerrisWheels } from './ferris-wheel.ts';
import { Flight } from './flight.ts';
import { attachGestures } from './gestures.ts';
import { createGround, type Ground } from './ground.ts';
import { Hud } from './hud.ts';
import { Imagery } from './imagery.ts';
import type { LampMapStats } from './lamp-map.ts';
import { createNationalDiet } from './national-diet.ts';
import { createNationalStadium } from './national-stadium.ts';
import { createPark } from './park.ts';
import { createPost, createSceneTarget } from './post.ts';
import { currentQuality, probeRequested } from './quality.ts';
import { Sky } from './sky.ts';
import { skytreeDemoMode } from './skytree-schedule.ts';
import { StartupSettlement } from './startup.ts';
import { createTokyoDome } from './tokyo-dome.ts';
import { createTokyoTower } from './tokyo-tower.ts';
import { MAIN_VIEW_LAYER } from './visibility.ts';
import { WireframeView } from './wireframe.ts';
import './style.css';

const FOV = 55;
const MAX_PIXEL_RATIO = 2;
/** Drawing-buffer pixels the frame may start with; large windows render below native. */
const PIXEL_BUDGET = touchFirst ? 1_200_000 : 3_000_000;
/** Resolution scale steps down while a second's median frame is slower than this. */
const SLOW_FRAME_MS = 1000 / 48;
const SCALE_STEP = 0.85;
/** A step down must shorten the median frame to at most this share to be kept. */
const STEP_GAIN = 0.93;
const MIN_SCALE = 0.5;
const LOOK_SENSITIVITY = 0.0035;
/** Buildings further than this are left out of the water's mirror image. */
const REFLECTED_CITY_RADIUS = 4500;
/** Seconds between GPU warm-up frames behind the opaque loading card. */
const STARTUP_RENDER_INTERVAL = 1 / 6;
/** Let slow or unavailable tile sources fall back to the best available view. */
const STARTUP_TIMEOUT = 45;
const STARTUP_STALL_SECONDS = 6;
const STARTUP_LIMIT = 90;
/** Frame costs the probe keeps for the capture harness. */
const PROBE_HISTORY = 4096;
/** Frames without a tile visibility change before the probe reports the view settled. */
const PROBE_QUIET_FRAMES = 60;
/** Frames with unchanged wireframe line memory before the probe reports it idle. */
const PROBE_WIREFRAME_FRAMES = 30;

const app = document.querySelector<HTMLElement>('#app');
if (!app) throw new Error('Missing #app container');

const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
app.append(renderer.domElement);
// Tiles drop their CPU copies after upload, so a restored context starts over from a reload.
renderer.domElement.addEventListener('webglcontextrestored', () => window.location.reload());

const camera = new THREE.PerspectiveCamera(FOV, window.innerWidth / window.innerHeight, 5, 90000);
camera.layers.enable(MAIN_VIEW_LAYER);
// The second view selects nearby tiles only. It is never rendered.
const previewCamera = new THREE.PerspectiveCamera(FOV, camera.aspect, camera.near, 4500);
const scene = new THREE.Scene();
const params = new URLSearchParams(window.location.search);
const skytreePreview = params.get('skytree');
const probing = probeRequested(window.location.search);

const uniforms = createUniforms();
const environment = new Environment(uniforms, params.get('time') === 'day');
const sky = new Sky(uniforms);
let photos = params.get('photos') === 'on';
const city = new City(
  camera,
  uniforms,
  photos,
  touchFirst ? HANDHELD_TILE_BUDGET : DESKTOP_TILE_BUDGET,
);
const landmarks = [
  createFerrisWheels(uniforms),
  createTokyoDome(uniforms),
  createTokyoTower(uniforms),
  createNationalDiet(uniforms),
  createDietOffices(uniforms),
  createNationalStadium(uniforms),
];
scene.add(sky.dome, city.group, ...landmarks);
/** Buildings, roads and vehicles; sky, ground, water and parks stay solid in wireframe. */
const wireframeRoots: THREE.Object3D[] = [city.group, ...landmarks];

let ground: Ground | null = null;
let imagery: Imagery | null = null;
let groundSettled = false;

const hiddenInMirror: THREE.Object3D[] = [];
function reflectionExclusions(): THREE.Object3D[] {
  if (ground) hiddenInMirror.push(ground.plane);
  if (imagery) hiddenInMirror.push(imagery.group);
  city.appendBeyond(camera.position, REFLECTED_CITY_RADIUS, hiddenInMirror);
  return hiddenInMirror;
}

// Park scenery can load independently of the road and reflection layers.
async function parkData(file: string, signal?: AbortSignal) {
  const response = await fetch(`${import.meta.env.BASE_URL}data/${file}.json`, { signal });
  if (!response.ok) throw new Error(`${file} HTTP ${response.status}`);
  return response.json();
}

Promise.all([
  parkData('parks'),
  parkData('park-relief', AbortSignal.timeout?.(4000)).catch(() => undefined),
])
  .then(([data, relief]) => scene.add(createPark(uniforms, { ...data, relief })))
  .catch((error) => console.warn('Park scenery unavailable', error));

createGround(uniforms)
  .then((loaded) => {
    ground = loaded;
    imagery = new Imagery(uniforms, loaded.detailBounds, renderer.capabilities.getMaxAnisotropy());
    scene.add(
      loaded.plane,
      imagery.group,
      loaded.water.group,
      loaded.roads,
      loaded.dayBridges,
      loaded.bridgeTruss,
      loaded.traffic,
      loaded.trains,
    );
    wireframeRoots.push(
      loaded.roads,
      loaded.dayBridges,
      loaded.bridgeTruss,
      loaded.traffic,
      loaded.trains,
    );
    sky.setGround(loaded.plane);
    loaded.lampMap.warm(renderer).catch((error) => console.warn('Lamp map warm-up failed', error));
    groundSettled = true;
    resize();
  })
  .catch((error) => {
    console.warn('Ground scenery unavailable', error);
    groundSettled = true;
  });

const post = createPost(renderer, scene, camera);
const flight = new Flight(Number(params.get('at') ?? 0) || 0);
flight.paused = params.has('paused');

function setDaytime(enabled: boolean): void {
  if (enabled !== environment.isDay) environment.toggle();
  hud.setDay(environment.isDay);
}
function togglePause(): void {
  flight.paused = !flight.paused;
  hud.setPaused(flight.paused);
}
let started = false;
let wireframe = false;
let renderedWireframe = false;
const wireframeView = new WireframeView();
function toggleWireframe(): void {
  wireframe = !wireframe;
  hud.setWireframe(wireframe);
}
function setPhotos(enabled: boolean): void {
  photos = enabled;
  city.setPhotos(enabled);
  hud.setPhotos(enabled);
}
const hud = new Hud(app, {
  start,
  setDaytime,
  togglePause,
  setWireframe: (enabled) => {
    wireframe = enabled;
  },
  setPhotos,
  adjustSpeed: (factor) => flight.adjustSpeed(factor),
});
hud.setDay(environment.isDay);
hud.setPaused(flight.paused);
hud.setPhotos(photos);

/** Share of the budgeted resolution in use; lowered when frames run slow. */
let scale = 1;
/** Median frame time before the last step down, while that step is still on trial. */
let trialMedian = 0;
/**
 * Set once a step down bought nothing: the frame is bound by the CPU, not by pixels.
 * The probe sets it from the start so measured frames keep scale 1.
 */
let scaleSettled = probing;

function resize(): void {
  const width = window.innerWidth;
  const height = window.innerHeight;
  const budgeted = Math.sqrt(PIXEL_BUDGET / (width * height));
  const pixelRatio = Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO, budgeted) * scale;
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
  previewCamera.aspect = camera.aspect;
  previewCamera.updateProjectionMatrix();
  renderer.setDrawingBufferSize(width, height, pixelRatio);
  renderer.domElement.style.width = `${width}px`;
  renderer.domElement.style.height = `${height}px`;
  post.setSize(width, height, pixelRatio);
  city.setAspect(camera);
  ground?.water.setSize(renderer.domElement.width, renderer.domElement.height);
  uniforms.uPixelScale.value =
    renderer.domElement.height / (2 * Math.tan(THREE.MathUtils.degToRad(FOV) / 2));
}
window.addEventListener('resize', resize);
resize();

const canvas = renderer.domElement;
// Handhelds keep the route's heading, so the look-ahead view already covers what comes next.
const freeLook = !touchFirst;
attachGestures(canvas, {
  look(dx, dy) {
    if (!freeLook) return;
    flight.yawOffset -= dx * LOOK_SENSITIVITY;
    flight.pitchOffset -= dy * LOOK_SENSITIVITY;
  },
  pinch: (ratio) => flight.adjustSpeed(ratio),
  reset() {
    flight.yawOffset = 0;
    flight.pitchOffset = 0;
  },
});
canvas.addEventListener(
  'wheel',
  (event) => {
    event.preventDefault();
    flight.adjustSpeed(Math.exp(-event.deltaY * 0.0015));
  },
  { passive: false },
);
window.addEventListener('keydown', (event) => {
  // The start screen's own button takes Space and Enter.
  if (!started) return;
  if (event.code === 'Space') {
    // A focused control answers Space itself.
    if (event.target instanceof HTMLButtonElement || event.target instanceof HTMLInputElement)
      return;
    event.preventDefault();
    togglePause();
  } else if (event.code === 'KeyH') {
    hud.toggle();
  } else if (event.code === 'KeyT') {
    setDaytime(!environment.isDay);
  } else if (
    event.code === 'KeyW' &&
    !event.repeat &&
    !event.altKey &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.shiftKey
  ) {
    toggleWireframe();
  } else if (
    event.code === 'KeyP' &&
    !event.repeat &&
    !event.altKey &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.shiftKey
  ) {
    setPhotos(!photos);
  }
});

const timer = new THREE.Timer();
timer.connect(document);
// Upload newly visible meshes with the same HDR shaders while the card covers
// the canvas. The full-size pipeline runs once initially and once with ground.
const warmTarget = createSceneTarget(4, 4);
let warmedGround: Ground | null | undefined;
let warmedVersion = -1;
let warmedChildren = -1;
let nextStartupRender = 0;
let revealed = false;
let sampleStart = 0;
const frameTimes: number[] = [];
const settlement = new StartupSettlement();
let lastTileChange = 0;
let startupVisibilityVersion = 0;
let startupPercent = 0;

type RevealCause = 'stable' | 'stalled' | 'limit';

/** Draw calls and triangles issued under one breakdown key. */
interface DrawTally {
  key: string;
  calls: number;
  triangles: number;
}

/** Per-frame measurements, parallel arrays oldest first. */
interface FrameSamples {
  costs: number[];
  submits: number[];
  calls: number[];
  triangles: number[];
}

/** Measurement hooks for `scripts/capture.ts`; installed only with `?probe`. */
function createProbe() {
  const costs: number[] = [];
  const submits: number[] = [];
  const calls: number[] = [];
  const triangles: number[] = [];
  // Count every render() of a frame (sky, mirror, scene, post), not just the last.
  renderer.info.autoReset = false;
  /** Draw calls of the frame being broken down, by render target, scene branch and object. */
  let tally: Map<string, DrawTally> | null = null;
  let tallyDone: ((rows: DrawTally[]) => void) | null = null;
  const drawDirect = renderer.renderBufferDirect.bind(renderer);
  renderer.renderBufferDirect = (cam, sceneArg, geometry, material, object, group) => {
    if (tally) {
      const key = drawKey(object);
      const row = tally.get(key) ?? { key, calls: 0, triangles: 0 };
      row.calls++;
      const index = geometry.index ?? geometry.getAttribute('position');
      const count = group ? group.count : Math.min(index?.count ?? 0, geometry.drawRange.count);
      const instances = (object as THREE.InstancedMesh).count ?? 1;
      if ((object as THREE.Mesh).isMesh) row.triangles += Math.floor(count / 3) * instances;
      tally.set(key, row);
    }
    drawDirect(cam, sceneArg, geometry, material, object, group);
  };
  const drawKey = (object: THREE.Object3D): string => {
    const target = renderer.getRenderTarget();
    const pass = target ? `${target.width}x${target.height}` : 'screen';
    let root = object;
    let named: THREE.Object3D | null = object.name ? object : null;
    while (root.parent && root.parent !== scene) {
      root = root.parent;
      if (!named && root.name) named = root;
    }
    const branch =
      root === city.group ? 'city' : root.name || `${root.type}#${scene.children.indexOf(root)}`;
    const material = (object as THREE.Mesh).material as THREE.Material | undefined;
    const label = named?.name || `${object.type}/${material?.type ?? '-'}`;
    return `${pass} | ${branch} | ${label}`;
  };
  const pixel = new Uint8Array(4);
  let frameCount = 0;
  let revealedBy: RevealCause | null = null;
  let visibility = -1;
  let quietFrames = 0;
  let held = -1;
  let heldFrames = 0;

  const api = {
    get ready(): boolean {
      return revealedBy === 'stable' && city.queuesIdle && quietFrames >= PROBE_QUIET_FRAMES;
    },
    get revealedBy(): RevealCause | null {
      return revealedBy;
    },
    /** Frames measured so far; lets the harness wait for a number of new frames. */
    get frameCount(): number {
      return frameCount;
    },
    get wireframeIdle(): boolean {
      return wireframe && renderedWireframe && heldFrames >= PROBE_WIREFRAME_FRAMES;
    },
    setPaused(on: boolean): void {
      flight.paused = on;
      hud.setPaused(on);
    },
    setWireframe(on: boolean): void {
      wireframe = on;
      hud.setWireframe(on);
    },
    /**
     * The last `n` frames, oldest first: cost to GPU completion and to the end of command
     * submission, in milliseconds, with draw calls and triangles across every pass.
     */
    frameSamples(n: number): FrameSamples {
      return {
        costs: costs.slice(-n),
        submits: submits.slice(-n),
        calls: calls.slice(-n),
        triangles: triangles.slice(-n),
      };
    },
    info() {
      const gl = renderer.getContext();
      const debug = gl.getExtension('WEBGL_debug_renderer_info');
      return {
        quality: currentQuality(),
        touchFirst,
        drawingBuffer: [canvas.width, canvas.height],
        scale,
        renderer: String(
          gl.getParameter(debug ? debug.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? '',
        ),
        chrome: navigator.userAgent.match(/Chrome\/[\d.]+/)?.[0] ?? navigator.userAgent,
      };
    },
    /** Share of on-screen building area, by projected bounding sphere, drawn from photos. */
    photoShare(): number | null {
      const frustum = new THREE.Frustum().setFromProjectionMatrix(
        new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
      );
      const sphere = new THREE.Sphere();
      const tanHalf = Math.tan(THREE.MathUtils.degToRad(FOV) / 2);
      let photo = 0;
      let total = 0;
      city.group.traverseVisible((object) => {
        const mesh = object as THREE.Mesh;
        const material = mesh.material as THREE.ShaderMaterial;
        if (!mesh.isMesh || material.fragmentShader !== buildingFragment) return;
        if (!mesh.geometry.boundingSphere) mesh.geometry.computeBoundingSphere();
        sphere.copy(mesh.geometry.boundingSphere as THREE.Sphere).applyMatrix4(mesh.matrixWorld);
        if (!frustum.intersectsSphere(sphere)) return;
        const distance = Math.max(sphere.center.distanceTo(camera.position), sphere.radius);
        const area = (sphere.radius / (distance * tanHalf)) ** 2;
        total += area;
        if ('USE_PHOTO' in material.defines) photo += area;
      });
      return total > 0 ? photo / total : null;
    },
    /** Compiles every material in the scene against the HDR scene target. */
    async compileAll(): Promise<void> {
      const target = createSceneTarget(4, 4);
      const previous = renderer.getRenderTarget();
      try {
        renderer.setRenderTarget(target);
        const pending = renderer.compileAsync(scene, camera);
        renderer.setRenderTarget(previous);
        await pending;
      } finally {
        renderer.setRenderTarget(previous);
        target.dispose();
      }
    },
    /** Draw calls of the next measured frame, grouped and sorted by count. */
    drawBreakdown(): Promise<DrawTally[]> {
      tally = new Map();
      return new Promise((resolve) => {
        tallyDone = resolve;
      });
    },
    lampMap(): LampMapStats | null {
      return ground ? ground.lampMap.stats(renderer) : null;
    },
  };
  (window as unknown as { __nightflightProbe: typeof api }).__nightflightProbe = api;

  return {
    revealed(cause: RevealCause): void {
      revealedBy = cause;
    },
    /** Starts a measured frame; returns its start time. */
    begin(): number {
      renderer.info.reset();
      return performance.now();
    },
    /** Records the cost of a frame begun at `start`, waiting for the GPU to finish it. */
    measure(start: number): void {
      const gl = renderer.getContext();
      submits.push(performance.now() - start);
      calls.push(renderer.info.render.calls);
      triangles.push(renderer.info.render.triangles);
      renderer.setRenderTarget(null);
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
      costs.push(performance.now() - start);
      if (tally && tallyDone) {
        tallyDone([...tally.values()].sort((a, b) => b.calls - a.calls));
        tally = null;
        tallyDone = null;
      }
      for (const history of [costs, submits, calls, triangles]) {
        if (history.length > PROBE_HISTORY) history.splice(0, history.length - PROBE_HISTORY);
      }
      frameCount++;
      quietFrames = city.visibilityVersion === visibility ? quietFrames + 1 : 0;
      visibility = city.visibilityVersion;
      heldFrames = wireframeView.heldBytes === held ? heldFrames + 1 : 0;
      held = wireframeView.heldBytes;
    },
  };
}
const probe = probing ? createProbe() : null;

/** Tile streaming and GPU warm-up begin only once the start screen is dismissed. */
function start(): void {
  if (started) return;
  started = true;
  // The loading deadlines count from here, not from page load.
  timer.reset();
  renderer.setAnimationLoop(frame);
}

function frame(): void {
  if (document.hidden) return;
  timer.update();
  const frameSeconds = timer.getDelta();
  const dt = Math.min(frameSeconds, 0.1);
  const elapsed = timer.getElapsed();
  uniforms.uTime.value = elapsed;

  environment.update(dt);
  uniforms.uSkytree.value.x = skytreeDemoMode(uniforms.uSkytree.value.x, skytreePreview);
  flight.update(revealed ? dt : 0, camera);
  camera.updateMatrixWorld();
  sky.dome.position.copy(camera.position);
  // Use the final quiet interval behind the loading card for the first route tiles.
  const canWarm = !flight.paused && uniforms.uNightSky.value === 1 && !environment.needsDaylight;
  const preview = (revealed ? !flight.paused : canWarm && settlement.warmingPreview)
    ? previewCamera
    : null;
  if (preview) flight.preview(preview);
  city.update(preview);
  hud.update(camera, flight.speed);

  imagery?.update(camera, environment.needsDaylight, wireframe, revealed ? preview : null);
  const starting = !revealed;
  if (starting) {
    const changed = city.visibilityVersion !== startupVisibilityVersion;
    if (changed) {
      if (!settlement.warmingPreview) lastTileChange = elapsed;
      startupVisibilityVersion = city.visibilityVersion;
    }
    const roots = city.rootProgress;
    const stability = settlement.update(
      elapsed,
      city.updateCycle,
      changed || !groundSettled || roots < 1 || !city.queuesIdle,
      canWarm,
      camera,
    );
    // New tiles can be discovered in waves. Keep the estimate monotonic and
    // reserve the final five percent for the same stability check as reveal.
    const estimate =
      (groundSettled ? 5 : 0) + roots * (10 + 80 * city.tileProgress) + 5 * stability;
    startupPercent = Math.max(startupPercent, Math.min(99, estimate));
    hud.setLoadingProgress(startupPercent);
    // Give an active stream more time, but never wait forever for a stalled source.
    const stalled = elapsed >= STARTUP_TIMEOUT && elapsed - lastTileChange >= STARTUP_STALL_SECONDS;
    if (stability >= 1 || stalled || elapsed >= STARTUP_LIMIT) {
      probe?.revealed(stability >= 1 ? 'stable' : stalled ? 'stalled' : 'limit');
      warmTarget.dispose();
      revealed = true;
      hud.reveal();
      sampleStart = elapsed;
    } else {
      // The opaque loading card covers the scene. Keep streaming and updating
      // the progress bar at full rate, but only warm the GPU periodically.
      if (elapsed < nextStartupRender) return;
      nextStartupRender = elapsed + STARTUP_RENDER_INTERVAL;
      const children = scene.children.length + (imagery?.group.children.length ?? 0);
      const fullWarmup = warmedGround !== ground;
      if (!fullWarmup && warmedVersion === startupVisibilityVersion && warmedChildren === children)
        return;
      warmedGround = ground;
      warmedVersion = startupVisibilityVersion;
      warmedChildren = children;
      if (!fullWarmup) {
        const previous = renderer.getRenderTarget();
        try {
          renderer.setRenderTarget(warmTarget);
          renderer.render(scene, camera);
        } finally {
          renderer.setRenderTarget(previous);
        }
        return;
      }
    }
  }

  // The median ignores the stalls of arriving tiles, which a lower resolution would not fix.
  if (!starting && !scaleSettled) frameTimes.push(frameSeconds * 1000);
  if (!starting && !scaleSettled && elapsed - sampleStart >= 1) {
    frameTimes.sort((a, b) => a - b);
    const median = frameTimes[frameTimes.length >> 1];
    frameTimes.length = 0;
    sampleStart = elapsed;
    if (trialMedian > 0 && median > trialMedian * STEP_GAIN) {
      // Fewer pixels did not help, so give them back and stop adapting.
      scale = Math.min(1, scale / SCALE_STEP);
      scaleSettled = true;
      trialMedian = 0;
      resize();
    } else if (median > SLOW_FRAME_MS && scale > MIN_SCALE) {
      trialMedian = median;
      scale = Math.max(MIN_SCALE, scale * SCALE_STEP);
      resize();
    } else {
      trialMedian = 0;
    }
  }

  const refresh =
    (revealed && (starting || warmedGround !== ground)) || wireframe !== renderedWireframe;
  warmedGround = ground;
  if (ground) ground.roads.visible = uniforms.uLights.value > 0;
  const renderFrame = () => {
    sky.update(renderer, refresh, camera);
    if (ground) {
      ground.water.renderReflection(
        renderer,
        scene,
        camera,
        sky.dome,
        reflectionExclusions,
        1.5 / uniforms.uFogDensity.value,
        refresh,
      );
      // Do not retain unloaded tile scenes while flying inland.
      hiddenInMirror.length = 0;
    }
    post.render(elapsed, environment.exposure, environment.bloom, uniforms.uNightSky.value);
  };
  const costStart = probe ? probe.begin() : 0;
  ground?.lampMap.update(renderer, camera, dt);
  if (wireframe) wireframeView.render(wireframeRoots, camera, renderFrame);
  else renderFrame();
  probe?.measure(costStart);
  if (renderedWireframe && !wireframe) wireframeView.release();
  renderedWireframe = wireframe;
}
