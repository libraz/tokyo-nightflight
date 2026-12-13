import type { Color, DetailGeometry, Point } from './landmark-detail.ts';

// Local metres from the midpoint, positive depth towards the viewer.
export function frontage(x1: number, z1: number, x2: number, z2: number) {
  const length = Math.hypot(x2 - x1, z2 - z1);
  const dx = (x2 - x1) / length;
  const dz = (z2 - z1) / length;
  return (x: number, y: number, depth: number): Point => [
    (x1 + x2) / 2 + dx * x - dz * depth,
    y,
    (z1 + z2) / 2 + dz * x + dx * depth,
  ];
}

// Distances follow the actual facade polyline. Each bend has one shared
// offset vertex so adjacent bands meet even on tight corners.
export function curvedFront(path: [number, number][]) {
  const distances = [0];
  const normals = path.slice(1).map(([x, z], i) => {
    const dx = x - path[i][0],
      dz = z - path[i][1];
    const span = Math.hypot(dx, dz);
    distances.push(distances[i] + span);
    return [-dz / span, dx / span];
  });
  const offsets = path.map((_, i) => {
    const a = normals[Math.max(0, i - 1)],
      b = normals[Math.min(i, normals.length - 1)];
    const scale = 1 / Math.max(0.5, 1 + a[0] * b[0] + a[1] * b[1]);
    return [(a[0] + b[0]) * scale, (a[1] + b[1]) * scale];
  });
  const length = distances[distances.length - 1];
  function at(s: number, y: number, d: number): Point {
    let i = 0;
    while (i < path.length - 2 && s > distances[i + 1]) i++;
    const t = (s - distances[i]) / (distances[i + 1] - distances[i]);
    const axis = (k: number) =>
      (path[i][k] + d * offsets[i][k]) * (1 - t) + (path[i + 1][k] + d * offsets[i + 1][k]) * t;
    return [axis(0), y, axis(1)];
  }
  function spans(l: number, r: number, emit: (a: number, b: number) => void) {
    let a = l;
    for (const s of distances) {
      if (s <= l || s >= r) continue;
      emit(a, s);
      a = s;
    }
    emit(a, r);
  }
  function panel(
    g: DetailGeometry,
    l: number,
    r: number,
    b: number,
    t: number,
    d: number,
    day: Color,
    night: Color,
  ) {
    spans(l, r, (a, z) => g.quad([at(a, b, d), at(z, b, d), at(a, t, d), at(z, t, d)], day, night));
  }
  function rail(
    g: DetailGeometry,
    l: number,
    r: number,
    y: number,
    d: number,
    width: number,
    day: Color,
    night: Color,
  ) {
    spans(l, r, (a, z) => g.beam(at(a, y, d), at(z, y, d), width, day, night));
  }
  return { length, at, spans, panel, rail };
}
