import {
  BufferAttribute, Color, ConeGeometry, CylinderGeometry, DynamicDrawUsage, Group, IcosahedronGeometry, InstancedMesh, Matrix4, MeshLambertMaterial, PlaneGeometry,
  Quaternion, Vector3, type BufferGeometry,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Land } from '../sim/land';
import { Rng } from '../sim/math';
import { STYLES, house, shed } from './buildings';
import { Builder } from './builder';
import { landUse } from './landUse';
import { modelMaterial, newWear, outdoors } from './material';
import { groundHeight } from './terrain';

/** Trees are planted square by square as the viewer comes near. */
const SQUARE = 250;
/** At most one tree for every so many metres each way. */
const SPACING = 15.5;
const PLANTED = 16000;
/** Each tree has three shapes, for these distances in metres. */
const NEAR = 380;
const MIDDLE = 1500;
const FAR = 7500;
/** Beyond this distance one tree in four is drawn, and larger. */
const THIN = 2300;
/** Squares planted in one frame. */
const PACE = 2;
const MOST = [700, 4500, PLANTED] as const;
/** Trees are sorted out again after moving this far. */
const STEP = 90;
const FARMS = 60;
const FARM_SEEN = 4200;

const FIR = 0;
const BROAD = 1;
const PALM = 2;
const BUSH = 3;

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
const trunk = (height: number, r: number, sides = 5): BufferGeometry => paint(new CylinderGeometry(r * 0.7, r, height, sides, 1, true).translate(0, height / 2, 0), 0x4a3a2a);
const lump = (r: number, x: number, y: number, z: number, fine = 1, colour = 0x567a30): BufferGeometry => {
  const g = new IcosahedronGeometry(r, fine);
  const p = g.attributes.position!;
  for (let i = 0; i < p.count; i++) {
    const k = 1 + 0.16 * Math.sin(p.getX(i) * 2.1 + p.getY(i) * 1.7 + p.getZ(i) * 2.9);
    p.setXYZ(i, p.getX(i) * k, p.getY(i) * k * 0.85, p.getZ(i) * k);
  }
  g.computeVertexNormals();
  return paint(g.translate(x, y, z), colour, 0.6);
};
const skirt = (r: number, h: number, y: number, sides: number): BufferGeometry => paint(new ConeGeometry(r, h, sides, 1, false).translate(0, y, 0), 0x2f5230, 0.55);
/** One leaf of a palm, drooping outwards. */
function frond(turn: number, rise: number): BufferGeometry {
  const g = new PlaneGeometry(5.6, 2, 4, 1).rotateX(-Math.PI / 2).translate(2.8, 0, 0);
  const p = g.attributes.position!;
  for (let i = 0; i < p.count; i++) {
    const t = p.getX(i) / 5.6;
    p.setXYZ(i, p.getX(i) * (1 - 0.15 * t), rise * t - 3.1 * t * t + 9.6, p.getZ(i) * (1.15 - t));
  }
  g.computeVertexNormals();
  const both = mergeGeometries([g.toNonIndexed(), g.toNonIndexed()]);
  // The second copy is turned over, so that the leaf can be seen from below.
  const n = both.attributes.position!.count;
  for (let i = n / 2; i < n; i += 3) for (const name of ['position', 'normal', 'uv']) {
    const a = both.attributes[name]!;
    const q = [a.getX(i + 1), a.getY(i + 1), a.getX(i + 2), a.getY(i + 2)] as const;
    const z = a.itemSize > 2 ? [a.getZ(i + 1), a.getZ(i + 2)] : null;
    a.setXY(i + 1, q[2], q[3]); a.setXY(i + 2, q[0], q[1]);
    if (z) { a.setZ(i + 1, z[1]!); a.setZ(i + 2, z[0]!); }
  }
  return paint(both.rotateY(turn), 0x5f8a34, 0.35);
}
const ring = (n: number, rise: number, from = 0): BufferGeometry[] => Array.from({ length: n }, (_, i) => frond((i / n) * 6.283 + from, rise + 0.5 * (i % 2)));

