import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildBillboardGeometry } from '../src/billboard-geometry.ts';
import { neonSites } from '../src/neon-sites.ts';

interface PanelResult {
  banner: number;
  width: number;
  aspect: number;
  bottom: number;
  height: number;
}

function extractPanels(id: string): PanelResult[] {
  const geometry = buildBillboardGeometry(new Map([[`gml:${id}`, {}]]));
  assert.ok(geometry);
  const { position, uv, aBanner, aAspect } = geometry.attributes;
  const panels: PanelResult[] = [];
  let width = 0;
  let u = 0;
  let bottom = 0;
  let height = 0;
  let banner = 0;
  let aspect = 0;
  for (let i = 0; i < position.count; i += 4) {
    if (uv.getX(i) === 0) {
      width = 0;
      u = 0;
      bottom = position.getY(i);
      height = position.getY(i + 1) - bottom;
      banner = aBanner.getX(i);
      aspect = aAspect.getX(i);
    }
    assert.equal(uv.getX(i), u);
    for (let j = 0; j < 4; j++) {
      assert.equal(aBanner.getX(i + j), banner);
      assert.equal(aAspect.getX(i + j), aspect);
    }
    assert.ok(Math.abs(position.getY(i + 1) - position.getY(i) - height) < 0.001);
    width += Math.hypot(
      position.getX(i + 2) - position.getX(i),
      position.getZ(i + 2) - position.getZ(i),
    );
    u = uv.getX(i + 2);
    if (u === 1) {
      panels.push({ banner, width, aspect, bottom, height });
      width = 0;
      u = 0;
    }
  }
  return panels;
}

function assertPanel(
  panel: PanelResult,
  expected: { banner: number; width: number; bottom: number; height: number },
): void {
  assert.equal(panel.banner, expected.banner);
  assert.ok(Math.abs(panel.width - expected.width) < 0.005);
  assert.ok(Math.abs(panel.bottom - expected.bottom) < 0.001);
  assert.ok(Math.abs(panel.height - expected.height) < 0.001);
  assert.ok(Math.abs(panel.aspect - expected.width / expected.height) < 0.001);
}

test('tiles without the host building have no screens', () => {
  assert.equal(buildBillboardGeometry(new Map([['mesh:1:2', {}]])), null);
});

test('Akihabara UDX has one daylight screen at the operator’s published size', () => {
  const panels = extractPanels('bldg_49919967-a7c6-4212-9306-46e29c130c25');
  assert.equal(panels.length, 1);
  assertPanel(panels[0], { banner: -1, width: 11.9, height: 6.91, bottom: 11.8 });
});

test('Shibuya Station Front Vision has a main panel above its lower banner', () => {
  const panels = extractPanels('bldg_6abf2261-478c-437a-93f4-8ba23d7b1cad');
  assert.equal(panels.length, 2);
  assertPanel(panels[0], { banner: 0, width: 21.6, bottom: 37.076, height: 12.144 });
  assertPanel(panels[1], { banner: 1, width: 21.6, bottom: 32.9, height: 4.176 });
  assert.ok(Math.abs(panels[0].bottom - (panels[1].bottom + panels[1].height)) < 0.001);
});

test("Q's EYE has the main display, dark infill, and upper banner", () => {
  const panels = extractPanels('bldg_5f7ff4f3-a620-4fd0-a380-3ec46435cd27');
  assert.equal(panels.length, 3);
  assertPanel(panels[0], { banner: 0, width: 12.96, bottom: 19, height: 7.29 });
  assertPanel(panels[1], { banner: 3, width: 12.96, bottom: 26.29, height: 5 });
  assertPanel(panels[2], { banner: 2, width: 12.96, bottom: 31.29, height: 5.33 });
  assert.ok(Math.abs(panels[0].bottom + panels[0].height - panels[1].bottom) < 0.001);
  assert.ok(Math.abs(panels[1].bottom + panels[1].height - panels[2].bottom) < 0.001);
});

test('curved screens fit the wall with both edges of each image intact', () => {
  for (const [id, count, width, height, bottom] of [
    ['bldg_0ec83f8f-1b0b-45c2-82c9-f56cc5cbb396', 3, 13.12, 7.36, 21],
    ['bldg_d845c538-894a-406d-a278-827c29f044b2', 1, 18.96, 8.16, 13.65],
  ] as const) {
    const panels = extractPanels(id);
    assert.equal(panels.length, count);
    for (const panel of panels) assertPanel(panel, { banner: 0, width, bottom, height });
  }
});

test('each shopfront fits its host wall and uses artwork from its own district', () => {
  const styles = { kabukicho: [4, 5, 6, 7], akihabara: [8, 9, 10], shibuya: [11, 12, 13] };
  const hosts = new Set<string>();
  for (const { building, district, path, bottom, height } of neonSites) {
    assert.ok(!hosts.has(building));
    hosts.add(building);
    const geometry = buildBillboardGeometry(new Map([[`gml:${building}`, {}]]));
    assert.ok(geometry);
    const { position, aBanner, aAspect } = geometry.attributes;
    const [[x, z], [endX, endZ]] = path;
    const dx = endX - x,
      dz = endZ - z;
    const length = Math.hypot(dx, dz);
    for (let i = 0; i < position.count; i++) {
      const px = position.getX(i) - x,
        pz = position.getZ(i) - z;
      const along = (dx * px + dz * pz) / length;
      const outward = (dx * pz - dz * px) / length;
      assert.ok(along >= -0.001 && along <= length + 0.001);
      assert.ok(outward >= -0.001 && outward < 1.6);
      assert.ok(position.getY(i) >= bottom && position.getY(i) <= bottom + height + 0.001);
      assert.ok(styles[district].includes(aBanner.getX(i)));
      assert.ok(aAspect.getX(i) > 0);
    }
  }
});

test('projecting signs have opposite winding and readable type on both faces', () => {
  const geometry = buildBillboardGeometry(
    new Map(neonSites.map(({ building }) => [`gml:${building}`, {}])),
  );
  assert.ok(geometry?.index);
  const { position, uv } = geometry.attributes;
  const point = (i: number) => [position.getX(i), position.getY(i), position.getZ(i)];
  let pairs = 0;
  for (let i = 0; i < geometry.index.count; i += 6) {
    const a: number = geometry.index.getX(i);
    const b: number = geometry.index.getX(i + 1);
    // The second face starts at the opposite end of the first face.
    if (i + 6 >= geometry.index.count) break;
    const back: number = geometry.index.getX(i + 6);
    if (position.getX(back) !== position.getX(b) || position.getZ(back) !== position.getZ(b))
      continue;
    const other: number = geometry.index.getX(i + 7);
    assert.deepEqual(point(back), point(b));
    assert.deepEqual(point(other), point(a));
    assert.equal(uv.getX(a), 0);
    assert.equal(uv.getX(back), 0);
    assert.equal(uv.getX(b), 1);
    assert.equal(uv.getX(other), 1);
    pairs++;
    i += 6;
  }
  assert.ok(pairs > 0);
});

test('the Kabukicho hall has a single west-facing illuminated marquee above the canopy', () => {
  const id = 'bldg_942623fd-645b-43ae-9cb3-965976afc822';
  const panels = extractPanels(id);
  assert.equal(panels.length, 1);
  assertPanel(panels[0], { banner: 4, width: 19.8, bottom: 17.4, height: 9.9 });
  const board = buildBillboardGeometry(new Map([[`gml:${id}`, {}]]));
  assert.ok(board);
  board.computeVertexNormals();
  assert.ok(board.attributes.normal.getX(0) < -0.95);
});
