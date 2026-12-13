import { MathUtils } from 'three';
import { CLASS_RAIL } from './data.ts';
import { type Polyline, ROAD_Y } from './roads.ts';

interface AtGradeCrossing {
  x: number;
  z: number;
  halfLength: number;
  height: number;
}

export interface CrossingStation {
  along: number;
  halfLength: number;
  height: number;
}

/** The Keikyu main line crosses two local streets at grade in north Shinagawa. */
const SHINAGAWA_CROSSINGS: readonly AtGradeCrossing[] = [
  { x: -1165, z: 5297.5, halfLength: 15, height: 6.6 },
  { x: -1158.6, z: 5380.7, halfLength: 14, height: 4.95 },
];

/** Keep bridge details and piers clear of the two mapped level crossings. */
export function atShinagawaCrossing(x: number, z: number): boolean {
  return SHINAGAWA_CROSSINGS.some(
    (crossing) => Math.hypot(x - crossing.x, z - crossing.z) <= crossing.halfLength + 15,
  );
}

/** Find a route's chainage through a mapped crossing centerline. */
export function shinagawaCrossingStations(path: Polyline, roadClass: number): CrossingStation[] {
  if (roadClass !== 2 && roadClass !== CLASS_RAIL) return [];
  const stations: CrossingStation[] = [];
  // One stitched JR route carries an elevated layer through the cut
  // beneath Yatsuyama Bridge. Bring it down to the adjacent JR tracks.
  const anchors =
    roadClass === CLASS_RAIL
      ? [...SHINAGAWA_CROSSINGS, { x: -1205.3, z: 5258, halfLength: 22, height: ROAD_Y }]
      : SHINAGAWA_CROSSINGS;
  for (const crossing of anchors) {
    let bestDistance = 10;
    let along = 0;
    for (let i = 1; i < path.xs.length; i++) {
      const dx = path.xs[i] - path.xs[i - 1];
      const dz = path.zs[i] - path.zs[i - 1];
      const lengthSq = dx * dx + dz * dz;
      const t = MathUtils.clamp(
        ((crossing.x - path.xs[i - 1]) * dx + (crossing.z - path.zs[i - 1]) * dz) / (lengthSq || 1),
        0,
        1,
      );
      const distance = Math.hypot(
        crossing.x - path.xs[i - 1] - t * dx,
        crossing.z - path.zs[i - 1] - t * dz,
      );
      if (distance >= bestDistance) continue;
      bestDistance = distance;
      along = path.along[i - 1] + (path.along[i] - path.along[i - 1]) * t;
    }
    if (bestDistance <= (crossing.height === ROAD_Y ? 2 : 8)) {
      stations.push({
        along,
        halfLength: crossing.halfLength,
        height: crossing.height,
      });
    }
  }
  return stations;
}
