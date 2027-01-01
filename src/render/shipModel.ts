import {
  BoxGeometry, BufferAttribute, BufferGeometry, Color, CylinderGeometry, Group, Matrix4, Mesh, MeshStandardMaterial,
} from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { Rng } from '../sim/math';
import {
  CARGO_SHIP, COASTER, CONTAINER_SHIP, TANKER, WARSHIP, halfBreadth, type ShipSpec,
} from '../sim/shipSpec';

/** Collects coloured shapes and merges them so that a whole ship costs one draw call. */
export class Builder {
  private readonly parts: BufferGeometry[] = [];

  add(geometry: BufferGeometry, color: number, matrix?: Matrix4): this {
    const g = geometry.index ? geometry.toNonIndexed() : geometry;
    if (matrix) g.applyMatrix4(matrix);
    g.deleteAttribute('uv');
    if (!g.attributes.color) {
      const c = new Color(color);
      const n = g.attributes.position!.count;
      const colors = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) colors.set([c.r, c.g, c.b], i * 3);
      g.setAttribute('color', new BufferAttribute(colors, 3));
    }
    this.parts.push(g);
    return this;
  }

  /** Box given by its centre on X and Z, its bottom, and its size. `taper` narrows the top. */
  box(x: number, bottom: number, z: number, sx: number, sy: number, sz: number, color: number, taper = 1): this {
    const g = new BoxGeometry(sx, sy, sz);
    const p = g.attributes.position!;
    for (let i = 0; i < p.count; i++) {
      if (p.getY(i) > 0) p.setXYZ(i, p.getX(i) * taper, p.getY(i), p.getZ(i) * taper);
    }
    g.computeVertexNormals();
    return this.add(g, color, new Matrix4().makeTranslation(x, bottom + sy / 2, z));
  }

  post(x: number, bottom: number, z: number, height: number, r0: number, r1: number, color: number): this {
    return this.add(new CylinderGeometry(r1, r0, height, 10), color,
      new Matrix4().makeTranslation(x, bottom + height / 2, z));
  }

  /** Cylinder lying along the bow direction, starting at x. */
  barrel(x: number, y: number, z: number, len: number, r: number, color: number): this {
    const m = new Matrix4().makeRotationZ(-Math.PI / 2).setPosition(x + len / 2, y, z);
    return this.add(new CylinderGeometry(r * 0.8, r, len, 10), color, m);
  }

  build(): Mesh {
    const mesh = new Mesh(mergeGeometries(this.parts), new MeshStandardMaterial({
      vertexColors: true, roughness: 0.72, metalness: 0.1,
    }));
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  }
}

