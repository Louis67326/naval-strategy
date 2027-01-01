import {
  BufferAttribute, Color, ConeGeometry, CylinderGeometry, DynamicDrawUsage, Group, IcosahedronGeometry, InstancedMesh, MeshLambertMaterial,
  type BufferGeometry, type Vector3,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Land } from '../sim/land';
import { Rng } from '../sim/math';
import { outdoors } from './material';
import { groundHeight } from './terrain';

const TRIES = 60000;
const PLANTED = 15000;
const NEAR = 1100;
const FAR = 7500;
/** Trees are sorted out again after moving this far. */
const STEP = 120;

function paint(g: BufferGeometry, colour: number, shade = 0): BufferGeometry {
  const flat = g.index ? g.toNonIndexed() : g;
  flat.deleteAttribute('uv');
  const p = flat.attributes.position!;
  const c = new Color(colour);
  const out = new Float32Array(p.count * 3);
  flat.computeBoundingBox();
  const { min, max } = flat.boundingBox!;
  for (let i = 0; i < p.count; i++) {
    const k = 1 - shade * (1 - (p.getY(i) - min.y) / (max.y - min.y)); // darker underneath
    out.set([c.r * k, c.g * k, c.b * k], i * 3);
  }
  flat.setAttribute('color', new BufferAttribute(out, 3));
  return flat;
}
const trunk = (height: number, r: number): BufferGeometry => paint(new CylinderGeometry(r * 0.7, r, height, 5, 1, true).translate(0, height / 2, 0), 0x4a3a2a);
const lump = (r: number, x: number, y: number, z: number): BufferGeometry => {
  const g = new IcosahedronGeometry(r, 1);
  const p = g.attributes.position!;
  for (let i = 0; i < p.count; i++) {
    const k = 1 + 0.16 * Math.sin(p.getX(i) * 2.1 + p.getY(i) * 1.7 + p.getZ(i) * 2.9);
    p.setXYZ(i, p.getX(i) * k, p.getY(i) * k * 0.85, p.getZ(i) * k);
  }
  g.computeVertexNormals();
  return paint(g.translate(x, y, z), 0x567a30, 0.6);
};
/** Shapes for each of the two kinds, close by and far away. */
const shapes = (): BufferGeometry[][] => [
  [mergeGeometries([trunk(6, 0.7),
    ...[[5.2, 9, 8], [4.1, 8, 13], [2.8, 7, 18]].map(([r, h, y]) => paint(new ConeGeometry(r, h, 8, 1, false).translate(0, y!, 0), 0x2f5230, 0.55))]),
  paint(new ConeGeometry(4.6, 18, 5, 1, true).translate(0, 12, 0), 0x2a4a2b, 0.5)],
  [mergeGeometries([trunk(7, 0.9), lump(4.6, 0, 10, 0), lump(3.1, 3, 8, 1.2), lump(2.9, -2.4, 8.4, -2)]),
    paint(new IcosahedronGeometry(5.4, 0).translate(0, 9, 0), 0x4b6d2c, 0.55)],
];

/** Woods along the coasts, where a ship can see single trees. */
export class Forest {
  readonly group = new Group();
  /** Share of the trees drawn. */
  density = 1;
  private readonly meshes: InstancedMesh[][];
  private trees = new Float32Array(0); // x, y, z, size, turn, kind, shade
  private seen: { x: number; z: number; density: number } | null = null;

  constructor(private readonly land: Land) {
    const material = outdoors(new MeshLambertMaterial({ vertexColors: true }), { key: 'plain' });
    this.meshes = shapes().map((kind) => kind.map((g, far) => {
      const mesh = new InstancedMesh(g, material, far ? PLANTED : 2600);
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      mesh.setColorAt(0, new Color(1, 1, 1));
      mesh.instanceColor!.setUsage(DynamicDrawUsage);
      mesh.frustumCulled = false;
      this.group.add(mesh);
      return mesh;
    }));
    this.plant();
  }

  plant(): void {
    const rng = new Rng(21);
    const { islands } = this.land;
    // Large islands have longer coasts to cover.
    const weights = islands.map((i) => i.rx + i.rz);
    const total = weights.reduce((a, b) => a + b, 0);
    const out: number[] = [];
    for (let n = 0; n < TRIES && out.length < PLANTED * 7; n++) {
      let pick = rng.next() * total;
      const island = islands[Math.max(0, weights.findIndex((w) => (pick -= w) < 0))]!;
      const a = rng.range(0, 2 * Math.PI);
      const inward = rng.range(0.5, 1.1);
      const x = island.x + Math.cos(a) * island.rx * inward;
      const z = island.z + Math.sin(a) * island.rz * inward;
      const shore = -this.land.shoreDistance(x, z);
      const grove = Math.sin(x / 210 + Math.sin(z / 170)) + Math.sin(z / 260 + Math.sin(x / 140));
      if (shore < 80 || shore > 1000 || rng.next() > 0.35 + 0.5 * grove) continue;
      if (this.land.ports.some((p) => Math.hypot(x - p.quay.x, z - p.quay.z) < 460)) continue;
      const y = groundHeight(this.land, x, z);
      if (y < 6 || y > 240) continue;
      if (Math.hypot(groundHeight(this.land, x + 8, z) - y, groundHeight(this.land, x, z + 8) - y) > 6.5) continue; // too steep
      const kind = rng.next() < 0.25 + 0.5 * Math.min(1, y / 90) ? 0 : 1;
      out.push(x, y - 1, z, rng.range(0.65, 1.35), rng.range(0, 6.3), kind, rng.range(0.75, 1.2));
    }
    this.trees = Float32Array.from(out);
    this.seen = null;
  }

  update(eye: Vector3): void {
    if (this.seen && this.seen.density === this.density && Math.hypot(eye.x - this.seen.x, eye.z - this.seen.z) < STEP) return;
    this.seen = { x: eye.x, z: eye.z, density: this.density };
    const counts = this.meshes.map((k) => k.map(() => 0));
    const { trees } = this;
    const limit = trees.length * this.density;
    for (let o = 0; o < limit; o += 7) {
      const away = Math.hypot(trees[o]! - eye.x, trees[o + 2]! - eye.z);
      if (away > FAR) continue;
      const kind = trees[o + 5]!;
      let far = away > NEAR ? 1 : 0;
      if (!far && counts[kind]![0]! >= 2600) far = 1;
      const mesh = this.meshes[kind]![far]!;
      const i = counts[kind]![far]!++;
      const s = trees[o + 3]!;
      const c = Math.cos(trees[o + 4]!) * s;
      const d = Math.sin(trees[o + 4]!) * s;
      const tall = s * (0.85 + 0.3 * (trees[o + 6]! - 0.75));
      mesh.instanceMatrix.array.set([c, 0, -d, 0, 0, tall, 0, 0, d, 0, c, 0, trees[o]!, trees[o + 1]!, trees[o + 2]!, 1], i * 16);
      const k = trees[o + 6]!;
      mesh.instanceColor!.array.set([k, k * 0.98, k * 0.9], i * 3);
    }
    this.meshes.forEach((kind, k) => kind.forEach((mesh, f) => {
      mesh.count = counts[k]![f]!;
      mesh.visible = mesh.count > 0;
      mesh.instanceMatrix.needsUpdate = true;
      mesh.instanceColor!.needsUpdate = true;
    }));
  }
}
