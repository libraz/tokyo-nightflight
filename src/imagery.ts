/**
 * @file Daytime ground: aerial photograph tiles laid on the ground plane.
 *
 * Each zoom level keeps a square block of tiles around a point ahead of the camera;
 * finer levels cover less ground and draw over coarser ones, so resolution follows
 * distance. Full daylight skips covered parts of coarse tiles. Tiles are neither
 * fetched nor drawn at night.
 */
import * as THREE from 'three';
import type { SharedUniforms } from './environment.ts';
import { projectLonLat, unprojectLonLat } from './geo.ts';
import {
  ATMOSPHERE_GLSL,
  BACKGROUND_DEPTH_GLSL,
  BACKGROUND_ORDER,
  GROUND_GLSL,
  HASH_GLSL,
} from './shader-chunks.ts';

const TILE_ROOT = 'https://cyberjapandata.gsi.go.jp/xyz/seamlessphoto';
const MIN_ZOOM = 11;
const MAX_ZOOM = 17;
/** Tiles kept on each side of the centre tile of a level. */
const BLOCK_RADIUS = 3;
/** How far ahead of the camera a block is centred, as a share of its width. */
const LEAD = 0.3;
const LEAD_DISTANCE = 40075017 * Math.cos((35.67 * Math.PI) / 180) * (2 * BLOCK_RADIUS + 1) * LEAD;
const MAX_REQUESTS = 8;
const MAX_SPECULATIVE_REQUESTS = 2;
const MAX_SPECULATIVE_TILES = 28;
const MAX_ANISOTROPY = 8;
/** Four cells per axis follow the local projection and match the 4 × 4 coverage mask. */
const SEGMENTS = 4;
/** Photograph brightness to albedo under the light it was taken in. */
const ALBEDO_GAIN = 0.85;

const vertex = /* glsl */ `
varying vec2 vUv;
varying vec3 vPos;
void main() {
  vUv = uv;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vPos = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
  ${BACKGROUND_DEPTH_GLSL}
}
`;

const fragment = /* glsl */ `
uniform sampler2D uMap;
uniform float uDaylight;
varying vec2 vUv;
varying vec3 vPos;
${HASH_GLSL}
${ATMOSPHERE_GLSL}
${GROUND_GLSL}

void main() {
  float dist = distance(vPos, cameraPosition);
  vec3 albedo = texture2D(uMap, vUv).rgb * ${ALBEDO_GAIN};
  vec3 color = albedo * (uAmbient + uKeyColor * max(uKeyDir.y, 0.0));
  gl_FragColor = vec4(
    mix(color, hazeColor(vPos), surfaceFog(dist)) + outskirtLamps(vPos.xz) * lightFog(dist),
    uDaylight);
}
`;

type Block = [zoom: number, x: number, y: number];

interface Tile {
  zoom: number;
  x: number;
  y: number;
  mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> | null;
  coverageMask: number;
  texture: THREE.Texture | null;
  request: 'new' | 'requested' | 'preview-failed';
  current: boolean;
}

function tileLon(x: number, zoom: number): number {
  return (x / 2 ** zoom) * 360 - 180;
}

function tileLat(y: number, zoom: number): number {
  return (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / 2 ** zoom))) * 180) / Math.PI;
}

function intersectsTile(this: THREE.Mesh, frustum: THREE.Frustum | THREE.FrustumArray): boolean {
  if (!frustum.intersectsObject(this)) return false;
  const box = this.geometry.boundingBox;
  if (!box || !('planes' in frustum)) return true;
  // The vertices are already in world space at y = 0. Only tighten the four
  // side planes because the shader replaces projected depth with the far depth.
  for (let i = 0; i < 4; i++) {
    const { normal, constant } = frustum.planes[i];
    const x = normal.x > 0 ? box.max.x : box.min.x;
    const z = normal.z > 0 ? box.max.z : box.min.z;
    if (normal.x * x + normal.z * z + constant < 0) return false;
  }
  return true;
}

