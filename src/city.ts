/**
 * @file Streams PLATEAU building tilesets and re-skins them for night.
 *
 * Every loaded tile gets a per-vertex `aInfo` (ground height, building height, seed, packed kind and light profile)
 * derived from its batch ids. The shader subtracts the ground height so buildings stand on
 * the flat y = 0 plane the roads use, and draws procedural lit windows from the rest.
 * Bridges keep their true elevation, which is already sea-level based.
 * Rooftop warning lights from visible tiles share a batched point draw.
 */
import { TilesRenderer, WGS84_ELLIPSOID } from '3d-tiles-renderer';
import { GLTFExtensionsPlugin, UpdateOnChangePlugin } from '3d-tiles-renderer/plugins';
import * as THREE from 'three';
import { DRACO_GLTF_CONFIG, DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { BeaconBatch } from './beacon-batch.ts';
import { buildBillboardGeometry } from './billboard-geometry.ts';
import { createBillboardMaterial } from './billboard-material.ts';
import {
  BUILDING_PROFILES,
  COCOON_GML_ID,
  COMFORIA_GML_ID,
  HIKARIE_GML_ID,
  KABUKI_GML_ID,
  KIND_BRIDGE,
  KIND_CITY_HALL,
  KIND_OFFICE,
  KIND_OTHER,
  KIND_REPLACED,
  KIND_SKYTREE,
  LANDMARK_RADIUS,
  LANDMARKS,
  PARK_TOWER_GML_ID,
  PROFILE_STRIDE,
  SCRAMBLE_GML_ID,
  SKYTREE,
  SOMPO_GML_ID,
  USAGE_KIND,
} from './city-features.ts';
import { beaconFragment, beaconVertex, buildingFragment, buildingVertex } from './city-shaders.ts';
import { buildCocoonDetails } from './cocoon-tower.ts';
import { buildComforiaDetails } from './comforia.ts';
import { BRIDGE_TILESETS, BUILDING_TILESETS, TEXTURED_TILESETS } from './datasets.ts';
import type { SharedUniforms } from './environment.ts';
import { GEOID_HEIGHT, ORIGIN_LAT, ORIGIN_LON } from './geo.ts';
import { buildHikarieDetails } from './hikarie.ts';
import { buildKabukichoDetails } from './kabukicho-tower.ts';
import { createDetailMaterial } from './landmark-detail-material.ts';
import { buildShibuyaSkyDetails } from './shibuya-sky.ts';
import { buildParkTowerDetails } from './shinjuku-park-tower.ts';
import { buildSkytreeDetails } from './skytree-mast.ts';
import { buildSompoDetails } from './sompo.ts';

// Detail meshes follow their host tile through visibility changes and eviction.
const LANDMARK_DETAILS = [
  [`gml:${HIKARIE_GML_ID}`, 'Hikarie frames', buildHikarieDetails],
  [`gml:${SOMPO_GML_ID}`, 'Sompo headquarters ribs', buildSompoDetails],
  [`gml:${COCOON_GML_ID}`, 'Cocoon Tower lattice', buildCocoonDetails],
  [`gml:${SCRAMBLE_GML_ID}`, 'Shibuya Sky deck', buildShibuyaSkyDetails],
  [`gml:${COMFORIA_GML_ID}`, 'Comforia balconies and pool', buildComforiaDetails],
  [`gml:${KABUKI_GML_ID}`, 'Tokyu Kabukicho Tower fins', buildKabukichoDetails],
  [`gml:${PARK_TOWER_GML_ID}`, 'Shinjuku Park Tower roofs', buildParkTowerDetails],
] as const;

const UNKNOWN_TOWER_HEIGHT = 45;

/** Screen-space error in pixels a tile may show before its children are loaded. */
const ERROR_TARGET = 20;
const LOD_REFERENCE_HEIGHT = 900;
/** Tilesets are re-evaluated in rotation, this many frames per full round. */
const UPDATE_GROUPS = 3;

/** Buildings at or above this height carry aviation obstruction lights. */
const BEACON_MIN_HEIGHT = 60;

// PLATEAU has no per-lamp schedule. Use the feature seed for a stable mix
// across tiles and LODs, with one phase shared by all corners of a roof.
function beaconPhase(kind: number, seed: number): number {
  if (kind === KIND_BRIDGE || kind === KIND_SKYTREE) return seed;
  const flashingShare = 0.65;
  return seed < flashingShare ? seed / flashingShare : -1;
}

/**
 * glTF loader hook that answers every material with one placeholder, so source textures
 * are never fetched or decoded. The night shader replaces the material anyway, and the
 * textured bridge set alone would otherwise fill the tile cache.
 */
const placeholderMaterial = new THREE.MeshBasicMaterial();
const skipMaterials = {
  name: 'SKIP_MATERIALS',
  loadMaterial: () => Promise.resolve(placeholderMaterial),
};

/** Longest side a photo atlas keeps; full size would fill the tile cache several times over. */
const MAX_ATLAS_SIDE = 512;
/** Walls are seen at a slant far more often than face on. */
const ATLAS_ANISOTROPY = 8;

/** Drop attributes unused by the night shader and store small tile indices as 16 bit. */
export function optimizeBuildingGeometry(geometry: THREE.BufferGeometry, hasPhotos: boolean): void {
  const index = geometry.getIndex();
  const position = geometry.getAttribute('position');
  // WebGL reserves 0xffff for primitive restart. The last usable index is 0xfffe.
  if (index?.array instanceof Uint32Array && position.count <= 0xffff) {
    const compact = new THREE.Uint16BufferAttribute(index.array, index.itemSize);
    compact.setUsage(index.usage);
    geometry.setIndex(compact);
  }

  geometry.deleteAttribute('color');
  geometry.deleteAttribute('uv1');
  geometry.deleteAttribute('tangent');
  if (!hasPhotos) geometry.deleteAttribute('uv');
}

/** glTF loader plugin: filters atlases for slanted views and shrinks oversized ones before the tile's memory is counted. */
const shrinkAtlases = {
  name: 'SHRINK_ATLASES',
  afterRoot(gltf: { scene: THREE.Object3D }): Promise<void> | null {
    const resized: Promise<void>[] = [];
    gltf.scene.traverse((object) => {
      const map = ((object as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined)?.map;
      const image = map?.image as ImageBitmap | undefined;
      if (!map || !image) return;
      map.anisotropy = ATLAS_ANISOTROPY;
      const ratio = MAX_ATLAS_SIDE / Math.max(image.width, image.height);
      if (ratio >= 1) return;
      // Resized off the main thread; the loader waits for it before handing the tile over.
      const resize = createImageBitmap(image, {
        resizeWidth: Math.round(image.width * ratio),
        resizeHeight: Math.round(image.height * ratio),
        resizeQuality: 'medium',
        premultiplyAlpha: 'none',
      }).then((small) => {
        image.close?.();
        map.image = small;
        map.needsUpdate = true;
      });
      resized.push(resize);
    });
    return resized.length > 0 ? Promise.all(resized).then(() => undefined) : null;
  },
};

/** Deterministic [0, 1) value from a feature id so a building keeps its look across LODs. */
function hashString(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967296;
}

interface BatchTableLike {
  count: number;
  getData(key: string, count: number): unknown;
}

interface StructuralMetadataLike {
  getPropertyTableData(table: number, id: number): Record<string, unknown>;
  dispose(): void;
}

/** The part of a loaded tile's renderer state that keeps the loader's parse result. */
interface LoadedTile {
  engineData: { metadata: unknown };
}

/** Per-feature attributes, read the same way from either tile generation. */
type FeatureSource = (id: number) => {
  gmlId: string | undefined;
  usage: string | undefined;
};

type FeatureIdAttribute = THREE.BufferAttribute | THREE.InterleavedBufferAttribute;

interface FeatureStats {
  minY: number;
  maxY: number;
  sumX: number;
  sumZ: number;
  count: number;
  gmlId: string | undefined;
  usage: string | undefined;
  seed: number;
  kind: number;
  encodedKind: number;
  /** West, east, north and south vertices on the feature's highest four metres. */
  extremes?: ([number, number, number] | undefined)[];
}

// Only the three most detailed Sumida levels contain the gain tower.
// Lower levels stop at an observation deck and must keep their own roof.
function hasSkytreeMast(stats: FeatureStats): boolean {
  return stats.kind === KIND_SKYTREE && Math.abs(stats.maxY - 631.56) < 1;
}

interface MeshFeatureData {
  mesh: THREE.Mesh;
  meshLocal: THREE.Matrix4;
  bounds: THREE.Box3;
  batchId: FeatureIdAttribute | undefined;
  statsById: (FeatureStats | undefined)[];
  metadata: StructuralMetadataLike | undefined;
}

const REPLACED_BUILDINGS = new Set([
  'bldg_d840231c-8174-4086-9ca6-6417886b0fda', // Japan National Stadium
  'bldg_7aff4a51-be8b-405b-abe4-ac489697cbc8', // Tokyo Tower
  'bldg_369e50ad-eaf1-4484-9d31-9802cc32ab5a', // Tokyo Dome
  'bldg_8b2eb60e-e8c1-44d9-a5a5-ba0732763ae4', // South-east concourse
]);
const CITY_HALL_GML_ID = 'bldg_94caaf2f-dec2-41a7-8b0f-06ecd0fac6c7';

/** 3D Tiles 1.0: a b3dm batch table attached to the tile scene. */
function batchTableSource(table: BatchTableLike): FeatureSource {
  const ids = table.getData('gml_id', table.count) as string[] | null;
  const usages = table.getData('bldg:usage', table.count) as (string | null)[] | null;
  return (id) => ({ gmlId: ids?.[id], usage: usages?.[id] ?? undefined });
}

/** 3D Tiles 1.1: decoding a property table row reads all its columns at once. */
function structuralSource(metadata: StructuralMetadataLike): FeatureSource {
  return (id) => {
    const row = metadata.getPropertyTableData(0, id);
    const usage = row['bldg:usage'];
    return {
      gmlId: typeof row.gml_id === 'string' ? row.gml_id : undefined,
      usage: typeof usage === 'string' ? usage : undefined,
    };
  };
}

export class City {
  readonly group = new THREE.Group();
  private readonly tilesets: TilesRenderer[] = [];
  private readonly failedRoots = new Set<TilesRenderer>();
  private readonly frame = new THREE.Matrix4();
  private readonly buildingMaterial: THREE.ShaderMaterial;
  private readonly ordinaryBuildingMaterial: THREE.ShaderMaterial;
  private readonly beaconMaterial: THREE.ShaderMaterial;
  private readonly beacons: BeaconBatch;
  private detailMaterial?: THREE.ShaderMaterial;
  private readonly billboardMaterial: THREE.ShaderMaterial;
  private readonly tileExtras = new WeakMap<THREE.Object3D, THREE.BufferGeometry[]>();
  /** Centre of each loaded tile in the local frame. */
  private readonly centres = new WeakMap<THREE.Object3D, THREE.Vector3>();
  private readonly uniforms: SharedUniforms;
  private tick = 0;
  private visibilityRevision = 0;

  /** `photos` selects photo textures where a ward has them; without, every ward is procedural. */
  constructor(camera: THREE.PerspectiveCamera, uniforms: SharedUniforms, photos: boolean) {
    this.uniforms = uniforms;
    this.buildingMaterial = new THREE.ShaderMaterial({
      vertexShader: buildingVertex,
      fragmentShader: buildingFragment,
      uniforms,
    });
    this.ordinaryBuildingMaterial = new THREE.ShaderMaterial({
      vertexShader: buildingVertex,
      fragmentShader: buildingFragment,
      uniforms,
      defines: { STANDARD_BUILDING: '' },
    });
    this.billboardMaterial = createBillboardMaterial(uniforms);
    this.beaconMaterial = new THREE.ShaderMaterial({
      vertexShader: beaconVertex,
      fragmentShader: beaconFragment,
      uniforms,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.beacons = new BeaconBatch(this.beaconMaterial, uniforms.uTime, uniforms.uLights);
    this.group.add(this.beacons.points);

    // ECEF -> local frame with x = east, y = up, z = south.
    const DEG = Math.PI / 180;
    const enu = WGS84_ELLIPSOID.getEastNorthUpFrame(
      ORIGIN_LAT * DEG,
      ORIGIN_LON * DEG,
      GEOID_HEIGHT,
      new THREE.Matrix4(),
    );
    const enuToLocal = new THREE.Matrix4().set(1, 0, 0, 0, 0, 0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 1);
    this.frame.multiplyMatrices(enuToLocal, enu.invert());

    const draco = new DRACOLoader().setDecoderPath(DRACO_GLTF_CONFIG);
    const sources = [
      ...BUILDING_TILESETS.map((url) => ({ url, bridge: false, textured: false })),
      ...TEXTURED_TILESETS.map((url) => ({ url, bridge: false, textured: photos })),
      ...BRIDGE_TILESETS.map((url) => ({ url, bridge: true, textured: false })),
    ];
    for (const { url, bridge, textured } of sources) {
      const tiles = new TilesRenderer(url);
      tiles.registerPlugin(new UpdateOnChangePlugin());
      tiles.registerPlugin(
        new GLTFExtensionsPlugin({
          dracoLoader: draco,
          plugins: [() => (textured ? shrinkAtlases : skipMaterials)],
        }),
      );
      tiles.errorTarget = ERROR_TARGET;
      tiles.setCamera(camera);
      tiles.addEventListener('load-model', (event) => {
        this.onLoadModel(event.scene, bridge);
        // The parse result holds the tile file and every parsed property, uncounted by the cache.
        (event.tile as unknown as LoadedTile).engineData.metadata = null;
      });
      tiles.addEventListener('dispose-model', (event) => this.onDisposeModel(event.scene));
      tiles.addEventListener('load-error', (event) => {
        if (event.tile === null) this.failedRoots.add(tiles);
        // A failed child can unblock its siblings even while the camera is stationary.
        else tiles.dispatchEvent({ type: 'needs-update' });
      });
      tiles.addEventListener('tile-visibility-change', (event) => {
        this.visibilityRevision += 1;
        this.beacons.setVisible(event.scene, event.visible);
      });
      this.frame.decompose(tiles.group.position, tiles.group.quaternion, tiles.group.scale);
      this.group.add(tiles.group);
      this.tilesets.push(tiles);
    }
    // Tile selection needs the local transform even before the first render.
    this.group.updateMatrixWorld(true);
    // The cache is shared by every tileset and its defaults are sized for one.
    const cache = this.tilesets[0].lruCache;
    cache.minSize = 40000;
    cache.maxSize = 60000;
    cache.minBytesSize = 1.6 * 2 ** 30;
    cache.maxBytesSize = 2.4 * 2 ** 30;

    // With no root yet, update only starts the tileset.json request. Overlap
    // these requests with GPU setup; keep geometry traversal staggered below.
    for (const tiles of this.tilesets) tiles.update();
  }

  /**
   * Detail is chosen as if the view were always `LOD_REFERENCE_HEIGHT` pixels tall, so
   * a high-density display does not multiply the geometry it asks for.
   */
  setAspect(camera: THREE.PerspectiveCamera): void {
    const width = Math.round(LOD_REFERENCE_HEIGHT * camera.aspect);
    for (const tiles of this.tilesets) tiles.setResolution(camera, width, LOD_REFERENCE_HEIGHT);
  }

  /** Re-evaluates one group of tilesets; the rest keep what they are showing. */
  update(): void {
    const lit = this.uniforms.uLights.value > 0;
    this.beaconMaterial.visible = lit;
    this.billboardMaterial.visible = lit;
    const group = this.tick++ % UPDATE_GROUPS;
    this.tilesets.forEach((tiles, i) => {
      if (i % UPDATE_GROUPS === group) tiles.update();
    });
  }

  /** A failed source cannot hold up the remaining districts. */
  get rootProgress(): number {
    let settled = 0;
    for (const tiles of this.tilesets) {
      if (tiles.root !== null || this.failedRoots.has(tiles)) settled++;
    }
    return settled / this.tilesets.length;
  }

  /** Empty districts report 1 even before the first traversal. */
  get tileProgress(): number {
    let slowest = 1;
    let visible = false;
    for (const tiles of this.tilesets) {
      slowest = Math.min(slowest, tiles.loadProgress);
      if (tiles.visibleTiles.size) visible = true;
    }
    return visible ? slowest : 0;
  }

  /** Whether network, parsing, and tile traversal have no work in flight. */
  get queuesIdle(): boolean {
    return this.tilesets.every(
      (tiles) =>
        !tiles.downloadQueue.running &&
        !tiles.parseQueue.running &&
        !tiles.processNodeQueue.running,
    );
  }

  /** Number of complete renderer-update rounds since startup. */
  get updateCycle(): number {
    return this.tick / UPDATE_GROUPS;
  }

  /** Monotonic counter for visible tile changes while the camera is held still. */
  get visibilityVersion(): number {
    return this.visibilityRevision;
  }

  /**
   * Tiles on show whose centre lies further than `radius` from `origin` on the ground.
   * The tile renderer does its own culling, so a pass with a shorter reach than the main
   * view has to hide these itself. Append them to the caller's exclusion list.
   */
  appendBeyond(origin: THREE.Vector3, radius: number, target: THREE.Object3D[]): void {
    const radiusSquared = radius * radius;
    for (const tiles of this.tilesets) {
      for (const scene of tiles.group.children) {
        const centre = this.centres.get(scene);
        if (centre && (centre.x - origin.x) ** 2 + (centre.z - origin.z) ** 2 > radiusSquared) {
          target.push(scene);
        }
      }
    }
  }

  private onLoadModel(scene: THREE.Object3D, bridge: boolean): void {
    const batchTable = (scene as { batchTable?: BatchTableLike }).batchTable;
    const sceneSource = batchTable && batchTableSource(batchTable);
    const sceneLocal = new THREE.Matrix4();
    const meshLocal = new THREE.Matrix4();
    const vertex = new THREE.Vector3();
    const meshes: MeshFeatureData[] = [];
    const features = new Map<string, FeatureStats>();

    scene.updateMatrix();
    sceneLocal.multiplyMatrices(this.frame, scene.matrix);

    scene.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh) return;
      meshLocal.identity();
      for (let o: THREE.Object3D | null = mesh; o && o !== scene; o = o.parent) {
        o.updateMatrix();
        meshLocal.premultiply(o.matrix);
      }
      meshLocal.premultiply(sceneLocal);
      const metadata = mesh.userData.structuralMetadata as StructuralMetadataLike | undefined;
      const source = sceneSource ?? (metadata && structuralSource(metadata));
      const position = mesh.geometry.getAttribute('position');
      const batchId = (mesh.geometry.getAttribute('_batchid') ??
        mesh.geometry.getAttribute('_feature_id_0')) as FeatureIdAttribute | undefined;
      const data: MeshFeatureData = {
        mesh,
        meshLocal: meshLocal.clone(),
        bounds: new THREE.Box3(),
        batchId,
        statsById: [],
        metadata,
      };
      meshes.push(data);

      // A feature can span several glTF meshes. Accumulate its true footprint and height
      // by CityGML identity so every mesh receives the same ground datum and height.
      const e = meshLocal.elements;
      for (let i = 0; i < position.count; i++) {
        const x = position.getX(i);
        const y = position.getY(i);
        const z = position.getZ(i);
        const lx = e[0] * x + e[4] * y + e[8] * z + e[12];
        const ly = e[1] * x + e[5] * y + e[9] * z + e[13];
        const lz = e[2] * x + e[6] * y + e[10] * z + e[14];
        data.bounds.expandByPoint(vertex.set(lx, ly, lz));
        const id = batchId ? batchId.getX(i) : 0;
        let stats = data.statsById[id];
        if (!stats) {
          const row = source?.(id);
          const gmlId = batchId ? row?.gmlId : undefined;
          const key = gmlId ? `gml:${gmlId}` : `mesh:${meshes.length - 1}:${id}`;
          stats = features.get(key);
          if (!stats) {
            stats = {
              minY: Number.POSITIVE_INFINITY,
              maxY: Number.NEGATIVE_INFINITY,
              sumX: 0,
              sumZ: 0,
              count: 0,
              gmlId,
              usage: row?.usage,
              seed: 0,
              kind: KIND_OTHER,
              encodedKind: KIND_OTHER,
            };
            features.set(key, stats);
          }
          data.statsById[id] = stats;
        }
        stats.minY = Math.min(stats.minY, ly);
        stats.maxY = Math.max(stats.maxY, ly);
        stats.sumX += lx;
        stats.sumZ += lz;
        stats.count++;
      }
    });

    let standardBuilding = true;
    for (const stats of features.values()) {
      const height = stats.maxY - (bridge ? 0 : stats.minY);
      stats.seed = hashString(
        stats.gmlId ??
          `${Math.round(stats.sumX / stats.count)}:${Math.round(stats.sumZ / stats.count)}`,
      );
      stats.kind = USAGE_KIND[stats.usage ?? ''] ?? KIND_OTHER;
      if (stats.kind === KIND_OTHER && height > UNKNOWN_TOWER_HEIGHT) stats.kind = KIND_OFFICE;
      if (bridge) stats.kind = KIND_BRIDGE;
      else if (stats.gmlId && REPLACED_BUILDINGS.has(stats.gmlId)) stats.kind = KIND_REPLACED;
      else if (stats.gmlId === CITY_HALL_GML_ID) stats.kind = KIND_CITY_HALL;
      else {
        for (const mark of LANDMARKS) {
          if (
            height >= mark.minHeight &&
            Math.hypot(stats.sumX / stats.count - mark.x, stats.sumZ / stats.count - mark.z) <
              LANDMARK_RADIUS
          ) {
            stats.kind = mark.kind;
          }
        }
      }
      const profile = stats.gmlId ? (BUILDING_PROFILES[stats.gmlId] ?? 0) : 0;
      stats.encodedKind = stats.kind + PROFILE_STRIDE * profile;
      // Kinds 0–4 are generic. Any profile also puts the tile above this range.
      if (stats.encodedKind >= KIND_CITY_HALL) standardBuilding = false;
    }

    // Extra geometry is in local city metres, while the tile is still in ECEF.
    const attach = (object: THREE.Mesh | THREE.Points) => {
      object.matrixAutoUpdate = false;
      object.matrix.copy(sceneLocal).invert();
      scene.add(object);
      const extras = this.tileExtras.get(scene);
      if (extras) extras.push(object.geometry);
      else this.tileExtras.set(scene, [object.geometry]);
    };
    if (!bridge) {
      for (const [key, name, build] of LANDMARK_DETAILS) {
        if (!features.has(key)) continue;
        this.detailMaterial ??= createDetailMaterial(this.uniforms);
        const details = new THREE.Mesh(build(), this.detailMaterial);
        details.name = name;
        attach(details);
      }
      const panels = buildBillboardGeometry(features);
      if (panels) {
        const screens = new THREE.Mesh(panels, this.billboardMaterial);
        screens.name = 'Video billboards';
        attach(screens);
      }
    }

    // Three uploads every geometry attribute, even those absent from the shader.
    // Keep UVs throughout a textured tile in case meshes share a geometry.
    const hasPhotos = meshes.some(({ mesh }) => (mesh.material as THREE.MeshStandardMaterial).map);
    for (const data of meshes) {
      const geometry = data.mesh.geometry;
      optimizeBuildingGeometry(geometry, hasPhotos);
      this.decorate(geometry, data, bridge);
      geometry.deleteAttribute('_batchid');
      geometry.deleteAttribute('_feature_id_0');
      if (data.metadata) {
        data.metadata.dispose();
        data.mesh.userData.structuralMetadata = undefined;
      }
    }

    const beaconPositions: number[] = [];
    const beaconPhases: number[] = [];
    for (const stats of features.values()) {
      if (hasSkytreeMast(stats)) {
        const groundY = stats.maxY - 634;
        const details = buildSkytreeDetails(groundY, stats.maxY, stats.seed);
        // Match the shader's vertical offset when culling at the screen edge.
        if (details.boundingSphere) details.boundingSphere.center.y -= groundY;
        const tower = new THREE.Mesh(details, this.buildingMaterial);
        tower.name = 'Skytree mast and observation decks';
        attach(tower);
        beaconPositions.push(SKYTREE.x + 1.15, 634.45, SKYTREE.z + 2);
        beaconPhases.push(beaconPhase(stats.kind, stats.seed));
        continue;
      }
      if (!stats.extremes) continue;
      const phase = beaconPhase(stats.kind, stats.seed);
      const emitted: [number, number, number][] = [];
      for (const point of stats.extremes) {
        if (
          !point ||
          emitted.some(
            (other) =>
              Math.hypot(other[0] - point[0], other[1] - point[1], other[2] - point[2]) < 0.1,
          )
        )
          continue;
        emitted.push(point);
        beaconPositions.push(point[0], point[1] - (bridge ? 0 : stats.minY) + 2, point[2]);
        beaconPhases.push(phase);
      }
    }

    this.beacons.set(scene, new Float32Array(beaconPositions), new Float32Array(beaconPhases));

    for (const data of meshes) {
      const mesh = data.mesh;
      if (!this.centres.has(scene)) {
        if (!mesh.geometry.boundingSphere) mesh.geometry.computeBoundingSphere();
        const centre = (mesh.geometry.boundingSphere as THREE.Sphere).center.clone();
        this.centres.set(scene, centre.applyMatrix4(data.meshLocal));
      }
      const map = (mesh.material as THREE.MeshStandardMaterial).map;
      if (mesh.material !== placeholderMaterial) (mesh.material as THREE.Material).dispose();
      mesh.material = map
        ? this.photoMaterial(map, standardBuilding)
        : standardBuilding
          ? this.ordinaryBuildingMaterial
          : this.buildingMaterial;
    }

    // Nothing reads the attribute tables once the tile is decorated.
    const tables = scene as { batchTable?: unknown; featureTable?: unknown };
    tables.batchTable = undefined;
    tables.featureTable = undefined;
    scene.userData.structuralMetadata = undefined;
  }

  /**
   * The building material reading its finishes from a tile's photo atlas. The texture
   * is also set as `map` so the tile cache counts and frees it with the tile.
   */
  private photoMaterial(map: THREE.Texture, standardBuilding: boolean): THREE.ShaderMaterial {
    const material = new THREE.ShaderMaterial({
      vertexShader: buildingVertex,
      fragmentShader: buildingFragment,
      uniforms: { ...this.uniforms, uMap: { value: map } },
      defines: {
        USE_PHOTO: '',
        ...(standardBuilding ? { STANDARD_BUILDING: '' } : {}),
      },
    });
    (material as THREE.ShaderMaterial & { map: THREE.Texture }).map = map;
    return material;
  }

  private onDisposeModel(scene: THREE.Object3D): void {
    this.beacons.remove(scene);
    const extras = this.tileExtras.get(scene);
    if (!extras) return;
    for (const geometry of extras) geometry.dispose();
    this.tileExtras.delete(scene);
  }

  /** Adds `aInfo` to a tile geometry and collects obstruction-light positions. */
  private decorate(geometry: THREE.BufferGeometry, data: MeshFeatureData, bridge: boolean): void {
    const position = geometry.getAttribute('position');
    const vertexCount = position.count;
    const info = new Float32Array(vertexCount * 4);
    const batchId = data.batchId;
    const e = data.meshLocal.elements;
    const { bounds } = data;
    // The vertex shader grounds each building separately. Bridges retain their elevation.
    if (!bridge) bounds.min.y = bounds.max.y = 0;
    for (let i = 0; i < vertexCount; i++) {
      const id = batchId ? batchId.getX(i) : 0;
      const stats = data.statsById[id];
      if (!stats) continue;
      const groundY = bridge ? 0 : stats.minY;
      const height = stats.maxY - groundY;
      bounds.max.y = Math.max(bounds.max.y, height);
      info[i * 4] = groundY;
      info[i * 4 + 1] = height;
      info[i * 4 + 2] = stats.seed;
      info[i * 4 + 3] = stats.encodedKind;

      if (stats.kind === KIND_REPLACED || height < BEACON_MIN_HEIGHT) continue;
      const x = position.getX(i);
      const y = position.getY(i);
      const z = position.getZ(i);
      const lx = e[0] * x + e[4] * y + e[8] * z + e[12];
      const ly = e[1] * x + e[5] * y + e[9] * z + e[13];
      const lz = e[2] * x + e[6] * y + e[10] * z + e[14];
      if (hasSkytreeMast(stats)) {
        // Ground the mall normally. Above it the three LODs have the same
        // absolute elevations but their building minima differ by up to 4 m.
        // Anchor the upper structure to the 634 m tip across tile swaps.
        const blend = THREE.MathUtils.smoothstep(ly, 50, 200);
        info[i * 4] = THREE.MathUtils.lerp(groundY, stats.maxY - 634, blend);
        info[i * 4 + 1] = 634;
        bounds.max.y = Math.max(bounds.max.y, 634);
        // Flatten the old top ring onto its platform to close the opening.
        if (ly > 550) info[i * 4] += ly - 495.75;
        continue;
      }
      if (ly < stats.maxY - 4) continue;
      stats.extremes ??= [];
      const edges = stats.extremes;
      let point = edges[0];
      if (!point) edges[0] = [lx, ly, lz];
      else if (lx < point[0]) {
        point[0] = lx;
        point[1] = ly;
        point[2] = lz;
      }
      point = edges[1];
      if (!point) edges[1] = [lx, ly, lz];
      else if (lx > point[0]) {
        point[0] = lx;
        point[1] = ly;
        point[2] = lz;
      }
      point = edges[2];
      if (!point) edges[2] = [lx, ly, lz];
      else if (lz < point[2]) {
        point[0] = lx;
        point[1] = ly;
        point[2] = lz;
      }
      point = edges[3];
      if (!point) edges[3] = [lx, ly, lz];
      else if (lz > point[2]) {
        point[0] = lx;
        point[1] = ly;
        point[2] = lz;
      }
    }
    geometry.setAttribute('aInfo', new THREE.BufferAttribute(info, 4));

    // The tileset culls whole tiles. Test each static mesh in city space as well,
    // allowing two metres for precision loss in the GPU transform.
    bounds.expandByScalar(2);
    data.mesh.frustumCulled = true;
    data.mesh.intersectsFrustum = (frustum) => frustum.intersectsBox(bounds);
  }
}
