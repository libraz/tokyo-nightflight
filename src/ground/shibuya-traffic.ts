import { SIGNAL_PERIOD, WALK_END, WALK_START } from './shibuya-signal.ts';

const RAMP = 3;
// East–west, north–south and the station branch clear the centre in turn.
export const START_DELAYS = [0, 4, 8] as const;
const GREEN = SIGNAL_PERIOD - (WALK_END - WALK_START) - Math.max(...START_DELAYS);
export const GAPS_PER_CYCLE = 4;

/** Signal clock in equivalent cruising seconds. Zero at the first stop.
 * Integrate a trapezoidal speed profile so neither transition jumps. */
export function shibuyaClock(time: number, group: number) {
  const release = WALK_END + START_DELAYS[group];
  const cycle = Math.floor((time - release) / SIGNAL_PERIOD);
  const t = time - release - cycle * SIGNAL_PERIOD;
  const ramp = Math.min(t, Math.max(0, GREEN - t), RAMP);
  const end = Math.max(0, GREEN - t);
  const greenTime =
    t < RAMP
      ? (t * t) / (2 * RAMP)
      : end < RAMP
        ? GREEN - RAMP - (end * end) / (2 * RAMP)
        : t - RAMP / 2;
  const synced = (cycle + greenTime / (GREEN - RAMP)) * SIGNAL_PERIOD;
  const cruise = time - (WALK_START + WALK_END) / 2;
  return { synced, correction: cruise - synced, brake: 1 - ramp / RAMP };
}

/** Metres upstream from the junction to the front vehicle's centre. */
export function shibuyaApproach(dx: number, dz: number) {
  if (Math.abs(dx) > Math.abs(dz) * 1.5) return { group: 0, distance: dx > 0 ? 25 : 42 };
  if (Math.abs(dz) > Math.abs(dx) * 1.5) return { group: 1, distance: dz > 0 ? 33 : 30 };
  return { group: 2, distance: 36 };
}
