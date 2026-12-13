import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  CircleGeometry,
  Group,
  type Material,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  Scene,
  Vector3,
  type WebGLRenderer,
  type WebGLRenderTarget,
} from 'three';
import { createUniforms } from '../src/environment.ts';
import { Sky } from '../src/sky.ts';

function setup() {
  const uniforms = createUniforms();
  uniforms.uNightSky.value = 0;
  uniforms.uLights.value = 0;
  uniforms.uDaylight.value = 1;
  const sky = new Sky(uniforms);
  const camera = new PerspectiveCamera(55, 16 / 9, 5, 90000);
  const columns = new Set<number>();
  let refreshed = false;
  let width = 0;
  let height = 0;
  let rows = 0;
  const canvas = new EventTarget();
  const renderer = {
    domElement: canvas,
    extensions: { has: () => false },
    getRenderTarget: () => null,
    setRenderTarget(target: WebGLRenderTarget | null) {
      if (!target) return;
      if (!refreshed) columns.clear();
      refreshed = true;
      width = target.width;
      height = target.height;
      assert.equal(target.scissor.y, 0);
      rows = target.scissorTest ? target.scissor.w : height;
      assert.ok(rows > 0 && rows <= height);
      const start = target.scissorTest ? target.scissor.x : 0;
      const end = target.scissorTest ? start + target.scissor.z : width;
      assert.ok(start >= 0 && start < end && end <= width);
      for (let x = start; x < end; x++) columns.add(x);
    },
    render() {},
  } as unknown as WebGLRenderer;

  function update(yaw: number, pitch = -0.3, roll = 0.1, time?: number, force = false) {
    camera.rotation.set(pitch, yaw, roll, 'YXZ');
    camera.updateMatrixWorld();
    if (time !== undefined) uniforms.uTime.value = time;
    refreshed = false;
    sky.update(renderer, force, camera);
    return refreshed ? columns.size : 0;
  }

  function checkCoverage() {
    // Reflecting these rays in water changes only their vertical component.
    for (let x = -1; x <= 1; x += 0.125) {
      for (let y = -1; y <= 1; y += 0.125) {
        const ray = new Vector3(x, y, 0).unproject(camera);
        // The mirrored camera samples the opposite elevation. Cover both
        // bilinear neighbours at sqrt(abs(direction.y)), clamped at the pole.
        const v = Math.sqrt(Math.abs(ray.y) / ray.length());
        assert.ok(Math.min(height - 1, Math.floor(v * height - 0.5) + 1) < rows);
        const u = Math.atan2(ray.z, ray.x) / (2 * Math.PI) + 0.5;
        const left = Math.floor(u * width - 0.5);
        assert.ok(columns.has((left + width) % width));
        assert.ok(columns.has((left + 1) % width));
      }
    }
  }
  return {
    update,
    checkCoverage,
    camera,
    canvas,
    uniforms,
    width: () => width,
    rows: () => rows,
    height: () => height,
  };
}

function setupGroundCulling() {
  const sky = new Sky(createUniforms());
  const camera = new PerspectiveCamera(55, 16 / 9, 5, 90000);
  const ground = new Mesh(
    new CircleGeometry(70000, 64).rotateX(-Math.PI / 2),
    new MeshBasicMaterial(),
  );
  ground.updateMatrixWorld(true);
  const scene = new Scene();
  const group = new Group();
  const renderer = {} as WebGLRenderer;
  const renderDrawRange = () => {
    camera.updateMatrixWorld(true);
    sky.dome.onBeforeRender(
      renderer,
      scene,
      camera,
      sky.dome.geometry,
      sky.dome.material as Material,
      group,
    );
    return sky.dome.geometry.drawRange.count;
  };
  const fullCount = sky.dome.geometry.index?.count ?? 0;
  return { sky, ground, camera, renderDrawRange, fullCount };
}