export class Imagery {
  readonly group = new THREE.Group();
  private readonly tiles = new Map<string, Tile>();
  private readonly queue: string[] = [];
  private readonly loader = new THREE.TextureLoader();
  private readonly fullIndices: Uint16Array;
  private readonly corner = new THREE.Vector3();
  private readonly forward = new THREE.Vector3();
  private readonly blocks: Block[] = Array.from({ length: MAX_ZOOM - MIN_ZOOM + 1 }, (_, index) => [
    MIN_ZOOM + index,
    Number.NaN,
    Number.NaN,
  ]);
  private readonly previewBlocks: Block[] = [
    [MAX_ZOOM - 1, Number.NaN, Number.NaN],
    [MAX_ZOOM, Number.NaN, Number.NaN],
  ];
  private previewEnabled = false;
  // One bit per tile in each row of a zoom block. Three zero bits on the
  // left let a four-wide neighbourhood straddle the edge without wrapping.
  private readonly loaded = this.blocks.map(() => new Uint16Array(2 * BLOCK_RADIUS + 1));
  private requests = 0;
  private speculativeRequests = 0;
  private coverageDirty = true;
  private opaque = false;
  private frontToBack = false;

  private readonly uniforms: SharedUniforms;
  private readonly detailBounds: THREE.Vector4;
  private readonly anisotropy: number;

  constructor(uniforms: SharedUniforms, detailBounds: THREE.Vector4, anisotropy: number) {
    this.uniforms = uniforms;
    this.detailBounds = detailBounds;
    this.anisotropy = anisotropy;
    const index: number[] = [];
    const row = SEGMENTS + 1;
    for (let j = 0; j < SEGMENTS; j++) {
      for (let i = 0; i < SEGMENTS; i++) {
        const a = j * row + i;
        index.push(a, a + row, a + 1, a + 1, a + row, a + row + 1);
      }
    }
    this.fullIndices = new Uint16Array(index);
    this.group.visible = false;
  }

  /** Keeps the tile blocks centred ahead of the camera while `active`. */
  update(
    camera: THREE.PerspectiveCamera,
    active: boolean,
    wireframe = false,
    preview: THREE.PerspectiveCamera | null = null,
  ): void {
    this.group.visible = active;
    if (!active) {
      if (this.previewEnabled) {
        this.previewEnabled = false;
        this.retarget();
      }
      return;
    }

    const changed = this.moveBlocks(camera, this.blocks);
    const previewChanged = preview && this.moveBlocks(preview, this.previewBlocks);
    if (changed || previewChanged || this.previewEnabled !== Boolean(preview)) {
      this.previewEnabled = Boolean(preview);
      this.retarget();
      if (changed) this.coverageDirty = true;
    }
    this.pump();
    // During a fade every layer contributes to the blended result.
    const opaque = this.uniforms.uDaylight.value === 1;
    const frontToBack = opaque && !wireframe;
    if (frontToBack !== this.frontToBack) {
      for (const tile of this.tiles.values()) {
        if (tile.mesh) this.updateMode(tile, frontToBack);
      }
      this.frontToBack = frontToBack;
    }
    if (opaque !== this.opaque || (opaque && this.coverageDirty)) {
      if (opaque) {
        for (const rows of this.loaded) rows.fill(0);
        for (const tile of this.tiles.values()) {
          if (!tile.mesh) continue;
          const level = tile.zoom - MIN_ZOOM;
          const block = this.blocks[level];
          const row = tile.y - block[2] + BLOCK_RADIUS;
          this.loaded[level][row] |= 1 << (tile.x - block[1] + BLOCK_RADIUS + 3);
        }
      }
      for (const tile of this.tiles.values()) {
        if (tile.mesh) {
          if (tile.zoom < MAX_ZOOM) this.updateCoverage(tile, opaque ? this.neighbours(tile) : 0);
        }
      }
      this.opaque = opaque;
      this.coverageDirty = false;
    }
  }

  private updateMode(tile: Tile, frontToBack: boolean): void {
    const mesh = tile.mesh;
    if (!mesh) return;
    const material = mesh.material;
    material.stencilZPass = frontToBack ? THREE.ReplaceStencilOp : THREE.KeepStencilOp;
    material.blending = frontToBack ? THREE.NoBlending : THREE.CustomBlending;
    mesh.renderOrder = frontToBack
      ? BACKGROUND_ORDER.ground - tile.zoom * 0.01
      : BACKGROUND_ORDER.imagery + tile.zoom * 0.01;
  }

