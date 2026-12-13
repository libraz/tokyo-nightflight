import { frontage } from './frontage.ts';

export const MAGNET_ID = 'bldg_d47d8aa9-e4f5-4599-9d9a-bc129a12d6a8';
export const EKIMAE_ID = 'bldg_6abf2261-478c-437a-93f4-8ba23d7b1cad';

// The screen plane is also the datum for the surrounding metalwork.
export const MAGNET_PATH: [number, number][] = [
  [-4629.75, 1374.71],
  [-4614.09, 1376.15],
];
export const EKIMAE_PATH: [number, number][] = [
  [-4708.36, 1440.13],
  [-4703.68, 1416.62],
];
export const magnetPoint = frontage(...MAGNET_PATH[0], ...MAGNET_PATH[1]);
export const ekimaePoint = frontage(...EKIMAE_PATH[0], ...EKIMAE_PATH[1]);

// The long west elevation is measured from its northern end.
const west = frontage(-4627.94, 1320.51, -4637.6, 1366.4);
const halfWidth = Math.hypot(9.66, 45.89) / 2;
export const magnetWestPoint = (x: number, y: number, depth: number) =>
  west(x - halfWidth, y, depth);
