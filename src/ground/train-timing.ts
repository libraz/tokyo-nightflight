export const TIMING_STEPS = 256;

interface TimedRun {
  cruise: number;
  stations: number[];
  slowEnd?: 'start' | 'finish';
}

/** Bake a distance table shared by every car on one track. */
export function trainTiming(
  run: TimedRun,
  length: number,
  consist: number,
  acceleration: number,
  dwellSeconds: number,
) {
  const cycle = length + consist;
  const half = consist / 2;
  const fits = (station: number) => station >= half && station <= length - half;
  const stops = run.stations.filter(fits).map((station) => station + half);

  function speedAt(distance: number) {
    const centre = distance - half;
    let speed = run.cruise / 3.6;
    if (run.slowEnd) {
      const remaining = run.slowEnd === 'start' ? centre : length - centre;
      speed = Math.min(speed, 110 / 3.6 + Math.max(0, remaining - 1500) * 0.01);
    }
    for (const station of run.stations) {
      const gap = Math.abs(centre - station);
      // A cut short of a station retains the original rolling approach.
      const limit = fits(station) ? 2 * acceleration * gap : 36 + 0.9 * gap;
      speed = Math.min(speed, Math.sqrt(limit));
    }
    return speed;
  }

  // Include stop positions between grid points. Duplicate each stop in time
  // so the inverse lookup contains a stationary interval.
  const points = Array.from({ length: TIMING_STEPS + 1 }, (_, i) => (cycle * i) / TIMING_STEPS);
  points.push(...stops);
  points.sort((a, b) => a - b);
  const timeline = [{ distance: 0, speed: speedAt(0), time: 0 }];
  for (const distance of points) {
    const prev = timeline[timeline.length - 1];
    if (distance === prev.distance) continue;
    const speed = stops.includes(distance) ? 0 : speedAt(distance);
    const time = prev.time + (2 * (distance - prev.distance)) / (prev.speed + speed);
    timeline.push({ distance, speed, time });
    if (speed === 0) timeline.push({ distance, speed, time: time + dwellSeconds });
  }

  const duration = timeline[timeline.length - 1].time;
  const distances = new Float32Array(TIMING_STEPS + 1);
  let j = 1;
  for (let i = 1; i < TIMING_STEPS; i++) {
    const t = (duration * i) / TIMING_STEPS;
    while (timeline[j].time < t) j++;
    const from = timeline[j - 1];
    const to = timeline[j];
    const dt = t - from.time;
    const segmentAcceleration = (to.speed - from.speed) / (to.time - from.time);
    distances[i] = from.distance + dt * (from.speed + 0.5 * segmentAcceleration * dt);
  }
  distances[TIMING_STEPS] = cycle;
  return { distances, speed: -cycle / duration };
}
