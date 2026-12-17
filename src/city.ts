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
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { buildAkibaArcade } from './akiba-arcade.ts';
import { buildAkibaElectronics } from './akiba-electronics.ts';
import { ARCADE_HOST_ID, ELECTRONICS_HOST_ID } from './akiba-fronts.ts';
import { AKIBA_HULIC_ID, buildAkibaHulicDetails } from './akiba-hulic.ts';
import { AKIBA_SUMITOMO_ID, buildAkibaSumitomoDetails } from './akiba-sumitomo.ts';
import { BeaconBatch } from './beacon-batch.ts';
import { buildBillboardGeometry } from './billboard-geometry.ts';
import { createBillboardMaterial } from './billboard-material.ts';
import { CENTRAL_EAST_ID, CENTRAL_WEST_ID } from './central-road.ts';
import { buildCentralEast } from './central-road-east.ts';
import { buildCentralWest } from './central-road-west.ts';
import {
  BUILDING_PROFILES,
  CENTER_GML_ID,
  CITY_HALL_TWO_GML_ID,
  COCOON_GML_ID,
  COMFORIA_GML_ID,
  FUJI_GML_ID,
  HIKARIE_GML_ID,
  KABUKI_GML_ID,
  KEIO_GML_ID,
  KIND_BRIDGE,
  KIND_CITY_HALL,
  KIND_OFFICE,
  KIND_OTHER,
  KIND_REPLACED,
  KIND_SKYTREE,
  LANDMARK_RADIUS,
  LANDMARKS,
  MITSUI_GML_ID,
  NOMURA_GML_ID,
  OPERA_GML_ID,
  PARK_TOWER_GML_ID,
  PROFILE_STRIDE,
  SCRAMBLE_GML_ID,
  SKYTREE,
  SOMPO_GML_ID,
  SUMITOMO_GML_ID,
  USAGE_KIND,
} from './city-features.ts';
import { buildCityHallDetails } from './city-hall.ts';
import { buildCityHallTwoDetails } from './city-hall-two.ts';
import { beaconFragment, beaconVertex, buildingFragment, buildingVertex } from './city-shaders.ts';
import { buildCocoonHall } from './cocoon-hall.ts';
import { buildCocoonDetails } from './cocoon-tower.ts';
import { buildComforiaDetails } from './comforia.ts';
import { buildCrossDetails } from './cross-shinjuku.ts';
import { buildDaibiruDetails, DAIBIRU_ID } from './daibiru.ts';
import { BRIDGE_TILESETS, BUILDING_TILESETS, TEXTURED_TILESETS } from './datasets.ts';
import { buildEkimaeDetails } from './ekimae.ts';
import type { SharedUniforms } from './environment.ts';
import { buildFujiDetails, FUJI_SURFACE } from './fuji-tv.ts';
import { GEOID_HEIGHT, ORIGIN_LAT, ORIGIN_LON } from './geo.ts';
import { buildGinzaPlaceDetails, GINZA_PLACE_ID } from './ginza-place.ts';
import { buildGinzaSixDetails, GINZA_SIX_ID } from './ginza-six.ts';
import {
  buildMatsuyaDetails,
  buildMitsukoshiDetails,
  MATSUYA_ID,
  MITSUKOSHI_ID,
} from './ginza-stores.ts';
import { buildHikarieDetails } from './hikarie.ts';
import { buildIchibanGate, GATE_HOST_ID } from './ichiban-gate.ts';
import { buildKabukichoDetails } from './kabukicho-tower.ts';
import { buildKachidokiSpan, KACHIDOKI_GML_ID } from './kachidoki.ts';
import { buildKeioDetails } from './keio-plaza.ts';
import { createDetailMaterial } from './landmark-detail-material.ts';
import { buildMagnetDetails } from './magnet.ts';
import { buildMitsuiDetails } from './mitsui.ts';
import { buildNomuraDetails } from './nomura.ts';
import { buildOperaDetails } from './opera-city.ts';
import { buildPachinkoDetails, PACHINKO_HOST_ID } from './pachinko.ts';
import { buildParkFacade } from './park-facade.ts';
import { buildQfrontDetails, QFRONT_GML_ID } from './qfront.ts';
import { buildRadioKaikanDetails, RADIO_GML_ID } from './radio-kaikan.ts';
import { EKIMAE_ID, MAGNET_ID } from './shibuya-fronts.ts';
import { buildShibuyaSkyDetails } from './shibuya-sky.ts';
import { SHIBUYA109_ID } from './shibuya109.ts';
import { build109Cylinder } from './shibuya109-cylinder.ts';
import { build109Wings } from './shibuya109-wings.ts';
import { buildCenterDetails } from './shinjuku-center.ts';
import { CROSS_ID, YUNIKA_ID } from './shinjuku-fronts.ts';
import { buildParkTowerDetails } from './shinjuku-park-tower.ts';
import { buildTohoDetails } from './shinjuku-toho.ts';
import { buildShopSigns, createShopSignMaterial } from './shop-signs.ts';
import { buildSkytreeDetails } from './skytree-mast.ts';
import { buildSompoDetails } from './sompo.ts';
import { buildSumitomoDetails } from './sumitomo.ts';
import { buildSunshineDetails, SUNSHINE_ID } from './sunshine.ts';
import { buildSunshinePrinceDetails } from './sunshine-prince.ts';
import { buildSunshineRoofDetails } from './sunshine-roof.ts';
import { TOHO_GML_ID } from './toho-fronts.ts';
import { UDX_ID } from './udx.ts';
import { buildUdxPodium } from './udx-podium.ts';
import { buildUdxTower } from './udx-tower.ts';
import { buildWakoDetails, WAKO_ID } from './wako.ts';
import { YODOBASHI_ID } from './yodobashi.ts';
import { buildYodobashiDetails } from './yodobashi-exterior.ts';
import { buildYunikaDetails } from './yunika.ts';

