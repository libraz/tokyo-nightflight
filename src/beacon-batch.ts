import * as THREE from 'three';
import { cullUnlitBeacons } from './visibility.ts';

interface BeaconSource {
  positions: Float32Array;
  phases: Float32Array;
  culler: THREE.Points;
}

function makeGeometry(capacity: number): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  const positions = new THREE.BufferAttribute(new Float32Array(capacity * 3), 3);
  const phases = new THREE.BufferAttribute(new Float32Array(capacity), 1);
  positions.setUsage(THREE.DynamicDrawUsage);
  phases.setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('position', positions);
  geometry.setAttribute('aPhase', phases);
  return geometry;
}

/** Combines visible tile roof lights into one draw while preserving tile culling. */
export class BeaconBatch {
  readonly points: THREE.Points<THREE.BufferGeometry, THREE.Material>;
  private readonly sources = new WeakMap<THREE.Object3D, BeaconSource>();
  private readonly active = new Map<THREE.Object3D, BeaconSource>();
  private readonly selected: BeaconSource[] = [];
  private capacity = 256;
  private readonly time: THREE.IUniform<number>;
  private readonly intensity: THREE.IUniform<number>;

  constructor(
    material: THREE.Material,
    time: THREE.IUniform<number>,
    intensity: THREE.IUniform<number>,
  ) {
    this.time = time;
    this.intensity = intensity;
    this.points = new THREE.Points(makeGeometry(this.capacity), material);
    this.points.intersectsFrustum = (frustum) => this.intersectsFrustum(frustum);
  }

  /** Stores a tile's immutable local-city light samples. */
  set(scene: THREE.Object3D, positions: Float32Array, phases: Float32Array): void {
    if (positions.length % 3 !== 0 || positions.length / 3 !== phases.length) {
      throw new RangeError('Beacon position and phase counts must match');
    }
    if (positions.length === 0) {
      this.remove(scene);
      return;
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
    const culler = new THREE.Points(geometry, this.points.material);
    cullUnlitBeacons(culler, this.time, this.intensity);
    const source = { positions, phases, culler };
    const wasActive = this.active.has(scene);
    this.sources.set(scene, source);
    if (wasActive) this.active.set(scene, source);
  }

  /** Tracks the renderer's primary-view tile visibility changes. */
  setVisible(scene: THREE.Object3D, visible: boolean): void {
    const source = this.sources.get(scene);
    if (!source) return;
    if (visible) this.active.set(scene, source);
    else this.active.delete(scene);
  }

  /** Removes the tile before its geometry is disposed by the city loader. */
  remove(scene: THREE.Object3D): void {
    this.active.delete(scene);
    const source = this.sources.get(scene);
    source?.culler.geometry.dispose();
    this.sources.delete(scene);
  }

  private intersectsFrustum(frustum: THREE.Frustum | THREE.FrustumArray): boolean {
    const selected = this.selected;
    let tiles = 0;
    let count = 0;
    let changed = false;
    if (this.intensity.value > 0) {
      for (const [scene, source] of this.active) {
        // Water temporarily hides distant tile scenes while drawing the reflection.
        if (!scene.visible || !source.culler.intersectsFrustum(frustum)) continue;
        if (selected[tiles] !== source) {
          selected[tiles] = source;
          changed = true;
        }
        tiles++;
        count += source.phases.length;
      }
    }

    // If only the tail disappeared, the existing GPU prefix is still correct.
    selected.length = tiles;
    if (count > this.capacity) this.grow(count);
    const geometry = this.points.geometry;
    geometry.setDrawRange(0, count);
    if (!changed) return count > 0;

    const positions = geometry.getAttribute('position') as THREE.BufferAttribute;
    const phases = geometry.getAttribute('aPhase') as THREE.BufferAttribute;
    const positionArray = positions.array as Float32Array;
    const phaseArray = phases.array as Float32Array;
    let positionOffset = 0;
    let phaseOffset = 0;
    for (const source of selected) {
      positionArray.set(source.positions, positionOffset);
      phaseArray.set(source.phases, phaseOffset);
      positionOffset += source.positions.length;
      phaseOffset += source.phases.length;
    }
    positions.clearUpdateRanges();
    phases.clearUpdateRanges();
    positions.addUpdateRange(0, positionOffset);
    phases.addUpdateRange(0, phaseOffset);
    positions.needsUpdate = true;
    phases.needsUpdate = true;
    return true;
  }

  private grow(required: number): void {
    const old = this.points.geometry;
    while (this.capacity < required) this.capacity *= 2;
    this.points.geometry = makeGeometry(this.capacity);
    old.dispose();
  }
}
