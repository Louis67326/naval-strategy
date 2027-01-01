import {
  BoxGeometry, BufferAttribute, BufferGeometry, Color, CylinderGeometry, Group, Matrix4, Mesh, MeshStandardMaterial,
} from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { Rng } from '../sim/math';
import { halfBreadth, type ShipSpec } from '../sim/shipSpec';

/** Collects coloured shapes and merges them so that a whole ship costs one draw call. */
class Builder {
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

export function buildWarship(spec: ShipSpec): ShipModel {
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

export function buildCargoShip(spec: ShipSpec): ShipModel {
  const d = spec.freeboard;
  const b = new Builder();
  const rng = new Rng(4);
  const white = 0xd9dcd8;
  b.add(hull(spec, 0x1f4e6b, 0x7a3b2e, 0.12, 2), 0);
  // Accommodation block aft
  b.box(-71, d, 0, 18, 15, 24, white, 0.97).box(-69, d + 15, 0, 12, 3.5, 27, white).box(-68.8, d + 16, 0, 12, 1.5, 27.3, GLASS);
  for (let i = 0; i < 4; i++) b.box(-62.1, d + 2 + i * 3.2, 0, 0.3, 1, 20, GLASS);
  b.box(-80, d, 0, 8, 17, 8, 0x1f4e6b, 0.85).box(-80, d + 14, 0, 7.6, 1.6, 7.6, 0xe0a030, 0.95)
    .post(-68, d + 18.5, 0, 8, 0.5, 0.2, white).box(-68, d + 24, 0, 0.5, 0.5, 6, DARK);
  for (const z of [-13, 13]) b.box(-71, d + 7, z, 8, 2, 2, 0xe06a1f, 0.8);
  // Containers
  const palette = [0xa63d2f, 0x2f6f9f, 0xc98a2b, 0x3f7d57, 0xb9bdbb, 0x7b4a8c, 0x2c4a63];
  for (let bay = 0; bay < 9; bay++) {
    const x = -49.5 + bay * 13.3;
    const across = halfBreadth(spec, x + 6) > 13 ? 9 : 7;
    for (let row = 0; row < across; row++) {
      const tiers = 2 + Math.floor(rng.next() * 2.4);
      for (let t = 0; t < tiers; t++) {
        b.box(x, d + 0.9 + t * 2.65, (row - (across - 1) / 2) * 2.62, 12.2, 2.55, 2.45,
          palette[Math.floor(rng.next() * palette.length)]!);
      }
    }
  }
  for (const x of [-42.8, -2.9, 37]) for (const z of [-12.4, 12.4]) b.post(x, d, z, 9, 0.4, 0.4, 0xe0a030);
  b.box(74, d + 1, 0, 6, 2, 8, white, 0.9).post(78, d + 1, 0, 10, 0.4, 0.2, white);
  const root = new Group();
  root.add(b.build());
  return { root, turret: null, barrel: null, funnel: [-80, d + 17.5, 0] };
}
