/**
 * @file Post-processing: HDR bloom for the light sources, then tone mapping,
 * a vignette and fine grain.
 */
import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';

const GradeShader = {
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform sampler2D tBloom;
    uniform float uTime;
    uniform float uNightSky;
    varying vec2 vUv;
    vec3 H(vec3 c) {
      return c * smoothstep(0.06, 0.45, dot(c, vec3(0.2126, 0.7152, 0.0722)));
    }
    void main() {
      gl_FragColor = texture2D(tDiffuse, vUv);
      if (uNightSky > 0.0) {
        vec2 px = 1.0 / vec2(textureSize(tDiffuse, 0));
        vec3 center = H(gl_FragColor.rgb);
        vec3 neighbors = H(texture2D(tDiffuse, vUv + vec2(px.x, 0.0)).rgb)
          + H(texture2D(tDiffuse, vUv - vec2(px.x, 0.0)).rgb)
          + H(texture2D(tDiffuse, vUv + vec2(0.0, px.y)).rgb)
          + H(texture2D(tDiffuse, vUv - vec2(0.0, px.y)).rgb);
        gl_FragColor.rgb += 0.12 * uNightSky * (0.25 * neighbors - center);
      }
      gl_FragColor.rgb += texture2D(tBloom, vUv).rgb;
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      vec3 color = gl_FragColor.rgb;
      vec2 c = vUv - 0.5;
      color *= 1.0 - dot(c, c) * 0.75;
      float grain = fract(sin(dot(vUv * 913.7 + uTime, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
      color += grain * 0.018;
      gl_FragColor = vec4(color, 1.0);
    }
  `,
};

export interface Post {
  /** Renders a frame at the given tone-mapping exposure and bloom strength. */
  render(time: number, exposure: number, bloom: number, nightSky: number): void;
  setSize(width: number, height: number, pixelRatio: number): void;
}

/** Warm-up and visible passes share the same HDR, stencil and MSAA configuration. */
export function createSceneTarget(width: number, height: number): THREE.WebGLRenderTarget {
  return new THREE.WebGLRenderTarget(width, height, {
    type: THREE.HalfFloatType,
    samples: 4,
    stencilBuffer: true,
    resolveStencilBuffer: false,
    storeMultisampledStencilBuffer: false,
    // The scene needs depth, but the bloom blend and final grade only use
    // colour. Keep all four colour samples and skip copying depth after each pass.
    resolveDepthBuffer: false,
    storeMultisampledDepthBuffer: false,
  });
}

export function createPost(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera,
): Post {
  renderer.toneMapping = THREE.ACESFilmicToneMapping;

  const size = renderer.getDrawingBufferSize(new THREE.Vector2());
  const target = createSceneTarget(size.x, size.y);
  // Use Three's bloom kernels and mip weights, but stop before the additive
  // draw back into the multisampled scene. Grade the sum in linear HDR instead.
  const bloomPass = new UnrealBloomPass(size.clone(), 0.5, 0.55, 0.8);
  const { materialHighPassFilter, separableBlurMaterials, compositeMaterial } = bloomPass;
  const horizontal = bloomPass.renderTargetsHorizontal;
  const vertical = bloomPass.renderTargetsVertical;
  // Bloom only stores nonnegative highlight values and does not use alpha.
  // R11F_G11F_B10F halves the bytes moved by each intermediate pass while
  // retaining HDR range. Keep the scene target in RGBA half-float for safety.
  if (renderer.extensions.has('EXT_color_buffer_float')) {
    for (const target of [...horizontal, ...vertical]) {
      target.texture.format = THREE.RGBFormat;
      target.texture.type = THREE.UnsignedInt101111Type;
    }
  }
  const grade = new THREE.ShaderMaterial({
    ...GradeShader,
    uniforms: {
      tDiffuse: { value: target.texture },
      tBloom: { value: horizontal[0].texture },
      uTime: { value: 0 },
      uNightSky: { value: 0 },
    },
    depthTest: false,
    depthWrite: false,
  });
  const quad = new FullScreenQuad(grade);
  const draw = (material: THREE.ShaderMaterial, output: THREE.WebGLRenderTarget | null) => {
    renderer.setRenderTarget(output);
    quad.material = material;
    quad.render(renderer);
  };
  materialHighPassFilter.uniforms.tDiffuse.value = target.texture;

  return {
    render(time, exposure, bloom, nightSky) {
      renderer.toneMappingExposure = exposure;
      const previous = renderer.getRenderTarget();
      const autoClear = renderer.autoClear;
      try {
        renderer.setRenderTarget(target);
        renderer.render(scene, camera);
        // Every remaining pass overwrites its entire output.
        renderer.autoClear = false;

        compositeMaterial.uniforms.bloomStrength.value = bloom;
        // A broad luminance transition picks up small, partially covered windows without a hard cutoff.
        compositeMaterial.uniforms.bloomRadius.value = THREE.MathUtils.lerp(0.55, 0.35, nightSky);
        materialHighPassFilter.uniforms.luminosityThreshold.value = THREE.MathUtils.lerp(
          0.8,
          0.76,
          nightSky,
        );
        materialHighPassFilter.uniforms.smoothWidth.value = THREE.MathUtils.lerp(
          0.01,
          0.24,
          nightSky,
        );
        // The horizontal blur consumes the highlights before the vertical
        // blur writes its result back at the same resolution.
        let input = vertical[0];
        draw(materialHighPassFilter, input);
        for (let i = 0; i < bloomPass.nMips; i++) {
          const blur = separableBlurMaterials[i];
          blur.uniforms.colorTexture.value = input.texture;
          blur.uniforms.direction.value.set(1, 0);
          draw(blur, horizontal[i]);
          blur.uniforms.colorTexture.value = horizontal[i].texture;
          blur.uniforms.direction.value.set(0, 1);
          draw(blur, vertical[i]);
          input = vertical[i];
        }
        draw(compositeMaterial, horizontal[0]);
        grade.uniforms.uTime.value = time % 10;
        grade.uniforms.uNightSky.value = nightSky;
        draw(grade, null);
      } finally {
        renderer.autoClear = autoClear;
        renderer.setRenderTarget(previous);
      }
    },
    setSize(width, height, pixelRatio) {
      // Match WebGLRenderer.setDrawingBufferSize so fractional scale changes
      // that land on the same pixels do not reallocate the HDR target.
      const w = Math.floor(width * pixelRatio);
      const h = Math.floor(height * pixelRatio);
      if (size.x === w && size.y === h) return;
      size.set(w, h);
      target.setSize(w, h);
      bloomPass.setSize(w, h);
    },
  };
}
