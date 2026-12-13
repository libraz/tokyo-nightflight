import { curvedFront } from './frontage.ts';

export const CROSS_ID = 'bldg_d845c538-894a-406d-a278-827c29f044b2';
export const CROSS_PATH: [number, number][] = [
  [-4636.96, -2288.25],
  [-4635.6, -2288.03],
  [-4634.97, -2288.1],
  [-4633.6, -2288.66],
  [-4633.24, -2289.03],
  [-4626.7, -2304.17],
];
export const YUNIKA_ID = 'bldg_0ec83f8f-1b0b-45c2-82c9-f56cc5cbb396';
export const YUNIKA_PATH: [number, number][] = [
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
];

export const cross = curvedFront(CROSS_PATH);
export const yunika = curvedFront(YUNIKA_PATH);