  /** Next zoom's 4 × 4 tiles starting at (2x − 1, 2y − 1), in row-major order. */
  private neighbours(tile: Tile): number {
    const level = tile.zoom + 1 - MIN_ZOOM;
    const block = this.blocks[level];
    const rows = this.loaded[level];
    const x = 2 * tile.x - 1 - block[1] + BLOCK_RADIUS;
    const y = 2 * tile.y - 1 - block[2] + BLOCK_RADIUS;
    if (x < -3 || x >= rows.length || y < -3 || y >= rows.length) return 0;
    let mask = 0;
    for (let j = 0; j < 4; j++) {
      const row = y + j;
      if (row >= 0 && row < rows.length) mask |= ((rows[row] >> (x + 3)) & 15) << (4 * j);
    }
    return mask;
  }

  private updateCoverage(tile: Tile, mask: number): void {
    const mesh = tile.mesh;
    const index = mesh?.geometry.index;
    if (!mesh || !index || tile.coverageMask === mask) return;
    tile.coverageMask = mask;

    const position = mesh.geometry.getAttribute('position');
    const bounds = mesh.geometry.boundingBox?.makeEmpty();
    const indices = index.array;
    let count = 0;
    let changed = false;
    for (let j = 0; j < SEGMENTS; j++) {
      for (let i = 0; i < SEGMENTS; i++) {
        // Projected edges can differ between zooms. Require the child and
        // its three neighbours at the child corner nearest this cell.
        const shift = ((j + 1) >> 1) * 4 + ((i + 1) >> 1);
        const required = 0x33 << shift;
        if ((mask & required) === required) continue;

        const cell = (j * SEGMENTS + i) * 6;
        for (let k = 0; k < 6; k++) {
          const vertex = this.fullIndices[cell + k];
          if (indices[count] !== vertex) changed = true;
          indices[count++] = vertex;
          bounds?.expandByPoint(this.corner.fromBufferAttribute(position, vertex));
        }
      }
    }

    if (changed) index.needsUpdate = true;
    mesh.geometry.setDrawRange(0, count);
    mesh.visible = count > 0;
  }

  private moveBlocks(camera: THREE.PerspectiveCamera, blocks: Block[]): boolean {
    camera.getWorldDirection(this.forward);
    const planar = Math.hypot(this.forward.x, this.forward.z) || 1;
    let changed = false;
    for (const block of blocks) {
      const n = 2 ** block[0];
      const lead = LEAD_DISTANCE / n;
      const east = camera.position.x + (this.forward.x / planar) * lead;
      const south = camera.position.z + (this.forward.z / planar) * lead;
      const [lon, lat] = unprojectLonLat(east, -south);
      const latRad = (lat * Math.PI) / 180;
      const cx = Math.floor(((lon + 180) / 360) * n);
      const cy = Math.floor(((1 - Math.asinh(Math.tan(latRad)) / Math.PI) / 2) * n);
      if (block[1] !== cx || block[2] !== cy) changed = true;
      block[1] = cx;
      block[2] = cy;
    }
    return changed;
  }

  private retarget(): void {
    const wanted = new Set<string>();
    this.queue.length = 0;
    const include = (key: string, zoom: number, x: number, y: number, current: boolean) => {
      wanted.add(key);
      let tile = this.tiles.get(key);
      if (!tile) {
        tile = {
          zoom,
          x,
          y,
          mesh: null,
          coverageMask: 0,
          texture: null,
          request: 'new',
          current,
        };
        this.tiles.set(key, tile);
      }
      tile.current = current;
      if (tile.request === 'new' || (current && tile.request === 'preview-failed'))
        this.queue.push(key);
      // Only the live blocks may contribute meshes to the coverage masks.
      if (!current) this.removeMesh(tile);
      else if (tile.texture && !tile.mesh) this.show(tile, tile.texture);
    };

    // Coarse levels are queued first. Only the two finest levels look ahead.
    const candidates: { key: string; zoom: number; x: number; y: number; distance: number }[] = [];
    const blocks = this.previewEnabled ? this.blocks.concat(this.previewBlocks) : this.blocks;
    for (const block of blocks) {
      const [zoom, cx, cy] = block;
      const current = !this.previewBlocks.includes(block);
      for (let dy = -BLOCK_RADIUS; dy <= BLOCK_RADIUS; dy++) {
        for (let dx = -BLOCK_RADIUS; dx <= BLOCK_RADIUS; dx++) {
          const x = cx + dx;
          const y = cy + dy;
          const key = `${zoom}/${x}/${y}`;
          if (current) include(key, zoom, x, y, true);
          else if (!wanted.has(key))
            candidates.push({ key, zoom, x, y, distance: dx * dx + dy * dy });
        }
      }
    }
    candidates.sort((a, b) => a.distance - b.distance);
    for (const { key, zoom, x, y } of candidates.slice(0, MAX_SPECULATIVE_TILES)) {
      include(key, zoom, x, y, false);
    }
    for (const [key, tile] of this.tiles) {
      if (wanted.has(key)) continue;
      this.tiles.delete(key);
      this.removeMesh(tile);
      tile.texture?.dispose();
    }
  }

