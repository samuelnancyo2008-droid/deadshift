import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export interface BatchTransformOpts {
  rx?: number;
  ry?: number;
  rz?: number;
  sx?: number;
  sy?: number;
  sz?: number;
  castShadow?: boolean;
  receiveShadow?: boolean;
}

interface BatchBucket {
  material: THREE.Material;
  castShadow: boolean;
  receiveShadow: boolean;
  geos: THREE.BufferGeometry[];
}

const _pos = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _euler = new THREE.Euler();
const _scale = new THREE.Vector3();
const _mat4 = new THREE.Matrix4();

function makeTransformMatrix(
  x: number,
  y: number,
  z: number,
  opts?: BatchTransformOpts
): THREE.Matrix4 {
  _pos.set(x, y, z);
  _euler.set(opts?.rx ?? 0, opts?.ry ?? 0, opts?.rz ?? 0);
  _quat.setFromEuler(_euler);
  _scale.set(opts?.sx ?? 1, opts?.sy ?? 1, opts?.sz ?? 1);
  return _mat4.compose(_pos, _quat, _scale).clone();
}

/**
 * Normalizes any BufferGeometry so mergeGeometries never fails across mixed primitives
 * (converts to non-indexed, guarantees position/normal/uv, aligns vertexColors with material).
 */
function prepareGeometryForBatch(
  source: THREE.BufferGeometry,
  matrix: THREE.Matrix4,
  needsVertexColors: boolean
): THREE.BufferGeometry | null {
  const g = source.index ? source.toNonIndexed() : source.clone();
  const posAttr = g.getAttribute('position');
  if (!posAttr || posAttr.count === 0) {
    g.dispose();
    return null;
  }

  g.applyMatrix4(matrix);

  // Guard negative-determinant reflection so triangle winding stays outward-facing
  if (matrix.determinant() < 0) {
    const arr = posAttr.array as Float32Array;
    for (let i = 0; i < posAttr.count; i += 3) {
      const i1 = (i + 1) * 3;
      const i2 = (i + 2) * 3;
      for (let k = 0; k < 3; k++) {
        const tmp = arr[i1 + k];
        arr[i1 + k] = arr[i2 + k];
        arr[i2 + k] = tmp;
      }
    }
    posAttr.needsUpdate = true;
    g.computeVertexNormals();
  } else if (!g.getAttribute('normal')) {
    g.computeVertexNormals();
  }

  // Ensure UVs exist on every geometry in the bucket
  if (!g.getAttribute('uv')) {
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(posAttr.count * 2), 2));
  }

  // Strip extra attributes (e.g. tangent, uv1) so every bucket has an identical attribute layout
  for (const attrName of Object.keys(g.attributes)) {
    if (
      attrName !== 'position' &&
      attrName !== 'normal' &&
      attrName !== 'uv' &&
      attrName !== 'color'
    ) {
      g.deleteAttribute(attrName);
    }
  }

  if (needsVertexColors) {
    const existingCol = g.getAttribute('color');
    if (!existingCol || existingCol.itemSize !== 3) {
      const white = new Float32Array(posAttr.count * 3);
      white.fill(1.0);
      g.setAttribute('color', new THREE.BufferAttribute(white, 3));
    }
  } else if (g.getAttribute('color')) {
    g.deleteAttribute('color');
  }

  return g;
}

/**
 * Riot / UE5-inspired Static Geometry Batching Engine:
 * Collapses thousands of static architectural trims, windows, roofs, pipes, props & mid-ground
 * diorama meshes into ~25-45 GPU draw calls grouped by (material, shadow flags).
 */
export class StaticBatchBuilder {
  private readonly buckets = new Map<string, BatchBucket>();
  private readonly unbatched: THREE.Object3D[] = [];
  public totalSubmittedMeshes = 0;

  public addGeometry(
    geo: THREE.BufferGeometry,
    material: THREE.Material,
    matrix: THREE.Matrix4,
    castShadow = false,
    receiveShadow = true
  ): void {
    const needsVC = Boolean((material as THREE.MeshStandardMaterial).vertexColors);
    const prepared = prepareGeometryForBatch(geo, matrix, needsVC);
    if (!prepared) return;

    const key = `${material.uuid}|${castShadow ? 1 : 0}|${receiveShadow ? 1 : 0}`;
    let bucket = this.buckets.get(key);
    if (!bucket) {
      bucket = { material, castShadow, receiveShadow, geos: [] };
      this.buckets.set(key, bucket);
    }
    bucket.geos.push(prepared);
    this.totalSubmittedMeshes++;
  }

  public addBox(
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    material: THREE.Material,
    opts?: BatchTransformOpts
  ): void {
    const geo = new THREE.BoxGeometry(w, h, d);
    this.addGeometry(
      geo,
      material,
      makeTransformMatrix(x, y, z, opts),
      opts?.castShadow ?? false,
      opts?.receiveShadow ?? true
    );
    geo.dispose();
  }

  public addCylinder(
    rTop: number,
    rBot: number,
    h: number,
    segs: number,
    x: number,
    y: number,
    z: number,
    material: THREE.Material,
    opts?: BatchTransformOpts
  ): void {
    const geo = new THREE.CylinderGeometry(rTop, rBot, h, segs);
    this.addGeometry(
      geo,
      material,
      makeTransformMatrix(x, y, z, opts),
      opts?.castShadow ?? false,
      opts?.receiveShadow ?? true
    );
    geo.dispose();
  }

