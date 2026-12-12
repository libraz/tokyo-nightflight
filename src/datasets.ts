/**
 * @file PLATEAU (MLIT) 3D Tiles endpoints: the 2025 LOD2 building sets for the 23
 * special wards, and the bridge set that covers the bay crossings. Wards under the
 * flight route use the set with photo textures; the rest are untextured. The page loads a
 * repacked copy from a mirror, so it puts no load on the publisher.
 */

/** Where PLATEAU publishes the tilesets. `scripts/mirror-tiles.ts` copies from here. */
export const SOURCE_ASSETS = 'https://assets.cms.plateau.reearth.io/assets';
/** Where the page loads them from: the output of `mirror-tiles.ts pack`. */
const ASSETS = 'https://cache.libraz.net/plateau';

/** Asset paths below `ASSETS`, without the trailing `/tileset.json`. */
const BUILDING_ASSETS = [
  'ed/58552b-52fc-484b-99c0-b1313e2d717d/13105_bunkyo-ku_pref_2025_citygml_1_op_bldg_3dtiles_13105_bunkyo-ku_lod2_no_texture',
  '89/471b74-c5ca-4673-afaa-c194d18b5c8c/13106_taito-ku_city_2025_citygml_1_op_bldg_3dtiles_lod2_no_texture',
  '8a/cb11d1-af42-4a84-a63c-6c6461896e2b/13107_sumida-ku_pref_2025_citygml_1_op_bldg_3dtiles_13107_sumida-ku_lod2_no_texture',
  '69/e06917-ca70-4b93-810b-765fb29ce233/13108_koto-ku_pref_2025_citygml_1_op_bldg_3dtiles_13108_koto-ku_lod2_no_texture',
  'be/403449-37a8-4dbb-a756-c3d4e6639f5d/13109_shinagawa-ku_pref_2025_citygml_1_op_bldg_3dtiles_13109_shinagawa-ku_lod2_no_texture',
  '84/6f6772-5536-45b6-a7bd-fae36735a79a/13110_meguro-ku_pref_2025_citygml_1_op_bldg_3dtiles_13110_meguro-ku_lod2_no_texture',
  '1b/e7ae85-9dbb-4b17-af10-86da7641d370/13111_ota-ku_pref_2025_citygml_1_op_bldg_3dtiles_13111_ota-ku_lod2_no_texture',
  '1a/57c9bb-cbed-47c0-be15-bbe662eabce4/13112_setagaya-ku_pref_2025_citygml_1_op_bldg_3dtiles_13112_setagaya-ku_lod2_no_texture',
  'b7/d791c7-3f75-4050-b8bd-73bdc13b7b06/13114_nakano-ku_pref_2025_citygml_1_op_bldg_3dtiles_13114_nakano-ku_lod2_no_texture',
  'e2/1fef96-52b5-4de3-9431-51e020f5c02c/13115_suginami-ku_city_2025_citygml_1_op_bldg_3dtiles_13115_suginami-ku_lod2_no_texture',
  '00/c773a5-1b08-48bc-9f65-958952afd4db/13116_toshima-ku_pref_2025_citygml_1_op_bldg_3dtiles_13116_toshima-ku_lod2_no_texture',
  '31/7809c7-4856-4b02-9667-43769ada845b/13117_kita-ku_pref_2025_citygml_1_op_bldg_3dtiles_13117_kita-ku_lod2_no_texture',
  '14/3bfbb7-a021-4fc4-95e7-7a4f6d8c4e2a/13118_arakawa-ku_pref_2025_citygml_1_op_bldg_3dtiles_13118_arakawa-ku_lod2_no_texture',
  'fa/9dd850-4b6b-4c55-b32e-081a5f23c8da/13119_itabashi-ku_pref_2025_citygml_1_op_bldg_3dtiles_13119_itabashi-ku_lod2_no_texture',
  'e2/1a7f05-4810-4330-a66d-24956da0040b/13120_nerima-ku_pref_2025_citygml_1_op_bldg_3dtiles_13120_nerima-ku_lod2_no_texture',
  '60/d9f227-68b4-41a4-a893-8b56bb826f3b/13121_adachi-ku_pref_2025_citygml_1_op_bldg_3dtiles_13121_adachi-ku_lod2_no_texture',
  '61/269e0d-405d-47e6-a28d-b955dfef8d34/13122_katsushika-ku_pref_2025_citygml_1_op_bldg_3dtiles_13122_katsushika-ku_lod2_no_texture',
  'ca/d926ee-b9fd-44af-9643-e5f49bdf584a/13123_edogawa-ku_pref_2025_citygml_1_op_bldg_3dtiles_13123_edogawa-ku_lod2_no_texture',
];

const TEXTURED_ASSETS = [
  '28/07d0a1-b6be-46ef-bd87-4f0683b5ef6e/13101_chiyoda-ku_pref_2025_citygml_1_op_bldg_3dtiles_13101_chiyoda-ku_lod2',
  '09/83a3f6-6605-477c-84dc-a973008b5a27/13102_chuo-ku_pref_2025_citygml_1_op_bldg_3dtiles_13102_chuo-ku_lod2',
  'b5/b5f79e-0c6c-4fc7-adde-6522014243a2/13103_minato-ku_pref_2025_citygml_1_op_bldg_3dtiles_13103_minato-ku_lod2',
  '00/bed0bd-f882-4cde-b942-21d0f8d2ddc2/13104_shinjuku-ku_pref_2025_citygml_1_op_bldg_3dtiles_13104_shinjuku-ku_lod2',
  '16/b016d3-42ef-4428-ad99-d229310b39fd/13113_shibuya-ku_pref_2025_citygml_1_op_bldg_3dtiles_13113_shibuya-ku_lod2',
];

const BRIDGE_ASSETS = [
  '4c/2e16d4-56fd-492f-a67b-bbb38e8ef0d0/13103_minato-ku_pref_2025_citygml_1_op_brid_3dtiles_lod2',
];

/** Every asset path, for mirroring. */
export const ASSET_PATHS: string[] = [...BUILDING_ASSETS, ...TEXTURED_ASSETS, ...BRIDGE_ASSETS];

function tilesetUrl(asset: string): string {
  return `${ASSETS}/${asset}/tileset.json`;
}

export const BUILDING_TILESETS: string[] = BUILDING_ASSETS.map(tilesetUrl);
export const TEXTURED_TILESETS: string[] = TEXTURED_ASSETS.map(tilesetUrl);
export const BRIDGE_TILESETS: string[] = BRIDGE_ASSETS.map(tilesetUrl);