/** Shapes for each kind: close by, further off and far away. */
const shapes = (): BufferGeometry[][] => [
  [mergeGeometries([trunk(6, 0.7), ...[[5.4, 6.5, 6.4], [4.7, 6.2, 10], [3.9, 5.8, 13.4], [3, 5.2, 16.6], [1.9, 4.6, 19.6]].map(([r, h, y]) => skirt(r!, h!, y!, 9))]),
    mergeGeometries([trunk(5, 0.7, 3), skirt(5, 9, 8, 6), skirt(3.5, 10, 16, 5)]),
    paint(new ConeGeometry(4.6, 18, 5, 1, true).translate(0, 12, 0), 0x2a4a2b, 0.5)],
  [mergeGeometries([trunk(7, 0.9), lump(4.4, 0, 10.4, 0), lump(3.1, 3, 8.2, 1.2), lump(2.9, -2.4, 8.4, -2), lump(2.6, -0.6, 8.2, 3)]),
    mergeGeometries([trunk(7, 0.9, 3), lump(4.7, 0, 10, 0, 0), lump(3.4, 2.4, 8.2, 1, 0), lump(3.2, -2.4, 8.4, -1, 0)]),
    paint(new IcosahedronGeometry(5.4, 0).translate(0, 9, 0), 0x4b6d2c, 0.55)],
  [mergeGeometries([paint(new CylinderGeometry(0.28, 0.42, 9.8, 6, 1, true).translate(0, 4.9, 0), 0x7a6248), ...ring(9, 1.6), ...ring(5, 3.1, 0.4)]),
    mergeGeometries([paint(new CylinderGeometry(0.28, 0.42, 9.8, 3, 1, true).translate(0, 4.9, 0), 0x7a6248), ...ring(6, 2)]),
    mergeGeometries([paint(new CylinderGeometry(0.3, 0.45, 9.5, 3, 1, true).translate(0, 4.7, 0), 0x7a6248), paint(new ConeGeometry(4, 2.4, 5, 1, true).translate(0, 9, 0), 0x54792f, 0.4)])],
  [mergeGeometries([lump(1.9, 0, 1.2, 0, 1, 0x4f6a2e), lump(1.4, 1.6, 0.8, 0.7, 1, 0x5b7433), lump(1.3, -1.2, 0.8, -1, 1, 0x48622b)]),
    mergeGeometries([lump(2, 0, 1.2, 0, 0, 0x4f6a2e), lump(1.5, 1.6, 0.8, 0.6, 0, 0x5b7433)]),
    paint(new ConeGeometry(2.4, 3, 4, 1, true).translate(0, 1.5, 0), 0x48622b, 0.5)],
];

/** Farmhouse with a barn and a yard, standing round its own origin. */
function farmstead(): BufferGeometry {
  const b = new Builder(true);
  const rng = new Rng(5);
  b.turned(0, 0, 0, 0, () => house(b, rng, { ...STYLES[0]!, roofs: [0x7a4534] }, 13, 8.5, 2));
  b.turned(-19, 0, 9, Math.PI / 2, () => shed(b, rng, 11, 20, 5));
  b.post(-26, -2, -6, 13, 2.4, 2.4, 0xb9c0bd).post(-26, 11, -6, 1.6, 2.5, 0.3, 0x8f979a);
  return b.geometry();
}

/** Trees as x, y, z, size, turn, kind and shade, and perhaps a farm. */
interface Square { x: number; z: number; trees: Float32Array; farm: { x: number; y: number; z: number; turn: number } | null }
export interface Tree { x: number; z: number; size: number }

/** Woods, trees in towns and along fields, and the farms between them. */
export class Forest {
  readonly group = new Group();
  /** Share of the trees drawn. */
  density = 1;
  private readonly meshes: InstancedMesh[][];
  private readonly farms: InstancedMesh;
  private readonly squares = new Map<string, Square>();
  private towns: readonly Tree[] = [];
  private seen: { x: number; z: number; density: number } | null = null;
  private waiting: [number, number][] = [];

  constructor(private readonly land: Land) {
    const material = outdoors(new MeshLambertMaterial({ vertexColors: true }), { key: 'plain' });
    this.meshes = shapes().map((kind) => kind.map((g, far) => {
      const mesh = new InstancedMesh(g, material, MOST[far]!);
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      mesh.setColorAt(0, new Color(1, 1, 1));
      mesh.instanceColor!.setUsage(DynamicDrawUsage);
      mesh.frustumCulled = false;
      this.group.add(mesh);
      return mesh;
    }));
    this.farms = new InstancedMesh(farmstead(), modelMaterial(newWear(0.35)), FARMS);
    this.farms.frustumCulled = false;
    this.group.add(this.farms);
  }