test('opaque ground hides the lower sky only when its horizon footprint is covered', () => {
  const { sky, ground, camera, renderDrawRange, fullCount } = setupGroundCulling();
  assert.equal(fullCount, 6624);
  assert.equal(renderDrawRange(), fullCount);

  sky.setGround(ground);
  camera.position.set(0, 300, 0);
  assert.equal(renderDrawRange(), 3600);
  assert.equal(sky.dome.geometry.drawRange.start, 0);

  // The horizon row remains available after the crop.
  camera.position.set(0, 300, 0);
  assert.equal(renderDrawRange(), 3600);
});

test('hidden, translucent, or layer-mismatched ground restores the complete dome', () => {
  const { sky, ground, camera, renderDrawRange, fullCount } = setupGroundCulling();
  sky.setGround(ground);
  camera.position.set(0, 300, 0);
  assert.equal(renderDrawRange(), 3600);

  ground.visible = false;
  assert.equal(renderDrawRange(), fullCount);
  ground.visible = true;

  ground.material.transparent = true;
  assert.equal(renderDrawRange(), fullCount);
  ground.material.transparent = false;

  ground.material.colorWrite = false;
  assert.equal(renderDrawRange(), fullCount);
  ground.material.colorWrite = true;
  ground.material.wireframe = true;
  assert.equal(renderDrawRange(), fullCount);
  ground.material.wireframe = false;

  ground.material.opacity = 0.5;
  assert.equal(renderDrawRange(), fullCount);
  ground.material.opacity = 1;

  ground.material.alphaTest = 0.1;
  assert.equal(renderDrawRange(), fullCount);
  ground.material.alphaTest = 0;

  const multiMaterialGround = ground as Mesh<
    CircleGeometry,
    MeshBasicMaterial | MeshBasicMaterial[]
  >;
  multiMaterialGround.material = [new MeshBasicMaterial()];
  assert.equal(renderDrawRange(), fullCount);
  multiMaterialGround.material = new MeshBasicMaterial();

  ground.layers.set(1);
  assert.equal(renderDrawRange(), fullCount);
  ground.layers.set(0);
});

test('low, below-ground, distant, or mirrored cameras keep the full dome', () => {
  const { sky, ground, camera, renderDrawRange, fullCount } = setupGroundCulling();
  sky.setGround(ground);
  camera.position.set(0, 300, 0);
  assert.equal(renderDrawRange(), 3600);

  camera.position.y = camera.near;
  assert.equal(renderDrawRange(), fullCount);
  camera.position.y = -300;
  assert.equal(renderDrawRange(), fullCount);

  camera.position.set(70000, 300, 0);
  assert.equal(renderDrawRange(), fullCount);
  camera.position.set(0, 300, 0);

  // Water renders the sky from a camera below the reflecting plane.
  camera.position.y = -300;
  assert.equal(renderDrawRange(), fullCount);
});

test('transformed and partial-circle grounds cannot crop the lower sky', () => {
  const { sky, ground, camera, renderDrawRange, fullCount } = setupGroundCulling();
  sky.setGround(ground);
  camera.position.set(0, 300, 0);
  ground.position.x = 1;
  ground.updateMatrixWorld(true);
  assert.equal(renderDrawRange(), fullCount);

  const partialGround = new Mesh(
    new CircleGeometry(70000, 64, 0, Math.PI).rotateX(-Math.PI / 2),
    new MeshBasicMaterial(),
  );
  partialGround.updateMatrixWorld(true);
  sky.setGround(partialGround);
  ground.position.x = 0;
  ground.updateMatrixWorld(true);
  assert.equal(renderDrawRange(), fullCount);
});

test('cloud coverage wraps at the panorama seam and refreshes on a fast turn', () => {
  const { update, checkCoverage, width } = setup();
  const yaw = Math.PI / 2;
  assert.ok(update(yaw) < width() / 2);
  checkCoverage();
  assert.equal(update(yaw + 0.01), 0);
  assert.ok(update(-yaw) > 0);
  checkCoverage();
  assert.ok(update(-yaw) > 0); // Scheduled frame 3 still runs.
  assert.equal(update(-yaw), 0);
});

