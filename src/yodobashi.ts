import { curvedFront } from './frontage.ts';
import type { yodoAreas } from './yodobashi-art.ts';

export const YODOBASHI_ID = 'bldg_bdc49862-4c3e-4113-aa4f-4ea9ab077aa9';

// The PLATEAU wall at the station plaza bows west. The upper screen wall
// follows a narrower arc with a larger radius at the south entrance.
export const yodoFront = curvedFront([
  [2036.15, -3020.72],
  [2033.92, -3011.03],
  [2032.31, -3003.38],
  [2030.29, -2992.94],
  [2029.4, -2976.9],
  [2029.15, -2967.51],
  [2030.66, -2951.14],
  [2031.4, -2945.84],
  [2032.41, -2941.18],
  [2034.69, -2938.05],
  [2037.3, -2935.13],
  [2040.19, -2933.7],
  [2042.97, -2932.51],
  [2076.16, -2928.69],
]);
export const yodoCrown = curvedFront([
  [2038.22, -3014.48],
  [2036.92, -3013.07],
  [2035.97, -3010.77],
  [2033.8, -2998.75],
  [2032.93, -2992.29],
  [2031.93, -2979.24],
  [2031.74, -2969.85],
  [2032.08, -2960.82],
  [2033.4, -2947.2],
  [2033.76, -2945.24],
  [2034.7, -2942.6],
  [2035.71, -2940.7],
  [2037, -2939],
  [2038.7, -2937.25],
  [2040.62, -2935.78],
  [2045.64, -2933.81],
  [2081.11, -2930.18],
]);

// Both the recessed light boxes and the printed surfaces follow these spans.
function sign(
  art: keyof typeof yodoAreas,
  l: number,
  r: number,
  b: number,
  t: number,
  front = yodoFront,
) {
  return { art, l, r, b, t, front, d: 0.95 };
}
const brands = [
  'yodoMemory',
  'yodoTV',
  'yodoCanon',
  'yodoBuffalo',
  'yodoNikon',
  'yodoRegza',
  'yodoTV',
  'yodoMemory',
  'yodoCanon',
  'yodoNikon',
] as const;
export const yodoSigns = [
  sign('yodoName', 26, 64, 52.8, 58.6, yodoCrown),
  sign('yodoDirectory', 5, 21, 17, 39),
  sign('yodoTablet', 22, 30.8, 17, 39),
  sign('yodoCamera', 31.5, 40.3, 17, 39),
  sign('yodoPhones', 42.5, 51.3, 17, 39),
  sign('yodoAudio', 52, 60.8, 17, 39),
  sign('yodoWatch', 63, 71.8, 17, 39),
  sign('yodoDirectory', 73, 89, 17, 39),
  sign('yodoEntry', 32, 49, 5.4, 8.2),
  sign('yodoEntry', 74, 91, 5.4, 8.2),
  ...Array.from({ length: 10 }, (_, i) => {
    const left = 2 + i * 10.5;
    return [
      sign(brands[i], left, left + 9.8, 12.3, 15.55),
      sign(brands[(i + 3) % brands.length], left, left + 9.8, 8.75, 11.8),
    ];
  }).flat(),
];