const CITY_HALL_GML_ID = 'bldg_94caaf2f-dec2-41a7-8b0f-06ecd0fac6c7';

// Detail meshes follow their host tile through visibility changes and eviction.
const LANDMARK_DETAILS = [
  [`gml:${SUNSHINE_ID}`, 'Sunshine 60', buildSunshineDetails],
  [`gml:${SUNSHINE_ID}`, 'Sunshine City Prince Hotel', buildSunshinePrinceDetails],
  [`gml:${SUNSHINE_ID}`, 'Sunshine aquarium and planetarium', buildSunshineRoofDetails],
  [`gml:${GINZA_SIX_ID}`, 'Ginza Six gardens and eaves', buildGinzaSixDetails],
  [`gml:${WAKO_ID}`, 'Wako clock tower', buildWakoDetails],
  [`gml:${GINZA_PLACE_ID}`, 'Ginza Place fretwork', buildGinzaPlaceDetails],
  [`gml:${MITSUKOSHI_ID}`, 'Ginza Mitsukoshi', buildMitsukoshiDetails],
  [`gml:${MATSUYA_ID}`, 'Matsuya Ginza', buildMatsuyaDetails],
  [`gml:${CITY_HALL_GML_ID}`, 'City Hall twin crowns', buildCityHallDetails],
  [`gml:${CITY_HALL_TWO_GML_ID}`, 'City Hall Two stepped piers', buildCityHallTwoDetails],
  [`gml:${OPERA_GML_ID}`, 'Opera City crown and mullions', buildOperaDetails],
  [`gml:${NOMURA_GML_ID}`, 'Nomura facade fins', buildNomuraDetails],
  [`gml:${CENTER_GML_ID}`, 'Shinjuku Center piers', buildCenterDetails],
  [`gml:${KEIO_GML_ID}`, 'Keio Plaza hotel wings', buildKeioDetails],
  [`gml:${SUMITOMO_GML_ID}`, 'Sumitomo tower frames', buildSumitomoDetails],
  [`gml:${SHIBUYA109_ID}`, 'SHIBUYA109 cylinder', build109Cylinder],
  [`gml:${SHIBUYA109_ID}`, 'SHIBUYA109 wings', build109Wings],
  [`gml:${DAIBIRU_ID}`, 'Akihabara Daibiru', buildDaibiruDetails],
  [`gml:${AKIBA_HULIC_ID}`, 'Hulic Akihabara Tower', buildAkibaHulicDetails],
  [`gml:${AKIBA_SUMITOMO_ID}`, 'Sumitomo Akihabara Ekimae', buildAkibaSumitomoDetails],
  [`gml:${YODOBASHI_ID}`, 'Yodobashi Akiba', buildYodobashiDetails],
  [`gml:${UDX_ID}`, 'UDX podium', buildUdxPodium],
  [`gml:${UDX_ID}`, 'UDX tower', buildUdxTower],
  [`gml:${CENTRAL_EAST_ID}`, 'Central Road east', buildCentralEast],
  [`gml:${CENTRAL_WEST_ID}`, 'Central Road west', buildCentralWest],
  [`gml:${CROSS_ID}`, 'Cross Shinjuku facade', buildCrossDetails],
  [`gml:${TOHO_GML_ID}`, 'Shinjuku Toho cinema', buildTohoDetails],
  [`gml:${YUNIKA_ID}`, 'Yunika facade', buildYunikaDetails],
  [`gml:${MAGNET_ID}`, 'Magnet facade', buildMagnetDetails],
  [`gml:${EKIMAE_ID}`, 'Ekimae facade', buildEkimaeDetails],
  [`gml:${ARCADE_HOST_ID}`, 'Akiba arcade', buildAkibaArcade],
  [`gml:${ELECTRONICS_HOST_ID}`, 'Akiba electronics', buildAkibaElectronics],
  [`gml:${GATE_HOST_ID}`, 'Ichibangai gate', buildIchibanGate],
  [`gml:${PACHINKO_HOST_ID}`, 'Pachinko hall', buildPachinkoDetails],
  [`gml:${MITSUI_GML_ID}`, 'Mitsui end frames', buildMitsuiDetails],
  [`gml:${RADIO_GML_ID}`, 'Radio Kaikan frontage', buildRadioKaikanDetails],
  [`gml:${QFRONT_GML_ID}`, 'QFRONT facade', buildQfrontDetails],
  [`gml:${HIKARIE_GML_ID}`, 'Hikarie frames', buildHikarieDetails],
  [`gml:${SOMPO_GML_ID}`, 'Sompo headquarters ribs', buildSompoDetails],
  [`gml:${COCOON_GML_ID}`, 'Cocoon Hall panels', buildCocoonHall],
  [`gml:${COCOON_GML_ID}`, 'Cocoon Tower lattice', buildCocoonDetails],
  [`gml:${SCRAMBLE_GML_ID}`, 'Shibuya Sky deck', buildShibuyaSkyDetails],
  [`gml:${COMFORIA_GML_ID}`, 'Comforia balconies and pool', buildComforiaDetails],
  [`gml:${KABUKI_GML_ID}`, 'Tokyu Kabukicho Tower fins', buildKabukichoDetails],
  [`gml:${PARK_TOWER_GML_ID}`, 'Park Tower facade', buildParkFacade],
  [`gml:${PARK_TOWER_GML_ID}`, 'Shinjuku Park Tower roofs', buildParkTowerDetails],
] as const;