test('stable night panorama bakes follow elapsed time with a four-frame minimum', () => {
  const { update, uniforms } = setup();
  uniforms.uNightSky.value = 1;
  uniforms.uLights.value = 1;
  uniforms.uDaylight.value = 0;

  assert.ok(update(0, -0.3, 0.1, 0) > 0, 'entering full night refreshes immediately');
  for (let frame = 1; frame < 9; frame++) {
    assert.equal(update(0, -0.3, 0.1, frame / 60), 0);
  }
  assert.ok(update(0, -0.3, 0.1, 0.15) > 0, 'night bake is due at 0.15 seconds');

  // At 10 fps, wait at least the old four frames even though 0.15 seconds elapsed.
  assert.equal(update(0, -0.3, 0.1, 0.25), 0);
  assert.equal(update(0, -0.3, 0.1, 0.35), 0);
  assert.equal(update(0, -0.3, 0.1, 0.45), 0);
  assert.ok(update(0, -0.3, 0.1, 0.55) > 0);

  // Leaving full night is also immediate, then the ordinary frame cadence resumes.
  uniforms.uNightSky.value = 0.8;
  assert.ok(update(0, -0.3, 0.1, 0.56) > 0);
  assert.ok(update(0, -0.3, 0.1, 0.57) > 0, 'the regular frame schedule still runs');
  assert.equal(update(0, -0.3, 0.1, 0.58), 0);
  assert.equal(update(0, -0.3, 0.1, 0.59), 0);
  assert.equal(update(0, -0.3, 0.1, 0.6), 0);
  assert.ok(update(0, -0.3, 0.1, 0.61) > 0);
});

test('night turns and forced refreshes bypass the cloud timer', () => {
  const { update, uniforms, checkCoverage } = setup();
  uniforms.uNightSky.value = 1;
  uniforms.uLights.value = 1;
  uniforms.uDaylight.value = 0;
  assert.ok(update(0) > 0);
  assert.equal(update(0.01), 0);
  assert.ok(update(Math.PI) > 0);
  checkCoverage();
  assert.ok(update(Math.PI, -0.3, 0.1, 0.01, true) > 0);
});

test('an off-axis projection switches to full coverage between scheduled frames', () => {
  const { update, camera, checkCoverage, width } = setup();
  assert.ok(update(0) < width());
  camera.setViewOffset(1920, 1080, 0, 0, 960, 1080);
  assert.equal(update(0), width());
  checkCoverage();
});

test('the pole needs all azimuths and context restoration invalidates coverage', () => {
  const { update, checkCoverage, canvas, width } = setup();
  assert.equal(update(0, -1.45), width());
  checkCoverage();
  assert.equal(update(0), 0);
  canvas.dispatchEvent(new Event('webglcontextrestored'));
  assert.ok(update(0) > 0);
  checkCoverage();
});

test('a pitch change refreshes the previously cropped top of the sky', () => {
  const { update, checkCoverage, rows, height } = setup();
  update(0, 0, 0);
  checkCoverage();
  assert.ok(rows() < height() * 0.75);
  assert.equal(update(0, 0.001, 0), 0);
  assert.ok(update(0, -0.45, 0) > 0);
  checkCoverage();
});

test('panorama covers rolled and pitched views in both wide and portrait windows', () => {
  for (const aspect of [0.55, 1, 16 / 9, 3.5]) {
    const { update, camera, checkCoverage } = setup();
    camera.aspect = aspect;
    camera.updateProjectionMatrix();
    for (const pitch of [-1.4, -0.7, -0.3, 0, 0.6]) {
      for (const roll of [-0.5, 0, 0.4]) {
        update(Math.PI / 2, pitch, roll);
        checkCoverage();
      }
    }
  }
});

test('linear filtering at the last cached row triggers a refresh', () => {
  const { update, checkCoverage, camera, rows, height } = setup();
  update(0, 0, 0);
  // The centre ray at the top of the view samples just beyond the last texel centre.
  const elevation = Math.asin(((rows() - 0.25) / height()) ** 2);
  const halfFov = (camera.fov * Math.PI) / 360;
  assert.ok(update(0, elevation - halfFov, 0) > 0);
  checkCoverage();
});