/** Hull skin wrapped around the same outline the simulation floats. */
function hull(spec: ShipSpec, side: number, deck: number, flare: number, sheer: number): BufferGeometry {
  const stations = 40;
  const top = spec.freeboard;
  const rows = [-spec.draft, -spec.draft * 0.75, -0.2, 0.7, top * 0.5, top];
  const red = new Color(0x6e2420);
  const black = new Color(0x15181b);
  const paint = new Color(side);
  const rowColor = [red, red, red, black, paint, paint];
  const positions: number[] = [];
  const colors: number[] = [];

  const point = (i: number, row: number, sign: number): [number, number, number] => {
    const s = -1 + (2 * i) / stations;
    const y = rows[row]!;
    const bow = Math.max(0, (s - 0.3) / 0.7);
    const above = Math.max(0, y / top);
    // The stem rakes forward above water; flare widens the bow towards the deck.
    const x = (s * spec.length) / 2 + bow ** 4 * above * 5 - bow ** 6 * (y < -1 ? 3 : 0);
    let half = halfBreadth(spec, (s * spec.length) / 2);
    half += flare * above * 4 * bow * (1 - bow) * (spec.beam / 2);
    if (row === 0) half *= 0.72;
    return [x, y + (row === rows.length - 1 ? sheer * bow ** 2 : 0), sign * half];
  };
  const quad = (a: number[], b: number[], c: number[], d: number[], ca: Color, cb: Color, flip: boolean): void => {
    const order: [number[], Color][] = flip
      ? [[a, ca], [c, cb], [b, ca], [b, ca], [c, cb], [d, cb]]
      : [[a, ca], [b, ca], [c, cb], [b, ca], [d, cb], [c, cb]];
    for (const [p, col] of order) { positions.push(...p); colors.push(col.r, col.g, col.b); }
  };

  for (let i = 0; i < stations; i++) {
    for (let r = 0; r < rows.length - 1; r++) {
      // Hard paint lines: one colour per band.
      const c = rowColor[r + 1]!;
      for (const sign of [1, -1]) {
        quad(point(i, r, sign), point(i + 1, r, sign), point(i, r + 1, sign), point(i + 1, r + 1, sign), c, c, sign < 0);
      }
    }
    const deckColor = new Color(deck);
    const r = rows.length - 1;
    quad(point(i, r, 1), point(i + 1, r, 1), point(i, r, -1), point(i + 1, r, -1), deckColor, deckColor, false);
    quad(point(i, 0, 1), point(i + 1, 0, 1), point(i, 0, -1), point(i + 1, 0, -1), red, red, true);
  }
  for (let r = 0; r < rows.length - 1; r++) {
    const c = rowColor[r + 1]!;
    quad(point(0, r, -1), point(0, r, 1), point(0, r + 1, -1), point(0, r + 1, 1), c, c, false);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  g.setAttribute('color', new BufferAttribute(new Float32Array(colors), 3));
  // Shared points give smooth curves; paint colours differ, so deck and boot lines stay crisp.
  const smooth = mergeVertices(g, 0.001);
  smooth.computeVertexNormals();
  return smooth;
}

export interface ShipModel {
  /** Design-space group: origin amidships on the waterline. */
  root: Group;
  turret: Group | null;
  barrel: Group | null;
  /** Top of the funnel, design space. */
  funnel: [number, number, number];
}

const GREY = 0x7d8890;
const LIGHT = 0x97a1a8;
const DARK = 0x3a4147;
const GLASS = 0x10202c;
const WHITE = 0xd9dcd8;
const CONTAINERS = [0xa63d2f, 0x2f6f9f, 0xc98a2b, 0x3f7d57, 0xb9bdbb, 0x7b4a8c, 0x2c4a63];

function buildWarship(spec: ShipSpec): ShipModel {
  const gun = spec.gun!;
  const d = spec.freeboard;
  const b = new Builder();
  b.add(hull(spec, GREY, 0x50585e, 0.35, 2.2), 0);
  // Bridge block
  b.box(11, d, 0, 38, 6, 14, GREY, 0.94).box(13, d + 6, 0, 26, 5, 12, LIGHT, 0.9)
    .box(16, d + 10.6, 0, 14, 2.8, 11.4, LIGHT, 0.92).box(16.3, d + 11.4, 0, 14, 1.1, 11.7, GLASS, 0.95);
  for (const z of [-5.2, 5.2]) b.box(19, d + 7, z, 5, 4, 1.2, DARK);
  // Mast, radars
  b.post(5, d + 11, 0, 17, 1.2, 0.35, GREY).box(5, d + 20, 0, 0.6, 0.5, 9, DARK).box(5, d + 24, 0, 0.5, 0.4, 5, DARK)
    .post(5, d + 27, 0, 3, 0.15, 0.05, DARK).box(9, d + 14, 0, 1, 2.5, 5, DARK);
  // Funnels and after deckhouse
  b.box(-4, d, 0, 10, 10, 8, GREY, 0.75).box(-4, d + 9.8, 0, 7, 1, 5.6, DARK)
    .box(-29, d, 0, 31, 5, 12, GREY, 0.95).box(-23, d + 5, 0, 10, 6, 7, GREY, 0.75).box(-23, d + 10.8, 0, 7, 1, 5, DARK)
    .post(-37, d + 5, 0, 3.5, 1.4, 1.1, LIGHT).post(-37, d + 8, 0, 2.6, 1, 0.7, 0xc8ced2);
  // Vertical launch cells, forward and aft
  for (const x0 of [33, -41]) {
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
      b.box(x0 + i * 2, x0 > 0 ? d : d + 5, (j - 1.5) * 1.9, 1.6, 0.35, 1.5, DARK);
    }
  }
  // Helicopter deck, boats, rails
  b.box(-60, d, 0, 22, 0.12, 13, 0x43494e).box(-60, d + 0.1, 0, 0.5, 0.1, 9, 0xd8dcdf).box(-60, d + 0.1, 0, 9, 0.1, 0.5, 0xd8dcdf);
  for (const z of [-7.4, 7.4]) b.box(-10, d + 1, z, 7, 1.5, 2, 0xb5651d, 0.8);
  b.post(70, d + 1.6, 0, 3, 0.12, 0.06, DARK).post(-73, d, 0, 4, 0.12, 0.06, DARK);
  b.post(gun.pivot.x, d, 0, gun.pivot.y - d - 1.1, 3, 2.8, GREY);

  const root = new Group();
  root.add(b.build());

  const turret = new Group();
  turret.position.set(gun.pivot.x, gun.pivot.y, gun.pivot.z);
  turret.add(new Builder().box(-0.6, -1.2, 0, 7, 3, 4.8, LIGHT, 0.72).build());
  const barrel = new Group();
  barrel.add(new Builder().barrel(0, 0, 0, gun.barrelLength, 0.24, DARK).barrel(1.5, 0, 0, 2, 0.42, GREY).build());
  turret.add(barrel);
  root.add(turret);
  return { root, turret, barrel, funnel: [-4, d + 11, 0] };
}

