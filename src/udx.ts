import { frontage } from './frontage.ts';

export const UDX_ID = 'bldg_49919967-a7c6-4212-9306-46e29c130c25';

// Surveyed wall centres are the local origins for the office and plaza levels.
export const udxSouth = frontage(1833.94, -3082.8, 1875.69, -3079.08);
export const udxEast = frontage(1875.69, -3079.08, 1889.84, -3219.33);
export const udxNorth = frontage(1889.84, -3219.33, 1847.13, -3221.89);

// NTT AD's screen dimensions. Mount height and recess are estimated from the plaza.
export const UDX_SCREEN = { width: 11.9, height: 6.91, bottom: 11.8, depth: 1.12 };
export const UDX_PATH = [-6.3, 6.3].map((s): [number, number] => {
  const [x, , z] = udxSouth(s, 0, UDX_SCREEN.depth);
  return [x, z];
});
