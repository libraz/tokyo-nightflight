import * as THREE from 'three';
import type { SharedUniforms } from './environment.ts';
import { LAMP_GLSL } from './lamp-light.ts';
import { OCCLUSION_GLSL } from './occlusion.ts';
import { FOG_GLSL, HASH_GLSL, STREET_GLSL } from './shader-chunks.ts';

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
      ${FOG_GLSL}
      ${HASH_GLSL}
      ${STREET_GLSL}
      ${LAMP_GLSL}
      ${OCCLUSION_GLSL}
      uniform float uTime;
      varying vec3 vWorld, vNormalWorld, vDay, vNight;
      void main() {
        vec3 n = normalize(vNormalWorld) * (gl_FrontFacing ? 1.0 : -1.0);
        vec3 finish = vDay;
        vec3 glow = vNight;
        ${surfaceGLSL}
        vec3 surface = finish * (uAmbient * (0.72 + 0.28 * n.y)
          + uKeyColor * max(dot(n, uKeyDir), 0.0)) * contactShade(vWorld.y);
        if (uLights > 0.0 && vWorld.y < 60.0) {
          vec3 street = streetLightMap(vWorld.xz + n.xz * 7.0);
          float verticalWall = 1.0 - smoothstep(0.25, 0.8, abs(n.y));
          float podiumFade = 1.0 - smoothstep(36.0, 60.0, max(vWorld.y, 0.0));
          float heightFalloff = exp(-max(vWorld.y, 0.0) / 22.0);
          vec3 roadBounce = mix(streetLampColor(vWorld.xz), vec3(0.54, 0.68, 1.0), 0.76);
          // Blue station light also reflects off dark glazing and painted walls.
          vec3 districtBounce = districtLight(street) * (0.045 + 0.12 * finish)
            + vec3(0.012, 0.031, 0.095) * street.b;
          vec3 legacy = roadBounce * street.r * heightFalloff;
          surface += (finish * lampBounce(vWorld, n, vWorld.y, legacy) * 0.28
            + districtBounce * heightFalloff) * podiumFade * verticalWall * uLights;
        }
        vec3 lit = applyFog(surface, vWorld);
        gl_FragColor = vec4(lit + glow * uLights * lightFog(vWorld), 1.0);
      }
    `,
  });
}
