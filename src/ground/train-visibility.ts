import * as THREE from 'three';
import { withinSymmetricFrustumMargin } from '../visibility.ts';

function trainBounds(
  samples: Float32Array,
  point: THREE.Vector3,
  first: number,
  last: number,
): THREE.Box3 {
  const bounds = new THREE.Box3();
  for (let i = first; i <= last; i++) bounds.expandByPoint(point.fromArray(samples, i * 4));
  bounds.expandByScalar(5);
  bounds.max.y = Math.max(bounds.max.y, -bounds.min.y);
  bounds.min.y = -bounds.max.y;
  return bounds;
}

/** Keep the original rows intact so a turn can bring any route back into view. */
function instanceRows(source: Float32Array | Uint8Array, size: number) {
  const attribute = new THREE.InstancedBufferAttribute(source.slice(), size, false);
  attribute.setUsage(THREE.DynamicDrawUsage);
  return {
    attribute,
    copy(start: number, end: number, destination: number) {
      let out = destination * size;
      for (let i = start * size; i < end * size; i++) attribute.array[out++] = source[i];
    },
    upload(start: number, end: number) {
      if (end <= start) return;
      let updateStart = start * size;
      let updateEnd = end * size;
      for (const range of attribute.updateRanges) {
        updateStart = Math.min(updateStart, range.start);
        updateEnd = Math.max(updateEnd, range.start + range.count);
      }
      attribute.clearUpdateRanges();
      attribute.addUpdateRange(updateStart, updateEnd - updateStart);
      attribute.needsUpdate = true;
    },
  };
}

function trainRoutes(
  atlas: THREE.DataTexture,
  paths: number[],
  bodyCount: number,
  glowCount: number,
) {
  const samples = atlas.image.data as Float32Array;
  const point = new THREE.Vector3();
  const routes = [];
  const chunkSegments = 48;
  const chunkOverlap = 4;
  let bodyEnd = 0;
  let beamEnd = bodyCount;
  while (bodyEnd < bodyCount) {
    const bodyStart = bodyEnd;
    const beamStart = beamEnd;
    const first = paths[bodyStart * 4];
    const last = first + paths[bodyStart * 4 + 1];
    while (bodyEnd < bodyCount && paths[bodyEnd * 4] === first) bodyEnd++;
    while (beamEnd < glowCount && paths[beamEnd * 4] === first) beamEnd++;

    // The shader clamps even the headlights to this sample range. Allow for
    // the 9 m wide glow and the roof, then include the mirrored heights too.
    const segmentCount = last - first;
    let bounds: THREE.Box3;
    let chunks: THREE.Box3[] | undefined;
    if (segmentCount > chunkSegments) {
      chunks = [];
      bounds = new THREE.Box3();
      for (let start = 0; start < segmentCount; start += chunkSegments) {
        // Four samples span about 48 m at the train atlas spacing, covering
        // the longest car and headlight beam across each chunk boundary.
        const sampleStart = Math.max(0, start - chunkOverlap);
        const sampleEnd = Math.min(segmentCount, start + chunkSegments + chunkOverlap);
        const chunk = trainBounds(samples, point, first + sampleStart, first + sampleEnd);
        chunks.push(chunk);
        bounds.union(chunk);
      }
    } else {
      bounds = trainBounds(samples, point, first, last);
    }

    routes.push({ bodyStart, bodyEnd, beamStart, beamEnd, bounds, chunks, visible: true });
  }
  return routes;
}

function cachedView(radius: number) {
  const margin = 150;
  const previous = new THREE.Frustum();
  const expanded = new THREE.Frustum();
  let valid = false;

  return (view: THREE.Frustum | THREE.FrustumArray) => {
    if (!('planes' in view)) {
      valid = false;
      return view;
    }
    if (valid && withinSymmetricFrustumMargin(view, previous, radius, margin)) return null;
    valid = true;
    previous.copy(view);
    expanded.copy(view);
    for (const plane of expanded.planes) plane.constant += margin;
    return expanded;
  };
}