  /** `towns` are the trees that towns have planted themselves. */
  plant(towns: readonly Tree[]): void {
    this.towns = towns;
    this.squares.clear();
    this.seen = null;
  }

  private fill(i: number, j: number): Square {
    const { land } = this;
    const [x0, z0] = [i * SQUARE, j * SQUARE];
    const out: number[] = [];
    const square: Square = { x: x0 + SQUARE / 2, z: z0 + SQUARE / 2, trees: new Float32Array(0), farm: null };
    const rng = new Rng((Math.imul(i, 73856093) ^ Math.imul(j, 19349663)) >>> 0);
    for (const t of this.towns) {
      if (t.x >= x0 && t.z >= z0 && t.x < x0 + SQUARE && t.z < z0 + SQUARE) out.push(t.x, groundHeight(land, t.x, t.z) - 0.3, t.z, t.size, rng.range(0, 6.3), BROAD, rng.range(0.8, 1.15));
    }
    if (-land.shoreDistance(square.x, square.z) > -SQUARE) {
      // What the ground is used for is looked up at a few places and smoothed in between.
      const n = 4;
      const uses = Array.from({ length: (n + 1) ** 2 }, (_, k) => landUse(land, x0 + (k % (n + 1)) * (SQUARE / n), z0 + Math.floor(k / (n + 1)) * (SQUARE / n)));
      const { who } = uses[0]!;
      const per = Math.floor(SQUARE / SPACING);
      for (let k = 0; k < per * per; k++) {
        const u = ((k % per) + rng.next()) / per;
        const v = (Math.floor(k / per) + rng.next()) / per;
        const dice = rng.next();
        const x = x0 + u * SQUARE;
        const z = z0 + v * SQUARE;
        const [a, b] = [Math.min(n - 1, Math.floor(u * n)), Math.min(n - 1, Math.floor(v * n))];
        const [s, t] = [u * n - a, v * n - b];
        const mix = (key: 'wood' | 'farm' | 'town'): number => {
          const o = b * (n + 1) + a;
          return (uses[o]![key] * (1 - s) + uses[o + 1]![key] * s) * (1 - t) + (uses[o + n + 1]![key] * (1 - s) + uses[o + n + 2]![key] * s) * t;
        };
        const farm = mix('farm');
        const palms = who.palm > 0;
        const wood = mix('wood');
        const chance = Math.max(0.8 * wood ** 1.5, farm > 0.4 ? 0.012 : palms ? 0.09 : 0.022 + 0.06 * who.bush);
        if (dice > chance) continue;
        const shore = -land.shoreDistance(x, z);
        if (shore < 28 || mix('town') > 0.1) continue;
        const y = groundHeight(land, x, z);
        if (y < (palms ? 2.4 : 5) || y > 250) continue;
        if (Math.hypot(groundHeight(land, x + 8, z) - y, groundHeight(land, x, z + 8) - y) > 7) continue; // too steep
        if (!square.farm && farm > 0.9 && (i + j) % 2 === 0) { square.farm = { x, y, z, turn: rng.range(0, 6.3) }; continue; }
        const firs = who.fir && who.fir + 0.25 * Math.min(1, y / 150);
        const roll = rng.next();
        const kind = roll < who.bush + (wood < 0.3 ? 0.25 : 0) ? BUSH : palms && y < 45 && rng.next() < who.palm + 0.2 ? PALM : rng.next() < firs ? FIR : BROAD;
        out.push(x, y - (kind === BUSH ? 0.3 : 0.8), z, rng.range(0.55, 1.15), rng.range(0, 6.3), kind, rng.range(0.7, 1.2));
      }
    }
    square.trees = Float32Array.from(out);
    return square;
  }

