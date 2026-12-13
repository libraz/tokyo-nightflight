import { curvedFront } from './frontage.ts';
import { type Color, DetailGeometry, type Point } from './landmark-detail.ts';

// The Prince Hotel is a separate, narrower tower within the Sunshine City
// PLATEAU complex. Its rotated roof outline was measured from the 126.6 m ring.
const ROOF_RING: readonly [number, number][] = [
  [-2979.16, -6391.3],
  [-2964.64, -6413.56],
  [-2920.27, -6383.99],
  [-2935.04, -6361.91],
];
const HOTEL_BASE = 18.2;
const HOTEL_ROOF = 126.6;
const PENTHOUSE_TOP = 133.3;

// Both footprints run clockwise on the map. Reverse each edge so positive
// depth faces out, as it does on the other street frontages.
function elevations(ring: readonly [number, number][]) {
  return ring.map((end, i) => curvedFront([ring[(i + 1) % ring.length], end]));
}

const LIMESTONE: Color = [0.68, 0.66, 0.59];
const LIMESTONE_NIGHT: Color = [0.12, 0.085, 0.048];
const TRIM: Color = [0.82, 0.77, 0.63];
const TRIM_NIGHT: Color = [0.19, 0.115, 0.048];
const GLASS: Color = [0.075, 0.115, 0.14];
const GLASS_NIGHT: Color = [0.012, 0.025, 0.036];
const WARM_GLASS: Color = [0.16, 0.135, 0.095];
const WARM_NIGHT: Color = [0.62, 0.31, 0.11];

/** Detailed room bays and the stepped crown of Sunshine City Prince Hotel. */
export function buildSunshinePrinceDetails() {
  const g = new DetailGeometry();

  for (const [side, edge] of elevations(ROOF_RING).entries()) {
    const width = edge.length;
    const bays = Math.max(7, Math.round(width / (side % 2 === 0 ? 4.1 : 3.8)));
    const bay = width / bays;

    // A warm stone backing masks the generic tile windows. The overlaid room
    // panes and projecting stone piers remain clearly separated at distance.
    edge.panel(g, 0, width, HOTEL_BASE, HOTEL_ROOF, 0.48, LIMESTONE, LIMESTONE_NIGHT);

    // A compact entrance and service band ties the hotel visually to the
    // department-store podium, while preserving the tall guestroom rhythm.
    edge.rail(g, 0, width, 20.1, 0.84, 0.58, TRIM, TRIM_NIGHT);

    const floors = 32;
    const floorHeight = (HOTEL_ROOF - 22.1) / floors;
    for (let floor = 0; floor < floors; floor++) {
      const bottom = 22.1 + floor * floorHeight;
      const top = bottom + floorHeight;
      for (let bayIndex = 0; bayIndex < bays; bayIndex++) {
        const left = bayIndex * bay + 0.37;
        const right = (bayIndex + 1) * bay - 0.37;
        if (right <= left + 0.25) continue;

        const hash =
          Math.sin((bayIndex + 1 + side * 11) * 127.1 + (floor + 1) * 311.7) *
          Math.cos((bayIndex + 3) * 17.43 + (floor + side) * 41.91);
        const occupied = hash > 0.28;
        const day = occupied ? WARM_GLASS : GLASS;
        const night = occupied ? WARM_NIGHT : GLASS_NIGHT;
        const windowBottom = bottom + 0.43;
        const windowTop = top - 0.48;
        edge.panel(g, left, right, windowBottom, windowTop, 0.77, day, night);

        // A narrow vertical divider and deep sill establish the hotel's
        // repeated guestroom window proportions without overloading the mesh.
        const center = (left + right) / 2;
        edge.panel(
          g,
          center - 0.055,
          center + 0.055,
          windowBottom + 0.08,
          windowTop - 0.08,
          0.86,
          TRIM,
          TRIM_NIGHT,
        );
      }

      // Floor bands catch the light and remain readable as short dashes from
      // the distant nightflight camera.
      edge.rail(g, 0.2, width - 0.2, top, 0.74, 0.17, [0.58, 0.56, 0.52], [0.065, 0.047, 0.032]);
    }

    // Broad end piers turn the corner and make the tower silhouette legible.
    for (const distance of [0.18, width - 0.18]) {
      edge.panel(
        g,
        distance - 0.2,
        distance + 0.2,
        HOTEL_BASE,
        HOTEL_ROOF + 0.15,
        0.98,
        TRIM,
        TRIM_NIGHT,
      );
    }
    edge.rail(g, 0, width, 22.0, 1.0, 0.46, TRIM, TRIM_NIGHT);
    edge.rail(g, 0, width, 124.9, 1.0, 0.92, TRIM, TRIM_NIGHT);
    edge.rail(g, 0, width, HOTEL_ROOF, 1.12, 0.72, TRIM, TRIM_NIGHT);
  }

  // A smaller penthouse is visible on the surveyed rooftop, above the main
  // hotel's broad roof ring. Its pale fascia and warm service glazing give a
  // crisp cap to the hotel when seen from Sunshine 60.
  const penthouse: readonly [number, number][] = [
    [-2958.24, -6387.91],
    [-2953.2, -6395.48],
    [-2931.3, -6380.91],
    [-2936.33, -6373.36],
  ];
  for (const edge of elevations(penthouse)) {
    const length = edge.length;
    edge.panel(g, 0, length, HOTEL_ROOF + 0.25, PENTHOUSE_TOP, 0.48, WARM_GLASS, WARM_NIGHT);
    edge.rail(g, 0, length, HOTEL_ROOF + 0.35, 0.92, 0.42, TRIM, TRIM_NIGHT);
    edge.rail(g, 0, length, PENTHOUSE_TOP, 0.92, 0.62, TRIM, TRIM_NIGHT);
  }

  const cap = (i: number): Point => [penthouse[i][0], PENTHOUSE_TOP, penthouse[i][1]];
  g.quad([cap(0), cap(1), cap(3), cap(2)], [0.34, 0.34, 0.31], [0.035, 0.026, 0.018]);
  return g.build();
}