// Most streamed IDs have no profile. Avoid interning each ID as an object key.
const PROFILE_BY_GML_ID = new Map(Object.entries(BUILDING_PROFILES));
const MIN_LANDMARK_HEIGHT = Math.min(...LANDMARKS.map((mark) => mark.minHeight));
const UNKNOWN_TOWER_HEIGHT = 45;

/**
 * Screen-space error in pixels a tile may show before its children are loaded. PLATEAU
 * keeps nearly every building in the leaf tiles, so a coarser target leaves them unloaded.
 */
const ERROR_TARGET = 20;
const LOD_REFERENCE_HEIGHT = 900;
/** Tilesets are re-evaluated in rotation, this many frames per full round. */
const UPDATE_GROUPS = 3;
/** In stable night flight, refresh a tileset group after this much camera movement. */
const TRAVERSAL_DISTANCE = 6;
const TRAVERSAL_ANGLE = THREE.MathUtils.degToRad(0.4);
const TRAVERSAL_QUATERNION_DOT = Math.cos(TRAVERSAL_ANGLE / 2);
const TRAVERSAL_INTERVAL = 0.1;

/** Buildings at or above this height carry aviation obstruction lights. */
const BEACON_MIN_HEIGHT = 60;

// PLATEAU has no per-lamp schedule. Use the feature seed for a stable mix
// across tiles and LODs, with one phase shared by all corners of a roof.
function beaconPhase(kind: number, seed: number): number {
  if (kind === KIND_BRIDGE || kind === KIND_SKYTREE) return seed;
  const flashingShare = 0.65;
  return seed < flashingShare ? seed / flashingShare : -1;
}

