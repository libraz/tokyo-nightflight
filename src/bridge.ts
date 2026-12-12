import * as THREE from 'three';
import type { SharedUniforms } from './environment.ts';
import { ATMOSPHERE_GLSL } from './shader-chunks.ts';

const vertexShader = /* glsl */ `
varying vec3 vWorld;
varying vec3 vNormal;
varying vec3 vTint;
flat varying float vLedge;
varying float vDistance;

attribute float aLedge;
void main() {
  vec4 world = modelMatrix * instanceMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  vNormal = normalize(mat3(modelMatrix * instanceMatrix) * normal);
  vTint = instanceColor;
  vLedge = aLedge;
  vec3 view = (viewMatrix * world).xyz;
  vDistance = length(view);
  gl_Position = projectionMatrix * vec4(view, 1.0);
}
`;

const fragmentShader = /* glsl */ `
uniform float uDaylight;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec3 vTint;
flat varying float vLedge;
varying float vDistance;

${ATMOSPHERE_GLSL}

void main() {
  vec3 n = normalize(vNormal);
  float diffuse = max(dot(n, uKeyDir), 0.0);
  vec3 day = vTint * (vec3(0.16, 0.17, 0.18) + uAmbient * (0.38 + 0.28 * max(n.y, 0.0))
    + uKeyColor * (0.56 * diffuse + 0.06));
  // Faces toward the lower deck catch pools of light beneath the roadway.
  float span = dot(vWorld.xz - vec2(1009.0, 3930.0), vec2(0.9325, 0.3612));
  float wash = 0.48 + 0.52 * cos(span * 0.165);
  float bounce = (0.40 + 0.60 * wash) * (0.5 + 0.5 * max(-n.y, 0.0));
  vec3 night = vec3(0.008, 0.010, 0.015)
    + vTint * vec3(0.068, 0.064, 0.049) * uLights * bounce;
  // The inner face catches the lower road lights behind the darker truss.
  night += vec3(0.17, 0.134, 0.072) * vLedge * (0.14 + wash * wash) * uLights;
  vec3 color = mix(night, day, uDaylight);
  color = mix(color, hazeColor(vWorld), surfaceFog(vDistance));
  gl_FragColor = vec4(color, 1.0);
}
`;

/**
 * Fills the open side panels beneath Rainbow Bridge's carriageways. PLATEAU
 * supplies the deck and hangers, while these repeated truss members stay light.
 */
export function buildBridgeTruss(
  uniforms: SharedUniforms,
  upperHeight: (span: number) => number,
  lowerHeight: (span: number) => number,
): THREE.InstancedMesh {
  const panelCount = 60;
  // Each side has two chords, uprights, diagonals and a recessed ledge.
  const trussCount = 2 * (4 * panelCount + 1);
  const ledgeCount = 2 * (panelCount * 2 + Math.ceil(panelCount / 2));
  const mesh = new THREE.InstancedMesh(
    new THREE.BoxGeometry(),
    new THREE.ShaderMaterial({ uniforms, vertexShader, fragmentShader }),
    trussCount + ledgeCount,
  );
  const axis = new THREE.Vector3(0, 1, 0);
  const localX = new THREE.Vector3(1, 0, 0);
  const crossAxis = new THREE.Vector3(-0.3612, 0, 0.9325).normalize();
  const beam = new THREE.Object3D();
  const direction = new THREE.Vector3();
  const ledges = new Float32Array(mesh.count);
  const color = new THREE.Color();
  let index = 0;

  function store(ledge = false) {
    beam.updateMatrix();
    mesh.setMatrixAt(index, beam.matrix);
    const tint = 0.92 + 0.08 * Math.sin(index * 2.4);
    ledges[index] = ledge ? 1 : 0;
    mesh.setColorAt(index++, color.setRGB(tint, tint * 0.88, tint * 0.78));
  }

  function add(start: THREE.Vector3, end: THREE.Vector3, thickness: number, ledge = false) {
    direction.subVectors(end, start);
    beam.position.lerpVectors(start, end, 0.5);
    beam.scale.set(thickness, direction.length() + 0.12, thickness);
    beam.quaternion.setFromUnitVectors(axis, direction.normalize());
    store(ledge);
  }

  function addPlate(start: THREE.Vector3, end: THREE.Vector3, width: number, depth: number) {
    direction.subVectors(end, start);
    beam.position.lerpVectors(start, end, 0.5);
    beam.scale.set(direction.length() - 0.16, depth, width);
    beam.quaternion.setFromUnitVectors(localX, direction.normalize());
    store(true);
  }

  function pointAt(span: number, offset: number, height: number): THREE.Vector3 {
    return new THREE.Vector3(
      1009 + 0.9325 * span - 0.3612 * offset,
      height,
      3930 + 0.3612 * span + 0.9325 * offset,
    );
  }

  const ledgeHeight = (s: number) => Math.min(lowerHeight(s) + 7.0, upperHeight(s) - 2.5);
  for (const side of [-1, 1]) {
    let top = pointAt(-350, side * 12, upperHeight(-350) - 1.4);
    let bottom = pointAt(-350, side * 12, lowerHeight(-350) - 0.5);
    add(bottom, top, 0.62);
    for (let i = 1; i <= panelCount; i++) {
      const span = -350 + (700 * i) / panelCount;
      const prevTop = top;
      const prevBottom = bottom;
      top = pointAt(span, side * 12, upperHeight(span) - 1.4);
      bottom = pointAt(span, side * 12, lowerHeight(span) - 0.5);
      add(prevTop, top, 0.66);
      add(prevBottom, bottom, 0.66);
      add(bottom, top, 0.62);
      if (i % 2 === 0) add(prevBottom, top, 0.56);
      else add(prevTop, bottom, 0.56);
    }

    for (let i = 0; i < panelCount; i++) {
      const startSpan = -350 + (700 * i) / panelCount;
      const endSpan = -350 + (700 * (i + 1)) / panelCount;
      const midSpan = (startSpan + endSpan) / 2;
      const inside = side * 9.8;
      const start = pointAt(startSpan, inside, ledgeHeight(startSpan));
      const end = pointAt(endSpan, inside, ledgeHeight(endSpan));
      addPlate(start, end, 3.8, 0.42);

      // A shallow outer fascia and occasional transverse ribs give the ledge
      // a visible underside while leaving the truss bays open to the city.
      const fasciaStart = pointAt(startSpan, side * 11.48, ledgeHeight(startSpan) - 0.55);
      const fasciaEnd = pointAt(endSpan, side * 11.48, ledgeHeight(endSpan) - 0.55);
      add(fasciaStart, fasciaEnd, 0.48, true);
      if (i % 2 === 0) {
        const ribCenter = pointAt(midSpan, inside, ledgeHeight(midSpan) - 0.55);
        beam.position.copy(ribCenter);
        beam.scale.set(3.55, 0.5, 0.62);
        beam.quaternion.setFromUnitVectors(localX, crossAxis);
        store(true);
      }
    }
  }
  mesh.geometry.setAttribute('aLedge', new THREE.InstancedBufferAttribute(ledges, 1));
  return mesh;
}
