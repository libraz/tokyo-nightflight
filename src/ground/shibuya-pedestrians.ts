import * as THREE from 'three';
import type { SharedUniforms } from '../environment.ts';
import { SIGNAL_PERIOD, WALK_END, WALK_START } from './shibuya-signal.ts';

type Point = readonly [number, number];
export type CrossingCorners = readonly [Point, Point, Point, Point];

interface Walker {
  startX: number;
  startZ: number;
  endX: number;
  endZ: number;
  duration: number;
  delay: number;
  scale: number;
  yaw: number;
  tint: number;
}

const CROWD_PER_CROSSING = 36;
const LANES = 6;

function randomFor(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x1_0000_0000;
  };
}

function edgePoint(a: Point, b: Point, t: number): [number, number] {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

function makeWalkers(crossings: readonly CrossingCorners[]): Walker[] {
  const walkers: Walker[] = [];
  crossings.forEach((corners, crossingIndex) => {
    const random = randomFor(0x51_1b_00 + crossingIndex * 0x9e37);
    const [a, b, c, d] = corners;
    for (let i = 0; i < CROWD_PER_CROSSING; i++) {
      const reverse = i >= CROWD_PER_CROSSING / 2;
      const lane = 2 * (i % (LANES / 2)) + (reverse ? 1 : 0);
      const row = Math.floor((i % (CROWD_PER_CROSSING / 2)) / (LANES / 2));
      const lateral = THREE.MathUtils.clamp(
        (lane + 0.5 + (random() - 0.5) * 0.9) / LANES,
        0.035,
        0.965,
      );
      const queueDepth = (row + 0.16 + random() * 0.68) * 0.68;
      const from = reverse ? edgePoint(d, c, lateral) : edgePoint(a, b, lateral);
      const to = reverse ? edgePoint(a, b, lateral) : edgePoint(d, c, lateral);
      const dx = to[0] - from[0];
      const dz = to[1] - from[1];
      const length = Math.hypot(dx, dz);
      const delay = random() * 10;
      const duration = Math.min(
        WALK_END - WALK_START - delay - 0.5,
        Math.max(12, length / (1.0 + random() * 0.34)),
      );
      const setback = queueDepth / length;
      const darkChance = random();
      const tint = darkChance < 0.78 ? 0.52 + random() * 0.36 : 0.88 + random() * 0.17;
      walkers.push({
        startX: from[0] - dx * setback,
        startZ: from[1] - dz * setback,
        endX: to[0] + dx * setback,
        endZ: to[1] + dz * setback,
        duration,
        delay,
        scale: 0.88 + random() * 0.22,
        yaw: Math.atan2(dx, dz) + (random() - 0.5) * 0.24,
        tint,
      });
    }
  });
  return walkers;
}

function appendPart(
  target: { positions: number[]; colors: number[]; indices: number[] },
  geometry: THREE.BufferGeometry,
  color: THREE.Color,
): void {
  const positions = geometry.getAttribute('position');
  const first = target.positions.length / 3;
  for (let i = 0; i < positions.count; i++) {
    target.positions.push(positions.getX(i), positions.getY(i), positions.getZ(i));
    target.colors.push(color.r, color.g, color.b);
  }
  const indices = geometry.getIndex();
  if (indices) {
    for (let i = 0; i < indices.count; i++) target.indices.push(first + indices.getX(i));
  } else {
    for (let i = 0; i < positions.count; i++) target.indices.push(first + i);
  }
}

function personGeometry(): THREE.BufferGeometry {
  const data = {
    positions: [] as number[],
    colors: [] as number[],
    indices: [] as number[],
  };
  const addBox = (
    size: [number, number, number],
    position: [number, number, number],
    rotationX = 0,
    color = '#222b32',
  ) => {
    const part = new THREE.BoxGeometry(...size);
    part.rotateX(rotationX);
    part.translate(...position);
    appendPart(data, part, new THREE.Color(color));
    part.dispose();
  };

  // A soft, flat oval gives the figure a small contact shadow on the pavement.
  const shadow = new THREE.CircleGeometry(1, 12);
  shadow.rotateX(-Math.PI / 2);
  shadow.scale(0.25, 1, 0.42);
  shadow.translate(0, 0.012, 0);
  appendPart(data, shadow, new THREE.Color('#111315'));
  shadow.dispose();

  addBox([0.36, 0.56, 0.26], [0, 1.02, 0], 0, '#697887');
  addBox([0.13, 0.13, 0.13], [0, 1.36, 0], 0, '#856c59');
  const head = new THREE.OctahedronGeometry(0.14, 1);
  head.translate(0, 1.52, 0);
  appendPart(data, head, new THREE.Color('#927760'));
  head.dispose();

  addBox([0.12, 0.47, 0.13], [-0.245, 1.0, 0.045], -0.16, '#3b4850');
  addBox([0.12, 0.47, 0.13], [0.245, 1.0, -0.045], 0.16, '#3b4850');
  addBox([0.11, 0.1, 0.1], [-0.245, 0.74, 0.08], 0, '#80654f');
  addBox([0.11, 0.1, 0.1], [0.245, 0.74, -0.08], 0, '#80654f');
  addBox([0.13, 0.59, 0.14], [-0.105, 0.38, 0.075], 0.2, '#303840');
  addBox([0.13, 0.59, 0.14], [0.105, 0.38, -0.075], -0.2, '#252d34');
  addBox([0.15, 0.1, 0.27], [-0.105, 0.045, 0.18], 0, '#171b20');
  addBox([0.15, 0.1, 0.27], [0.105, 0.045, -0.03], 0, '#171b20');

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(data.positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(data.colors, 3));
  geometry.setIndex(data.indices);
  geometry.computeBoundingSphere();
  return geometry;
}

/** Builds a deterministic, animated crowd in one instanced draw call. */
export function buildShibuyaPedestrians(
  crossings: readonly CrossingCorners[],
  uniforms: SharedUniforms,
): THREE.InstancedMesh {
  const walkers = makeWalkers(crossings);
  const material = new THREE.MeshBasicMaterial({
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    toneMapped: false,
  });
  const mesh = new THREE.InstancedMesh(personGeometry(), material, walkers.length);
  mesh.name = 'Shibuya Pedestrians';
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.renderOrder = 2;

  const dummy = new THREE.Object3D();
  for (let i = 0; i < walkers.length; i++) {
    mesh.setColorAt(i, new THREE.Color().setScalar(walkers[i].tint));
  }
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;

  const center = new THREE.Vector3(-4657, 0, 1387.5);
  mesh.boundingSphere = new THREE.Sphere(center, 90);
  mesh.onBeforeRender = (_renderer, _scene, camera) => {
    const distance = camera.position.distanceTo(center);
    if (distance > 920) {
      material.opacity = 0;
      mesh.count = 0;
      return;
    }
    mesh.count = walkers.length;
    const seconds = uniforms.uTime.value;
    const cycle = Math.floor(seconds / SIGNAL_PERIOD);
    const phase = ((seconds % SIGNAL_PERIOD) + SIGNAL_PERIOD) % SIGNAL_PERIOD;
    const reverseCycle = cycle % 2 !== 0;
    for (let i = 0; i < walkers.length; i++) {
      const walker = walkers[i];
      // Each stream flips its travel direction on the next signal cycle.
      const progress = THREE.MathUtils.clamp(
        (phase - WALK_START - walker.delay) / walker.duration,
        0,
        1,
      );
      const t = reverseCycle ? 1 - progress : progress;
      const x = THREE.MathUtils.lerp(walker.startX, walker.endX, t);
      const z = THREE.MathUtils.lerp(walker.startZ, walker.endZ, t);
      const yaw = walker.yaw + (reverseCycle ? Math.PI : 0);
      const bob = progress > 0 && progress < 1 ? Math.sin(phase * 11 + i * 1.7) * 0.026 : 0;
      dummy.position.set(x, 0.36 + bob, z);
      dummy.rotation.set(0, yaw, 0);
      dummy.scale.setScalar(walker.scale);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
    material.opacity = 1 - THREE.MathUtils.smoothstep(distance, 240, 920);
  };
  return mesh;
}
