import * as THREE from 'three';
import type { SharedUniforms } from '../environment.ts';
import { ATMOSPHERE_GLSL, HASH_GLSL, STREET_COLOR_GLSL } from '../shader-chunks.ts';
import { withinSymmetricFrustumMargin } from '../visibility.ts';
import { CLASS_MOTORWAY, type GroundData } from './data.ts';
import { PATH_GLSL, PATH_TEXTURE_WIDTH, type PathSpan } from './path-texture.ts';
import {
  lanePoint,
  type Polyline,
  ROAD_LIGHT_GLSL,
  roadHalfWidth,
  roadLampSeed,
  roadLightDistance,
  taperedHalfWidth,
  transportSections,
} from './roads.ts';
import { SIGNAL_PERIOD } from './shibuya-signal.ts';
import { GAPS_PER_CYCLE, START_DELAYS, shibuyaApproach, shibuyaClock } from './shibuya-traffic.ts';

/** Traffic per class: metres between vehicles in one direction, and cruise speed in m/s. */
const TRAFFIC = [
  { gap: 24, speed: 14, lanes: [1.65, 4.95] },
  { gap: 30, speed: 7, lanes: [1.65, 4.95] },
  { gap: 70, speed: 5, lanes: [1.65] },
];

const BAY_TRAFFIC_REMAINDER = [0.6, 0.33, 0.25];
const TRAFFIC_PATH_STEP = 3.5;

function trafficDensity(centre: Polyline, cls: number, roadLength: number): number {
  let bayLength = 0;
  for (let i = 1; i < centre.xs.length; i++) {
    const length = centre.along[i] - centre.along[i - 1];
    const steps = Math.max(1, Math.ceil(length / 100));
    for (let step = 0; step < steps; step++) {
      const t = (step + 0.5) / steps;
      const x = THREE.MathUtils.lerp(centre.xs[i - 1], centre.xs[i], t);
      const z = THREE.MathUtils.lerp(centre.zs[i - 1], centre.zs[i], t);
      const east = THREE.MathUtils.smoothstep(x, 0, 1500);
      const south = THREE.MathUtils.smoothstep(z, 3000, 4600);
      bayLength += (length / steps) * east * south;
    }
  }
  const influence = bayLength / roadLength;
  return 1 - influence * (1 - BAY_TRAFFIC_REMAINDER[cls]);
}

const trafficVaryings = /* glsl */ `
// Projected metres along/across the lane, size/half-length/detail/fade,
// and front/rear intensity, paint seed and subpixel coverage.
varying vec4 vAxes;
varying vec4 vBody;
varying vec4 vLights;
varying vec3 vPaint;
varying float vBeam;
varying vec2 vUp; // projected half-height of the car body
varying float vShape; // zero for cars, one for compact cargo vans
varying vec2 vLampOffset;
varying vec2 vBrake; // centre stop lamp intensity, half the rear spill length
`;

