import assert from 'node:assert/strict';
import { type TestContext, test } from 'node:test';
import {
  AlwaysStencilFunc,
  ArrayCamera,
  Frustum,
  FrustumArray,
  HalfFloatType,
  Matrix4,
  Mesh,
  NotEqualStencilFunc,
  Object3D,
  PerspectiveCamera,
  ReplaceStencilOp,
  RGBAFormat,
  RGBFormat,
  Scene,
  ShaderMaterial,
  UnsignedInt101111Type,
  type WebGLRenderer,
  type WebGLRenderTarget,
} from 'three';
import { createUniforms } from '../src/environment.ts';
import { createPark } from '../src/park.ts';
import { BACKGROUND_ORDER } from '../src/shader-chunks.ts';
import { Water } from '../src/water.ts';

function setup(t: TestContext) {
  // The shoreline lamp raster is independent of the reflection decision.
  provideCanvasStub(t);
  const uniforms = createUniforms();
  const water = new Water(
    { scale: 1, water: { positions: [100, 100, 300, 100, 200, 300], indices: [0, 1, 2] } },
    uniforms,
  );
  const scene = new Scene();
  const sky = new Object3D();
  const camera = new PerspectiveCamera(55, 16 / 9, 5, 90000);
  camera.position.set(200, 300, 500);
  camera.lookAt(200, 0, 200);
  camera.updateMatrixWorld();
  return { water, scene, sky, camera, uniforms };
}

function reflectionRenderer(scene: Scene) {
  let sceneRenders = 0;
  const renderer = {
    autoClear: true,
    autoClearColor: true,
    autoClearDepth: true,
    getRenderTarget: () => null,
    setRenderTarget() {},
    clear() {},
    render(object: Object3D) {
      if (object === scene) sceneRenders++;
    },
  } as unknown as WebGLRenderer;
  return { renderer, sceneRenders: () => sceneRenders };
}

function provideCanvasStub(t: TestContext) {
  if (typeof document !== 'undefined') return;
  Object.defineProperty(globalThis, 'document', {
    value: { createElement: () => ({ getContext: () => null }) },
    configurable: true,
  });
  t.after(() => {
    Reflect.deleteProperty(globalThis, 'document');
  });
}

function waterWithTriangleBlocks(t: TestContext, z: number) {
  provideCanvasStub(t);
  const positions: number[] = [];
  const indices: number[] = [];
  for (const centre of [500, 0, -500]) {
    for (let triangle = 0; triangle < 128; triangle++) {
      const start = positions.length / 2;
      positions.push(centre - 1, z, centre + 1, z, centre, z - 2);
      indices.push(start, start + 1, start + 2);
    }
  }
  const water = new Water({ scale: 1, water: { positions, indices } }, createUniforms());
  const surface = water.group.children[0];
  assert.ok(surface);
  const detailed = surface.children[1];
  assert.ok(detailed instanceof Mesh);
  water.group.updateMatrixWorld(true);
  return { water, detailed };
}

function view(camera: PerspectiveCamera): Frustum {
  camera.updateMatrixWorld();
  return new Frustum().setFromProjectionMatrix(
    new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
  );
}

function lookAlongNegativeZ(camera: PerspectiveCamera, x = 0): PerspectiveCamera {
  camera.position.set(x, 0, 0);
  camera.lookAt(x, 0, -1);
  camera.updateMatrixWorld();
  return camera;
}

test('water writes the stencil before park ground and retains its far-depth order', (t) => {
  const { water } = waterWithTriangleBlocks(t, -20);
  const surface = water.group.children[0];
  assert.ok(surface);
  for (const mesh of surface.children) {
    assert.ok(mesh instanceof Mesh);
    assert.equal(mesh.renderOrder, BACKGROUND_ORDER.water);
    const material = mesh.material as ShaderMaterial;
    assert.equal(material.stencilWrite, true);
    assert.equal(material.stencilRef, 1);
    assert.equal(material.stencilFunc, AlwaysStencilFunc);
    assert.equal(material.stencilZPass, ReplaceStencilOp);
  }

  const park = createPark(createUniforms(), {
    trees: [],
    lamps: [],
    surfaces: [{ x: 0, z: 0, size: 2, step: 2, runs: [17] }],
  });
  const ground = park.children.find(
    (child) =>
      child instanceof Mesh &&
      child.material instanceof ShaderMaterial &&
      child.material.uniforms.uParkRelief,
  );
  assert.ok(ground instanceof Mesh);
  assert.equal(ground.renderOrder, BACKGROUND_ORDER.park);
  const material = ground.material as ShaderMaterial;
  assert.equal(material.stencilWrite, true);
  assert.equal(material.stencilRef, 1);
  assert.equal(material.stencilFunc, NotEqualStencilFunc);

  const {
    sky,
    water: waterOrder,
    ground: groundOrder,
    park: parkOrder,
    imagery,
  } = BACKGROUND_ORDER;
  assert.ok(sky < waterOrder && waterOrder < groundOrder);
  assert.ok(groundOrder < parkOrder && parkOrder < imagery);
});