function setCityResolution(tiles: TilesRenderer, camera: THREE.PerspectiveCamera): void {
  const width = Math.round(LOD_REFERENCE_HEIGHT * camera.aspect);
  tiles.setResolution(camera, width, LOD_REFERENCE_HEIGHT);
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

/** Tile loading limits for one class of device. */
export interface TileBudget {
  /** Tile cache ceiling; unloading begins at two thirds of it. */
  readonly cacheBytes: number;
  /** Tile downloads in flight per origin. */
  readonly downloads: number;
  /** Tiles parsed at once, and Draco decoder workers; each parse holds its decoded buffers. */
  readonly parses: number;
}

/** Desktop browsers: the loader's own queue defaults. */
export const DESKTOP_TILE_BUDGET: TileBudget = {
  cacheBytes: 2.4 * 2 ** 30,
  downloads: 25,
  parses: 5,
};

/**
 * Phones and tablets, whose browsers close a tab far sooner than a desktop's. Fewer
 * downloads and parses in flight keep tiles not yet counted by the cache from piling up.
 */
export const HANDHELD_TILE_BUDGET: TileBudget = {
  cacheBytes: 0.4 * 2 ** 30,
  downloads: 6,
  parses: 2,
};

/** Bytes held by the vertex and index arrays of every mesh under `root`. */
function geometryBytes(root: THREE.Object3D): number {
  const arrays = new Set<ArrayLike<number> & { byteLength: number }>();
  root.traverse((object) => {
    const geometry = (object as THREE.Mesh).isMesh ? (object as THREE.Mesh).geometry : null;
    if (!geometry) return;
    if (geometry.index) arrays.add(geometry.index.array);
    for (const attribute of Object.values(geometry.attributes)) {
      const data = attribute as THREE.BufferAttribute | THREE.InterleavedBufferAttribute;
      arrays.add('isInterleavedBufferAttribute' in data ? data.data.array : data.array);
    }
  });
  let bytes = 0;
  for (const array of arrays) bytes += array?.byteLength ?? 0;
  return bytes;
}

function releaseArray(this: { array: unknown }): void {
  this.array = null;
}

function closeImage(texture: THREE.Texture): void {
  (texture.image as ImageBitmap | undefined)?.close?.();
}

/**
 * Lets three.js drop each mesh's vertex arrays and atlas bitmaps once they are on the GPU.
 * Index arrays stay for the wireframe view, and bounds are computed first because nothing
 * can read the positions afterwards. A restored WebGL context cannot re-upload them.
 */
function releaseAfterUpload(root: THREE.Object3D): void {
  root.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;
    const geometry = mesh.geometry;
    if (!geometry.boundingSphere) geometry.computeBoundingSphere();
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    for (const attribute of Object.values(geometry.attributes)) {
      if ((attribute as THREE.BufferAttribute).isBufferAttribute) {
        (attribute as THREE.BufferAttribute).onUpload(releaseArray);
      }
    }
    const map = (mesh.material as { map?: THREE.Texture | null }).map;
    if (map) map.onUpdate = closeImage;
  });
}

/** Longest side a photo atlas keeps; full size would fill the tile cache several times over. */
const MAX_ATLAS_SIDE = 512;
/** Walls are seen at a slant far more often than face on. */
const ATLAS_ANISOTROPY = 8;

/** Drop unused attributes and compact static normals and small tile indices. */
/**
 * Whether `mergeGeometries` accepts these geometries as they are: the same attributes in
 * the same layout, all indexed or none, and positions in floats that can take city metres.
 */
export function canMergeGeometries(geometries: readonly THREE.BufferGeometry[]): boolean {
  const [first] = geometries;
  if (!first) return false;
  const names = Object.keys(first.attributes).sort().join();
  const indexed = first.index !== null;
  for (const geometry of geometries) {
    if (Object.keys(geometry.attributes).sort().join() !== names) return false;
    if ((geometry.index !== null) !== indexed || geometry.groups.length > 0) return false;
    if (Object.keys(geometry.morphAttributes).length > 0) return false;
    for (const [name, attribute] of Object.entries(geometry.attributes)) {
      const reference = first.attributes[name];
      if (
        !(attribute instanceof THREE.BufferAttribute) ||
        !(reference instanceof THREE.BufferAttribute) ||
        attribute.array.constructor !== reference.array.constructor ||
        attribute.itemSize !== reference.itemSize ||
        attribute.normalized !== reference.normalized
      ) {
        return false;
      }
    }
    if (!(geometry.getAttribute('position').array instanceof Float32Array)) return false;
  }
  return true;
}