const trafficVertex = /* glsl */ `
attribute vec4 aPath;
attribute vec2 aRand;
attribute vec2 aStop; // signed lane distance (zero for ordinary roads) and release group
uniform vec3 uSignal[${START_DELAYS.length}]; // synced time, correction to cruise time, brake intensity
// Lamp seed, signed lateral offset and signed road half-width (centimetres).
attribute vec3 aStreet;
uniform float uTime;
uniform float uTrafficScale;
${trafficVaryings}
${HASH_GLSL}
${ATMOSPHERE_GLSL}
${PATH_GLSL}
${STREET_COLOR_GLSL}
${ROAD_LIGHT_GLSL}

void main() {
  // Compress the spacing around a slowdown, then ease back up to cruise
  // speed. The mapping is monotonic, so a queue never reverses or overtakes.
  float motorway = 1.0 - step(0.5, aPath.w);
  float zones = max(1.0, floor(aPath.z / mix(155.0, 420.0, motorway) + 0.5));
  float phase = fract(aRand.x + uTime * aRand.y / aPath.z);
  float zone = phase * zones;
  float demand = hash21(vec2(aPath.x, floor(zone)));
  // Each queue builds and clears on its own clock. While pressure is high
  // the braking point travels upstream, so following cars slow a little earlier.
  float rate = min(aRand.y * zones / aPath.z, 0.055);
  float wave = 1.90 * rate * uTime + 6.2831853 * hash11(demand * 53.7);
  float pressure = 0.60 + 0.40 * cos(wave);
  float t = fract(zone) + 0.10 * sin(wave);
  float loss = mix(0.09, 0.044, motorway) * smoothstep(0.12, 0.78, demand) * pressure;
  // Even at maximum drift the delay and its slope vanish at both seams.
  // Peak compression is 0.09 * 1.5 / 0.24, preserving lane order.
  float delay = smoothstep(0.22, 0.46, t) - smoothstep(0.46, 0.89, t);
  float travelled = (zone - loss * delay) / zones;
  float brake = smoothstep(0.21, 0.27, t) * (1.0 - smoothstep(0.34, 0.39, t))
    * smoothstep(0.012, 0.065, loss);
  float distanceAlong = travelled * aPath.z;
  if (aStop.x != 0.0) {
    vec3 clock = uSignal[int(aStop.y)];
    float lengthM = aPath.z;
    float synced = fract(aRand.x + clock.x * aRand.y / lengthM) * lengthM;
    // Use circular distance so the short branch can start at the crossing.
    float delta = abs(mod(synced - aStop.x + lengthM * 0.5, lengthM) - lengthM * 0.5);
    float cruise = smoothstep(95.0, 300.0, delta);
    distanceAlong = mod(synced + cruise * clock.y * aRand.y, lengthM);
    travelled = distanceAlong / lengthM;
    brake = clock.z * (1.0 - cruise);
  }
  float sampleIndex = travelled * aPath.y;
  float i0 = min(floor(sampleIndex), aPath.y - 1.0);
  vec4 sample0 = pathSample(aPath.x + i0);
  vec4 sample1 = pathSample(aPath.x + i0 + 1.0);
  vec3 p0 = sample0.xyz;
  vec3 p1 = sample1.xyz;
  float sampleT = sampleIndex - i0;
  float roadAlong = mix(sample0.w, sample1.w, sampleT);
  vec3 world = mix(p0, p1, sampleT) + vec3(0.0, 0.9, 0.0);
  vec3 eye = (viewMatrix * vec4(world, 1.0)).xyz;
  gl_Position = projectionMatrix * vec4(eye, 1.0);
  if (gl_Position.w <= 0.0 || any(greaterThan(abs(gl_Position.xy), vec2(gl_Position.w)))) {
    gl_PointSize = 1.0;
    return;
  }

  vec3 forward = normalize(p1 - p0 + vec3(1e-5, 0.0, 0.0));
  vec3 f = mat3(viewMatrix) * forward;
  // Screen-space displacement of one metre along and across the lane.
  float scale = uTrafficScale / gl_Position.w;
  vec2 forwardXY = f.xy - eye.xy * f.z / eye.z;
  vec2 axis = forwardXY * scale;
  float seed = hash21(vec2(aRand.x, aPath.x));
  // Keep the same vehicle silhouette along the entire path.
  float van = step(0.93, seed);
  float halfLength = mix(1.93, 2.45, seed) + 1.05 * van;
  float detail = smoothstep(0.35, 1.05, scale);
  // The length of a car resolves before the width of a lamp pair. Separate
  // the ends in screen space without widening distant or end-on traffic.
  vLampOffset = vec2(0.0);
  float smallSize = 2.0;
  if (detail < 1.0 && uLights > 0.0) {
    vec2 nose = axis * (halfLength - 0.13);
    vLampOffset = nose * (uLights * smoothstep(0.43, 0.92, length(nose)));
    smallSize += 1.8 * max(abs(vLampOffset.x), abs(vLampOffset.y));
  }

  vBeam = 0.0;
  vAxes = vec4(0.0);
  vUp = vec2(0.0);
  gl_PointSize = min(64.0, smallSize);
  float rearWash = 0.0;
  if (detail > 0.0) {
    vec3 right = normalize(vec3(-forward.z, 0.0, forward.x));
    vec3 r = mat3(viewMatrix) * right;
    vec2 side = (r.xy - eye.xy * r.z / eye.z) * scale;
    float halfWidth = mix(0.96, 1.04, van);
    // Keep the sprite centre and scale fixed as the brake lamps switch on.
    // Moving the centre would shift the headlights on the pixel grid.
    vBeam = uLights * smoothstep(0.85, 1.7, length(axis)) * detail;
    float shift = 2.1 * vBeam;
    vec3 up = viewMatrix[1].xyz;
    vUp = (up.xy - eye.xy * up.z / eye.z) * scale * mix(0.56, 0.84, van) * detail;
    vec2 extent = abs(axis) * (halfLength + shift) + abs(side) * halfWidth + abs(vUp);
    float size = mix(smallSize, 2.0 * max(extent.x, extent.y) + 4.0, detail);
    gl_PointSize = min(64.0, size);
    float fit = gl_PointSize / size;
    rearWash = 1.15 * brake * uLights * detail;
    if (rearWash > 0.0) {
      // Use the existing border first, then grow in whole pixel pairs.
      rearWash *= smoothstep(0.55, 1.15, length(axis));
      float reach = 2.0 * max(abs(axis.x), abs(axis.y)) * fit;
      float extra = clamp(ceil(rearWash * reach - 1.5), 0.0, floor((64.0 - gl_PointSize) * 0.5));
      gl_PointSize += 2.0 * extra;
      rearWash = min(rearWash, (1.5 + extra) / max(0.01, reach));
    }
    // Keep both lamp pairs inside the sprite even on tall, high-DPI displays.
    gl_Position.xy += forwardXY * (shift * fit) * vec2(projectionMatrix[0][0], projectionMatrix[1][1]);
    // A point has a single depth. Test the near edge of the chassis so the
    // road cannot cut through the closer bumper on sloping or foreshortened lanes.
    float reachZ = abs(f.z) * halfLength + abs(r.z) * halfWidth;
    float nearW = max(0.1, gl_Position.w - reachZ * detail * fit);
    gl_Position.z += projectionMatrix[3][2] * (gl_Position.w / nearW - 1.0);
    vAxes = vec4(axis, side) * fit;
    vUp *= fit;
  }
  float dist = length(eye);
  float facing = dot(forward, (cameraPosition - world) / dist);
  float fade = smoothstep(0.0, 14.0, min(distanceAlong, aPath.z - distanceAlong)) * lightFog(world);
  vBody = vec4(gl_PointSize, halfLength, detail, fade);
  vShape = van;
  float bridgeTraffic = rainbowBridgeDeck(world - vec3(0.0, 0.9, 0.0)) * uLights;
  float paint = mix(0.055, 0.86, smoothstep(0.22, 0.91, hash11(seed * 45.8)));
  vPaint = paint * (0.64 * uAmbient + 0.42 * uKeyColor + vec3(0.12, 0.13, 0.15) * uLights);
  // Fade the roof reflection in just before the vehicle silhouette resolves.
  float roof = smoothstep(0.22, 0.65, scale);
  if (roof > 0.0 && uLights > 0.0) {
    vec3 spill = roadLight(world - vec3(0.0, 0.9, 0.0), aPath.w, roadAlong,
      aStreet.y * 0.01, abs(aStreet.z) * 0.01, aStreet.z < 0.0, aStreet.x,
      0.0, 0.0, true);
    vPaint += spill * (0.12 + 0.86 * paint) * roof * uLights;
    vPaint = mix(vPaint, vec3(0.28, 0.31, 0.35), van * bridgeTraffic * roof * 0.78);
  }
  float intensity = mix(0.74, 1.15, hash11(seed * 83.1));
  float bridgeLampGain = mix(1.0, 0.68, bridgeTraffic);
  float head = (0.23 + 1.8 * smoothstep(-0.12, 0.63, facing)) * bridgeLampGain * uLights;
  float frontView = smoothstep(-0.28, 0.44, facing);
  float tail = ((0.045 + 0.78 * uLights) * bridgeLampGain + 3.2 * brake)
    * (1.0 - 0.95 * frontView);
  vBrake = vec2(brake * intensity * (1.0 - frontView), rearWash);
  vLights = vec4(head * intensity, tail * intensity, seed, min(1.0, scale * scale * 2.4));
}
`;

