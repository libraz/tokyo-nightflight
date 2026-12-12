import { trainTiming } from './ground/train-timing.ts';

export { TIMING_STEPS } from './ground/train-timing.ts';

/**
 * Track matches for the bundled ground survey. Sampled every 12 m against
 * named, non-service OSM ways in the BBBike Tokyo extract (2026-12-05).
 * Every sample on these runs matched within 2.25 m. Use both
 * endpoints, never a proximity corridor that also captures commuter lines.
 * Source: https://download.bbbike.org/osm/bbbike/Tokyo/ (Tokyo.osm.pbf).
 * Track data © OpenStreetMap contributors, ODbL 1.0 (public/data/LICENSE.txt).
 */
interface ExpressRun {
  line: 'tokaido' | 'tohoku';
  /** Approximate cruise speed in km/h. */
  cruise: number;
  /** Track distances in metres to OSM railway=stop nodes, or an off-map approach. */
  stations: number[];
  /** A reduced-speed section at the southern edge of the survey. */
  slowEnd?: 'start' | 'finish';
}

// Keys are east/south endpoints in half metres, in ground.json order.
// The mapped one-way direction is opposite to this order on all eight runs.
const runs = new Map<string, ExpressRun>([
  ['-2346,10493,3038,-2405', { line: 'tokaido', cruise: 100, stations: [446.6, 7135.4] }],
  ['3010,-2415,-2354,10492', { line: 'tokaido', cruise: 100, stations: [226.6, 6919.7] }],
  // These two segments end about 270 m short of Shinagawa. Continue the
  // approach beyond the cut rather than treating the cut as a station.
  [
    '-15865,23075,-2455,11031',
    { line: 'tokaido', cruise: 170, stations: [10360], slowEnd: 'start' },
  ],
  [
    '-2463,11030,-15874,23075',
    { line: 'tokaido', cruise: 170, stations: [-270], slowEnd: 'finish' },
  ],
  ['2647,-1529,3920,-6200', { line: 'tohoku', cruise: 85, stations: [251.3] }],
  ['3907,-6201,2636,-1532', { line: 'tohoku', cruise: 85, stations: [2179.1] }],
  ['-805,-16535,3438,-12366', { line: 'tohoku', cruise: 130, stations: [] }],
  ['3444,-12370,-789,-16535', { line: 'tohoku', cruise: 130, stations: [] }],
]);

export function expressRun(road: number[], scale: number): ExpressRun | undefined {
  if (scale !== 2) return;
  return runs.get(`${road[2]},${road[3]},${road.at(-2)},${road.at(-1)}`);
}

export const EXPRESS_PITCH = 25;

const DWELL_SECONDS = 20;
const ACCELERATION = 0.55; // m/s²

/**
 * Bake a shared clock for the entire consist. The shader measures distance
 * at the high-coordinate end of the train, so add half its length to place
 * its centre at the platform. The same table runs backwards on inbound tracks.
 */
export function expressTiming(run: ExpressRun, length: number, consist: number) {
  return trainTiming(run, length, consist, ACCELERATION, DWELL_SECONDS);
}
