/**
 * @file Wireframe view under a memory budget.
 *
 * `material.wireframe` makes three.js build a line index for every geometry it draws
 * and keep it until that geometry is disposed. With hundreds of megabytes of city
 * tiles resident, switching it on exhausts memory in one frame. This view builds the
 * line indices itself, nearest meshes first, under a total and a per-frame budget,
 * shares every vertex attribute with the source geometry, and frees the indices when
 * they fall out of the budget or the view is switched off.
 *
 * For one render each selected mesh draws a proxy geometry as line segments; meshes
 * without a line index this frame are hidden. Points and lines are left as they are.
 * The scene's own fragment shaders colour a building's edges as dark frames and skip
 * them under the background stencil masks, so the lines take a flat colour instead,
 * keeping each material's vertex shader so they stay where the surfaces are drawn.
 * Only meshes under the given roots become lines; the rest of the scene keeps its
 * surfaces.
 */
import * as THREE from 'three';

/** Line-index bytes kept at once. */
const BUDGET_BYTES = 128 * 2 ** 20;
/** Line-index bytes built per frame, so switching on spreads the work over frames. */
const FRAME_BUILD_BYTES = 16 * 2 ** 20;

/** Kept under the bloom threshold so a dense block of edges does not flare. */
const LINE_COLOR = new THREE.Color(0.3, 0.68, 0.95);
/** Lines dim towards 20% over this many metres so far blocks do not fill in. */
const FADE_METRES = 5000;

const LINE_RGB = LINE_COLOR.toArray()
  .map((channel) => channel.toFixed(3))
  .join(', ');

const LINE_FRAGMENT = /* glsl */ `
void main() {
  // Under a perspective projection gl_FragCoord.w is the reciprocal of the view depth.
  float fade = 0.2 + 0.8 * exp(-1.0 / (gl_FragCoord.w * ${FADE_METRES.toFixed(1)}));
  gl_FragColor = vec4(vec3(${LINE_RGB}) * fade, 1.0);
}
`;

interface Entry {
  readonly source: THREE.BufferGeometry;
  readonly proxy: THREE.BufferGeometry;
  readonly bytes: number;
  readonly version: number;
  readonly onDispose: () => void;
  used: number;
}

interface Candidate {
  mesh: THREE.Mesh;
  distance: number;
}

/** Mutable view of the type flags three.js reads to pick the draw mode. */
type Drawable = THREE.Object3D & { isMesh?: boolean; isLine?: boolean; isLineSegments?: boolean };

/** Source data version a line index was built from. */
function sourceVersion(geometry: THREE.BufferGeometry): number {
  const position = geometry.getAttribute('position');
  if (geometry.index) return geometry.index.version;
  return position instanceof THREE.InterleavedBufferAttribute
    ? position.data.version
    : position.version;
}

/** Triangle edges as line segments: a-b, b-c, c-a for every triangle. */
export function lineIndex(geometry: THREE.BufferGeometry): THREE.BufferAttribute {
  const index = geometry.index;
  const vertices = geometry.getAttribute('position').count;
  const triangles = Math.floor((index ? index.count : vertices) / 3);
  // 0xffff is the primitive-restart index; three.js switches type at the same count.
  const lines =
    vertices >= 0xffff ? new Uint32Array(triangles * 6) : new Uint16Array(triangles * 6);
  const source = index?.array;
  for (let t = 0, j = 0; t < triangles; t++) {
    const a = source ? source[t * 3] : t * 3;
    const b = source ? source[t * 3 + 1] : t * 3 + 1;
    const c = source ? source[t * 3 + 2] : t * 3 + 2;
    lines[j++] = a;
    lines[j++] = b;
    lines[j++] = b;
    lines[j++] = c;
    lines[j++] = c;
    lines[j++] = a;
  }
  return new THREE.BufferAttribute(lines, 1);
}

function lineBytes(geometry: THREE.BufferGeometry): number {
  const vertices = geometry.getAttribute('position').count;
  const triangles = Math.floor((geometry.index ? geometry.index.count : vertices) / 3);
  return triangles * 6 * (vertices >= 0xffff ? 4 : 2);
}

