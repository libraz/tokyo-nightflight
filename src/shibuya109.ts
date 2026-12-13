import { frontage } from './frontage.ts';
import type { Point } from './landmark-detail.ts';

export const SHIBUYA109_ID = 'bldg_aba50b67-9267-4c80-9004-08ebfc7682d8';

// The 15-sided PLATEAU drum has a 5.81 m circumradius. The fitted shell
// sits just outside it, facing the fork towards the scramble crossing.
export const RADIUS = 5.94;
export function towerPoint(s: number, y: number, depth: number): Point {
  const angle = 0.11 - s / RADIUS;
  return [
    -4798.317 + (RADIUS + depth) * Math.cos(angle),
    y,
    1378.393 + (RADIUS + depth) * Math.sin(angle),
  ];
}

const south = frontage(-4835.71, 1400.18, -4795.64, 1386.41);
const halfWidth = Math.hypot(40.07, 13.77) / 2;
export const southPoint = (s: number, y: number, d: number) => south(s - halfWidth, y, d);
