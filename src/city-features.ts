import { projectLonLat } from './geo.ts';

export const KIND_OTHER = 0;
export const KIND_OFFICE = 1;
const KIND_COMMERCIAL = 2;
const KIND_HOTEL = 3;
const KIND_RESIDENTIAL = 4;
export const KIND_CITY_HALL = 5;
export const KIND_DOCOMO = 6;
export const KIND_REPLACED = 10;
export const KIND_SKYTREE = 11;
export const KIND_BRIDGE = 12;

export const PROFILE_STRIDE = 16;
export const PROFILE_KABUKI = 1;
export const PROFILE_ROPPONGI = 2;
export const PROFILE_TORANOMON = 3;
export const PROFILE_STATION = 4;
export const PROFILE_AZABUDAI = 5;
export const PROFILE_PARK_TOWER = 6;
export const PROFILE_COCOON = 7;
export const PROFILE_SCRAMBLE = 8;
export const PROFILE_CERULEAN = 9;
export const PROFILE_MIDTOWN = 10;
export const PROFILE_YAESU = 11;
export const PROFILE_SUMITOMO = 12;
export const PROFILE_MITSUI = 13;
export const PROFILE_CENTER = 14;
export const PROFILE_CITY_HALL_TWO = 15;
export const PROFILE_KEIO = 16;
export const PROFILE_OPERA = 17;
export const PROFILE_HIKARIE = 18;
export const PROFILE_MARU = 19;
export const PROFILE_SHIN_MARU = 20;
export const PROFILE_FUJI = 21;
export const PROFILE_SOMPO = 22;
export const PROFILE_NOMURA = 23;
export const PROFILE_STREAM = 24;
export const PROFILE_HIBIYA = 25;
export const PROFILE_ST_LUKES = 26;
export const PROFILE_MARUNOUCHI_STATION = 27;
export const PROFILE_COMFORIA = 28;
export const CITY_HALL_TWO_GML_ID = 'bldg_d0967cf5-1f32-48d1-9dda-11320828a076';
export const CENTER_GML_ID = 'bldg_894e93d9-1141-4534-b03c-1953ef7696ac';
export const KEIO_GML_ID = 'bldg_b1232a04-47c7-4211-a757-4035677f16bc';
export const KABUKI_GML_ID = 'bldg_159ebc0b-e5cd-4de8-a027-e924ee337964';
export const MITSUI_GML_ID = 'bldg_1d2e11ef-d0ce-468c-8209-c59edf771308';
export const NOMURA_GML_ID = 'bldg_be0683a6-7068-4758-9ae8-ab73e7574a48';
export const OPERA_GML_ID = 'bldg_cbaaabf3-1f12-48bf-98f2-b9f22c78404c';
export const PARK_TOWER_GML_ID = 'bldg_545b3745-9753-45c1-b43f-728a24df165b';
export const COCOON_GML_ID = 'bldg_4e9cedb2-e1b8-48f6-9c04-b862aca365f1';
export const SCRAMBLE_GML_ID = 'bldg_7b006717-e9e6-4a94-8843-1f4ce13b2509';
export const FUJI_GML_ID = 'bldg_fd1573b3-1981-4526-958f-b6e64f09f390';
export const HIKARIE_GML_ID = 'bldg_9ad5b600-360f-4627-8a89-fca39aad5576';
export const SUMITOMO_GML_ID = 'bldg_684ae520-48d2-4754-b87e-ac4e9e6711f3';
export const SOMPO_GML_ID = 'bldg_81cf4164-d885-4134-81f8-5356472517ee';
export const COMFORIA_GML_ID = 'bldg_99d30e3c-f99d-4aea-8f99-5f33b5acf935';

/** Exact PLATEAU CityGML identities for towers with dedicated night lighting. */
export const BUILDING_PROFILES: Record<string, number> = {
  [KABUKI_GML_ID]: PROFILE_KABUKI,
  'bldg_6006c155-ea28-4848-81b0-c37444f2bd96': PROFILE_ROPPONGI,
  'bldg_96c9d242-0fc6-4364-aeae-c21102718c35': PROFILE_TORANOMON,
  'bldg_fbf728df-a130-4f36-88e4-7267715cbf34': PROFILE_STATION,
  'bldg_433bc5b3-db73-4644-ac24-a28d51b7ecd5': PROFILE_AZABUDAI,
  [PARK_TOWER_GML_ID]: PROFILE_PARK_TOWER,
  [COCOON_GML_ID]: PROFILE_COCOON,
  [SCRAMBLE_GML_ID]: PROFILE_SCRAMBLE,
  'bldg_9c42ff7c-c8bf-456a-ada2-4c416a2dc965': PROFILE_CERULEAN,
  'bldg_e9cf689b-9389-4213-8580-9db01f535ca1': PROFILE_MIDTOWN,
  'bldg_25d370de-2c35-457b-b756-3444a3d02eb3': PROFILE_YAESU,
  [SUMITOMO_GML_ID]: PROFILE_SUMITOMO,
  [MITSUI_GML_ID]: PROFILE_MITSUI,
  [CENTER_GML_ID]: PROFILE_CENTER,
  [CITY_HALL_TWO_GML_ID]: PROFILE_CITY_HALL_TWO,
  [KEIO_GML_ID]: PROFILE_KEIO,
  [OPERA_GML_ID]: PROFILE_OPERA,
  [HIKARIE_GML_ID]: PROFILE_HIKARIE,
  'bldg_a98349a1-56c0-4ec4-b22c-abe49301bd04': PROFILE_MARU,
  'bldg_104b6adf-6a30-41d4-9bdc-dc866513368e': PROFILE_SHIN_MARU,
  [FUJI_GML_ID]: PROFILE_FUJI,
  [SOMPO_GML_ID]: PROFILE_SOMPO,
  [NOMURA_GML_ID]: PROFILE_NOMURA,
  'bldg_1db9c375-4ff6-4e3a-8c05-3a5c37e4580d': PROFILE_STREAM,
  'bldg_4ceebd36-bcd4-427a-baac-e16aefbbe170': PROFILE_HIBIYA,
  'bldg_eac91745-fb36-49d7-972d-032abcc8a745': PROFILE_ST_LUKES,
  'bldg_6af58cef-669e-4aca-bc01-355e870d1ad5': PROFILE_MARUNOUCHI_STATION,
  [COMFORIA_GML_ID]: PROFILE_COMFORIA,
};

export const USAGE_KIND: Record<string, number> = {
  業務施設: KIND_OFFICE,
  官公庁施設: KIND_OFFICE,
  商業施設: KIND_COMMERCIAL,
  商業系複合施設: KIND_COMMERCIAL,
  宿泊施設: KIND_HOTEL,
  住宅: KIND_RESIDENTIAL,
  共同住宅: KIND_RESIDENTIAL,
  店舗等併用住宅: KIND_RESIDENTIAL,
  店舗等併用共同住宅: KIND_RESIDENTIAL,
};

interface Landmark {
  kind: number;
  x: number;
  z: number;
  minHeight: number;
}

function landmark(kind: number, lon: number, lat: number, minHeight: number): Landmark {
  const [east, north] = projectLonLat(lon, lat);
  return { kind, x: east, z: -north, minHeight };
}

export const SKYTREE = landmark(KIND_SKYTREE, 139.8107, 35.71006, 300);
export const DOCOMO = landmark(KIND_DOCOMO, 139.70311206003836, 35.68439515862662, 190);
export const LANDMARKS: Landmark[] = [SKYTREE, DOCOMO];
export const LANDMARK_RADIUS = 90;
