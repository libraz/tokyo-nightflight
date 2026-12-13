import * as THREE from 'three';
import { neonSites } from './neon-sites.ts';
import { PACHINKO_HOST_ID } from './pachinko.ts';
import { QFRONT_GML_ID, QFRONT_PATH } from './qfront.ts';
import { EKIMAE_ID, EKIMAE_PATH, MAGNET_ID, MAGNET_PATH } from './shibuya-fronts.ts';
import { CROSS_ID, CROSS_PATH, YUNIKA_ID, YUNIKA_PATH } from './shinjuku-fronts.ts';
import { UDX_ID, UDX_PATH, UDX_SCREEN } from './udx.ts';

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
    // UDX Vision faces the Akihabara station deck. A negative banner selects
    // the main video with daytime emission, leaving other sites night-only.
    building: UDX_ID,
    path: UDX_PATH,
    panels: [
      { width: UDX_SCREEN.width, height: UDX_SCREEN.height, bottom: UDX_SCREEN.bottom, banner: -1 },
    ],
    count: 1,
    seed: 0.17,
  },
  // The west wall above the corner hall carries a separate illuminated sign.
  {
    building: PACHINKO_HOST_ID,
    path: [
      [-4640.46, -2464.88],
      [-4647.11, -2443.14],
    ],
    panels: [{ bottom: 17.4, width: 19.8, height: 9.9, banner: 4 }],
    count: 1,
    seed: 0.83,
  },
  {
    // 渋谷駅前ビジョン, 道玄坂2-3-1
    building: EKIMAE_ID,
    path: EKIMAE_PATH,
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
    building: QFRONT_GML_ID,
    path: QFRONT_PATH,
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
    building: MAGNET_ID,
    path: MAGNET_PATH,
    panels: [{ bottom: 19, width: 8.64, height: 4.8, banner: 0 }],
    count: 1,
    seed: 0.61,
  },
  {
    // クロス新宿ビジョン, east exit corner. https://shinjuku.xspace.tokyo/
    building: CROSS_ID,
    path: CROSS_PATH,
    panels: [{ bottom: 13.65, width: 18.96, height: 8.16, banner: 0 }],
    count: 1,
    seed: 0.78,
  },
  {
    // ユニカビジョン, curved frontage facing Seibu Shinjuku.
    // https://www.yunika.co.jp/yunikavision/visionnetwork/Yunikavision.pdf
    building: YUNIKA_ID,
    path: YUNIKA_PATH,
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
  const addQuad = (
    corners: readonly [number, number, number][],
    style: number,
    seed: number,
    aspect: number,
  ) => {
    const base = positions.length / 3;
    positions.push(...corners.flat());
    uv.push(0, 0, 1, 0, 0, 1, 1, 1);
    for (let i = 0; i < 4; i++) {
      seeds.push(seed);
      banners.push(style);
      aspects.push(aspect);
    }
    indices.push(base, base + 1, base + 2, base + 2, base + 1, base + 3);
  };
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
  const districtStyles = {
    kabukicho: [4, 5, 6, 7],
    akihabara: [8, 9, 10],
    shibuya: [11, 12, 13],
  } as const;
  for (const { building, district, path, bottom, height } of neonSites) {
    if (!features.has(`gml:${building}`)) continue;
    // Derive the layout from the host, so adding a site leaves the other streets intact.
    const siteIndex = Number.parseInt(building.slice(5, 9), 16);
    const length = Math.hypot(path[1][0] - path[0][0], path[1][1] - path[0][1]);
    const styles = districtStyles[district];
    const layout = siteIndex % 7;
    const point = (x: number, y: number): [number, number, number] => [
      THREE.MathUtils.lerp(path[0][0], path[1][0], x / length),
      bottom + y,
      THREE.MathUtils.lerp(path[0][1], path[1][1], x / length),
    ];
    const panel = (x: number, y: number, w: number, h: number, offset: number) => {
      const style = styles[(siteIndex + offset) % styles.length];
      addQuad(
        [point(x, y), point(x + w, y), point(x, y + h), point(x + w, y + h)],
        style,
        ((siteIndex % 97) + offset) / 19,
        w / h,
      );
    };

    // The largest signs sit above the tenant bands, visible over the opposite roofs.
    const crown = height > 14 && layout !== 5;
    const signHeight = Math.min(height * 0.43, layout % 2 ? 10 : 7);
    const lowerHeight = crown ? height - signHeight - 1.4 : height;
    if (crown) {
      const vertical = length < 12 && layout % 2 === 1;
      const width = vertical ? signHeight * 0.38 : Math.min(length - 1, signHeight * 2.8);
      const x = vertical ? (layout === 1 ? 0.5 : length - width - 0.5) : (length - width) / 2;
      panel(x, height - signHeight - 0.5, width, signHeight, 0);
    }
    const rows = Math.min(layout === 2 ? 4 : 3, Math.max(1, Math.floor(lowerHeight / 4.5)));
    const rowStep = lowerHeight / rows;
    for (let row = 0; row < rows; row++) {
      const wide = row === 0 && (layout === 0 || layout === 3 || layout === 6);
      const columns = Math.max(1, Math.round(length / (wide ? 14 : 6.5)));
      const width = (length - 0.4) / columns;
      const band = Math.min(rowStep - 0.65, wide ? 4.5 : layout === 5 ? 2.9 : 2.1);
      for (let col = 0; col < columns; col++) {
        panel(0.4 + col * width, 0.35 + row * rowStep, width - 0.4, band, 1 + row + col);
      }
    }
    const bladeCount = siteIndex % 4 === 0 ? 0 : Math.min(3, Math.ceil(length / 18));
    const dx = path[1][0] - path[0][0];
    const dz = path[1][1] - path[0][1];
    const nx = -dz / length;
    const nz = dx / length;
    for (let blade = 0; blade < bladeCount; blade++) {
      const along = (length * (blade + 1)) / (bladeCount + 1);
      const x = path[0][0] + (dx / length) * along;
      const z = path[0][1] + (dz / length) * along;
      const projection = 1.05 + ((siteIndex + blade) % 3) * 0.24;
      const signHeight = Math.min(3.6, Math.max(2.1, height * 0.18));
      const signBottom = bottom + Math.min(4.5, height * 0.22) + (blade % 2) * 1.5;
      const style = styles[(siteIndex + blade + 1) % styles.length];
      if (signBottom + signHeight > bottom + height) continue;
      const outerX = x + nx * projection;
      const outerZ = z + nz * projection;
      const corners: [number, number, number][] = [
        [x, signBottom, z],
        [outerX, signBottom, outerZ],
        [x, signBottom + signHeight, z],
        [outerX, signBottom + signHeight, outerZ],
      ];
      addQuad(corners, style, ((siteIndex % 97) + blade) / 29, projection / signHeight);
      // Back face uses the opposite winding and reversed image direction so
      // Japanese type remains readable from either direction along the street.
      addQuad(
        [corners[1], corners[0], corners[3], corners[2]],
        style,
        ((siteIndex % 97) + blade) / 29,
        projection / signHeight,
      );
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