const trafficFragment = /* glsl */ `
uniform float uLights;
${trafficVaryings}

float pairGlow(vec2 p, vec2 offset) {
  vec2 a = p - offset;
  vec2 b = p + offset;
  return exp(-1.7 * dot(a, a)) + exp(-1.7 * dot(b, b));
}

void main() {
  vec2 p = (gl_PointCoord - 0.5) * vec2(1.0, -1.0) * vBody.x;
  p += vAxes.xy * (2.1 * vBeam);
  vec3 white = mix(vec3(1.0, 0.83, 0.58), vec3(0.75, 0.87, 1.0), smoothstep(0.1, 0.5, vLights.z));
  vec3 head = white * vLights.x;
  vec3 tail = vec3(1.0, 0.021, 0.006) * vLights.y;
  vec4 car = vec4(0.0);
  if (vBody.z < 1.0) {
    float spot = exp(-2.5 * dot(p, p)) * vLights.w;
    float offsetSq = dot(vLampOffset, vLampOffset);
    if (offsetSq > 0.0) {
      // The larger sprite clips less of the glow. Ease down the gain
      // as the lamps separate, keeping the roof centred.
      vec2 front = p - vLampOffset;
      vec2 rear = p + vLampOffset;
      vec3 lamps = head * exp(-2.5 * dot(front, front)) + tail * exp(-2.5 * dot(rear, rear));
      float gain = 1.0 - 0.09 * smoothstep(0.0, 0.36, offsetSq);
      car = vec4(vPaint * spot + lamps * (vLights.w * gain), 0.55 * spot);
    } else {
      car = vec4(vPaint + head + tail, 0.55) * spot;
    }
  }
  if (vBody.z > 0.0) {
    vec2 axis = vAxes.xy;
    vec2 side = vAxes.zw;
    vec2 normal = vec2(-axis.y, axis.x) / max(length(axis), 0.001);
    float crossWidth = dot(normal, side);
    float lateral = dot(p, normal) / max(abs(crossWidth), 0.45) * sign(crossWidth);
    float along = dot(p - side * lateral, axis) / max(dot(axis, axis), 0.20);
    float end = vBody.y;
    float bodyWidth = mix(0.92, 1.0, vShape);
    // The projected box has three pairs of parallel edges. Intersect
    // their strips so roof and sill stay connected at shallow angles.
    vec2 halfSize = vec2(end, bodyWidth);
    vec2 local = vec2(along, lateral);
    vec2 px = vec2(length(axis), max(abs(crossWidth), 0.45));
    float upAcross = dot(vUp, normal) / px.y * sign(crossWidth);
    float upAlong = dot(vUp - side * upAcross, axis) / max(dot(axis, axis), 0.20);
    vec2 rise = vec2(upAlong, upAcross);
    vec2 edge = (halfSize + abs(rise) - abs(local)) * px;
    float corner = mix(0.28, 0.12, vShape) * min(length(axis), abs(crossWidth));
    vec2 bevel = max(vec2(corner) - edge, 0.0);
    float inset = max(min(edge.x, edge.y), corner) - length(bevel);
    if (dot(vUp, vUp) > 0.01) {
      vec2 acrossUp = normalize(vec2(-vUp.y, vUp.x));
      float extent = end * abs(dot(axis, acrossUp)) + bodyWidth * abs(dot(side, acrossUp));
      inset = min(inset, extent - abs(dot(p, acrossUp)));
    }
    float body = smoothstep(-0.55, 0.55, inset);
    vec2 roofPos = local - rise;
    vec2 roofEdge = (halfSize - abs(roofPos)) * px;
    float roof = smoothstep(-0.55, 0.55, min(roofEdge.x, roofEdge.y));
    float glass = 1.0 - smoothstep(0.18, 0.42, abs(abs(roofPos.x / end - 0.05) - 0.54));
    float vanGlass = 1.0 - smoothstep(0.10, 0.24, abs(roofPos.x / end - 0.55));
    glass = mix(glass, vanGlass, vShape);
    vec3 paint = (vPaint + vec3(0.005, 0.006, 0.008))
      * (1.0 - 0.76 * glass) * (1.0 - 0.38 * smoothstep(0.52, 0.9, abs(roofPos.y)));
    paint += vec3(0.006, 0.010, 0.016) * glass;
    paint *= mix(0.38, 1.0, roof);
    vec2 nose = axis * (end - 0.13);
    vec3 lights = head * pairGlow(p - nose, side * 0.64) + tail * pairGlow(p + nose, side * 0.64);
    // Soft spill on the pavement immediately around each pair of lamps.
    vec2 front = p - nose;
    vec2 rear = p + nose;
    lights += 0.045 * (head * exp(-0.34 * dot(front, front)) + tail * exp(-0.40 * dot(rear, rear)));
    // A narrow stop lamp at the rear window resolves only when the two
    // tail lights are far enough apart. Its width follows the projected car.
    if (vBrake.x > 0.0) {
      vec2 stop = p + axis * (end * 0.60);
      stop -= side * clamp(dot(stop, side) / max(dot(side, side), 0.01), -0.23, 0.23);
      float resolved = smoothstep(0.75, 1.65, abs(crossWidth));
      lights += vec3(1.45, 0.036, 0.008) * vBrake.x * resolved * exp(-2.6 * dot(stop, stop));
    }
    // The asphalt catches light from both brake lamps even when the car
    // faces the camera. Keep the reflection close to the bumper.
    float behind = -along - end;
    if (behind > 0.0 && vBrake.y > 0.0) {
      float across = (abs(lateral) - 0.62) / (0.36 + 0.22 * behind);
      float wash = smoothstep(0.0, 0.35, behind) * (1.0 - smoothstep(0.0, 2.0 * vBrake.y, behind));
      lights += vec3(0.135, 0.004, 0.001) * vBrake.y * wash * exp(-across * across);
    }
    // Two beams open out in front of the bumper. The pavement remains lit
    // even when the driver is facing away and the headlights are hidden.
    float ahead = along - end;
    if (ahead > 0.0 && vBeam > 0.0) {
      float width = 0.42 + 0.21 * ahead;
      float offAxis = (abs(lateral) - 0.65) / width;
      float beam = smoothstep(0.0, 0.65, ahead) * (1.0 - smoothstep(0.75, 4.2, ahead / vBeam));
      lights += white * 0.042 * vBeam * beam * exp(-offAxis * offAxis);
    }
    // Retain a little of the local street lighting on the roof and glazing.
    float opacity = body * (1.0 - uLights * (0.16 + 0.14 * glass));
    car = mix(car, vec4(paint * body + lights, opacity), vBody.z);
  }
  gl_FragColor = car * vBody.w;
}
`;

