import * as THREE from 'three';

/** The bridge feature PLATEAU currently publishes only on the Tsukiji half. */
export const KACHIDOKI_GML_ID = 'brid_8f55beb9-9ceb-436c-a1b2-11bd6bf6f56d';

// The cut crosses the road deck. Reflecting its published half across this line
// supplies the missing half on the Kachidoki side.
const CUT_A = new THREE.Vector3(2061.88, 0, 1087.87);
const CUT_B = new THREE.Vector3(2083.46, 0, 1071.96);
const CUT_NORMAL = CUT_B.clone()
  .sub(CUT_A)
  .cross(new THREE.Vector3(0, 1, 0))
  .normalize();
const CUT = new THREE.Plane().setFromNormalAndCoplanarPoint(CUT_NORMAL, CUT_A);
const JOIN_OVERLAP = 0.04;

type FeatureIds = THREE.BufferAttribute | THREE.InterleavedBufferAttribute;

/** Reflects this bridge feature across its cut while preserving its lit material data. */
export function buildKachidokiSpan(
  source: THREE.BufferGeometry,
  sourceToCity: THREE.Matrix4,
  featureIds: FeatureIds | undefined,
  featureId: number,
): THREE.BufferGeometry | undefined {
  if (!featureIds) return undefined;

  const position = source.getAttribute('position');
  const normal = source.getAttribute('normal');
  const info = source.getAttribute('aInfo');
  if (!position || !normal || !info) return undefined;

  const index = source.getIndex();
  const vertexAt = (i: number) => (index ? index.getX(i) : i);
  const toNormal = new THREE.Matrix3().getNormalMatrix(sourceToCity);
  const point = new THREE.Vector3();
  const positionValues: number[] = [];
  const normalValues: number[] = [];
  const infoValues: number[] = [];
  const indices: number[] = [];
  const vertexMap = new Map<number, number>();

  function copyVertex(i: number): number {
    const existing = vertexMap.get(i);
    if (existing !== undefined) return existing;

    point.fromBufferAttribute(position, i).applyMatrix4(sourceToCity);
    // Bias the join toward Tsukiji so quantization cannot open a crack.
    point.addScaledVector(CUT_NORMAL, -2 * (CUT.distanceToPoint(point) + JOIN_OVERLAP));
    positionValues.push(point.x, point.y, point.z);
    point.fromBufferAttribute(normal, i).applyNormalMatrix(toNormal).reflect(CUT_NORMAL);
    normalValues.push(point.x, point.y, point.z);
    infoValues.push(info.getX(i), info.getY(i), info.getZ(i), info.getW(i));
    const next = vertexMap.size;
    vertexMap.set(i, next);
    return next;
  }

  const count = index ? index.count : position.count;
  for (let i = 0; i < count; i += 3) {
    const a = vertexAt(i);
    const b = vertexAt(i + 1);
    const c = vertexAt(i + 2);
    if (
      featureIds.getX(a) !== featureId ||
      featureIds.getX(b) !== featureId ||
      featureIds.getX(c) !== featureId
    )
      continue;
    // Reflection reverses winding. Keep the road facing up.
    const ia = copyVertex(a);
    const ib = copyVertex(b);
    indices.push(ia, copyVertex(c), ib);
  }
  if (!indices.length) return undefined;

  const result = new THREE.BufferGeometry();
  result.setAttribute('position', new THREE.Float32BufferAttribute(positionValues, 3));
  result.setAttribute('normal', new THREE.Float32BufferAttribute(normalValues, 3));
  result.setAttribute('aInfo', new THREE.Float32BufferAttribute(infoValues, 4));
  result.setIndex(indices);
  result.computeBoundingBox();
  result.computeBoundingSphere();
  return result;
}
