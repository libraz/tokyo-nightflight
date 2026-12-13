/**
 * @file Entry point: renderer, scene assembly, input and the frame loop.
 *
 * `?at=<0..1>` starts the flight part-way round the route, `?paused` holds it there,
 * `?time=day` starts in daylight and `?photos=off` leaves every building untextured.
 */
import * as THREE from 'three';
import { City } from './city.ts';
import { createDietOffices } from './diet-offices.ts';
import { createUniforms, Environment } from './environment.ts';
import { createFerrisWheels } from './ferris-wheel.ts';
import { Flight } from './flight.ts';
import { createGround, type Ground } from './ground.ts';
import { Hud } from './hud.ts';
import { Imagery } from './imagery.ts';
import { createNationalDiet } from './national-diet.ts';
import { createNationalStadium } from './national-stadium.ts';
import { createPark } from './park.ts';
import { createPost } from './post.ts';
import { Sky } from './sky.ts';
import { skytreeDemoMode } from './skytree-schedule.ts';
import { createTokyoDome } from './tokyo-dome.ts';
import { createTokyoTower } from './tokyo-tower.ts';
import { MAIN_VIEW_LAYER } from './visibility.ts';
import { withWireframe } from './wireframe.ts';
import './style.css';

const FOV = 55;
const MAX_PIXEL_RATIO = 2;
/** Drawing-buffer pixels the frame may start with; large windows render below native. */
const PIXEL_BUDGET = 3_000_000;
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
/** Wait until tile visibility has settled before showing the flight. */
const STARTUP_SETTLE_SECONDS = 0.8;
const STARTUP_SETTLE_CYCLES = 2;
/** Let slow or unavailable tile sources fall back to the best available view. */
const STARTUP_TIMEOUT = 45;
const STARTUP_STALL_SECONDS = 6;
const STARTUP_LIMIT = 90;

const app = document.querySelector<HTMLElement>('#app');
if (!app) throw new Error('Missing #app container');

const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
app.append(renderer.domElement);

const camera = new THREE.PerspectiveCamera(FOV, window.innerWidth / window.innerHeight, 5, 90000);
camera.layers.enable(MAIN_VIEW_LAYER);
const scene = new THREE.Scene();
const params = new URLSearchParams(window.location.search);
const skytreePreview = params.get('skytree');

const uniforms = createUniforms();
const environment = new Environment(uniforms, params.get('time') === 'day');
const sky = new Sky(uniforms);
const city = new City(camera, uniforms, params.get('photos') !== 'off');
scene.add(
  sky.dome,
  city.group,
  createFerrisWheels(uniforms),
  createTokyoDome(uniforms),
  createTokyoTower(uniforms),
  createNationalDiet(uniforms),
  createDietOffices(uniforms),
  createNationalStadium(uniforms),
);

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
      loaded.bridgeTruss,
      loaded.traffic,
      loaded.trains,
    );
    sky.setGround(loaded.plane);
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

function toggleTime(): void {
  environment.toggle();
  hud.setDay(environment.isDay);
}
let wireframe = false;
let renderedWireframe = false;
function toggleWireframe(): void {
  wireframe = !wireframe;
  hud.setWireframe(wireframe);
}
const hud = new Hud(app, toggleTime, (enabled) => {
  wireframe = enabled;
});
hud.setDay(environment.isDay);

/** Share of the budgeted resolution in use; lowered when frames run slow. */
let scale = 1;
/** Median frame time before the last step down, while that step is still on trial. */
let trialMedian = 0;
/** Set once a step down bought nothing: the frame is bound by the CPU, not by pixels. */
let scaleSettled = false;

function resize(): void {
  const width = window.innerWidth;
  const height = window.innerHeight;
  const budgeted = Math.sqrt(PIXEL_BUDGET / (width * height));
  const pixelRatio = Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO, budgeted) * scale;
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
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
canvas.addEventListener('pointerdown', (event) => canvas.setPointerCapture(event.pointerId));
canvas.addEventListener('pointermove', (event) => {
  if (!canvas.hasPointerCapture(event.pointerId)) return;
  flight.yawOffset -= event.movementX * LOOK_SENSITIVITY;
  flight.pitchOffset -= event.movementY * LOOK_SENSITIVITY;
});
canvas.addEventListener('dblclick', () => {
  flight.yawOffset = 0;
  flight.pitchOffset = 0;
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
  if (event.code === 'Space') {
    if (event.target instanceof HTMLInputElement && event.target.type === 'checkbox') return;
    event.preventDefault();
    flight.paused = !flight.paused;
  } else if (event.code === 'KeyH') {
    hud.toggle();
  } else if (event.code === 'KeyT') {
    toggleTime();
  } else if (
    event.code === 'KeyW' &&
    !event.repeat &&
    !event.altKey &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.shiftKey
  ) {
    toggleWireframe();
  }
});

const timer = new THREE.Timer();
timer.connect(document);
// Upload newly visible meshes with the same HDR shaders while the card covers
// the canvas. The full-size pipeline runs once initially and once with ground.
const warmTarget = new THREE.WebGLRenderTarget(4, 4, {
  type: THREE.HalfFloatType,
  stencilBuffer: true,
});
let warmedGround: Ground | null | undefined;
let warmedVersion = -1;
let warmedChildren = -1;
let nextStartupRender = 0;
let revealed = false;
let sampleStart = 0;
const frameTimes: number[] = [];
let startupIdleSince = 0;
let lastTileChange = 0;
let startupIdleCycle = 0;
let startupVisibilityVersion = 0;
let startupPercent = 0;

renderer.setAnimationLoop(() => {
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
  city.update();
  hud.update(camera, flight.paused ? 0 : flight.speed);

  imagery?.update(camera, environment.needsDaylight, wireframe);
  const starting = !revealed;
  if (starting) {
    const changed = city.visibilityVersion !== startupVisibilityVersion;
    if (changed) {
      lastTileChange = elapsed;
      startupVisibilityVersion = city.visibilityVersion;
    }
    const roots = city.rootProgress;
    if (changed || !groundSettled || roots < 1 || !city.queuesIdle) {
      startupIdleSince = elapsed;
      startupIdleCycle = city.updateCycle;
    }
    const stability = Math.min(
      (elapsed - startupIdleSince) / STARTUP_SETTLE_SECONDS,
      (city.updateCycle - startupIdleCycle) / STARTUP_SETTLE_CYCLES,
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
  if (wireframe) withWireframe(scene, renderFrame);
  else renderFrame();
  renderedWireframe = wireframe;
});