test('detailed water keeps only visible triangle blocks and ignores near/far planes', (t) => {
  const { detailed } = waterWithTriangleBlocks(t, -20);
  assert.equal(detailed.frustumCulled, true);
  const camera = new PerspectiveCamera(55, 1, 50, 100);
  lookAlongNegativeZ(camera);

  assert.equal(detailed.intersectsFrustum(view(camera)), true);
  assert.deepEqual(detailed.geometry.drawRange, { start: 128 * 3, count: 128 * 3 });

  // The same visible water is still drawn when it is beyond the camera far clip.
  const far = waterWithTriangleBlocks(t, -500);
  assert.equal(far.detailed.intersectsFrustum(view(camera)), true);
  assert.deepEqual(far.detailed.geometry.drawRange, { start: 128 * 3, count: 128 * 3 });
});

test('detailed water keeps its full range for ArrayCamera frustums', (t) => {
  const { detailed } = waterWithTriangleBlocks(t, -20);
  const camera = new PerspectiveCamera(55, 1, 50, 100);
  const left = lookAlongNegativeZ(camera.clone(), 500);
  const centre = lookAlongNegativeZ(camera.clone(), 0);
  const arrayCamera = new ArrayCamera([left, centre]);
  const frustum = new FrustumArray().setFromArrayCamera(arrayCamera);

  assert.equal(detailed.intersectsFrustum(frustum), true);
  assert.deepEqual(detailed.geometry.drawRange, { start: 0, count: 3 * 128 * 3 });
});

test('transformed detailed water falls back to its full triangle range', (t) => {
  const { water, detailed } = waterWithTriangleBlocks(t, -20);
  detailed.position.x = 300;
  water.group.updateMatrixWorld(true);
  const camera = new PerspectiveCamera(55, 1, 50, 100);
  lookAlongNegativeZ(camera);

  assert.equal(detailed.intersectsFrustum(view(camera)), true);
  assert.deepEqual(detailed.geometry.drawRange, { start: 0, count: 3 * 128 * 3 });
});

test('nearby water can trigger a reflection before examining the outer bay', (t) => {
  const { water, scene, sky, camera } = setup(t);
  const renderer = {
    getRenderTarget: () => null,
    setRenderTarget() {},
    clear() {},
    render() {},
  } as unknown as WebGLRenderer;
  const checks = t.mock.method(Frustum.prototype, 'intersectsSphere');
  const hidden = t.mock.fn(() => [] as Object3D[]);
  water.renderReflection(renderer, scene, camera, sky, hidden, 20000, true);
  assert.equal(hidden.mock.callCount(), 1);
  assert.equal(checks.mock.callCount(), 1);

  // The same cell is beyond the shorter reach. No mirror pass is needed.
  water.renderReflection(renderer, scene, camera, sky, hidden, 350, true);
  assert.equal(hidden.mock.callCount(), 1);
});

test('mirror color targets use packed HDR only at supported sample counts', (t) => {
  for (const [hdr, samples, direct, usePackedScene] of [
    [true, [8, 4, 2], false, true],
    [true, [2], false, false],
    [true, [4], true, false],
    [false, [], false, false],
  ] as const) {
    const { water, scene, sky, camera } = setup(t);
    const targets: WebGLRenderTarget[] = [];
    let formatChecks = 0;
    let sampleChecks = 0;
    const gl = {
      RENDERBUFFER: 1,
      R11F_G11F_B10F: 2,
      SAMPLES: 3,
      getInternalformatParameter(...args: number[]) {
        assert.deepEqual(args, [1, 2, 3]);
        sampleChecks++;
        return new Int32Array(samples);
      },
    };
    const renderer = Object.assign(reflectionRenderer(scene).renderer, {
      extensions: {
        has(name: string) {
          if (name === 'WEBGL_multisampled_render_to_texture') return direct;
          assert.equal(name, 'EXT_color_buffer_float');
          formatChecks++;
          return hdr;
        },
      },
      getContext: () => gl,
      setRenderTarget(target: WebGLRenderTarget | null) {
        if (target) targets.push(target);
      },
    });
    for (const width of [640, 1280]) {
      targets.length = 0;
      water.setSize(width, 720);
      water.renderReflection(renderer, scene, camera, sky, () => [], 20000, true);
      const [mirror, filtered] = targets;
      assert.equal(mirror.samples, 4);
      assert.equal(mirror.width, width / 2);
      assert.equal(mirror.texture.format, usePackedScene ? RGBFormat : RGBAFormat);
      assert.equal(mirror.texture.type, usePackedScene ? UnsignedInt101111Type : HalfFloatType);
      assert.equal(filtered.width, width / 4);
      assert.equal(filtered.height, 184);
      assert.equal(filtered.texture.format, hdr ? RGBFormat : RGBAFormat);
      assert.equal(filtered.texture.type, hdr ? UnsignedInt101111Type : HalfFloatType);
      assert.ok(filtered.texture.generateMipmaps);
    }
    assert.equal(formatChecks, 1);
    assert.equal(sampleChecks, hdr && !direct ? 1 : 0);
  }
});