function buildFreighter(spec: ShipSpec): ShipModel {
  const d = spec.freeboard;
  const b = new Builder();
  const rng = new Rng(4);
  b.add(hull(spec, 0x1f4e6b, 0x7a3b2e, 0.12, 2), 0);
  // Accommodation block aft
  b.box(-71, d, 0, 18, 15, 24, WHITE, 0.97).box(-69, d + 15, 0, 12, 3.5, 27, WHITE).box(-68.8, d + 16, 0, 12, 1.5, 27.3, GLASS);
  for (let i = 0; i < 4; i++) b.box(-62.1, d + 2 + i * 3.2, 0, 0.3, 1, 20, GLASS);
  b.box(-80, d, 0, 8, 17, 8, 0x1f4e6b, 0.85).box(-80, d + 14, 0, 7.6, 1.6, 7.6, 0xe0a030, 0.95)
    .post(-68, d + 18.5, 0, 8, 0.5, 0.2, WHITE).box(-68, d + 24, 0, 0.5, 0.5, 6, DARK);
  for (const z of [-13, 13]) b.box(-71, d + 7, z, 8, 2, 2, 0xe06a1f, 0.8);
  // Containers
  for (let bay = 0; bay < 9; bay++) {
    const x = -49.5 + bay * 13.3;
    const across = halfBreadth(spec, x + 6) > 13 ? 9 : 7;
    for (let row = 0; row < across; row++) {
      const tiers = 2 + Math.floor(rng.next() * 2.4);
      for (let t = 0; t < tiers; t++) {
        b.box(x, d + 0.9 + t * 2.65, (row - (across - 1) / 2) * 2.62, 12.2, 2.55, 2.45,
          CONTAINERS[Math.floor(rng.next() * CONTAINERS.length)]!);
      }
    }
  }
  for (const x of [-42.8, -2.9, 37]) for (const z of [-12.4, 12.4]) b.post(x, d, z, 9, 0.4, 0.4, 0xe0a030);
  b.box(74, d + 1, 0, 6, 2, 8, WHITE, 0.9).post(78, d + 1, 0, 10, 0.4, 0.2, WHITE);
  const root = new Group();
  root.add(b.build());
  return { root, turret: null, barrel: null, funnel: [-80, d + 17.5, 0] };
}

/** Crew block with a glazed bridge, funnel behind it. Returns the funnel top. */
function bridge(
  b: Builder, d: number, x: number, length: number, height: number, width: number, hullColor: number,
): [number, number, number] {
  b.box(x, d, 0, length, height, width, WHITE, 0.97)
    .box(x + 1, d + height, 0, length * 0.7, 3.4, width * 1.12, WHITE)
    .box(x + 1.2, d + height + 1, 0, length * 0.7, 1.4, width * 1.13, GLASS);
  for (let y = 2; y < height - 1.5; y += 3.2) b.box(x + length / 2, d + y, 0, 0.3, 1, width * 0.82, GLASS);
  b.post(x + 1, d + height + 3.4, 0, 7, 0.4, 0.15, WHITE).box(x + 1, d + height + 8, 0, 0.4, 0.4, width * 0.25, DARK);
  const fx = x - length / 2 - 2.5;
  const fh = height * 1.1;
  b.box(fx, d, 0, 5, fh, width * 0.3, hullColor, 0.85).box(fx, d + fh - 2.5, 0, 4.7, 1.4, width * 0.28, 0xe0a030, 0.95);
  return [fx, d + fh + 1, 0];
}

