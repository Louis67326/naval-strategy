import {
  BoxGeometry, BufferAttribute, BufferGeometry, Color, CylinderGeometry, Group, LatheGeometry, Matrix4, Mesh, SphereGeometry, Vector2,
} from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { Rng } from '../sim/math';
import { GLAZED, LAMP, PLAIN, modelMaterial } from './material';
import {
  CARGO_SHIP, COASTER, CONTAINER_SHIP, FRIGATE, PATROL_SHIP, SUBMARINE, TANKER, WARSHIP, halfBreadth, type ShipSpec,
} from '../sim/shipSpec';

/** Collects coloured shapes and merges them so that a whole ship costs one draw call. */
export class Builder {
  private readonly parts: BufferGeometry[] = [];
  /** What the next parts are: see material.ts. Dark glass is always glazed. */
  glow: number = PLAIN;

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
    const count = g.attributes.position!.count;
    g.setAttribute('glow', new BufferAttribute(new Float32Array(count).fill(color === GLASS ? GLAZED : this.glow), 1));
    this.parts.push(g);
    return this;
  }

  lamp(x: number, y: number, z: number, r: number, color: number): this {
    const was = this.glow;
    this.glow = LAMP;
    this.add(new SphereGeometry(r, 6, 4), color, new Matrix4().makeTranslation(x, y, z));
    this.glow = was;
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
    const mesh = new Mesh(mergeGeometries(this.parts), modelMaterial());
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
  /** One per gun, in the order of the ship's design. */
  turrets: { mount: Group; barrel: Group }[];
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
  // The after gun stands on the deckhouse.
  return plain(b, [-4, d + 11, 0], spec);
}

/** Gunhouse and barrel sized to the calibre, on a fixed ring. */
function addTurrets(root: Group, spec: ShipSpec): ShipModel['turrets'] {
  return (spec.guns ?? []).map((gun) => {
    const k = gun.calibre / 127;
    const mount = new Group();
    mount.position.set(gun.pivot.x, gun.pivot.y, gun.pivot.z);
    mount.add(new Builder().box(-0.6 * k, -1.2 * k, 0, 7 * k, 3 * k, 4.8 * k, LIGHT, 0.72)
      .post(0, -2.8 * k, 0, 1.8 * k, 3 * k, 2.8 * k, GREY).build());
    const barrel = new Group();
    barrel.add(new Builder().barrel(0, 0, 0, gun.barrelLength, 0.24 * k, DARK)
      .barrel(1.5 * k, 0, 0, 2 * k, 0.42 * k, GREY).build());
    mount.add(barrel);
    root.add(mount);
    return { mount, barrel };
  });
}

function buildFrigate(spec: ShipSpec): ShipModel {
  const d = spec.freeboard;
  const b = new Builder();
  b.add(hull(spec, 0x8b969d, 0x50585e, 0.35, 2), 0);
  b.box(11, d, 0, 30, 5.5, 12.5, GREY, 0.93).box(13, d + 5.5, 0, 20, 4.6, 10.6, LIGHT, 0.9)
    .box(15, d + 9.6, 0, 11, 2.6, 10, LIGHT, 0.92).box(15.3, d + 10.3, 0, 11, 1.1, 10.3, GLASS, 0.95)
    .post(6, d + 10, 0, 13, 1.6, 0.5, GREY).post(6, d + 21, 0, 3, 1.6, 1.6, LIGHT).box(6, d + 17, 0, 0.5, 0.4, 7, DARK)
    .box(-22, d, 0, 28, 6, 11.5, GREY, 0.95).box(-14, d + 6, 0, 8, 5, 6, GREY, 0.75).box(-14, d + 10.8, 0, 5.6, 0.9, 4.2, DARK)
    .box(-48, d, 0, 20, 0.12, 11, 0x43494e).box(-48, d + 0.1, 0, 0.5, 0.1, 8, 0xd8dcdf).box(-48, d + 0.1, 0, 8, 0.1, 0.5, 0xd8dcdf);
  for (let i = 0; i < 4; i++) for (const z of [-1.2, 1.2]) b.box(29 + i * 1.9, d, z, 1.5, 0.35, 1.5, DARK);
  for (const z of [-6.2, 6.2]) b.box(-3, d + 1, z, 6, 1.4, 1.8, 0xb5651d, 0.8);
  return plain(b, [-14, d + 12, 0], spec);
}

