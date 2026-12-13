import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { createPost, createSceneTarget } from '../src/post.ts';

function mockRenderer(failOnFullscreen = false, supportsPackedHdr = true) {
  const previous = new THREE.WebGLRenderTarget(8, 8);
  let current: THREE.WebGLRenderTarget | null = previous;
  const renders: {
    target: THREE.WebGLRenderTarget | null;
    autoClear: boolean;
    scene: boolean;
    sampled: THREE.Texture[];
    material: THREE.ShaderMaterial | null;
  }[] = [];
  const scene = new THREE.Scene();
  const renderer = {
    autoClear: true,
    extensions: { has: (name: string) => name === 'EXT_color_buffer_float' && supportsPackedHdr },
    toneMapping: THREE.NoToneMapping,
    toneMappingExposure: 1,
    getRenderTarget: () => current,
    getDrawingBufferSize: (size: THREE.Vector2) => size.set(64, 64),
    setRenderTarget(target: THREE.WebGLRenderTarget | null) {
      current = target;
    },
    render(object: THREE.Object3D) {
      const isScene = object === scene;
      const sampled: THREE.Texture[] = [];
      let material: THREE.ShaderMaterial | null = null;
      if (!isScene) {
        material = (object as THREE.Mesh).material as THREE.ShaderMaterial;
        if (current) {
          for (const { value } of Object.values(material.uniforms)) {
            if (value instanceof THREE.Texture) {
              sampled.push(value);
              assert.notEqual(value, current.texture, 'a pass must not sample its output');
            }
          }
        }
      }
      renders.push({
        target: current,
        autoClear: renderer.autoClear,
        scene: isScene,
        sampled,
        material,
      });
      if (!isScene && failOnFullscreen) {
        throw new Error('fullscreen draw failed');
      }
    },
  } as unknown as THREE.WebGLRenderer;
  return { renderer, previous, scene, renders, current: () => current };
}

test('the small startup target matches the visible multisampled scene', () => {
  const mock = mockRenderer();
  const post = createPost(mock.renderer, mock.scene, new THREE.PerspectiveCamera());
  post.render(0, 1, 0.3, 1);
  const target = mock.renders[0].target;
  assert.ok(target);
  const warm = createSceneTarget(4, 4);
  assert.equal(warm.width, 4);
  assert.equal(warm.height, 4);
  assert.equal(warm.samples, 4);
  assert.equal(warm.samples, target.samples);
  assert.equal(warm.texture.type, target.texture.type);
  assert.equal(warm.stencilBuffer, target.stencilBuffer);
  assert.equal(warm.resolveDepthBuffer, false);
  assert.equal(warm.resolveStencilBuffer, false);
  warm.dispose();
});

test('bloom reuses its first blur target and fullscreen draws overwrite without clearing', () => {
  const mock = mockRenderer();
  const post = createPost(mock.renderer, mock.scene, new THREE.PerspectiveCamera());
  post.render(1, 1, 0.3, 1);

  const sceneDraw = mock.renders.find((render) => render.scene);
  const fullscreen = mock.renders.filter((render) => !render.scene);
  assert.ok(sceneDraw?.target);
  assert.equal(sceneDraw.target.stencilBuffer, true);
  assert.equal(sceneDraw.target.resolveStencilBuffer, false);
  assert.equal(sceneDraw.target.storeMultisampledStencilBuffer, false);
  assert.equal(sceneDraw.autoClear, true);
  assert.ok(fullscreen.length > 0);
  assert.ok(fullscreen.every((render) => render.autoClear === false));
  assert.equal(fullscreen[0].target, fullscreen[2].target);
  assert.notEqual(fullscreen[0].target, fullscreen[1].target);
  assert.ok(fullscreen[0].sampled.includes(sceneDraw.target.texture));
  assert.equal(mock.current(), mock.previous);
  assert.equal(mock.renderer.autoClear, true);
});

test('bloom intermediates use packed HDR when supported and preserve it after resize', () => {
  for (const supportsPackedHdr of [true, false]) {
    const mock = mockRenderer(false, supportsPackedHdr);
    const post = createPost(mock.renderer, mock.scene, new THREE.PerspectiveCamera());
    for (const size of [64, 160]) {
      post.setSize(size, size, 1);
      mock.renders.length = 0;
      post.render(1, 1, 0.3, 1);
      const scene = mock.renders[0].target;
      assert.ok(scene);
      assert.equal(scene.width, size);
      assert.equal(scene.texture.format, THREE.RGBAFormat);
      assert.equal(scene.texture.type, THREE.HalfFloatType);
      assert.equal(mock.renders[1].target?.width, size / 2);
      for (const { target } of mock.renders.slice(1, -1)) {
        assert.ok(target);
        assert.equal(target.texture.format, supportsPackedHdr ? THREE.RGBFormat : THREE.RGBAFormat);
        assert.equal(
          target.texture.type,
          supportsPackedHdr ? THREE.UnsignedInt101111Type : THREE.HalfFloatType,
        );
      }
    }
  }
});

test('post restores renderer state when a fullscreen draw throws', () => {
  const mock = mockRenderer(true);
  const post = createPost(mock.renderer, mock.scene, new THREE.PerspectiveCamera());

  assert.throws(() => post.render(1, 1, 0.3, 1), /fullscreen draw failed/);
  assert.equal(mock.current(), mock.previous);
  assert.equal(mock.renderer.autoClear, true);
});

test('night light spread is enabled only by the night uniform without adding a render pass', () => {
  const mock = mockRenderer();
  const post = createPost(mock.renderer, mock.scene, new THREE.PerspectiveCamera());

  post.render(1, 1, 0.3, 1);
  let fullscreen = mock.renders.filter((render) => !render.scene);
  const nightGrade = fullscreen.at(-1)?.material;
  assert.ok(nightGrade);
  assert.equal(nightGrade.uniforms.uNightSky.value, 1);
  assert.match(nightGrade.fragmentShader, /textureSize\(tDiffuse, 0\)/);
  const passCount = 1 + 2 * 5 + 2; // High pass, five blur pairs, composite and grade.
  assert.equal(fullscreen.length, passCount);

  mock.renders.length = 0;
  post.render(2, 1, 0.3, 0);
  fullscreen = mock.renders.filter((render) => !render.scene);
  const dayGrade = fullscreen.at(-1)?.material;
  assert.ok(dayGrade);
  assert.equal(dayGrade.uniforms.uNightSky.value, 0);
  assert.equal(fullscreen.length, passCount);
});

test('fractional scaling only resizes the HDR target when drawing buffer pixels change', () => {
  const mock = mockRenderer();
  const post = createPost(mock.renderer, mock.scene, new THREE.PerspectiveCamera());
  post.setSize(1279, 721, 0.85);
  post.render(1, 1, 0.3, 1);
  const target = mock.renders[0].target;
  assert.ok(target);
  assert.equal(target.width, Math.floor(1279 * 0.85));
  assert.equal(target.height, Math.floor(721 * 0.85));
  assert.equal(mock.renders[1].target?.width, Math.round(target.width / 2));
  assert.equal(mock.renders[1].target?.height, Math.round(target.height / 2));

  let disposed = false;
  target.addEventListener('dispose', () => {
    disposed = true;
  });
  post.setSize(1279, 721, 0.85001);
  assert.equal(disposed, false);
  post.setSize(1279, 721, 0.86);
  assert.equal(disposed, true);
});
