/** Instanced foliage and low park lighting in local east/south metres. */
import * as THREE from 'three';
import type { SharedUniforms } from './environment.ts';
import { ATMOSPHERE_GLSL, HASH_GLSL } from './shader-chunks.ts';

interface Samples {
  trees: number[];
  lamps: number[];
}

const vertex = /* glsl */ `
varying vec3 vPos;
varying vec3 vNormal;
varying vec3 vColor;
varying vec2 vUv;
void main(){
  vPos = (instanceMatrix * vec4(position,1.0)).xyz;
  vNormal = normalize(mat3(instanceMatrix) * normal);
  vColor = instanceColor;
  vUv = uv;
  gl_Position = projectionMatrix * viewMatrix * vec4(vPos,1.0);
}
`;

const foliage = /* glsl */ `
${ATMOSPHERE_GLSL}
${HASH_GLSL}
varying vec3 vPos;
varying vec3 vNormal;
varying vec3 vColor;
void main(){
  vec3 n = normalize(vNormal);
  float grain = valueNoise(vPos.xz * 0.67 + vPos.y * 0.3);
  vec3 light = uAmbient * (0.48 + 0.45 * n.y) + uKeyColor * max(dot(n,uKeyDir),0.0);
  // The blue channel stores lamp exposure separately from leaf colour.
  vec3 leaves = vec3(vColor.rg, 0.33 * vColor.g) * light * (0.62 + 0.66 * grain);
  // Soft highlights from path lamps on the lower branches.
  leaves += vec3(1.0,0.60,0.19) * vColor.b * (1.0 - n.y) * grain * uLights;
  gl_FragColor = vec4(mix(leaves,hazeColor(vPos),surfaceFog(distance(cameraPosition,vPos))),1.0);
}
`;

const pool = /* glsl */ `
${ATMOSPHERE_GLSL}
varying vec3 vPos;
varying vec3 vColor;
varying vec2 vUv;
void main(){
  vec2 p = vUv - 0.5;
  float spot = exp(-dot(p,p) * 24.0);
  gl_FragColor = vec4(vColor * spot * 0.16 * uLights * lightFog(distance(cameraPosition,vPos)),1.0);
}
`;

const lampVertex = /* glsl */ `
${ATMOSPHERE_GLSL}
uniform float uPixelScale;
attribute vec3 tint;
varying vec3 vGlow;
void main(){
  float d = distance(cameraPosition,position);
  float size = uPixelScale * 3.2 / max(d,1.0);
  gl_PointSize = clamp(size,2.0,10.0);
  vGlow = tint * uLights * lightFog(d) * min(1.0, size * size * 0.25);
  gl_Position = projectionMatrix * viewMatrix * vec4(position,1.0);
}
`;
const lampFragment = /* glsl */ `
varying vec3 vGlow;
void main(){
  vec2 p = gl_PointCoord - 0.5;
  float r = dot(p,p);
  gl_FragColor = vec4(vGlow * (3.4 * exp(-44.0*r) + 0.24 * exp(-12.0*r)),1.0);
}
`;

export function createPark(uniforms: SharedUniforms, data: Samples): THREE.Group {
  const group = new THREE.Group();
  const canopy = new THREE.IcosahedronGeometry(1, 0);
  const trunk = new THREE.CylinderGeometry(0.18, 0.31, 1, 5, 1, true);
  const plane = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const trees = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: vertex,
    fragmentShader: foliage,
  });
  const glow = { uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending };
  const pavement = new THREE.ShaderMaterial({
    ...glow,
    vertexShader: vertex,
    fragmentShader: pool,
  });
  const bulb = new THREE.ShaderMaterial({
    ...glow,
    vertexShader: lampVertex,
    fragmentShader: lampFragment,
  });
  // Small spatial batches keep parks outside the camera frustum off the GPU.
  const cells = new Map<string, Samples>();
  for (const key of ['trees', 'lamps'] as const) {
    for (let i = 0; i < data[key].length; i += 2) {
      const x = data[key][i],
        z = data[key][i + 1];
      const id = `${Math.floor(x / 900)},${Math.floor(z / 900)}`;
      let cell = cells.get(id);
      if (!cell) {
        cell = { trees: [], lamps: [] };
        cells.set(id, cell);
      }
      cell[key].push(x, z);
    }
  }
  const obj = new THREE.Object3D();
  const tint = new THREE.Color();
  let state = 8283;
  function random() {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return state / 4294967296;
  }
  for (const cell of cells.values()) {
    const count = cell.trees.length / 2;
    if (count) {
      const crowns = new THREE.InstancedMesh(canopy, trees, count);
      const stems = new THREE.InstancedMesh(trunk, trees, count);
      for (let i = 0; i < count; i++) {
        const x = cell.trees[2 * i],
          z = cell.trees[2 * i + 1];
        const r = 3.2 + random() * 3.3;
        const y = 3.5 + r * (0.7 + 0.55 * random());
        obj.position.set(x, y / 2, z);
        obj.scale.set(1, y, 1);
        obj.rotation.set(0, 0, 0);
        obj.updateMatrix();
        stems.setMatrixAt(i, obj.matrix);
        stems.setColorAt(i, tint.setRGB(0.12, 0.08, 0));
        obj.position.y = y;
        obj.scale.set(r, r * (0.75 + random() * 0.51), r * (0.77 + random() * 0.45));
        obj.rotation.set(random() * 0.45, random() * 6.28, random() * 0.3);
        obj.updateMatrix();
        crowns.setMatrixAt(i, obj.matrix);
        let nearest = 900;
        for (let j = 0; j < cell.lamps.length; j += 2)
          nearest = Math.min(nearest, (cell.lamps[j] - x) ** 2 + (cell.lamps[j + 1] - z) ** 2);
        crowns.setColorAt(
          i,
          tint.setRGB(
            0.043 + random() * 0.058,
            0.085 + random() * 0.092,
            0.11 * Math.exp(-nearest / 145),
          ),
        );
      }
      group.add(crowns, stems);
    }
    const n = cell.lamps.length / 2;
    if (!n) continue;
    const pools = new THREE.InstancedMesh(plane, pavement, n);
    const poles = new THREE.InstancedMesh(trunk, trees, n);
    const positions: number[] = [],
      colors: number[] = [];
    for (let i = 0; i < n; i++) {
      const x = cell.lamps[i * 2],
        z = cell.lamps[i * 2 + 1];
      obj.position.set(x, 1.8, z);
      obj.rotation.set(0, 0, 0);
      obj.scale.set(0.35, 3.6, 0.35);
      obj.updateMatrix();
      poles.setMatrixAt(i, obj.matrix);
      poles.setColorAt(i, tint.setRGB(0.12, 0.13, 0));
      obj.position.set(x, 0.12, z);
      obj.rotation.set(0, random() * 6.28, 0);
      obj.scale.set(23 + random() * 13, 1, 19 + random() * 12);
      obj.updateMatrix();
      pools.setMatrixAt(i, obj.matrix);
      tint
        .setRGB(1, 0.56 + random() * 0.2, 0.22 + random() * 0.16)
        .multiplyScalar(0.46 + random() * 0.54);
      pools.setColorAt(i, tint);
      positions.push(x, 3.6, z);
      colors.push(tint.r, tint.g, tint.b);
    }
    const lights = new THREE.BufferGeometry();
    lights.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    lights.setAttribute('tint', new THREE.Float32BufferAttribute(colors, 3));
    group.add(poles, pools, new THREE.Points(lights, bulb));
  }
  return group;
}