interface TrafficRoadRange {
  start: number;
  end: number;
  cell: number;
}

/** Higher-resolution offset lane paths used by the moving cars. */
class TrafficPathAtlas {
  private samples = new Float32Array(16384);
  private used = 0;
  private pathPoints = new Float64Array(0);
  private readonly previous = new THREE.Vector3();
  private readonly current = new THREE.Vector3();
  private readonly interpolated = new THREE.Vector3();
  private readonly normal = new THREE.Vector2();

  add(
    path: Polyline,
    cls: number,
    laneOffset: number,
    reverse: boolean,
    junction: number,
  ): (PathSpan & { stop: number; group: number }) | null {
    const n = path.xs.length;
    if (n < 2) return null;

    const previous = this.previous;
    const current = this.current;
    const interpolated = this.interpolated;
    const normal = this.normal;
    const first = reverse ? n - 1 : 0;
    const stride = reverse ? -1 : 1;
    const required = n * 4;
    if (required > this.pathPoints.length) {
      let capacity = Math.max(96, this.pathPoints.length);
      while (capacity < required) capacity *= 2;
      this.pathPoints = new Float64Array(capacity);
    }
    // Keep outer lanes inside the taper at the tram reservation.
    const laneAt = (i: number) => {
      if (cls !== 1 || (path.startHalfWidth === undefined && path.endHalfWidth === undefined))
        return laneOffset;
      const edge = taperedHalfWidth(path, i, roadHalfWidth(path, cls));
      return Math.sign(laneOffset) * Math.min(Math.abs(laneOffset), edge - 1.1);
    };
    lanePoint(path, first, laneAt(first), previous, normal);
    this.pathPoints[0] = previous.x;
    this.pathPoints[1] = previous.y;
    this.pathPoints[2] = previous.z;
    this.pathPoints[3] = roadLightDistance(path, first);
    // A branch leaving the junction has its virtual stop before sample zero.
    let stop = 0;
    let group = 0;
    if (junction === first) {
      const arm = shibuyaApproach(
        path.xs[first + stride] - path.xs[first],
        path.zs[first + stride] - path.zs[first],
      );
      stop = -arm.distance;
      group = arm.group;
    }
    let totalLength = 0;
    let point = 1;
    for (let i = first + stride; i >= 0 && i < n; i += stride) {
      lanePoint(path, i, laneAt(i), current, normal);
      const pointOffset = point * 4;
      this.pathPoints[pointOffset] = current.x;
      this.pathPoints[pointOffset + 1] = current.y;
      this.pathPoints[pointOffset + 2] = current.z;
      this.pathPoints[pointOffset + 3] = roadLightDistance(path, i);
      point++;
      const laneX = current.x - previous.x;
      const laneZ = current.z - previous.z;
      const centreX = path.xs[i] - path.xs[i - stride];
      const centreZ = path.zs[i] - path.zs[i - stride];
      const centreLengthSq = centreX * centreX + centreZ * centreZ;
      const laneLength = Math.hypot(laneX, laneZ);
      if (
        centreLengthSq > 1e-4 &&
        (laneX * centreX + laneZ * centreZ <= centreLengthSq * 0.08 ||
          laneLength < Math.sqrt(centreLengthSq) * 0.2)
      ) {
        return null;
      }
      totalLength += previous.distanceTo(current);
      if (i === junction) {
        const arm = shibuyaApproach(-centreX, -centreZ);
        stop = totalLength - arm.distance;
        group = arm.group;
      }
      previous.copy(current);
    }
    if (totalLength < 60) return null;

    const segments = Math.max(1, Math.ceil(totalLength / TRAFFIC_PATH_STEP));
    this.reserve((segments + 1) * 4);
    const start = this.used / 4;
    const spacing = totalLength / segments;
    previous.fromArray(this.pathPoints, 0);
    let previousAlong = this.pathPoints[3];
    this.push(previous, previousAlong);
    let distance = 0;
    let sample = 1;
    for (let i = 1; i < n; i++) {
      const pointOffset = i * 4;
      current.fromArray(this.pathPoints, pointOffset);
      const currentAlong = this.pathPoints[pointOffset + 3];
      const length = current.distanceTo(previous);
      const edge = distance + length;
      while (sample < segments && sample * spacing <= edge + 1e-5) {
        const t = length > 0 ? (sample * spacing - distance) / length : 0;
        this.push(
          interpolated.copy(previous).lerp(current, t),
          previousAlong + (currentAlong - previousAlong) * t,
        );
        sample++;
      }
      distance = edge;
      previousAlong = currentAlong;
      previous.copy(current);
    }
    this.push(previous, previousAlong);
    return { start, segments, length: totalLength, group, stop: totalLength >= 285 ? stop : 0 };
  }