/** Bodies and window light share a prefix. Only the glow pass draws the beam suffix. */
export function createTrainVisibility(
  body: THREE.InstancedBufferGeometry,
  glow: THREE.InstancedBufferGeometry,
  atlas: THREE.DataTexture,
  paths: number[],
  cars: number[],
  colors: Uint8Array,
  beams: Uint8Array,
) {
  const path = instanceRows(new Float32Array(paths), 4);
  const car = instanceRows(new Float32Array(cars), 4);
  const livery = instanceRows(colors, 1);
  const beam = instanceRows(beams, 1);
  for (const geometry of [body, glow]) {
    geometry.setAttribute('aPath', path.attribute);
    geometry.setAttribute('aCar', car.attribute);
  }
  body.setAttribute('aLivery', livery.attribute);
  glow.setAttribute('aBeam', beam.attribute);
  body.instanceCount = colors.length;
  glow.instanceCount = beams.length;

  const routes = trainRoutes(atlas, paths, body.instanceCount, glow.instanceCount);

  const sphere = new THREE.Sphere();
  let radius = 0;
  for (const { bounds } of routes) {
    bounds.getBoundingSphere(sphere);
    radius = Math.max(radius, sphere.center.length() + sphere.radius);
  }
  const viewToCheck = cachedView(radius);

  // Three checks visibility before uploading attributes. Both passes use
  // the same compacted rows, even if the first one was the glow pass.
  return (frustum: THREE.Frustum | THREE.FrustumArray) => {
    const view = viewToCheck(frustum);
    if (!view) return body.instanceCount > 0;
    let firstChangedRoute = -1;
    let visibleBodyPrefix = 0;
    for (let i = 0; i < routes.length; i++) {
      const route = routes[i];
      let visible = view.intersectsBox(route.bounds);
      if (visible && route.chunks) {
        visible = false;
        for (const chunk of route.chunks) {
          if (!view.intersectsBox(chunk)) continue;
          visible = true;
          break;
        }
      }
      if (route.visible !== visible) {
        route.visible = visible;
        if (firstChangedRoute < 0) firstChangedRoute = i;
      }
      if (firstChangedRoute < 0 && route.visible)
        visibleBodyPrefix += route.bodyEnd - route.bodyStart;
    }
    if (firstChangedRoute < 0) return body.instanceCount > 0;

    const previousBodyCount = body.instanceCount;
    let bodyCount = visibleBodyPrefix;
    for (let i = firstChangedRoute; i < routes.length; i++) {
      const { visible, bodyStart, bodyEnd } = routes[i];
      if (!visible) continue;
      path.copy(bodyStart, bodyEnd, bodyCount);
      car.copy(bodyStart, bodyEnd, bodyCount);
      livery.copy(bodyStart, bodyEnd, bodyCount);
      bodyCount += bodyEnd - bodyStart;
    }
    body.instanceCount = bodyCount;
    livery.upload(visibleBodyPrefix, bodyCount);
    if (bodyCount > previousBodyCount) {
      beam.attribute.array.fill(0, previousBodyCount, bodyCount);
    }
    let glowCount = bodyCount;
    for (const { visible, beamStart, beamEnd } of routes) {
      if (!visible) continue;
      path.copy(beamStart, beamEnd, glowCount);
      car.copy(beamStart, beamEnd, glowCount);
      beam.copy(beamStart, beamEnd, glowCount);
      glowCount += beamEnd - beamStart;
    }
    glow.instanceCount = glowCount;
    path.upload(visibleBodyPrefix, glowCount);
    car.upload(visibleBodyPrefix, glowCount);
    // The first moved beam row is the smaller body count. Earlier body rows stay zero.
    beam.upload(Math.min(previousBodyCount, bodyCount), glowCount);
    return glowCount > 0;
  };
}