  public addCone(
    r: number,
    h: number,
    segs: number,
    x: number,
    y: number,
    z: number,
    material: THREE.Material,
    opts?: BatchTransformOpts
  ): void {
    const geo = new THREE.ConeGeometry(r, h, segs);
    this.addGeometry(
      geo,
      material,
      makeTransformMatrix(x, y, z, opts),
      opts?.castShadow ?? false,
      opts?.receiveShadow ?? true
    );
    geo.dispose();
  }

  public addDodeca(
    r: number,
    detail: number,
    x: number,
    y: number,
    z: number,
    material: THREE.Material,
    opts?: BatchTransformOpts
  ): void {
    const geo = new THREE.DodecahedronGeometry(r, detail);
    this.addGeometry(
      geo,
      material,
      makeTransformMatrix(x, y, z, opts),
      opts?.castShadow ?? false,
      opts?.receiveShadow ?? true
    );
    geo.dispose();
  }

  public addSphere(
    r: number,
    wSegs: number,
    hSegs: number,
    x: number,
    y: number,
    z: number,
    material: THREE.Material,
    opts?: BatchTransformOpts
  ): void {
    const geo = new THREE.SphereGeometry(r, wSegs, hSegs);
    this.addGeometry(
      geo,
      material,
      makeTransformMatrix(x, y, z, opts),
      opts?.castShadow ?? false,
      opts?.receiveShadow ?? true
    );
    geo.dispose();
  }

  public addTorus(
    r: number,
    tube: number,
    rSegs: number,
    tSegs: number,
    x: number,
    y: number,
    z: number,
    material: THREE.Material,
    opts?: BatchTransformOpts
  ): void {
    const geo = new THREE.TorusGeometry(r, tube, rSegs, tSegs);
    this.addGeometry(
      geo,
      material,
      makeTransformMatrix(x, y, z, opts),
      opts?.castShadow ?? false,
      opts?.receiveShadow ?? true
    );
    geo.dispose();
  }

  public addPlane(
    w: number,
    h: number,
    x: number,
    y: number,
    z: number,
    material: THREE.Material,
    opts?: BatchTransformOpts
  ): void {
    const geo = new THREE.PlaneGeometry(w, h);
    this.addGeometry(
      geo,
      material,
      makeTransformMatrix(x, y, z, opts),
      opts?.castShadow ?? false,
      opts?.receiveShadow ?? true
    );
    geo.dispose();
  }

  /**
   * Walks any static Object3D hierarchy, bakes world matrices, merges all eligible Meshes
   * into static GPU batches, and preserves animated / ShaderMaterial subtrees unbatched.
   */
  public absorbStaticTree(root: THREE.Object3D): void {
    root.updateMatrixWorld(true);
    const keepUnbatched = new Set<THREE.Object3D>();

    // Mark subtrees flagged as dynamic / animated so we never freeze moving meshes!
    root.traverse((obj) => {
      if (obj.userData?.dynamic || obj.userData?.noBatch) {
        obj.traverse((child) => keepUnbatched.add(child));
      }
    });

    const toKeep: THREE.Object3D[] = [];
    const disposableGeos: THREE.BufferGeometry[] = [];

    root.traverse((obj) => {
      if (keepUnbatched.has(obj)) {
        if (obj.userData?.dynamic || obj.userData?.noBatch) {
          toKeep.push(obj);
        }
        return;
      }
      if (!(obj instanceof THREE.Mesh)) return;
      if (
        Array.isArray(obj.material) ||
        obj.material instanceof THREE.ShaderMaterial ||
        obj.geometry instanceof THREE.InstancedBufferGeometry
      ) {
        toKeep.push(obj);
        return;
      }
      this.addGeometry(
        obj.geometry,
        obj.material,
        obj.matrixWorld,
        obj.castShadow,
        obj.receiveShadow
      );
      disposableGeos.push(obj.geometry);
    });

    // Reparent any animated or ShaderMaterial objects preserving exact world transforms
    for (const kept of toKeep) {
      kept.updateMatrixWorld(true);
      const worldMat = kept.matrixWorld.clone();
      kept.removeFromParent();
      kept.matrix.identity();
      kept.position.set(0, 0, 0);
      kept.quaternion.identity();
      kept.scale.set(1, 1, 1);
      kept.applyMatrix4(worldMat);
      this.unbatched.push(kept);
    }

    for (const g of disposableGeos) {
      g.dispose();
    }
  }

  public addUnbatched(obj: THREE.Object3D): void {
    this.unbatched.push(obj);
  }

  /** Finalizes all buckets into merged THREE.Mesh draw calls inside one Group */
  public build(name = 'StaticBatchedGroup'): THREE.Group {
    const out = new THREE.Group();
    out.name = name;

    for (const bucket of this.buckets.values()) {
      if (bucket.geos.length === 0) continue;
      const merged =
        bucket.geos.length === 1
          ? bucket.geos[0]
          : mergeGeometries(bucket.geos, false);

      if (merged) {
        merged.computeBoundingSphere();
        const mesh = new THREE.Mesh(merged, bucket.material);
        mesh.castShadow = bucket.castShadow;
        mesh.receiveShadow = bucket.receiveShadow;
        out.add(mesh);
      }

      if (bucket.geos.length > 1) {
        for (const g of bucket.geos) g.dispose();
      }
    }

    for (const u of this.unbatched) {
      out.add(u);
    }

    this.buckets.clear();
    this.unbatched.length = 0;
    return out;
  }
}