test('only the mirror scene clears, including with custom auto-clear settings', (t) => {
  const { water, scene, sky, camera } = setup(t);
  for (const [autoClear, color, depth] of [
    [true, true, true],
    [false, true, true],
    [true, false, true],
    [true, true, false],
  ]) {
    const events: string[] = [];
    const renderer = {
      autoClear,
      autoClearColor: color,
      autoClearDepth: depth,
      getRenderTarget: () => null,
      setRenderTarget() {},
      clear() {
        events.push('clear');
      },
      render(object: Object3D) {
        if (this.autoClear) events.push(color && depth ? 'clear' : 'partial');
        events.push(object === scene ? 'scene' : 'filter');
      },
    };
    water.renderReflection(
      renderer as unknown as WebGLRenderer,
      scene,
      camera,
      sky,
      () => [],
      20000,
      true,
    );
    assert.deepEqual(events, ['clear', 'scene', 'filter']);
    assert.equal(renderer.autoClear, autoClear);
  }
});

test('a failed filter restores automatic clearing for the main view', (t) => {
  const { water, scene, sky, camera } = setup(t);
  const renderer = {
    autoClear: true,
    autoClearColor: true,
    autoClearDepth: true,
    getRenderTarget: () => null,
    setRenderTarget() {},
    clear() {},
    render(object: Object3D) {
      if (object !== scene) throw new Error('filter failed');
    },
  };
  assert.throws(
    () =>
      water.renderReflection(
        renderer as unknown as WebGLRenderer,
        scene,
        camera,
        sky,
        () => [],
        20000,
        true,
      ),
    /filter failed/,
  );
  assert.equal(renderer.autoClear, true);
});

test('steady full night reuses the mirror for four frames at 60 Hz', (t) => {
  const { water, scene, sky, camera, uniforms } = setup(t);
  uniforms.uNightSky.value = 1;
  uniforms.uDaylight.value = 0;
  const { renderer, sceneRenders } = reflectionRenderer(scene);

  for (let frame = 0; frame <= 12; frame++) {
    uniforms.uTime.value = frame / 60;
    camera.updateMatrixWorld();
    water.renderReflection(renderer, scene, camera, sky, () => [], 20000, frame === 0);
  }

  assert.equal(sceneRenders(), 4);
});

test('daylight and lighting transitions retain the two-frame reflection cadence', (t) => {
  const { water, scene, sky, camera, uniforms } = setup(t);
  const { renderer, sceneRenders } = reflectionRenderer(scene);

  for (let frame = 0; frame <= 8; frame++) {
    uniforms.uTime.value = frame / 60;
    uniforms.uDaylight.value = frame < 4 ? 1 : 0.5;
    uniforms.uNightSky.value = frame < 4 ? 0 : 0.5;
    water.renderReflection(renderer, scene, camera, sky, () => [], 20000, frame === 0);
  }

  assert.equal(sceneRenders(), 5);
});

test('night reflections follow fast movement and a resize refreshes immediately', (t) => {
  const { water, scene, sky, camera, uniforms } = setup(t);
  uniforms.uNightSky.value = 1;
  uniforms.uDaylight.value = 0;
  const { renderer, sceneRenders } = reflectionRenderer(scene);

  uniforms.uTime.value = 0;
  water.renderReflection(renderer, scene, camera, sky, () => [], 20000, true);
  camera.position.x += 5;
  camera.updateMatrixWorld();
  uniforms.uTime.value = 1 / 60;
  water.renderReflection(renderer, scene, camera, sky, () => [], 20000);
  assert.equal(sceneRenders(), 1, 'fast motion still respects the alternating-frame limit');
  uniforms.uTime.value = 2 / 60;
  water.renderReflection(renderer, scene, camera, sky, () => [], 20000);
  assert.equal(sceneRenders(), 2, 'fast motion refreshes on the next scheduled frame');

  water.setSize(320, 180);
  uniforms.uTime.value = 3 / 60;
  water.renderReflection(renderer, scene, camera, sky, () => [], 20000);
  assert.equal(sceneRenders(), 3, 'a resized reflection target is refreshed immediately');
});

test('night view turns past the angular limit use the existing cadence', (t) => {
  const { water, scene, sky, camera, uniforms } = setup(t);
  uniforms.uNightSky.value = 1;
  uniforms.uDaylight.value = 0;
  const { renderer, sceneRenders } = reflectionRenderer(scene);

  uniforms.uTime.value = 0;
  water.renderReflection(renderer, scene, camera, sky, () => [], 20000, true);
  camera.rotation.y += Math.PI / 180;
  camera.updateMatrixWorld();
  uniforms.uTime.value = 1 / 60;
  water.renderReflection(renderer, scene, camera, sky, () => [], 20000);
  assert.equal(sceneRenders(), 1);
  uniforms.uTime.value = 2 / 60;
  water.renderReflection(renderer, scene, camera, sky, () => [], 20000);
  assert.equal(sceneRenders(), 2);
});
