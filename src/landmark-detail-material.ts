import * as THREE from 'three';
import type { SharedUniforms } from './environment.ts';
import { ATMOSPHERE_GLSL } from './shader-chunks.ts';

/** Opaque architectural details use the same daylight, night fade and fog as the city. */
export function createDetailMaterial(
  uniforms: SharedUniforms,
  surfaceGLSL = '',
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms,
    side: THREE.DoubleSide,
    vertexColors: true,
    vertexShader: /* glsl */ `
      attribute vec3 aNight;
      varying vec3 vWorld, vNormalWorld, vDay, vNight;
      void main() {
        vec4 world = modelMatrix * vec4(position, 1.0);
        vWorld = world.xyz;
        vNormalWorld = mat3(modelMatrix) * normal;
        vDay = color;
        vNight = aNight;
        gl_Position = projectionMatrix * (viewMatrix * world);
      }
    `,
    fragmentShader: /* glsl */ `
      ${ATMOSPHERE_GLSL}
      uniform float uTime;
      varying vec3 vWorld, vNormalWorld, vDay, vNight;
      void main() {
        vec3 n = normalize(vNormalWorld) * (gl_FrontFacing ? 1.0 : -1.0);
        float dist = distance(cameraPosition, vWorld);
        vec3 finish = vDay;
        vec3 glow = vNight;
        ${surfaceGLSL}
        vec3 surface = finish * (uAmbient * (0.72 + 0.28 * n.y)
          + uKeyColor * max(dot(n, uKeyDir), 0.0));
        vec3 lit = mix(surface, hazeColor(vWorld), surfaceFog(dist));
        gl_FragColor = vec4(lit + glow * uLights * lightFog(dist), 1.0);
      }
    `,
  });
}
