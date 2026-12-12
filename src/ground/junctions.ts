import { type GroundData, HEADER, ROAD_WIDTH } from './data.ts';

interface Junction {
  arms: [number, number][];
  points: [number[], number][];
  radius: number;
}

const DISTINCT_ARM_COS = Math.cos((10 * Math.PI) / 180);

/** Directions are measured away from the junction. Overlapping ways share an arm. */
function addArm(node: Junction, dx: number, dz: number): void {
  const length = Math.hypot(dx, dz);
  const x = dx / length;
  const z = dz / length;
  for (const [ax, az] of node.arms) {
    if (ax * x + az * z > DISTINCT_ARM_COS) return;
  }
  node.arms.push([x, z]);
}

/** Shared surface nodes only. Index by original road and point before deduplication. */
export function junctions(data: GroundData): Map<number[], Map<number, number>> {
  const nodes = new Map<string, Junction>();
  // Seed with main roads. Minor streets only contribute at existing nodes.
  for (const minor of [false, true]) {
    for (const road of data.roads) {
      const cls = road[0];
      if (road[1] !== 0 || cls < 1 || cls > 3 || (cls === 3) !== minor) continue;
      for (let i = HEADER; i + 1 < road.length; i += 2) {
        const x = road[i];
        const z = road[i + 1];
        const previous = i > HEADER && (road[i - 2] !== x || road[i - 1] !== z);
        const next = i + 3 < road.length && (road[i + 2] !== x || road[i + 3] !== z);
        if (!previous && !next) continue;
        const key = `${x},${z}`;
        let node = nodes.get(key);
        if (!node) {
          if (minor) continue;
          node = { arms: [], points: [], radius: 0 };
          nodes.set(key, node);
        }
        if (previous) addArm(node, road[i - 2] - x, road[i - 1] - z);
        if (next) addArm(node, road[i + 2] - x, road[i + 3] - z);
        node.radius = Math.max(node.radius, ROAD_WIDTH[cls] / 2 + 0.5);
        node.points.push([road, (i - HEADER) / 2]);
      }
    }
  }

  const result = new Map<number[], Map<number, number>>();
  for (const { arms, points, radius } of nodes.values()) {
    if (arms.length < 3 || points.every(([road]) => road === points[0][0])) continue;
    for (const [road, index] of points) {
      let radii = result.get(road);
      if (!radii) {
        radii = new Map();
        result.set(road, radii);
      }
      radii.set(index, radius);
    }
  }
  return result;
}