const plain = (b: Builder, funnel: [number, number, number]): ShipModel => {
  const root = new Group();
  root.add(b.build());
  return { root, turret: null, barrel: null, funnel };
};

function buildCoaster(spec: ShipSpec): ShipModel {
  const d = spec.freeboard;
  const b = new Builder();
  const green = 0x2f5d46;
  b.add(hull(spec, green, 0x6e4a35, 0.15, 1.6), 0);
  const funnel = bridge(b, d, -33, 8, 8.5, 11.5, green);
  for (let i = 0; i < 3; i++) b.box(-14 + i * 18, d, 0, 15.5, 1.8, 10, 0x8a8f86, 0.96).box(-14 + i * 18, d + 1.8, 0, 15, 0.5, 9.4, 0x5f665e);
  for (const x of [-4.8, 13.2]) b.post(x, d, 4, 9, 0.5, 0.35, 0xe0a030).barrel(x, d + 9, 4, 11, 0.3, 0xe0a030);
  b.post(39, d + 1, 0, 6, 0.25, 0.12, WHITE).box(36, d + 0.8, 0, 3, 1.4, 4, WHITE, 0.9);
  return plain(b, funnel);
}

function buildTanker(spec: ShipSpec): ShipModel {
  const d = spec.freeboard;
  const b = new Builder();
  const side = 0x3b2f38;
  b.add(hull(spec, side, 0x7d3d31, 0.08, 2), 0);
  const funnel = bridge(b, d, -87, 15, 17, 27, side);
  // Pipes along the deck, manifolds amidships, tank hatches
  for (const z of [-2.4, -0.8, 0.8, 2.4]) b.barrel(-74, d + 1.6, z, 150, 0.45, 0xa9b0ae);
  for (let x = -70; x < 76; x += 14) b.box(x, d, 0, 1, 1.5, 7, 0x6a7270);
  for (const x of [-4, 0, 4]) b.box(x, d + 1.3, 0, 0.9, 0.9, 30, 0xa9b0ae);
  for (let x = -62; x < 70; x += 18) for (const z of [-9, 9]) b.post(x, d, z, 1.3, 1.5, 1.5, 0xb9683f);
  for (const z of [-8, 8]) b.post(0, d, z, 11, 0.6, 0.4, 0xe0a030).barrel(0, d + 11, z, 9, 0.35, 0xe0a030);
  b.post(92, d + 1.5, 0, 9, 0.4, 0.2, WHITE);
  return plain(b, funnel);
}

function buildContainerShip(spec: ShipSpec): ShipModel {
  const d = spec.freeboard;
  const b = new Builder();
  const rng = new Rng(9);
  const side = 0x27333b;
  b.add(hull(spec, side, 0x69402f, 0.25, 3), 0);
  const funnel = bridge(b, d, -78, 12, 29, 30, side);
  const stack = (x: number, highest: number): void => {
    const across = Math.min(13, 2 * Math.floor((halfBreadth(spec, x + 6) - 1.3) / 2.62) + 1);
    // Whole tiers as one block each row keep the triangle count down.
    for (let row = 0; row < across; row++) {
      const tiers = highest - Math.floor(rng.next() * 2);
      for (let t = 0; t < tiers; t++) {
        b.box(x, d + 0.9 + t * 2.65, (row - (across - 1) / 2) * 2.62, 12.2, 2.55, 2.45,
          CONTAINERS[Math.floor(rng.next() * CONTAINERS.length)]!);
      }
    }
  };
  for (let i = 0; i < 2; i++) stack(-112 + i * 13.4, 5);
  for (let i = 0; i < 12; i++) stack(-60 + i * 13.4, i > 9 ? 4 : 6);
  b.post(118, d + 2.5, 0, 12, 0.5, 0.2, WHITE);
  return plain(b, funnel);
}

const BUILDERS = new Map<ShipSpec, (spec: ShipSpec) => ShipModel>([
  [WARSHIP, buildWarship], [CARGO_SHIP, buildFreighter], [COASTER, buildCoaster],
  [TANKER, buildTanker], [CONTAINER_SHIP, buildContainerShip],
]);

export function buildShip(spec: ShipSpec): ShipModel {
  const build = BUILDERS.get(spec);
  if (!build) throw new Error(`No model for ${spec.name}`);
  return build(spec);
}
