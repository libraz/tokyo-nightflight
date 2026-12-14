import * as THREE from 'three';
import type { SharedUniforms } from '../environment.ts';
import { ATMOSPHERE_GLSL } from '../shader-chunks.ts';
import { CLASS_RAIL } from './data.ts';
import { type Polyline, ROAD_Y, roadHalfWidth, taperedHalfWidth } from './roads.ts';

interface Route {
  path: Polyline;
  cls: number;
}
interface Segment {
  path: Polyline;
  i: number;
}
const CELL = 80;

// Index only elevated track. A station throat may have dozens of parallel
// decks, so keep the illumination spacing independent of the track count.
function trackCells(routes: Route[]) {
  const cells = new Map<number, Segment[]>();
  for (const { path, cls } of routes) {
    if (cls !== CLASS_RAIL || path.ys.some((y) => y > 30)) continue;
    const { xs, ys, zs } = path;
    for (let i = 1; i < xs.length; i++) {
      if (Math.max(ys[i - 1], ys[i]) < 5.8) continue;
      const segment = { path, i };
      for (
        let x = Math.floor(Math.min(xs[i - 1], xs[i]) / CELL);
        x <= Math.floor(Math.max(xs[i - 1], xs[i]) / CELL);
        x++
      )
        for (
          let z = Math.floor(Math.min(zs[i - 1], zs[i]) / CELL);
          z <= Math.floor(Math.max(zs[i - 1], zs[i]) / CELL);
          z++
        ) {
          const id = x * 65536 + z;
          const bucket = cells.get(id) ?? [];
          bucket.push(segment);
          cells.set(id, bucket);
        }
    }
  }
  return cells;
}

/** Ceiling strips and their pools on the pavement, batched into one draw. */
export function buildUnderpassLights(routes: Route[], uniforms: SharedUniforms) {
  const cells = trackCells(routes);
  const positions: number[] = [],
    coords: number[] = [],
    indices: number[] = [];
  function quad(
    x: number,
    y: number,
    z: number,
    dx: number,
    dz: number,
    grade: number,
    length: number,
    width: number,
    fixture: boolean,
  ) {
    const base = positions.length / 3;
    for (const [u, v] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ]) {
      positions.push(
        x + dx * u * length - dz * v * width,
        Math.max(ROAD_Y + 0.06, y + grade * u * length),
        z + dz * u * length + dx * v * width,
      );
      coords.push(u, v, Number(fixture));
    }
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  for (const { path, cls } of routes) {
    if (cls !== 1 && (cls !== 2 || path.direction)) continue;
    const { xs, ys, zs, along } = path;
    const nominal = roadHalfWidth(path, cls);
    let last = -Infinity;
    for (let i = 1; i < xs.length; i++) {
      const x = xs[i - 1],
        z = zs[i - 1],
        length = along[i] - along[i - 1];
      const dx = (xs[i] - x) / length,
        dz = (zs[i] - z) / length;
      const slope = (ys[i] - ys[i - 1]) / length;
      // Intersect horizontal centre lines, including the last point of
      // each segment only once. Keep the lowest overhead deck at a stack.
      const hits: { s: number; ceiling: number; tx: number; tz: number; tilt: number }[] = [];
      for (
        let a = Math.floor(Math.min(x, xs[i]) / CELL);
        a <= Math.floor(Math.max(x, xs[i]) / CELL);
        a++
      )
        for (
          let b = Math.floor(Math.min(z, zs[i]) / CELL);
          b <= Math.floor(Math.max(z, zs[i]) / CELL);
          b++
        ) {
          const bucket = cells.get(a * 65536 + b);
          if (!bucket) continue;
          for (const { path: r, i: j } of bucket) {
            const rx = r.xs[j - 1],
              rz = r.zs[j - 1],
              span = r.along[j] - r.along[j - 1];
            const tx = (r.xs[j] - rx) / span,
              tz = (r.zs[j] - rz) / span;
            const det = dx * tz - dz * tx;
            if (Math.abs(det) < 0.55) continue;
            const s = ((rx - x) * tz - (rz - z) * tx) / det;
            const t = ((rx - x) * dz - (rz - z) * dx) / det;
            if (s < 0 || s > length || t < 0 || t > span) continue;
            if (Math.floor((x + dx * s) / CELL) !== a || Math.floor((z + dz * s) / CELL) !== b)
              continue;
            const tilt = (r.ys[j] - r.ys[j - 1]) / span;
            const ceiling = r.ys[j - 1] + tilt * t - 1.12;
            const clearance = ceiling - (ys[i - 1] + s * slope);
            if (clearance < 4.5 || clearance > 10) continue;
            hits.push({ s, ceiling, tx, tz, tilt });
          }
        }
      hits.sort((a, b) => a.s - b.s || a.ceiling - b.ceiling);
      for (const { s, ceiling, tx, tz, tilt } of hits) {
        if (along[i - 1] + s - last < 11) continue;
        last = along[i - 1] + s;
        const half = THREE.MathUtils.lerp(
          taperedHalfWidth(path, i - 1, nominal),
          taperedHalfWidth(path, i, nominal),
          s / length,
        );
        for (const side of [-1, 1]) {
          // Mount the light along the soffit. Project its footprint onto
          // the sloping street rather than the plane at sea level.
          const offset = side * half * 0.54;
          const px = x + dx * s + tx * offset,
            pz = z + dz * s + tz * offset;
          const py = ys[i - 1] + slope * (s + offset * (dx * tx + dz * tz));
          quad(px, ceiling + tilt * offset, pz, tx, tz, tilt, 1.15, 0.16, true);
          quad(px, py + 0.06, pz, dx, dz, slope, 9, half * 0.6, false);
        }
      }
    }
  }
  if (!indices.length) return;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('aPool', new THREE.Float32BufferAttribute(coords, 3));
  geometry.setIndex(indices);
  const material = new THREE.ShaderMaterial({
    uniforms,
    side: THREE.DoubleSide,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    vertexShader: `
    attribute vec3 aPool;
    varying vec3 vPool;
    varying vec3 vWorld;
    varying float vDistance;
    void main(){
      vPool=aPool;
      vWorld=(modelMatrix*vec4(position,1.)).xyz;
      vec4 p=modelViewMatrix*vec4(position,1.);
      vDistance=length(p.xyz);
      gl_Position=projectionMatrix*p;
    }`,
    fragmentShader: `
    ${ATMOSPHERE_GLSL}
    varying vec3 vPool;
    varying vec3 vWorld;
    varying float vDistance;
    void main(){
      float radius=dot(vPool.xy,vPool.xy);
      float pool=exp(-4.5*radius)*(1.0-smoothstep(.7,1.,radius));
      vec3 color=mix(vec3(.076,.063,.044)*pool,vec3(2.5,2.15,1.65),vPool.z);
      float fade=1.-smoothstep(450.,1150.,vDistance);
      gl_FragColor=vec4(color*lightFog(vWorld)*fade*uLights,1.);
    }`,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'Railway underpass lights';
  mesh.renderOrder = 1;
  return mesh;
}
