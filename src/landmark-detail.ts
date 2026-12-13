import * as THREE from 'three';

export type Point = readonly [number, number, number];
export type Color = readonly [number, number, number];

/** A single indexed mesh per landmark. Positions are in city metres above local
 * ground. Day reflectance and night emission are both linear RGB. */
export class DetailGeometry {
  private readonly positions: number[] = [];
  private readonly colors: number[] = [];
  private readonly night: number[] = [];
  private readonly indices: number[] = [];

  /** Two rows of two points each, with a separate normal for each face. */
  quad(
    corners: readonly [Point, Point, Point, Point],
    day: Color,
    glow: Color,
    perVertexGlow?: readonly [Color, Color, Color, Color],
  ): void {
    const base = this.positions.length / 3;
    for (let i = 0; i < 4; i++) {
      this.positions.push(...corners[i]);
      this.colors.push(...day);
      this.night.push(...(perVertexGlow?.[i] ?? glow));
    }
    this.indices.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
  }

  /** A square-section strut between two points, including the end caps. */
  beam(a: Point, b: Point, width: number, day: Color, glow: Color): void {
    const direction = new THREE.Vector3().fromArray(b).sub(new THREE.Vector3().fromArray(a));
    if (direction.lengthSq() < 1e-8 || width <= 0) throw new RangeError('Empty landmark beam');
    direction.normalize();
    const u =
      Math.abs(direction.y) < 0.99 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
    u.cross(direction).setLength(width / 2);
    const v = new THREE.Vector3().crossVectors(direction, u);
    function corner(p: Point, x: number, y: number): Point {
      return [p[0] + u.x * x + v.x * y, p[1] + u.y * x + v.y * y, p[2] + u.z * x + v.z * y];
    }
    function ring(p: Point) {
      return [corner(p, -1, -1), corner(p, 1, -1), corner(p, 1, 1), corner(p, -1, 1)];
    }
    const start = ring(a);
    const end = ring(b);
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      this.quad([start[i], start[j], end[i], end[j]], day, glow);
    }
    this.quad([start[0], start[3], start[1], start[2]], day, glow);
    this.quad([end[0], end[1], end[3], end[2]], day, glow);
  }

  build(): THREE.BufferGeometry {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(this.colors, 3));
    geometry.setAttribute('aNight', new THREE.Float32BufferAttribute(this.night, 3));
    geometry.setIndex(this.indices);
    geometry.computeVertexNormals();
    geometry.computeBoundingSphere();
    return geometry;
  }
}