export function optimizeBuildingGeometry(geometry: THREE.BufferGeometry, hasPhotos: boolean): void {
  const index = geometry.getIndex();
  const position = geometry.getAttribute('position');
  // WebGL reserves 0xffff for primitive restart. The last usable index is 0xfffe.
  if (index?.array instanceof Uint32Array && position.count <= 0xffff) {
    const compact = new THREE.Uint16BufferAttribute(index.array, index.itemSize);
    compact.setUsage(index.usage);
    geometry.setIndex(compact);
  }

  // Signed normalized shorts halve normal storage without changing the shader input.
  const normal = geometry.getAttribute('normal');
  if (
    normal instanceof THREE.BufferAttribute &&
    normal.array instanceof Float32Array &&
    normal.itemSize === 3 &&
    normal.count === position.count &&
    normal.usage === THREE.StaticDrawUsage
  ) {
    const packed = new Int16Array(normal.array.length);
    let valid = true;
    for (let i = 0; i < normal.array.length; i++) {
      const value = normal.array[i];
      if (!(value >= -1 && value <= 1)) {
        valid = false;
        break;
      }
      packed[i] = Math.round(value * 32767);
    }
    if (valid) {
      const compact = new THREE.BufferAttribute(packed, 3, true);
      compact.setUsage(normal.usage);
      geometry.setAttribute('normal', compact);
    }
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

type DetailGeometryBuilder = () => THREE.BufferGeometry;

interface TileExtras {
  local: THREE.BufferGeometry[];
  shared: DetailGeometryBuilder[];
}

interface SharedDetailGeometry {
  geometry: THREE.BufferGeometry;
  references: number;
}

const REPLACED_BUILDINGS = new Set([
  'bldg_d840231c-8174-4086-9ca6-6417886b0fda', // Japan National Stadium
  'bldg_7aff4a51-be8b-405b-abe4-ac489697cbc8', // Tokyo Tower
  'bldg_369e50ad-eaf1-4484-9d31-9802cc32ab5a', // Tokyo Dome
  'bldg_8b2eb60e-e8c1-44d9-a5a5-ba0732763ae4', // South-east concourse
]);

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
  private readonly camera: THREE.PerspectiveCamera;
  private readonly tilesets: TilesRenderer[] = [];
  /** Where each of `TEXTURED_TILESETS` sits in `tilesets`. */
  private readonly texturedIndices: number[] = [];
  private photos: boolean;
  private readonly draco: DRACOLoader;
  private readonly failedRoots = new Set<TilesRenderer>();
  private readonly frame = new THREE.Matrix4();
  private readonly buildingMaterial: THREE.ShaderMaterial;
  private readonly ordinaryBuildingMaterial: THREE.ShaderMaterial;
  private readonly beaconMaterial: THREE.ShaderMaterial;
  private readonly beacons: BeaconBatch;
  private fujiMaterial?: THREE.ShaderMaterial;
  private shopSignMaterial?: THREE.ShaderMaterial;
  private detailMaterial?: THREE.ShaderMaterial;
  private readonly daylightBillboardMaterial: THREE.ShaderMaterial;
  private readonly billboardMaterial: THREE.ShaderMaterial;
  private readonly tileExtras = new WeakMap<THREE.Object3D, TileExtras>();
  private readonly sharedDetails = new Map<DetailGeometryBuilder, SharedDetailGeometry>();
  /** Centre of each loaded tile in the local frame. */
  private readonly centres = new WeakMap<THREE.Object3D, THREE.Vector3>();
  private readonly uniforms: SharedUniforms;
  private previewCamera: THREE.PerspectiveCamera | null = null;
  private readonly traversalDirty = Array<boolean>(UPDATE_GROUPS).fill(true);
  private readonly pendingTraversal = new Set<TilesRenderer>();
  private readonly traversalSamples = Array.from({ length: UPDATE_GROUPS }, () => ({
    cameraPosition: new THREE.Vector3(),
    cameraQuaternion: new THREE.Quaternion(),
    previewPosition: new THREE.Vector3(),
    previewQuaternion: new THREE.Quaternion(),
    time: Number.NEGATIVE_INFINITY,
  }));
  private tick = 0;
  private visibilityRevision = 0;
  /** Bytes each loaded tile gained or lost in decoration, keyed by tile. */
  private readonly decorationBytes = new WeakMap<object, number>();

  /**
   * `photos` selects photo textures where a ward has them; without, every ward is procedural.
   * `budget` bounds the tile cache and the loads in flight.
   */
  constructor(
    camera: THREE.PerspectiveCamera,
    uniforms: SharedUniforms,
    photos: boolean,
    budget: TileBudget = DESKTOP_TILE_BUDGET,
  ) {
    this.camera = camera;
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
    // UDX runs during the day. Share the atlas textures and shader program,
    // while keeping the daylight visibility switch local to its tile.
    const { vertexShader, fragmentShader } = this.billboardMaterial;
    this.daylightBillboardMaterial = new THREE.ShaderMaterial({
      uniforms: this.billboardMaterial.uniforms,
      vertexShader,
      fragmentShader,
    });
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

    // Each decoder worker holds its own WASM heap; more than the parses in flight sit idle.
    this.draco = new DRACOLoader().setDecoderPath(DRACO_GLTF_CONFIG).setWorkerLimit(budget.parses);
    this.photos = photos;
    for (const url of BUILDING_TILESETS) this.tilesets.push(this.createTileset(url, false, false));
    for (const url of TEXTURED_TILESETS) {
      this.texturedIndices.push(this.tilesets.length);
      this.tilesets.push(this.createTileset(url, false, photos));
    }
    for (const url of BRIDGE_TILESETS) this.tilesets.push(this.createTileset(url, true, false));
    // Tile selection needs the local transform even before the first render.
    this.group.updateMatrixWorld(true);
    // The cache and queues are shared by every tileset and their defaults are sized for one.
    const { lruCache: cache, downloadQueue, parseQueue } = this.tilesets[0];
    cache.minSize = 40000;
    cache.maxSize = 60000;
    cache.minBytesSize = (budget.cacheBytes * 2) / 3;
    cache.maxBytesSize = budget.cacheBytes;
    downloadQueue.maxJobsPerOrigin = budget.downloads;
    parseQueue.maxJobs = budget.parses;

    // With no root yet, update only starts the tileset.json request. Overlap
    // these requests with GPU setup; keep geometry traversal staggered below.
    for (const tiles of this.tilesets) tiles.update();
  }

  /**
   * Whether wards with photo textures use them. Switching reloads those wards' tilesets,
   * since a tile parsed without its atlas has no texture to show.
   */
  setPhotos(enabled: boolean): void {
    if (enabled === this.photos) return;
    this.photos = enabled;
    TEXTURED_TILESETS.forEach((url, i) => {
      const index = this.texturedIndices[i];
      const old = this.tilesets[index];
      this.failedRoots.delete(old);
      this.pendingTraversal.delete(old);
      old.dispose();
      const tiles = this.createTileset(url, false, enabled);
      setCityResolution(tiles, this.camera);
      if (this.previewCamera) {
        tiles.setCamera(this.previewCamera);
        setCityResolution(tiles, this.previewCamera);
      }
      this.tilesets[index] = tiles;
    });
    this.group.updateMatrixWorld(true);
    this.traversalDirty.fill(true);
  }

  /** One streamed tileset, decorated as it loads; `textured` keeps its photo atlases. */
  private createTileset(url: string, bridge: boolean, textured: boolean): TilesRenderer {
    const tiles = new TilesRenderer(url);
    tiles.registerPlugin(new UpdateOnChangePlugin());
    tiles.addEventListener('needs-update', () => {
      this.pendingTraversal.add(tiles);
    });
    tiles.registerPlugin(
      new GLTFExtensionsPlugin({
        dracoLoader: this.draco,
        plugins: [() => (textured ? shrinkAtlases : skipMaterials)],
      }),
    );
    tiles.errorTarget = ERROR_TARGET;
    tiles.setCamera(this.camera);
    // The cache measured the tile before decoration; this plugin reports the difference.
    tiles.registerPlugin({
      name: 'DECORATION_BYTES',
      calculateBytesUsed: (tile: object) => this.decorationBytes.get(tile) ?? 0,
    });
    tiles.addEventListener('load-model', (event) => {
      const before = geometryBytes(event.scene);
      this.onLoadModel(event.scene, bridge);
      // The parse result holds the tile file and every parsed property, uncounted by the cache.
      (event.tile as unknown as LoadedTile).engineData.metadata = null;
      this.decorationBytes.set(event.tile, geometryBytes(event.scene) - before);
      // Public in the loader but missing from its type declarations.
      (tiles as unknown as { recalculateBytesUsed(tile: object): void }).recalculateBytesUsed(
        event.tile,
      );
      releaseAfterUpload(event.scene);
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
    return tiles;
  }

  /**
   * Detail is chosen as if the view were always `LOD_REFERENCE_HEIGHT` pixels tall, so
   * a high-density display does not multiply the geometry it asks for.
   */
  setAspect(camera: THREE.PerspectiveCamera): void {
    for (const tiles of this.tilesets) setCityResolution(tiles, camera);
    if (this.previewCamera) {
      for (const tiles of this.tilesets) setCityResolution(tiles, this.previewCamera);
    }
    this.traversalDirty.fill(true);
  }

  /** Maintains the route look-ahead view and re-evaluates one group of tilesets. */
  update(previewCamera: THREE.PerspectiveCamera | null = null): void {
    if (previewCamera !== this.previewCamera) {
      for (const tiles of this.tilesets) {
        if (this.previewCamera) tiles.deleteCamera(this.previewCamera);
        if (previewCamera) {
          tiles.setCamera(previewCamera);
          setCityResolution(tiles, previewCamera);
        }
      }
      this.previewCamera = previewCamera;
      this.traversalDirty.fill(true);
    }

    const lit = this.uniforms.uLights.value > 0;
    this.beaconMaterial.visible = lit;
    this.billboardMaterial.visible = lit;
    const group = this.tick++ % UPDATE_GROUPS;
    let fullVisit = true;
    // Reuse the group's selection for small movements in both views. Loader
    // events can refresh one tileset without shifting the group's full visit.
    if (previewCamera && this.uniforms.uNightSky.value === 1) {
      const sample = this.traversalSamples[group];
      const now = this.uniforms.uTime.value;
      const canReuse =
        !this.traversalDirty[group] &&
        now - sample.time + 1e-6 < TRAVERSAL_INTERVAL &&
        sample.cameraPosition.distanceToSquared(this.camera.position) < TRAVERSAL_DISTANCE ** 2 &&
        sample.previewPosition.distanceToSquared(previewCamera.position) <
          TRAVERSAL_DISTANCE ** 2 &&
        Math.abs(sample.cameraQuaternion.dot(this.camera.quaternion)) >= TRAVERSAL_QUATERNION_DOT &&
        Math.abs(sample.previewQuaternion.dot(previewCamera.quaternion)) >=
          TRAVERSAL_QUATERNION_DOT;
      fullVisit = !canReuse;
      if (fullVisit) {
        sample.cameraPosition.copy(this.camera.position);
        sample.cameraQuaternion.copy(this.camera.quaternion);
        sample.previewPosition.copy(previewCamera.position);
        sample.previewQuaternion.copy(previewCamera.quaternion);
        sample.time = now;
        this.traversalDirty[group] = false;
      }
    } else {
      this.traversalDirty[group] = true;
    }
    for (let i = group; i < this.tilesets.length; i += UPDATE_GROUPS) {
      const tiles = this.tilesets[i];
      if (!fullVisit && !this.pendingTraversal.has(tiles)) continue;
      // Clear before update so a synchronous needs-update event is retained.
      this.pendingTraversal.delete(tiles);
      tiles.update();
    }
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
      let minX = Infinity;
      let minY = Infinity;
      let minZ = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      let maxZ = -Infinity;
      for (let i = 0; i < position.count; i++) {
        const x = position.getX(i);
        const y = position.getY(i);
        const z = position.getZ(i);
        const lx = e[0] * x + e[4] * y + e[8] * z + e[12];
        const ly = e[1] * x + e[5] * y + e[9] * z + e[13];
        const lz = e[2] * x + e[6] * y + e[10] * z + e[14];
        minX = Math.min(minX, lx);
        maxX = Math.max(maxX, lx);
        minZ = Math.min(minZ, lz);
        maxZ = Math.max(maxZ, lz);
        if (bridge) {
          minY = Math.min(minY, ly);
          maxY = Math.max(maxY, ly);
        }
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
      // Only bridges keep survey elevation. decorate() adds grounded building heights.
      data.bounds.min.set(minX, bridge ? minY : 0, minZ);
      data.bounds.max.set(maxX, bridge ? maxY : 0, maxZ);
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
      else if (height >= MIN_LANDMARK_HEIGHT) {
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
      const profile = stats.gmlId ? (PROFILE_BY_GML_ID.get(stats.gmlId) ?? 0) : 0;
      stats.encodedKind = stats.kind + PROFILE_STRIDE * profile;
      // Kinds 0–4 are generic. Any profile also puts the tile above this range.
      if (stats.encodedKind >= KIND_CITY_HALL) standardBuilding = false;
    }

    // Extra geometry is in local city metres, while the tile is still in ECEF.
    const attach = (object: THREE.Mesh | THREE.Points, builder?: DetailGeometryBuilder) => {
      object.matrixAutoUpdate = false;
      object.matrix.copy(sceneLocal).invert();
      scene.add(object);
      const extras = this.tileExtras.get(scene);
      const entry = extras ?? { local: [], shared: [] };
      if (builder) entry.shared.push(builder);
      else entry.local.push(object.geometry);
      if (!extras) this.tileExtras.set(scene, entry);
    };
    if (!bridge) {
      for (const [key, name, build] of LANDMARK_DETAILS) {
        if (!features.has(key)) continue;
        this.detailMaterial ??= createDetailMaterial(this.uniforms);
        const details = new THREE.Mesh(this.acquireDetailGeometry(build), this.detailMaterial);
        details.name = name;
        attach(details, build);
      }
      if (features.has(`gml:${FUJI_GML_ID}`)) {
        this.fujiMaterial ??= createDetailMaterial(this.uniforms, FUJI_SURFACE);
        const fuji = new THREE.Mesh(
          this.acquireDetailGeometry(buildFujiDetails),
          this.fujiMaterial,
        );
        fuji.name = 'Fuji TV sphere and skywalks';
        attach(fuji, buildFujiDetails);
      }
      const signs = buildShopSigns(features);
      if (signs) {
        this.shopSignMaterial ??= createShopSignMaterial(this.uniforms);
        const print = new THREE.Mesh(signs, this.shopSignMaterial);
        print.name = 'Shop lettering';
        attach(print);
      }
      const panels = buildBillboardGeometry(features);
      if (panels) {
        const screens = new THREE.Mesh(
          panels,
          features.has(`gml:${UDX_ID}`) ? this.daylightBillboardMaterial : this.billboardMaterial,
        );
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
      if (bridge) {
        const featureId = data.statsById.findIndex((stats) => stats?.gmlId === KACHIDOKI_GML_ID);
        if (featureId >= 0) {
          const span = buildKachidokiSpan(geometry, data.meshLocal, data.batchId, featureId);
          if (span) {
            const mesh = new THREE.Mesh(span, this.buildingMaterial);
            mesh.name = 'Kachidoki Bridge missing span';
            attach(mesh);
          }
        }
      }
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
    this.mergeMeshes(meshes, attach);

    // Nothing reads the attribute tables once the tile is decorated.
    const tables = scene as { batchTable?: unknown; featureTable?: unknown };
    tables.batchTable = undefined;
    tables.featureTable = undefined;
    scene.userData.structuralMetadata = undefined;
  }

  /**
   * Joins a tile's meshes that share a material into one mesh in city space, so each
   * tile costs one draw per material rather than one per glTF primitive.
   */
  private mergeMeshes(meshes: MeshFeatureData[], attach: (object: THREE.Mesh) => void): void {
    const byMaterial = new Map<THREE.Material, MeshFeatureData[]>();
    for (const data of meshes) {
      const material = data.mesh.material as THREE.Material;
      const group = byMaterial.get(material);
      if (group) group.push(data);
      else byMaterial.set(material, [data]);
    }
    for (const [material, group] of byMaterial) {
      if (group.length < 2 || !canMergeGeometries(group.map(({ mesh }) => mesh.geometry))) continue;
      // A geometry shared by two meshes is copied before either placement is baked into it.
      const seen = new Set<THREE.BufferGeometry>();
      const parts = group.map(({ mesh }) => {
        const geometry = seen.has(mesh.geometry) ? mesh.geometry.clone() : mesh.geometry;
        seen.add(mesh.geometry);
        return geometry;
      });
      for (let i = 0; i < parts.length; i++) parts[i].applyMatrix4(group[i].meshLocal);
      const merged = mergeGeometries(parts);
      if (!merged) continue;
      const bounds = new THREE.Box3();
      for (const data of group) {
        bounds.union(data.bounds);
        data.mesh.removeFromParent();
      }
      // The loader still tracks the originals for disposal; let their arrays go now.
      for (const geometry of new Set([...parts, ...group.map(({ mesh }) => mesh.geometry)])) {
        for (const name of Object.keys(geometry.attributes)) geometry.deleteAttribute(name);
        geometry.setIndex(null);
      }
      const mesh = new THREE.Mesh(merged, material);
      mesh.frustumCulled = true;
      mesh.intersectsFrustum = (frustum) => frustum.intersectsBox(bounds);
      attach(mesh);
    }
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
    for (const geometry of extras.local) geometry.dispose();
    for (const builder of extras.shared) this.releaseDetailGeometry(builder);
    this.tileExtras.delete(scene);
  }

  private acquireDetailGeometry(builder: DetailGeometryBuilder): THREE.BufferGeometry {
    let entry = this.sharedDetails.get(builder);
    if (!entry) {
      entry = { geometry: builder(), references: 0 };
      this.sharedDetails.set(builder, entry);
    }
    entry.references++;
    return entry.geometry;
  }

  private releaseDetailGeometry(builder: DetailGeometryBuilder): void {
    const entry = this.sharedDetails.get(builder);
    if (!entry) return;
    entry.references--;
    if (entry.references > 0) return;
    entry.geometry.dispose();
    this.sharedDetails.delete(builder);
  }

  /** Adds `aInfo` to a tile geometry and collects obstruction-light positions. */
  private decorate(geometry: THREE.BufferGeometry, data: MeshFeatureData, bridge: boolean): void {
    const position = geometry.getAttribute('position');
    const vertexCount = position.count;
    const info = new Float32Array(vertexCount * 4);
    const batchId = data.batchId;
    const e = data.meshLocal.elements;
    const { bounds } = data;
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