/** Sets the proxy's ranges to the source's, in line-index units. */
function syncRanges(source: THREE.BufferGeometry, proxy: THREE.BufferGeometry): void {
  proxy.setDrawRange(source.drawRange.start * 2, source.drawRange.count * 2);
  proxy.clearGroups();
  for (const group of source.groups) {
    proxy.addGroup(group.start * 2, group.count * 2, group.materialIndex);
  }
}

export class WireframeView {
  private readonly entries = new Map<THREE.BufferGeometry, Entry>();
  private readonly materials = new Map<THREE.Material, THREE.Material>();
  private readonly basicLine = new THREE.MeshBasicMaterial({ color: LINE_COLOR });
  private readonly frustum = new THREE.Frustum();
  private readonly projection = new THREE.Matrix4();
  private readonly sphere = new THREE.Sphere();
  private readonly cameraPosition = new THREE.Vector3();
  private bytes = 0;
  private frame = 0;

  /** Line-index bytes currently held. */
  get heldBytes(): number {
    return this.bytes;
  }

  /** Runs `render` with visible meshes under `roots` drawn as wireframes, then restores them. */
  render(roots: readonly THREE.Object3D[], camera: THREE.Camera, render: () => void): void {
    this.frame++;
    const hidden: THREE.Object3D[] = [];
    const candidates = this.collect(roots, camera, hidden);
    const swapped: [
      THREE.Mesh,
      THREE.BufferGeometry,
      THREE.BufferGeometry,
      THREE.Material | THREE.Material[],
    ][] = [];
    let built = 0;

    for (const { mesh } of candidates) {
      const source = mesh.geometry;
      let entry = this.entries.get(source);
      if (entry && entry.version !== sourceVersion(source)) {
        this.releaseEntry(entry);
        entry = undefined;
      }
      if (!entry) {
        const cost = lineBytes(source);
        const fits = built === 0 || built + cost <= FRAME_BUILD_BYTES;
        if (fits && this.makeRoom(cost)) {
          entry = this.build(source, cost);
          built += cost;
        }
      }
      if (!entry) {
        hidden.push(mesh);
        continue;
      }
      entry.used = this.frame;
      syncRanges(source, entry.proxy);
      swapped.push([mesh, source, entry.proxy, mesh.material]);
    }

    try {
      for (const object of hidden) object.visible = false;
      for (const [mesh, , proxy, material] of swapped) {
        mesh.geometry = proxy;
        mesh.material = Array.isArray(material)
          ? material.map((each) => this.lineMaterial(each))
          : this.lineMaterial(material);
        const drawable = mesh as Drawable;
        drawable.isMesh = false;
        drawable.isLine = true;
        drawable.isLineSegments = true;
      }
      render();
    } finally {
      for (const [mesh, source, , material] of swapped) {
        mesh.geometry = source;
        mesh.material = material;
        const drawable = mesh as Drawable;
        drawable.isMesh = true;
        delete drawable.isLine;
        delete drawable.isLineSegments;
      }
      for (const object of hidden) object.visible = true;
    }
  }

  /** Frees every line index and line material; called when the view is switched off. */
  release(): void {
    for (const entry of [...this.entries.values()]) this.releaseEntry(entry);
    for (const source of [...this.materials.keys()]) this.releaseMaterial(source);
  }

  /** The flat-coloured stand-in for `source`, sharing its vertex shader and uniforms. */
  private lineMaterial(source: THREE.Material): THREE.Material {
    const cached = this.materials.get(source);
    if (cached) return cached;
    let line: THREE.Material = this.basicLine;
    if ((source as THREE.ShaderMaterial).isShaderMaterial) {
      const shader = source as THREE.ShaderMaterial;
      line = new THREE.ShaderMaterial({
        vertexShader: shader.vertexShader,
        fragmentShader: LINE_FRAGMENT,
        uniforms: shader.uniforms,
        defines: shader.defines,
        vertexColors: shader.vertexColors,
        depthFunc: shader.depthFunc,
        depthTest: shader.depthTest,
        depthWrite: shader.depthWrite,
      });
    }
    this.materials.set(source, line);
    source.addEventListener('dispose', this.onMaterialDispose);
    return line;
  }

