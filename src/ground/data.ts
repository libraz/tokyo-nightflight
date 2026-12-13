interface Mesh2d {
  positions: number[];
  indices: number[];
}

export interface GroundData {
  scale: number;
  /** `[class, level, x0, z0, x1, z1, ...]` in units of `1 / scale` metres. */
  roads: number[][];
  /** Elevated non-motorway roads and railways, using the same record shape and coordinates. */
  bridges?: number[][];
  platforms: Mesh2d;
  water: Mesh2d;
}

export const CLASS_MOTORWAY = 0;
export const CLASS_RAIL = 4;
/** Offset of the first coordinate in a road record. */
export const HEADER = 2;

/** Lit width in metres per class: kerb to kerb plus pavements, or one track bed. */
export const ROAD_WIDTH = [19, 25, 14, 6.5, 4.4, 4.4];
