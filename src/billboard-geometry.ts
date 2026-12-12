import * as THREE from 'three';

interface Panel {
  bottom: number;
  width: number;
  height: number;
  banner: number;
}

interface Site {
  building: string;
  // PLATEAU façade trace, left to right as viewed from the street, in city X/Z
  // metres. Allow clearance for the screen housing. Mount heights are estimates.
  path: [number, number][];
  panels: Panel[];
  count: number;
  seed: number;
}

// Hachiko Square placement and rooftop frame:
// https://www.tokyu-agc.co.jp/assets/img/page/news/2018/release20181220.pdf#page=3
const sites: Site[] = [
  {
    // 渋谷駅前ビジョン, 道玄坂2-3-1
    building: 'bldg_6abf2261-478c-437a-93f4-8ba23d7b1cad',
    path: [
      [-4708.36, 1440.13],
      [-4703.68, 1416.62],
    ],
    // The operator specifies a 12.144 m main screen above a 4.176 m banner.
    panels: [
      { bottom: 37.076, width: 21.6, height: 12.144, banner: 0 },
      { bottom: 32.9, width: 21.6, height: 4.176, banner: 1 },
    ],
    count: 1,
    seed: 0.04,
  },
  {
    // Q's EYE main panel, QFRONT
    // https://www.yunika.co.jp/yunikavision/visionnetwork/QSEYETujou.pdf
    building: 'bldg_5f7ff4f3-a620-4fd0-a380-3ec46435cd27',
    path: [
      [-4678.94, 1357.7],
      [-4662.02, 1355.68],
    ],
    panels: [
      { bottom: 19, width: 12.96, height: 7.29, banner: 0 },
      { bottom: 26.29, width: 12.96, height: 5, banner: 3 },
      // The upper ribbon is visible in the operator's installation photo.
      // Its mounting height is estimated from the photograph.
      { bottom: 31.29, width: 12.96, height: 5.33, banner: 2 },
    ],
    count: 1,
    seed: 0.26,
  },
  {
    // 109フォーラムビジョン, MAGNET by SHIBUYA109
    // https://shibuya109square.com/service/109フォーラムビジョン/
    building: 'bldg_d47d8aa9-e4f5-4599-9d9a-bc129a12d6a8',
    path: [
      [-4629.75, 1374.71],
      [-4614.09, 1376.15],
    ],
    panels: [{ bottom: 19, width: 8.64, height: 4.8, banner: 0 }],
    count: 1,
    seed: 0.61,
  },
  {
    // クロス新宿ビジョン, east exit corner. https://shinjuku.xspace.tokyo/
    building: 'bldg_d845c538-894a-406d-a278-827c29f044b2',
    path: [
      [-4636.96, -2288.25],
      [-4635.6, -2288.03],
      [-4634.97, -2288.1],
      [-4633.6, -2288.66],
      [-4633.24, -2289.03],
      [-4626.7, -2304.17],
    ],
    panels: [{ bottom: 13.65, width: 18.96, height: 8.16, banner: 0 }],
    count: 1,
    seed: 0.78,
  },
  {
    // ユニカビジョン, curved frontage facing Seibu Shinjuku.
    // https://www.yunika.co.jp/yunikavision/visionnetwork/Yunikavision.pdf
    building: 'bldg_0ec83f8f-1b0b-45c2-82c9-f56cc5cbb396',
    path: [
      [-4640.04, -2386.2],
      [-4642.16, -2386],
      [-4645.2, -2385.34],
      [-4648.02, -2384.42],
      [-4650.56, -2383.05],
      [-4652.7, -2381.71],
      [-4656.15, -2378.71],
      [-4657.69, -2376.91],
      [-4659.36, -2374.68],
      [-4660.59, -2372.5],
      [-4661.47, -2370.34],
      [-4662.16, -2367.8],
      [-4662.65, -2365.18],
      [-4662.87, -2362],
      [-4662.64, -2359.31],
    ],
    panels: [{ bottom: 21, width: 13.12, height: 7.36, banner: 0 }],
    count: 3,
    seed: 0.42,
  },
];

export function buildBillboardGeometry(
  features: ReadonlyMap<string, unknown>,
): THREE.BufferGeometry | null {
  const positions: number[] = [];
  const uv: number[] = [];
  const seeds: number[] = [];
  const banners: number[] = [];
  const aspects: number[] = [];
  const indices: number[] = [];
  for (const { building, path, panels, count, seed } of sites) {
    if (!features.has(`gml:${building}`)) continue;
    // Centre the panels along the actual wall length. Split at every corner
    // and panel boundary so UVs follow the curve without spanning the chord.
    const distances = [0];
    for (let i = 1; i < path.length; i++) {
      distances.push(
        distances[i - 1] + Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]),
      );
    }
    for (const { bottom, width, height, banner } of panels) {
      const start = (distances[distances.length - 1] - width * count) / 2;
      for (let j = 0; j < count; j++) {
        const left = start + j * width;
        for (let i = 1; i < path.length; i++) {
          const a = Math.max(left, distances[i - 1]);
          const b = Math.min(left + width, distances[i]);
          if (b <= a) continue;
          const base = positions.length / 3;
          for (const distance of [a, b]) {
            const t = (distance - distances[i - 1]) / (distances[i] - distances[i - 1]);
            const x = THREE.MathUtils.lerp(path[i - 1][0], path[i][0], t);
            const z = THREE.MathUtils.lerp(path[i - 1][1], path[i][1], t);
            positions.push(x, bottom, z, x, bottom + height, z);
            const u = (distance - left) / width;
            uv.push(u, 0, u, 1);
            seeds.push(seed, seed);
            banners.push(banner, banner);
            aspects.push(width / height, width / height);
          }
          indices.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
        }
      }
    }
  }
  if (!positions.length) return null;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setAttribute('aSeed', new THREE.Float32BufferAttribute(seeds, 1));
  geometry.setAttribute('aBanner', new THREE.Float32BufferAttribute(banners, 1));
  geometry.setAttribute('aAspect', new THREE.Float32BufferAttribute(aspects, 1));
  geometry.setIndex(indices);
  return geometry;
}