  private pump(): void {
    while (this.requests < MAX_REQUESTS && this.queue.length > 0) {
      const key = this.queue[0];
      const tile = this.tiles.get(key);
      // The queue is rebuilt on every block change, with all live tiles first.
      if (tile && !tile.current && this.speculativeRequests >= MAX_SPECULATIVE_REQUESTS) break;
      this.queue.shift();
      if (tile) this.request(key, tile, !tile.current);
    }
  }

  private request(key: string, tile: Tile, speculative: boolean): void {
    tile.request = 'requested';
    this.requests++;
    if (speculative) this.speculativeRequests++;
    this.loader.load(
      `${TILE_ROOT}/${key}.jpg`,
      (texture) => {
        this.requests--;
        if (speculative) this.speculativeRequests--;
        // The block may have moved on while the image was in flight.
        if (this.tiles.get(key) !== tile) texture.dispose();
        else if (tile.current) this.show(tile, texture);
        else tile.texture = texture;
      },
      undefined,
      // No photograph at this zoom here; the coarser level underneath shows instead.
      () => {
        this.requests--;
        if (speculative) {
          this.speculativeRequests--;
          // A failed preview should still get its normal foreground attempt.
          tile.request = 'preview-failed';
          if (tile.current && this.tiles.get(key) === tile) this.queue.unshift(key);
        }
      },
    );
  }

  private show(tile: Tile, texture: THREE.Texture): void {
    const { zoom, x, y } = tile;
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = Math.min(this.anisotropy, MAX_ANISOTROPY);
    tile.texture = texture;

    const row = SEGMENTS + 1;
    const positions = new Float32Array(row * row * 3);
    const uvs = new Float32Array(row * row * 2);
    for (let j = 0; j < row; j++) {
      for (let i = 0; i < row; i++) {
        const u = i / SEGMENTS;
        const v = j / SEGMENTS;
        const [east, north] = projectLonLat(tileLon(x + u, zoom), tileLat(y + v, zoom));
        const k = j * row + i;
        positions.set([east, 0, -north], k * 3);
        uvs.set([u, 1 - v], k * 2);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    const tileIndex = new THREE.BufferAttribute(this.fullIndices.slice(), 1);
    geometry.setIndex(tileIndex);
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    geometry.setDrawRange(0, tileIndex.count);

    // The opaque mode avoids blending against samples already covered by fine tiles.
    const material = new THREE.ShaderMaterial({
      vertexShader: vertex,
      fragmentShader: fragment,
      uniforms: {
        ...this.uniforms,
        uMap: { value: texture },
        uDetailBounds: { value: this.detailBounds },
      },
      blendSrc: THREE.SrcAlphaFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      depthFunc: THREE.LessEqualDepth,
      depthWrite: false,
      stencilWrite: true,
      stencilFunc: THREE.NotEqualStencilFunc,
      stencilRef: 1,
      blending: this.opaque ? THREE.NoBlending : THREE.CustomBlending,
    });
    tile.mesh = new THREE.Mesh(geometry, material);
    tile.mesh.matrixAutoUpdate = false;
    tile.mesh.intersectsFrustum = intersectsTile;
    this.updateMode(tile, this.frontToBack);
    this.group.add(tile.mesh);
    this.coverageDirty = true;
  }

  private removeMesh(tile: Tile): void {
    if (tile.mesh) {
      this.group.remove(tile.mesh);
      tile.mesh.geometry.dispose();
      tile.mesh.material.dispose();
      tile.mesh = null;
      tile.coverageMask = 0;
    }
  }
}
