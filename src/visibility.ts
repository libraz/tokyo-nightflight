import type * as THREE from 'three';
import { Box3, Matrix4, Vector3 } from 'three';

const identityMatrix = new Matrix4();

function intersectsFrustumSides(frustum: THREE.Frustum | THREE.FrustumArray, box: Box3): boolean {
  // For array cameras keep the full range to cover every eye.
  if (!('planes' in frustum)) return true;
  for (let i = 0; i < 4; i++) {
    const { normal, constant } = frustum.planes[i];
    const x = normal.x > 0 ? box.max.x : box.min.x;
    const y = normal.y > 0 ? box.max.y : box.min.y;
    const z = normal.z > 0 ? box.max.z : box.min.z;
    if (normal.x * x + normal.y * y + normal.z * z + constant < 0) return false;
  }
  return true;
}

/** Flat, upward-facing overlays and distant lamps never contribute to the water mirror. */
export const MAIN_VIEW_LAYER = 1;

/**
 * For any point in the scene bounds, signed distance to a plane changes by at
 * most |point| * |delta normal| + |delta constant|. Compare normal views and
 * views reflected across sea level. This second comparison is safe only for
 * bounds symmetric around y=0. Reflection swaps left/right planes and flips
 * the vertical component of every plane normal.
 */
export function withinSymmetricFrustumMargin(
  view: THREE.Frustum,
  previous: THREE.Frustum,
  radius: number,
  margin: number,
): boolean {
  let sameOrientation = true;
  for (let i = 0; i < view.planes.length; i++) {
    const a = view.planes[i];
    const b = previous.planes[i];
    const displacement = Math.abs(a.constant - b.constant) + radius * a.normal.distanceTo(b.normal);
    if (displacement >= margin) {
      sameOrientation = false;
      break;
    }
  }
  if (sameOrientation) return true;

  for (let i = 0; i < view.planes.length; i++) {
    const a = view.planes[i];
    const reflected = previous.planes[i < 2 ? 1 - i : i];
    const dx = a.normal.x - reflected.normal.x;
    const dy = a.normal.y + reflected.normal.y;
    const dz = a.normal.z - reflected.normal.z;
    if (Math.abs(a.constant - reflected.constant) + radius * Math.hypot(dx, dy, dz) >= margin) {
      return false;
    }
  }
  return true;
}

/** Skip light-only draws before Three uploads geometry or builds the render list. */
export function cullWhenDark(
  object: THREE.Mesh | THREE.Points,
  intensity: THREE.IUniform<number>,
): void {
  object.intersectsFrustum = (frustum) => intensity.value > 0 && frustum.intersectsObject(object);
}

/**
 * Keep one contiguous range of static geometry elements that intersects the frustum.
 * Block sizes must contain whole primitives. Transformed objects draw the full range.
 */
export function createDrawRangeCuller(
  object: THREE.Mesh | THREE.Points,
  blockSize: number,
  sidePlanesOnly = false,
): (frustum: THREE.Frustum | THREE.FrustumArray) => boolean {
  if (!Number.isInteger(blockSize) || blockSize < 1) {
    throw new RangeError('Draw range block size must be a positive integer');
  }
  const geometry = object.geometry;
  const position = geometry.getAttribute('position');
  const index = geometry.index;
  const elementCount = index?.count ?? position.count;
  const blocks: THREE.Box3[] = [];
  const intersects = sidePlanesOnly
    ? intersectsFrustumSides
    : (frustum: THREE.Frustum | THREE.FrustumArray, box: Box3) => frustum.intersectsBox(box);
  const point = new Vector3();
  for (let start = 0; start < elementCount; start += blockSize) {
    const end = Math.min(start + blockSize, elementCount);
    const box = new Box3();
    for (let i = start; i < end; i++) {
      const vertex = index ? index.getX(i) : i;
      box.expandByPoint(point.fromBufferAttribute(position, vertex));
    }
    blocks.push(box.expandByScalar(2));
  }

  return (frustum) => {
    if (blocks.length === 0) {
      geometry.setDrawRange(0, 0);
      return false;
    }
    // The static boxes match world coordinates only while the group stays at the origin.
    if (!object.matrixWorld.equals(identityMatrix)) {
      geometry.setDrawRange(0, elementCount);
      return true;
    }
    let first = 0;
    while (first < blocks.length) {
      if (intersects(frustum, blocks[first])) break;
      first++;
    }
    if (first === blocks.length) {
      geometry.setDrawRange(0, 0);
      return false;
    }

    let last = blocks.length - 1;
    while (last > first) {
      if (intersects(frustum, blocks[last])) break;
      last--;
    }
    const start = first * blockSize;
    const end = Math.min((last + 1) * blockSize, elementCount);
    geometry.setDrawRange(start, end - start);
    return true;
  };
}

/** Cull ordered lights by contiguous raster rows before submitting their point draw. */
export function cullLightRows(
  points: THREE.Points,
  intensity: THREE.IUniform<number>,
  blockSize: number,
): void {
  const cullRange = createDrawRangeCuller(points, blockSize);
  points.intersectsFrustum = (frustum) => {
    if (!(intensity.value > 0)) {
      points.geometry.setDrawRange(0, 0);
      return false;
    }
    return cullRange(frustum);
  };
}

/** Cull flashing roof beacons only while every flashing phase is fully off. */
export function cullUnlitBeacons(
  points: THREE.Points,
  time: THREE.IUniform<number>,
  intensity: THREE.IUniform<number>,
): void {
  const phases = points.geometry.getAttribute('aPhase');
  const unique = new Set<number>();
  for (let i = 0; i < phases.count; i++) {
    const phase = phases.getX(i);
    // A single steady lamp keeps the whole tile on the normal spatial path.
    if (phase < 0 || !Number.isFinite(phase)) {
      cullWhenDark(points, intensity);
      return;
    }
    unique.add(phase);
  }

  // All corners of a roof share a phase. Match beaconVertex's float32 clock
  // and leave both edges of the off interval to the GPU.
  const offsets = [...unique];
  const guard = 1e-4;
  points.intersectsFrustum = (frustum) => {
    if (intensity.value <= 0) return false;
    const halfTime = Math.fround(time.value) * 0.5;
    for (const phase of offsets) {
      const sum = Math.fround(halfTime + phase);
      const cycle = sum - Math.floor(sum);
      if (cycle >= 0.5 + guard && cycle <= 1 - guard) continue;
      return frustum.intersectsObject(points);
    }
    return false;
  };
}