  /** `all` plants everything in sight at once, which takes a while; otherwise a little in each frame. */
  update(eye: Vector3, all = false): void {
    const still = this.seen && this.seen.density === this.density && Math.hypot(eye.x - this.seen.x, eye.z - this.seen.z) < STEP;
    if (still && !this.waiting.length) return;
    if (!still) {
      this.seen = { x: eye.x, z: eye.z, density: this.density };
      const reach = Math.ceil(FAR / SQUARE);
      const [ci, cj] = [Math.floor(eye.x / SQUARE), Math.floor(eye.z / SQUARE)];
      this.waiting = [];
      for (let j = -reach; j <= reach; j++) for (let i = -reach; i <= reach; i++) {
        if (i * i + j * j <= reach * reach && !this.squares.has(`${ci + i},${cj + j}`)) this.waiting.push([ci + i, cj + j]);
      }
      const away = ([i, j]: [number, number]): number => (i - ci) ** 2 + (j - cj) ** 2;
      this.waiting.sort((a, b) => away(b) - away(a)); // the nearest last, where it is taken from
      if (this.squares.size > 6000) for (const [key, q] of this.squares) if (Math.hypot(q.x - eye.x, q.z - eye.z) > FAR * 1.3) this.squares.delete(key);
    }
    let planted = 0;
    const near = all ? THIN + 500 : 0;
    while (this.waiting.length) {
      const [i, j] = this.waiting.at(-1)!;
      const sea = this.land.shoreDistance((i + 0.5) * SQUARE, (j + 0.5) * SQUARE) > SQUARE;
      if (!sea && planted >= PACE && Math.hypot((i + 0.5) * SQUARE - eye.x, (j + 0.5) * SQUARE - eye.z) > near) break;
      this.waiting.pop();
      if (sea) { this.squares.set(`${i},${j}`, { x: (i + 0.5) * SQUARE, z: (j + 0.5) * SQUARE, trees: new Float32Array(0), farm: null }); continue; }
      this.squares.set(`${i},${j}`, this.fill(i, j));
      planted++;
    }
    // New squares show a few at a time.
    if (still && this.waiting.length && this.waiting.length % 24 > PACE) return;
    this.arrange(eye);
  }

  private arrange(eye: Vector3): void {
    const counts = this.meshes.map((k) => k.map(() => 0));
    const farms: Square['farm'][] = [];
    for (const { x, z, trees, farm } of this.squares.values()) {
      const middle = Math.hypot(x - eye.x, z - eye.z);
      if (middle > FAR) continue;
      if (farm && middle < FARM_SEEN) farms.push(farm);
      for (let o = 0; o < trees.length; o += 7) {
        const order = (o / 7) % 20;
        if (order >= 20 * this.density) continue;
        const away = Math.hypot(trees[o]! - eye.x, trees[o + 2]! - eye.z);
        const kind = trees[o + 5]!;
        if (away > THIN && order % 4) continue;
        let far = away > MIDDLE ? 2 : away > NEAR ? 1 : 0;
        while (far < 2 && counts[kind]![far]! >= MOST[far]!) far++;
        const i = counts[kind]![far]!;
        if (i >= MOST[far]!) continue;
        counts[kind]![far]!++;
        const mesh = this.meshes[kind]![far]!;
        const s = trees[o + 3]! * (away > THIN ? 1.55 : 1);
        const c = Math.cos(trees[o + 4]!) * s;
        const d = Math.sin(trees[o + 4]!) * s;
        const tall = s * (0.85 + 0.3 * (trees[o + 6]! - 0.75));
        mesh.instanceMatrix.array.set([c, 0, -d, 0, 0, tall, 0, 0, d, 0, c, 0, trees[o]!, trees[o + 1]!, trees[o + 2]!, 1], i * 16);
        const k = trees[o + 6]!;
        mesh.instanceColor!.array.set([k, k * 0.98, k * 0.9], i * 3);
      }
    }
    this.meshes.forEach((kind, k) => kind.forEach((mesh, f) => {
      mesh.count = counts[k]![f]!;
      mesh.visible = mesh.count > 0;
      mesh.instanceMatrix.needsUpdate = true;
      mesh.instanceColor!.needsUpdate = true;
    }));
    const m = new Matrix4();
    const up = new Vector3(0, 1, 0);
    farms.slice(0, FARMS).forEach((p, i) => this.farms.setMatrixAt(i, m.compose(new Vector3(p!.x, p!.y, p!.z), new Quaternion().setFromAxisAngle(up, p!.turn), new Vector3(1, 1, 1))));
    this.farms.count = Math.min(FARMS, farms.length);
    this.farms.visible = farms.length > 0;
    this.farms.instanceMatrix.needsUpdate = true;
  }
}