  private readonly onMaterialDispose = (event: { target: THREE.Material }): void => {
    this.releaseMaterial(event.target);
  };

  private releaseMaterial(source: THREE.Material): void {
    const line = this.materials.get(source);
    if (!line) return;
    this.materials.delete(source);
    source.removeEventListener('dispose', this.onMaterialDispose);
    if (line !== this.basicLine) line.dispose();
  }

  /** Visible meshes in the camera's frustum, nearest first; the rest go to `hidden`. */
  private collect(
    roots: readonly THREE.Object3D[],
    camera: THREE.Camera,
    hidden: THREE.Object3D[],
  ): Candidate[] {
    camera.updateMatrixWorld();
    this.projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.projection);
    this.cameraPosition.setFromMatrixPosition(camera.matrixWorld);

    const candidates: Candidate[] = [];
    const visit = (object: THREE.Object3D): void => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh) return;
      // Off-screen meshes would still reach the water's mirror as solid surfaces.
      if (
        !mesh.geometry.getAttribute('position') ||
        (mesh.frustumCulled && !this.frustum.intersectsObject(mesh))
      ) {
        hidden.push(mesh);
        return;
      }
      const instanced = (mesh as THREE.InstancedMesh).isInstancedMesh
        ? (mesh as THREE.InstancedMesh)
        : null;
      if (instanced && !instanced.boundingSphere) instanced.computeBoundingSphere();
      if (!instanced && !mesh.geometry.boundingSphere) mesh.geometry.computeBoundingSphere();
      const bounds = instanced?.boundingSphere ?? mesh.geometry.boundingSphere;
      let distance = 0;
      if (bounds) {
        this.sphere.copy(bounds).applyMatrix4(mesh.matrixWorld);
        distance = Math.max(0, this.sphere.distanceToPoint(this.cameraPosition));
      }
      candidates.push({ mesh, distance });
    };
    for (const root of roots) root.traverseVisible(visit);
    candidates.sort((a, b) => a.distance - b.distance);
    return candidates;
  }

  /** Evicts indices not drawn this frame, least recently drawn first, until `bytes` fit. */
  private makeRoom(bytes: number): boolean {
    if (bytes > BUDGET_BYTES) return false;
    while (this.bytes + bytes > BUDGET_BYTES) {
      let oldest: Entry | null = null;
      for (const entry of this.entries.values()) {
        if (entry.used < this.frame && (!oldest || entry.used < oldest.used)) oldest = entry;
      }
      if (!oldest) return false;
      this.releaseEntry(oldest);
    }
    return true;
  }

  private build(source: THREE.BufferGeometry, bytes: number): Entry {
    const proxy = new THREE.BufferGeometry();
    // Shared attribute objects map to the same GPU buffers; only the index is new.
    proxy.attributes = source.attributes;
    proxy.morphAttributes = source.morphAttributes;
    proxy.setIndex(lineIndex(source));
    proxy.boundingBox = source.boundingBox;
    proxy.boundingSphere = source.boundingSphere;
    const entry: Entry = {
      source,
      proxy,
      bytes,
      version: sourceVersion(source),
      onDispose: () => this.releaseEntry(entry),
      used: this.frame,
    };
    source.addEventListener('dispose', entry.onDispose);
    this.entries.set(source, entry);
    this.bytes += bytes;
    return entry;
  }

  private releaseEntry(entry: Entry): void {
    if (this.entries.get(entry.source) !== entry) return;
    this.entries.delete(entry.source);
    this.bytes -= entry.bytes;
    entry.source.removeEventListener('dispose', entry.onDispose);
    // Detach the shared attributes first: disposing the proxy frees whatever it still holds.
    entry.proxy.attributes = {};
    entry.proxy.morphAttributes = {};
    entry.proxy.dispose();
  }
}