  texture(): THREE.DataTexture {
    const samples = this.used / 4;
    const rows = Math.max(1, Math.ceil(samples / PATH_TEXTURE_WIDTH));
    const texels = new Float32Array(PATH_TEXTURE_WIDTH * rows * 4);
    texels.set(this.samples.subarray(0, this.used));
    const texture = new THREE.DataTexture(
      texels,
      PATH_TEXTURE_WIDTH,
      rows,
      THREE.RGBAFormat,
      THREE.FloatType,
    );
    texture.needsUpdate = true;
    return texture;
  }

  private push(point: THREE.Vector3, roadAlong: number): void {
    this.samples[this.used++] = point.x;
    this.samples[this.used++] = point.y;
    this.samples[this.used++] = point.z;
    this.samples[this.used++] = roadAlong;
  }

  private reserve(additional: number): void {
    const required = this.used + additional;
    if (required <= this.samples.length) return;
    let capacity = this.samples.length;
    while (capacity < required) capacity *= 2;
    const samples = new Float32Array(capacity);
    samples.set(this.samples.subarray(0, this.used));
    this.samples = samples;
  }
}

export function buildTraffic(
  data: GroundData,
  uniforms: SharedUniforms,
  gradedPaths?: ReadonlyMap<number[], Polyline>,
): THREE.Points {
  const atlas = new TrafficPathAtlas();
  const pathAttr: number[] = [];
  const randAttr: number[] = [];
  const streetAttr: number[] = [];
  const stopAttr: number[] = [];
  const trafficRoads: TrafficRoadRange[] = [];
  const trafficCells: THREE.Box3[] = [];
  const roadBounds = new THREE.Box3();
  const point = new THREE.Vector3();
  const trafficCellByKey = new Map<string, number>();

  for (const { road, path: centre } of transportSections(
    data,
    gradedPaths,
    undefined,
    TRAFFIC.length,
  )) {
    const cls = road[0];
    if (centre.xs.length < 2) continue;
    const roadLength = centre.along[centre.along.length - 1];
    if (roadLength < 60) continue;

    const junction =
      cls === 2 && road[1] === 0
        ? centre.xs.findIndex((x, i) => x === -4657 && centre.zs[i] === 1387.5)
        : -1;
    const seed = roadLampSeed(centre);
    const widthCm = Math.round(roadHalfWidth(centre, cls) * 100) * (centre.direction ? -1 : 1);
    const firstCar = pathAttr.length / 4;
    const { gap, speed, lanes } = TRAFFIC[cls];
    const perDirection = (roadLength / gap) * trafficDensity(centre, cls, roadLength);
    for (const direction of centre.direction ? [centre.direction] : [1, -1]) {
      const count = Math.floor(perDirection) + (Math.random() < perDirection % 1 ? 1 : 0);
      if (!count) continue;
      const directionPaths: (PathSpan & { offsetCm: number; stop: number; group: number })[] = [];
      // Only the wider one-way decks have room for a second lane.
      const offsets = centre.direction
        ? Math.abs(widthCm) >= (cls === CLASS_MOTORWAY ? 330 : 500)
          ? [-1.65, 1.65]
          : [0]
        : lanes;
      for (const offset of offsets) {
        // (−z, x) is the right-hand normal in this east/south coordinate frame.
        const signedOffset = -direction * offset;
        const lanePath = atlas.add(centre, cls, signedOffset, direction < 0, junction);
        if (lanePath)
          directionPaths.push({ ...lanePath, offsetCm: Math.round(signedOffset * 100) });
      }
      if (directionPaths.length === 0) continue;
      const firstLane = Math.floor(Math.random() * directionPaths.length);
      // Keep the flow ordered within a lane, with a little variation in headway.
      for (let i = 0; i < directionPaths.length; i++) {
        const lane = directionPaths[(i + firstLane) % directionPaths.length];
        // An integral number of gaps per cycle always leaves the next car
        // past the farthest zebra crossing when the lead car stops.
        const cars = lane.stop
          ? Math.floor(lane.length / 95)
          : Math.ceil((count - i) / directionPaths.length);
        const cruise = speed * (0.85 + Math.random() * 0.3);
        for (let rank = 0; rank < cars; rank++) {
          const phase = (rank + 0.5 + (Math.random() - 0.5) * 0.36) / cars;
          pathAttr.push(lane.start, lane.segments, lane.length, cls);
          stopAttr.push(lane.stop, lane.group);
          if (lane.stop) {
            const gap = lane.length / cars;
            randAttr.push(
              (lane.stop + rank * gap) / lane.length,
              (gap * GAPS_PER_CYCLE) / SIGNAL_PERIOD,
            );
          } else randAttr.push(phase, cruise);
          // Lamp coordinates can run against the mapped point order.
          streetAttr.push(seed, lane.offsetCm * (centre.lighting?.sign ?? 1), widthCm);
        }
      }
    }

    const endCar = pathAttr.length / 4;
    if (endCar === firstCar) continue;

    // Keep the source road's cars contiguous. Short roads share the 1 km or
    // 2 km cell containing their expanded centre-line midpoint. Long roads
    // keep their own bounds so distant parallel roads do not share visibility.
    roadBounds.makeEmpty();
    for (let i = 0; i < centre.xs.length; i++) {
      roadBounds.expandByPoint(point.set(centre.xs[i], centre.ys[i], centre.zs[i]));
    }
    // Allow for lane miters, lamp height and the sprite's forward shift.
    roadBounds.expandByScalar(16);
    const { min, max } = roadBounds;
    // Symmetry about sea level lets the reflected view reuse the same index.
    max.y = Math.max(-min.y, max.y);
    min.y = -max.y;

    const span = Math.max(max.x - min.x, max.z - min.z);
    let cell: number;
    if (span > 2000) {
      cell = trafficCells.length;
      trafficCells.push(roadBounds.clone());
    } else {
      const cellSize = span > 1000 ? 2000 : 1000;
      const cellX = Math.floor((min.x + max.x) / (2 * cellSize));
      const cellZ = Math.floor((min.z + max.z) / (2 * cellSize));
      const key = `${cellSize}:${cellX}:${cellZ}`;
      const existing = trafficCellByKey.get(key);
      if (existing === undefined) {
        cell = trafficCells.length;
        trafficCellByKey.set(key, cell);
        trafficCells.push(roadBounds.clone());
      } else {
        cell = existing;
        trafficCells[cell].union(roadBounds);
      }
    }
    trafficRoads.push({ start: firstCar, end: endCar, cell });
  }

  const count = pathAttr.length / 4;
  const geometry = new THREE.BufferGeometry();
  // Three uses this placeholder for the point count. Actual positions come
  // from the path texture, so keep the unused coordinates byte-sized.
  geometry.setAttribute('position', new THREE.BufferAttribute(new Uint8Array(count * 3), 3));
  geometry.setAttribute('aPath', new THREE.Float32BufferAttribute(pathAttr, 4));
  geometry.setAttribute('aRand', new THREE.Float32BufferAttribute(randAttr, 2));
  geometry.setAttribute('aStop', new THREE.Float32BufferAttribute(stopAttr, 2));
  geometry.setAttribute('aStreet', new THREE.Int16BufferAttribute(streetAttr, 3));
  const indexArray = new Uint32Array(count);
  const index = new THREE.BufferAttribute(indexArray, 1);
  index.setUsage(THREE.DynamicDrawUsage);
  geometry.setIndex(index);
  const visibleCells = new Uint8Array(trafficCells.length);
  const visibleRoads: TrafficRoadRange[] = [];
  geometry.setDrawRange(0, 0);
  const retention = new THREE.Frustum();
  const frustum = new THREE.Frustum();
  const projectionView = new THREE.Matrix4();
  const previousFrustum = new THREE.Frustum();
  const trafficSphere = new THREE.Sphere();
  let trafficRadius = 0;
  for (const cell of trafficCells) {
    cell.getBoundingSphere(trafficSphere);
    trafficRadius = Math.max(trafficRadius, trafficSphere.center.length() + trafficSphere.radius);
  }
  let previousFrustumValid = false;
  // The water mirror has its own viewport. Keep vehicle dimensions in metres
  // in both passes without changing the shared scale for the main camera.
  const scale = { value: 1 };
  const signal = START_DELAYS.map(() => new THREE.Vector3());
  const material = new THREE.ShaderMaterial({
    vertexShader: trafficVertex,
    fragmentShader: trafficFragment,
    uniforms: {
      ...uniforms,
      uPaths: { value: atlas.texture() },
      uTrafficScale: scale,
      uSignal: { value: signal },
    },
    transparent: true,
    premultipliedAlpha: true,
    depthWrite: false,
  });
  const points = new THREE.Points(geometry, material);
  points.onBeforeRender = (renderer, _scene, camera) => {
    const height = renderer.getRenderTarget()?.height ?? renderer.domElement.height;
    if (uniforms.uTime) {
      for (let group = 0; group < signal.length; group++) {
        const clock = shibuyaClock(uniforms.uTime.value, group);
        signal[group].set(clock.synced, clock.correction, clock.brake);
      }
    }
    scale.value = height * camera.projectionMatrix.elements[5] * 0.5;

    projectionView.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    frustum.setFromProjectionMatrix(projectionView);
    // Rebuild only when a missing cell enters the view or a submitted cell
    // moves well outside it. Keep a guard band on rebuild so small turns in
    // either direction can reuse the index, including in the mirrored view.
    const margin = 96;
    // The last rebuild selected cells at one margin. Until the view moves
    // that far, no omitted cell can enter or retained cell pass two margins.
    if (
      previousFrustumValid &&
      withinSymmetricFrustumMargin(frustum, previousFrustum, trafficRadius, margin)
    )
      return;

    retention.copy(frustum);
    for (const plane of retention.planes) plane.constant += 2 * margin;
    let changed = false;
    for (let i = 0; i < trafficCells.length; i++) {
      const included = visibleCells[i] !== 0;
      const view = included ? retention : frustum;
      if (view.intersectsBox(trafficCells[i]) !== included) {
        changed = true;
        break;
      }
    }
    if (!changed) return;

    previousFrustum.copy(frustum);
    previousFrustumValid = true;
    for (const plane of frustum.planes) plane.constant += margin;
    for (let i = 0; i < trafficCells.length; i++) {
      visibleCells[i] = frustum.intersectsBox(trafficCells[i]) ? 1 : 0;
    }

    // Retain the original blending order even where roads overlap.
    let roadCount = 0;
    let visibleCount = 0;
    for (const road of trafficRoads) {
      if (visibleCells[road.cell] === 0) continue;
      visibleRoads[roadCount++] = road;
      visibleCount += road.end - road.start;
    }
    if (!roadCount) {
      geometry.setDrawRange(0, 0);
      return;
    }

    // Each road owns a unique contiguous range. Its first or last car
    // identifies the entire road at the corresponding end of the old draw.
    const { start, count: oldCount } = geometry.drawRange;
    const end = start + oldCount;
    let first = 0;
    let last = roadCount;
    let prefix = 0;
    let suffix = 0;
    if (start + visibleCount <= indexArray.length) {
      while (first < last && prefix < oldCount) {
        const road = visibleRoads[first];
        if (indexArray[start + prefix] !== road.start) break;
        prefix += road.end - road.start;
        first++;
      }
    }
    if (end >= visibleCount) {
      while (last > first && suffix < oldCount) {
        const road = visibleRoads[last - 1];
        if (indexArray[end - suffix - 1] !== road.end - 1) break;
        suffix += road.end - road.start;
        last--;
      }
    }

    // A length change shifts one end. Anchor the larger reusable span,
    // or leave space on both sides when the whole draw needs rewriting.
    let drawStart = start;
    if (!prefix && !suffix) {
      const left = visibleRoads[0].start;
      const right = visibleRoads[roadCount - 1].end;
      drawStart = left + Math.floor((right - left - visibleCount) / 2);
    } else if (visibleCount !== oldCount) {
      if (suffix > prefix) {
        drawStart = end - visibleCount;
        first = 0;
        prefix = 0;
      } else {
        last = roadCount;
      }
    }

    if (first < last) {
      let updateStart = drawStart + prefix;
      let updateEnd = updateStart;
      for (let i = first; i < last; i++) {
        const road = visibleRoads[i];
        for (let car = road.start; car < road.end; car++) indexArray[updateEnd++] = car;
      }
      // Include any writes still pending from an earlier view.
      for (const range of index.updateRanges) {
        updateStart = Math.min(updateStart, range.start);
        updateEnd = Math.max(updateEnd, range.start + range.count);
      }
      index.clearUpdateRanges();
      index.addUpdateRange(updateStart, updateEnd - updateStart);
      index.needsUpdate = true;
    }
    geometry.setDrawRange(drawStart, visibleCount);
  };
  points.frustumCulled = false;
  points.renderOrder = 2;
  return points;
}