function buildSubmarine(spec: ShipSpec): ShipModel {
  const b = new Builder();
  const black = 0x262b2f;
  const r = spec.beam / 2;
  const middle = spec.freeboard - r;
  // A round body, blunt at the bow and drawn out to a point at the stern.
  const profile = Array.from({ length: 33 }, (_, i) => {
    const s = -1 + i / 16;
    const wide = s > 0.6 ? Math.sqrt(Math.max(0, 1 - ((s - 0.6) / 0.4) ** 2)) : s < -0.3 ? 1 - ((-0.3 - s) / 0.7) ** 2 * 0.94 : 1;
    return new Vector2(Math.max(0.02, r * wide), (s * spec.length) / 2);
  });
  b.add(new LatheGeometry(profile, 24), black, new Matrix4().makeRotationZ(-Math.PI / 2).setPosition(0, middle, 0));
  b.box(7, spec.freeboard - 0.5, 0, 11, 6, 2.6, black, 0.88).box(9, spec.freeboard + 3.2, 0, 2.4, 0.4, 9, black)
    .post(8, spec.freeboard + 5.4, 0, 3.4, 0.18, 0.12, GREY).post(6, spec.freeboard + 5.4, 0.3, 2.2, 0.25, 0.2, GREY)
    .box(-31, middle - 4.5, 0, 4, 9, 0.6, black, 0.8).box(-31, middle - 0.3, 0, 4, 0.6, 11, black, 0.9)
    .box(-4, spec.freeboard - 0.15, 0, 44, 0.25, 2, 0x1b1f22);
  return plain(b, [6, spec.freeboard + 6, 0], spec);
}

function buildPatrolShip(spec: ShipSpec): ShipModel {
  const d = spec.freeboard;
  const b = new Builder();
  b.add(hull(spec, 0x98a3a8, 0x565e63, 0.35, 1.6), 0);
  b.box(-1, d, 0, 30, 4, 10, LIGHT, 0.94).box(4, d + 4, 0, 13, 3, 8.4, LIGHT, 0.92).box(4.3, d + 4.9, 0, 13, 1.1, 8.7, GLASS, 0.94)
    .post(-1, d + 7, 0, 9, 0.9, 0.3, GREY).box(-1, d + 12, 0, 0.4, 0.4, 5, DARK)
    .box(-11, d + 4, 0, 5, 3.4, 4.4, GREY, 0.8).box(-11, d + 7.2, 0, 3.8, 0.7, 3.4, DARK)
    .box(-29, d, 0, 12, 1, 6, 0xb5651d, 0.8);
  return plain(b, [-11, d + 8, 0], spec);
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
  return plain(b, [-80, d + 17.5, 0], spec);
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

/** Finish a model: one mesh for the ship, plus moving parts. */
function plain(b: Builder, funnel: [number, number, number], spec: ShipSpec): ShipModel {
  const root = new Group();
  // Lights that every ship shows at night: red to port, green to starboard, white aft and aloft.
  const [x, y] = funnel;
  b.post(x, y - 1, 0, 4, 0.14, 0.1, DARK).lamp(x, y + 3, 0, 0.45, 0xfff2d8).lamp(-spec.length * 0.49, spec.freeboard + 1.5, 0, 0.4, 0xfff2d8);
  for (const side of [-1, 1]) b.lamp(spec.length * 0.12, spec.freeboard + 2, side * (spec.beam / 2 + 0.1), 0.4, side < 0 ? 0xff2a1a : 0x1aff5a);
  root.add(b.build());
  return { root, turrets: addTurrets(root, spec), funnel };
}

function buildCoaster(spec: ShipSpec): ShipModel {
  const d = spec.freeboard;
  const b = new Builder();
  const green = 0x2f5d46;
  b.add(hull(spec, green, 0x6e4a35, 0.15, 1.6), 0);
  const funnel = bridge(b, d, -33, 8, 8.5, 11.5, green);
  for (let i = 0; i < 3; i++) b.box(-14 + i * 18, d, 0, 15.5, 1.8, 10, 0x8a8f86, 0.96).box(-14 + i * 18, d + 1.8, 0, 15, 0.5, 9.4, 0x5f665e);
  for (const x of [-4.8, 13.2]) b.post(x, d, 4, 9, 0.5, 0.35, 0xe0a030).barrel(x, d + 9, 4, 11, 0.3, 0xe0a030);
  b.post(39, d + 1, 0, 6, 0.25, 0.12, WHITE).box(36, d + 0.8, 0, 3, 1.4, 4, WHITE, 0.9);
  return plain(b, funnel, spec);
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
  return plain(b, funnel, spec);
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
  return plain(b, funnel, spec);
}

const BUILDERS = new Map<ShipSpec, (spec: ShipSpec) => ShipModel>([
  [WARSHIP, buildWarship], [CARGO_SHIP, buildFreighter], [COASTER, buildCoaster],
  [TANKER, buildTanker], [FRIGATE, buildFrigate], [PATROL_SHIP, buildPatrolShip], [SUBMARINE, buildSubmarine], [CONTAINER_SHIP, buildContainerShip],
]);

export function buildShip(spec: ShipSpec): ShipModel {
  const build = BUILDERS.get(spec);
  if (!build) throw new Error(`No model for ${spec.name}`);
  return build(spec);
}
