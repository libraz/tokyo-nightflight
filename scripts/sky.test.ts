import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PerspectiveCamera, Vector3, type WebGLRenderer, type WebGLRenderTarget } from 'three';
import { createUniforms } from '../src/environment.ts';
import { Sky } from '../src/sky.ts';

function setup() {
  const sky = new Sky(createUniforms());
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

  function update(yaw: number, pitch = -0.3, roll = 0.1) {
    camera.rotation.set(pitch, yaw, roll, 'YXZ');
    camera.updateMatrixWorld();
    refreshed = false;
    sky.update(renderer, false, camera);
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
    width: () => width,
    rows: () => rows,
    height: () => height,
  };
}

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
