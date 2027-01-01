import { Group, LatheGeometry, Matrix4, Mesh, Vector2, type BufferGeometry, type MeshStandardMaterial } from 'three';
import { Rng } from '../sim/math';
import {
  CARGO_SHIP, COASTER, CONTAINER_SHIP, FRIGATE, PATROL_SHIP, SUBMARINE, TANKER, WARSHIP, armed, halfBreadth, type ShipSpec,
} from '../sim/shipSpec';
import { Builder, GLASS } from './builder';
import { Hull, type HullStyle } from './hull';
import { CONTAINER, DECK, HULL, METAL, SOFT, WINDOWS, modelMaterial, newWear, type Wear } from './material';

export interface ShipModel {
  /** Design-space group: origin amidships on the waterline. */
  root: Group;
  /** The same ship for close up and for a distance. Only one of each pair is shown. */
  fine: Mesh[];
  simple: Mesh;
  /** One per gun, in the order of the ship's design. */
  turrets: { mount: Group; barrel: Group; length: number }[];
  /** Turning radar. */
  radar: Mesh | null;
  /** Height of the containers on deck, from which a fire breaks out. */
  cargo: number;
  /** Top of the funnel, design space. */
  funnel: [number, number, number];
  /** The hull as drawn, or nothing for the round submarine. */
  hull: Hull | null;
  wear: Wear;
  materials: MeshStandardMaterial[];
}

type Place = [number, number, number];
interface Design {
  hull: HullStyle | null;
  funnel: Place;
  cargo?: number;
  radar?: Place;
  make: (b: Builder, spec: ShipSpec, hull: Hull) => void;
}

const GREY = 0x7d8890;
const LIGHT = 0x97a1a8;
const DARK = 0x3a4147;
const WHITE = 0xd9dcd8;
const STEEL = 0xaab2b5;
const YELLOW = 0xe0a030;
const ORANGE = 0xd8521a;
const ROPE = 0x8a7a5a;
const FLIGHT_DECK = 0x43494e;
const CONTAINERS = [0xa63d2f, 0x2f6f9f, 0xc98a2b, 0x3f7d57, 0xb9bdbb, 0x7b4a8c, 0x2c4a63];

// ---- Parts shared by several ships --------------------------------------------

const upright = new Matrix4().makeRotationX(Math.PI / 2);

/** Mooring posts, winches, anchors and rails that every ship has along its deck. */
function deckGear(b: Builder, hull: Hull, railFrom: number, railTo: number, color: number): void {
  if (!b.fine) return;
  for (const side of [-1, 1]) {
    b.rail(hull.line(railFrom, railTo, side), color);
    for (const s of [-0.93, -0.8, -0.35, 0.3, 0.72, 0.86]) {
      const e = hull.edge(s);
      if (e.z < 2.5) continue;
      for (const dx of [-0.55, 0.55]) b.post(e.x + dx, e.y, side * (e.z - 1.1), 0.75, 0.2, 0.24, DARK);
    }
    // Anchor in its recess, and the chain to the windlass
    const s = 0.9;
    const e = hull.edge(s);
    const low = hull.edge(0.93);
    b.of(METAL, () => b.rod([low.x + 0.4, low.y - 2.3, side * (low.z + 0.22)], [low.x + 0.4, low.y - 0.7, side * (low.z + 0.34)], 0.14, DARK, 6)
      .rod([low.x - 0.5, low.y - 2.2, side * (low.z + 0.34)], [low.x + 1.3, low.y - 2.2, side * (low.z + 0.16)], 0.16, DARK, 6)
      .rod([e.x - 3, e.y + 0.45, side * 1], [e.x + 0.6, e.y + 0.12, side * Math.max(0.4, e.z - 0.8)], 0.09, DARK, 5));
    b.add(cylinder(0.6, 1.1), DARK, upright.clone().setPosition(e.x - 3.2, e.y + 0.7, side * 1)).box(e.x - 3.2, e.y, side * 1.9, 1.4, 1.1, 0.5, color);
  }
  // Mooring winches with rope on the drum
  for (const s of [-0.9, 0.78]) {
    const e = hull.edge(s);
    if (e.z < 4) continue;
    for (const side of [-1, 1]) {
      b.box(e.x, e.y, side * 2.2, 1.6, 0.3, 2.4, DARK).of(SOFT, () => b.add(cylinder(0.5, 1.4), ROPE, upright.clone().setPosition(e.x, e.y + 0.85, side * 2.2)));
      for (const k of [-0.8, 0.8]) b.add(cylinder(0.75, 0.12), DARK, upright.clone().setPosition(e.x, e.y + 0.85, side * 2.2 + k));
    }
  }
  const stern = hull.edge(-0.99);
  b.rod([stern.x, stern.y, 0], [stern.x - 0.8, stern.y + 4.2, 0], 0.05, STEEL, 4);
}
const cylinder = (r: number, height: number): BufferGeometry => new LatheGeometry(
  [new Vector2(0, -height / 2), new Vector2(r, -height / 2), new Vector2(r, -height / 2), new Vector2(r, height / 2), new Vector2(r, height / 2), new Vector2(0, height / 2)], 14);

/** White drums with inflatable rafts, in a row along the ship. */
function rafts(b: Builder, x: number, y: number, z: number, n: number): void {
  if (!b.fine) return;
  for (let i = 0; i < n; i++) b.of(SOFT, () => b.barrel(x + i * 1.9, y + 0.55, z, 1.4, 0.36, 0xe4e6e2, 1)).box(x + 0.7 + i * 1.9, y, z, 0.9, 0.25, 0.9, DARK);
}
const whip = (b: Builder, x: number, y: number, z: number, height: number): void => { if (b.fine) b.rod([x, y, z], [x - height * 0.04, y + height, z], 0.05, DARK, 4); };
function door(b: Builder, x: number, y: number, z: number, along: 'x' | 'z'): void {
  if (b.fine) b.box(x, y + 0.2, z, along === 'x' ? 0.85 : 0.12, 1.9, along === 'x' ? 0.12 : 0.85, DARK);
}

/** Covered orange lifeboat hanging from its arms. */
function lifeboat(b: Builder, x: number, y: number, z: number, length: number): void {
  const out = Math.sign(z);
  if (!b.fine) { b.box(x, y, z, length, 2, 2, ORANGE, 0.8); return; }
  b.of(SOFT, () => b.ball(x, y + 1, z, length / 2, 1.15, 1.25, ORANGE).box(x - length * 0.06, y + 1.5, z, length * 0.5, 0.9, 1.5, ORANGE, 0.8)
    .box(x, y + 0.95, z, length * 0.96, 0.14, 2.56, 0x7d2c0c));
  b.box(x - length * 0.06, y + 1.75, z, length * 0.44, 0.3, 1.42, GLASS);
  for (const s of [-0.36, 0.36]) {
    b.rod([x + s * length, y - 0.6, z - out * 2.2], [x + s * length, y + 3, z - out * 1.9], 0.16, WHITE, 6)
      .rod([x + s * length, y + 3, z - out * 1.9], [x + s * length, y + 3.5, z], 0.14, WHITE, 6)
      .rod([x + s * length, y + 3.5, z], [x + s * length, y + 1.9, z], 0.03, DARK, 3);
  }
}

/** Grey rubber boat under a small crane. */
function launch(b: Builder, x: number, y: number, z: number): void {
  const out = Math.sign(z);
  if (!b.fine) { b.box(x, y, z, 7, 1.3, 2, 0x4a4f52, 0.8); return; }
  b.of(SOFT, () => {
    for (const k of [-0.85, 0.85]) b.barrel(x - 3.2, y + 0.75, z + k, 5.2, 0.34, 0x2b2f31, 1).rod([x + 2, y + 0.75, z + k], [x + 3.5, y + 1, z + k * 0.25], 0.33, 0x2b2f31, 10);
  });
  b.box(x - 0.2, y + 0.3, z, 6, 0.45, 1.4, 0x6a7478, 0.9).box(x - 0.6, y + 0.75, z, 0.9, 1, 0.8, LIGHT).box(x - 3.1, y + 0.4, z, 0.5, 1.2, 0.5, DARK);
  b.post(x + 1, y - 0.6, z - out * 2.1, 3.6, 0.28, 0.2, LIGHT).rod([x + 1, y + 2.9, z - out * 2.1], [x + 0.5, y + 3.5, z + out * 0.4], 0.14, LIGHT, 6)
    .rod([x + 0.5, y + 3.5, z + out * 0.4], [x + 0.2, y + 1, z + out * 0.1], 0.03, DARK, 3);
}

/** Round white cover of a satellite dish. */
const dome = (b: Builder, x: number, y: number, z: number, r: number): void => {
  b.post(x, y, z, r * 0.8, r * 0.5, r * 0.5, LIGHT).of(SOFT, () => b.ball(x, y + r * 1.5, z, r, r, r, 0xe6e8e6));
};

/** Gun that shoots down missiles by itself: drum, white dome and short barrels. */
function closeIn(b: Builder, x: number, y: number, z: number, facing: number): void {
  b.post(x, y, z, 1.1, 1.3, 1.1, LIGHT).box(x, y + 1, z, 1.5, 1.5, 1.9, LIGHT, 0.85).of(SOFT, () => b.post(x, y + 2.2, z, 1.4, 0.75, 0.75, 0xe4e7e7).ball(x, y + 3.6, z, 0.75, 0.75, 0.75, 0xe4e7e7));
  b.of(METAL, () => b.rod([x, y + 1.7, z], [x + facing * 2.6, y + 1.9, z], 0.16, DARK, 8));
}

/** Two crossed rows of missile tubes. */
function tubes(b: Builder, x: number, y: number, z: number): void {
  if (!b.fine) { b.box(x, y, z, 4, 2.2, 5, GREY); return; }
  for (const side of [-1, 1]) for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) {
    const a: Place = [x + side * 0.6 - 0.2, y + 0.9 + j * 0.85, z - side * 2.4];
    const dx = i * 0.95 + side * 1.1;
    b.rod([a[0] + dx, a[1], a[2]], [a[0] + dx, a[1] + 1.1, a[2] + side * 4.8], 0.4, GREY, 10)
      .rod([a[0] + dx, a[1] + 1.06, a[2] + side * 4.65], [a[0] + dx, a[1] + 1.13, a[2] + side * 4.95], 0.44, DARK, 10);
  }
  for (const k of [-1.3, 1.3]) b.box(x, y, z + k, 4, 0.9, 0.4, DARK);
}

/** Hatches over missiles that leave straight up. */
function cells(b: Builder, x: number, y: number, z: number, long: number, wide: number): void {
  b.box(x + (long - 1) * 0.95, y, z, long * 1.95, 0.35, wide * 1.95, GREY);
  for (let i = 0; i < long; i++) for (let j = 0; j < wide; j++) b.box(x + i * 1.9, y + 0.35, z + (j - (wide - 1) / 2) * 1.9, 1.45, 0.14, 1.45, 0x59636a);
}

function flightDeck(b: Builder, x: number, y: number, length: number, width: number): void {
  b.of(DECK, () => b.box(x, y, 0, length, 0.12, width, FLIGHT_DECK));
  const white = 0xd8dcdf;
  b.box(x, y + 0.1, 0, 0.3, 0.06, width * 0.72, white).box(x, y + 0.1, 0, length * 0.72, 0.06, 0.3, white);
  if (!b.fine) return;
  const r = width * 0.3;
  for (let i = 0; i < 28; i++) {
    const [s, t] = [(i / 28) * 2 * Math.PI, ((i + 1) / 28) * 2 * Math.PI];
    b.rod([x + r * Math.cos(s), y + 0.1, r * Math.sin(s)], [x + r * Math.cos(t), y + 0.1, r * Math.sin(t)], 0.1, white, 3);
  }
  // Safety nets folded out along the sides
  for (const side of [-1, 1]) for (let i = 0; i < length / 2.5; i++) {
    const at = x - length / 2 + i * 2.5;
    b.rod([at, y, side * width * 0.52], [at, y + 0.25, side * (width * 0.52 + 1.1)], 0.03, DARK, 3).rod([at, y + 0.25, side * (width * 0.52 + 1.1)], [at + 2.5, y + 0.25, side * (width * 0.52 + 1.1)], 0.03, DARK, 3);
  }
}

/** Rows of slats over an air intake. */
function louvres(b: Builder, x: number, y: number, z: number, length: number, height: number): void {
  if (!b.fine) return;
  b.box(x, y, z, length, height, 0.1, 0x23282b);
  for (let k = 0.15; k < height; k += 0.3) b.box(x, y + k, z + Math.sign(z) * 0.07, length, 0.1, 0.12, GREY);
}

/** Square radar panel let into a wall. */
const panel = (b: Builder, x: number, y: number, z: number, size: number): void => {
  b.box(x, y, z, size, size, 0.3, 0x626d74).box(x, y + size * 0.08, z + Math.sign(z) * 0.1, size * 0.84, size * 0.84, 0.2, 0x8f9aa0);
};

/** Deckhouse: walls, doors, a rail round the roof. */
function house(b: Builder, x: number, y: number, length: number, height: number, width: number, color: number, taper = 0.95): void {
  // Reaches a little below the deck, so that no light gets in under the bevelled edge.
  b.box(x, y - 0.4, 0, length, height + 0.4, width, color, taper);
  b.fence(x, y + height, 0, length * taper - 0.5, width * taper - 0.5);
  for (const side of [-1, 1]) for (const f of [-0.3, 0.28]) door(b, x + length * f, y, side * (width / 2 - width * (1 - taper) * 0.08), 'x');
}

/** Lattice-work warship mast with its yards, aerials and lights. */
function mast(b: Builder, x: number, y: number, height: number, wide: number): void {
  b.box(x, y, 0, wide, height * 0.55, wide, GREY, 0.55).lattice([x, y + height * 0.5, 0], [x, y + height, 0], wide * 0.5, wide * 0.2, LIGHT, 0.1);
  b.ladder(x - wide * 0.42, y, 0, height * 0.55, STEEL);
  for (const [h, w] of [[0.42, 8], [0.6, 9.5], [0.8, 5.5]] as const) {
    b.rod([x, y + height * h, -w / 2], [x, y + height * h, w / 2], 0.14, DARK, 6);
    if (b.fine) for (let k = -2; k <= 2; k++) if (k) b.rod([x, y + height * h - 0.5, (k * w) / 4.4], [x, y + height * h + 1.1, (k * w) / 4.4], 0.06, DARK, 4);
  }
  b.detail(() => b.box(x + wide * 0.45, y + height * 0.34, 0, 1.3, 0.25, 2.6, DARK).ball(x + wide * 0.55, y + height * 0.34 + 0.75, 0, 0.55, 0.5, 0.55, 0xdfe3e3));
  for (const side of [-1, 1]) if (b.fine) b.rod([x, y + height * 0.6, side * 4.2], [x - 9, y - 1, side * 5.5], 0.02, DARK, 3);
}

// ---- Warships -----------------------------------------------------------------

function destroyer(b: Builder, spec: ShipSpec, hull: Hull): void {
  const d = spec.freeboard;
  house(b, 11, d, 38, 6, 14.4, GREY, 0.94);
  house(b, 13, d + 6, 26, 5, 12, LIGHT, 0.9);
  b.box(16, d + 11, 0, 14, 2.9, 11.6, LIGHT, 0.93).box(16.25, d + 11.9, 0, 14, 1.15, 11.75, GLASS, 0.96).fence(16, d + 13.9, 0, 12, 10);
  for (const side of [-1, 1]) {
    b.box(18, d + 10.6, side * 6.7, 5, 0.3, 2.4, GREY).rail([[15.5, d + 10.9, side * 6], [15.5, d + 10.9, side * 7.8], [20.5, d + 10.9, side * 7.8], [20.5, d + 10.9, side * 6]]);
    panel(b, 20, d + 6.7, side * 5.95, 3.8);
    panel(b, 4, d + 6.7, side * 5.85, 3.8);
    louvres(b, -4, d + 3, side * 3.7, 6, 3.5);
    launch(b, -12, d + 0.9, side * 7.3);
    rafts(b, -38, d, side * 7.2, 5);
    rafts(b, 26, d, side * 6.6, 3);
    whip(b, -14, d + 5, side * 5, 9);
    whip(b, 26, d + 6, side * 5, 7);
    b.detail(() => b.box(-30, d + 1, side * 7.2, 6.5, 0.6, 1, DARK));
    if (b.fine) for (let k = 0; k < 3; k++) b.rod([-33, d + 1.5 + k * 0.45, side * (7.3 - k * 0.15)], [-26.6, d + 1.5 + k * 0.45, side * (7.5 - k * 0.15)], 0.3, GREY, 10);
  }
  mast(b, 5, d + 11, 17, 4.2);
  // Funnels and after deckhouse
  b.box(-4, d, 0, 10, 10, 8, GREY, 0.75).box(-4, d + 9.9, 0, 7, 1, 5.6, DARK);
  house(b, -29, d, 31, 5, 12, GREY);
  b.box(-23, d + 5, 0, 10, 6, 7, GREY, 0.75).box(-23, d + 10.9, 0, 7, 1, 5, DARK);
  b.detail(() => {
    for (const [x, y] of [[-4, d + 10.5], [-23, d + 11.5]] as const) for (const k of [-1.9, 0, 1.9]) b.of(METAL, () => b.post(x + k, y, 0, 1.1, 0.75, 0.75, 0x2a2d2f));
    b.box(-44.4, d + 0.4, 0, 0.3, 4.2, 6.5, DARK);
    for (let k = 1; k < 7; k++) b.box(-44.6, d + 0.4 + k * 0.6, 0, 0.2, 0.08, 6.5, GREY);
  });
  closeIn(b, 27.5, d + 6, 0, 1);
  dome(b, -14.5, d + 5, 3.4, 0.9); dome(b, -14.5, d + 5, -3.4, 0.9);
  tubes(b, -11.5, d, 0);
  cells(b, 33, hull.deckAt(36), 0, 4, 4);
  cells(b, -33, d + 5, 0, 2, 3);
  // Raised stand of the after gun
  house(b, -40, d + 5, 7.4, 2.5, 7, GREY, 0.92);
  flightDeck(b, -60, d, 24, 13.2);
  deckGear(b, hull, -0.62, 0.985, STEEL);
}

function frigate(b: Builder, spec: ShipSpec, hull: Hull): void {
  const d = spec.freeboard;
  house(b, 11, d, 30, 5.5, 12.8, GREY, 0.93);
  house(b, 13, d + 5.5, 20, 4.6, 10.6, LIGHT, 0.9);
  b.box(15, d + 10.1, 0, 11, 2.7, 10, LIGHT, 0.93).box(15.25, d + 10.9, 0, 11, 1.15, 10.15, GLASS, 0.96).fence(15, d + 12.8, 0, 9, 8.6);
  for (const side of [-1, 1]) {
    launch(b, -4.5, d + 0.9, side * 6);
    rafts(b, -33, d, side * 6.1, 4);
    rafts(b, 21, d, side * 5.6, 2);
    whip(b, -30, d + 6, side * 4.8, 8);
    whip(b, 22, d + 5.5, side * 4.4, 6);
    louvres(b, -14, d + 7, side * 2.8, 5, 2.6);
    b.box(18, d + 9.8, side * 5.9, 4, 0.3, 2, GREY).rail([[16, d + 10.1, side * 5.2], [16, d + 10.1, side * 6.8], [20, d + 10.1, side * 6.8], [20, d + 10.1, side * 5.2]]);
  }
  mast(b, 6, d + 10, 13, 3.6);
  b.of(SOFT, () => b.ball(6, d + 23.6, 0, 1.5, 1.5, 1.5, 0xdfe3e3));
  house(b, -22, d, 28, 6, 11.5, GREY);
  b.box(-14, d + 6, 0, 8, 5, 6, GREY, 0.75).box(-14, d + 10.9, 0, 5.6, 0.9, 4.2, DARK);
  b.detail(() => {
    for (const k of [-1.4, 1.4]) b.of(METAL, () => b.post(-14 + k, d + 11.4, 0, 1, 0.7, 0.7, 0x2a2d2f));
    b.box(-36, d + 0.4, 0, 0.3, 5, 6, DARK);
    for (let k = 1; k < 8; k++) b.box(-36.2, d + 0.4 + k * 0.6, 0, 0.2, 0.08, 6, GREY);
  });
  closeIn(b, -32, d + 6, 0, -1);
  tubes(b, -7, d, 0);
  dome(b, -24, d + 6, 2.8, 0.8); dome(b, -24, d + 6, -2.8, 0.8);
  cells(b, 29, hull.deckAt(32), 0, 4, 2);
  flightDeck(b, -48.5, d, 22, 11.4);
  deckGear(b, hull, -0.6, 0.985, STEEL);
}

function patrol(b: Builder, spec: ShipSpec, hull: Hull): void {
  const d = spec.freeboard;
  house(b, -1, d, 30, 4, 10, LIGHT, 0.94);
  b.box(4, d + 4, 0, 13, 3, 8.4, LIGHT, 0.93).box(4.25, d + 4.9, 0, 13, 1.15, 8.55, GLASS, 0.96).fence(4, d + 7, 0, 11, 7);
  b.lattice([-1, d + 7, 0], [-1, d + 16, 0], 1.9, 0.5, GREY, 0.09);
  for (const [h, w] of [[11, 5], [13.5, 3.4]] as const) b.rod([-1, d + h, -w / 2], [-1, d + h, w / 2], 0.1, DARK, 5);
  b.box(-11, d + 4, 0, 5, 3.4, 4.4, GREY, 0.8).box(-11, d + 7.3, 0, 3.8, 0.7, 3.4, DARK);
  dome(b, -6.5, d + 4, 2.6, 0.65);
  for (const side of [-1, 1]) {
    rafts(b, -12, d + 4, side * 3.9, 2);
    whip(b, -15, d + 4, side * 4, 6);
    b.detail(() => b.of(METAL, () => b.post(-7, d + 4, side * 3.9, 1.1, 0.14, 0.14, DARK).rod([-7.6, d + 5.2, side * 3.9], [-5.6, d + 5.3, side * 3.9], 0.07, DARK, 6)));
    louvres(b, -11, d + 4.6, side * 2.05, 3, 1.8);
  }
  b.post(24, d, 0, 1, 2.4, 2, GREY);
  launch(b, -28, d + 0.8, 1.2);
  b.post(-21.5, d, -3, 4.5, 0.4, 0.3, LIGHT).rod([-21.5, d + 4.4, -3], [-28, d + 6, 0.5], 0.18, LIGHT, 6);
  deckGear(b, hull, -0.97, 0.985, STEEL);
}

function submarine(b: Builder, spec: ShipSpec): void {
  const black = 0x262b2f;
  const r = spec.beam / 2;
  const middle = spec.freeboard - r;
  const top = spec.freeboard;
  // A round body, blunt at the bow and drawn out to a point at the stern.
  const n = b.fine ? 64 : 24;
  const profile = Array.from({ length: n + 1 }, (_, i) => {
    const s = -1 + (2 * i) / n;
    const wide = s > 0.6 ? Math.sqrt(Math.max(0, 1 - ((s - 0.6) / 0.4) ** 2)) : s < -0.3 ? 1 - ((-0.3 - s) / 0.7) ** 2 * 0.94 : 1;
    return new Vector2(Math.max(0.02, r * wide), (s * spec.length) / 2);
  });
  b.of(HULL, () => b.add(new LatheGeometry(profile, b.fine ? 48 : 16), black, new Matrix4().makeRotationZ(-Math.PI / 2).setPosition(0, middle, 0)));
  b.of(SOFT, () => {
    // Fin: a round nose and a sharp tail
    for (const [x, rx] of [[11, 1.6], [8.6, 3.2], [5.4, 4.2]] as const) b.add(cylinder(1, 6.6), black, new Matrix4().makeScale(rx, 1, 1.25).setPosition(x - 1, top + 2.6, 0));
    b.box(-3, top - 0.15, 0, 50, 0.3, 2.4, 0x1b1f22);
  });
  b.box(9, top + 3.2, 0, 2.4, 0.35, 9, black).box(-31, middle - 4.5, 0, 4, 9, 0.6, black, 0.8).box(-31, middle - 0.3, 0, 4, 0.6, 11, black, 0.9);
  b.of(METAL, () => b.post(9, top + 5.8, 0, 3.6, 0.18, 0.12, GREY).post(7.4, top + 5.8, 0.35, 2.4, 0.25, 0.2, GREY).post(6, top + 5.8, -0.3, 3, 0.14, 0.1, DARK));
  b.detail(() => {
    b.box(9.1, top + 9.2, 0, 0.5, 0.45, 0.4, GLASS).ball(7.4, top + 8.4, 0.35, 0.34, 0.4, 0.34, LIGHT);
    for (const x of [-18, 22]) b.post(x, top + 0.1, 0, 0.14, 0.6, 0.6, 0x31373b);
    for (let i = 0; i < 26; i++) for (const side of [-1, 1]) b.box(-25 + i * 1.8, top - 0.62, side * 2.45, 0.9, 0.18, 0.1, 0x0d0f10);
    for (const side of [-1, 1]) for (let i = 0; i < 7; i++) b.box(4.3 + i * 0.9, top + 4.3, side * 1.22, 0.4, 0.35, 0.1, GLASS);
    b.ladder(4.5, top, 1.3, 5.6, DARK, 'x');
  });
}

/** Gunhouse and barrel sized to the calibre, on a fixed ring. */
function turret(b: Builder, calibre: number): void {
  const k = calibre / 127;
  b.post(0, -2.8 * k, 0, 1.8 * k, 3 * k, 2.8 * k, GREY);
  if (calibre > 100) {
    b.box(-0.6 * k, -1.2 * k, 0, 7 * k, 3 * k, 4.8 * k, LIGHT, 0.72).box(2.3 * k, -0.9 * k, 0, 1.6 * k, 2.1 * k, 1.4 * k, GREY, 0.8);
    b.detail(() => b.box(-4.1 * k, -0.9 * k, 0, 0.14, 1.9 * k, 1.1, DARK).box(-0.4, 1.8 * k, 1.1, 1, 0.25, 0.8, DARK).ladder(-1.5, -1 * k, 2.35 * k, 2.6 * k, STEEL, 'x'));
  } else {
    b.of(SOFT, () => b.post(0, -1.2 * k, 0, 1.7 * k, 2.7 * k, 2.6 * k, LIGHT).ball(0, 0.5 * k, 0, 2.6 * k, 1.5 * k, 2.6 * k, LIGHT));
    b.box(2 * k, -0.7 * k, 0, 1.4 * k, 1.8 * k, 0.8 * k, DARK, 0.8);
  }
}
function gunBarrel(b: Builder, calibre: number, length: number): void {
  const k = calibre / 127;
  b.of(METAL, () => b.barrel(0, 0, 0, length, 0.2 * k, DARK, 0.85).barrel(1.5 * k, 0, 0, 2.1 * k, 0.42 * k, GREY, 0.8)
    .barrel(length * 0.56, 0, 0, 0.9 * k, 0.29 * k, GREY, 1).barrel(length - 0.45 * k, 0, 0, 0.5 * k, 0.26 * k, DARK, 1));
}

// ---- Merchant ships -----------------------------------------------------------

/** Crew block with a glazed bridge and wings, galleries on every floor, and the funnel behind it. Returns the funnel top. */
const funnelOf = (d: number, x: number, length: number, height: number): Place => [x - length / 2 - 2.5, d + height * 1.1 + 1, 0];
function accommodation(b: Builder, d: number, x: number, length: number, height: number, width: number, hullColor: number): void {
  const floors = Math.max(2, Math.round(height / 3.1));
  const floor = height / floors;
  const top = d + height;
  b.of(WINDOWS, () => b.box(x, d, 0, length, height, width, WHITE));
  b.box(x + 1, top, 0, length * 0.7, 3.4, width * 1.12, WHITE, 0.98).box(x + 1.15, top + 1.15, 0, length * 0.7, 1.35, width * 1.13, GLASS, 0.99)
    .box(x + 1, top + 3.4, 0, length * 0.76, 0.25, width * 1.16, WHITE);
  b.detail(() => {
    b.fence(x + 1, top + 3.65, 0, length * 0.72, width * 1.08);
    for (let i = 1; i < floors; i++) {
      const y = d + i * floor;
      const long = length + 1.8;
      const wide = width + 1.7;
      b.box(x - 0.3, y - 0.12, 0, long, 0.16, wide, 0xbfc4c1).fence(x - 0.3, y, 0, long - 0.2, wide - 0.2, 0xe2e5e2);
      // Stairs at the back, changing sides on each floor
      const side = i % 2 ? 1 : -1;
      for (const k of [0, 0.8]) b.rod([x - length / 2 - 0.75, y - floor, side * width * 0.2], [x - length / 2 - 0.75 + k * 0.1, y, side * (width * 0.2 + 2.4)], 0.07, STEEL, 4);
      for (let s = 1; s < 9; s++) b.box(x - length / 2 - 0.75, y - floor + (s * floor) / 9, side * (width * 0.2 + (s * 2.4) / 9), 0.75, 0.05, 0.28, STEEL);
      door(b, x - length * 0.2, y, side * (width / 2 + 0.03), 'x');
    }
    // Aerials, satellite covers, searchlights
    dome(b, x - length * 0.15, top + 3.65, width * 0.32, 0.9);
    dome(b, x - length * 0.15, top + 3.65, -width * 0.3, 0.6);
    for (const side of [-1, 1]) { whip(b, x - 1, top + 3.6, side * width * 0.45, 6); b.post(x + length * 0.3, top + 3.6, side * width * 0.4, 0.7, 0.1, 0.1, DARK).ball(x + length * 0.3, top + 4.5, side * width * 0.4, 0.35, 0.35, 0.35, STEEL); }
  });
  b.lattice([x + 1, top + 3.6, 0], [x + 1, top + 10.6, 0], 1.1, 0.5, WHITE, 0.08);
  for (const [h, w] of [[6.4, 0.25], [9, 0.16]] as const) b.rod([x + 1, top + h, -w * width], [x + 1, top + h, w * width], 0.09, WHITE, 5);
  const [fx, fy] = funnelOf(d, x, length, height);
  const fh = fy - d - 1;
  const fw = width * 0.3;
  b.box(fx, d, 0, 5, fh, fw, hullColor, 0.85).box(fx, d + fh - 2.5, 0, 4.72, 1.4, fw * 0.95, YELLOW, 0.96);
  b.detail(() => {
    for (const [dx, dz, r] of [[-0.8, 0, 0.55], [0.7, 0.5, 0.35], [0.7, -0.5, 0.35]] as const) b.of(METAL, () => b.post(fx + dx, d + fh, dz * 1.5, 1.5, r, r, 0x26292b));
    b.fence(fx, d + fh, 0, 4, fw * 0.8).ladder(fx - 2.5, d, 0, fh * 0.9, STEEL);
    louvres(b, fx, d + fh * 0.45, fw * 0.47, 3, 2.6); louvres(b, fx, d + fh * 0.45, -fw * 0.47, 3, 2.6);
  });
}

/** Jib crane with cab, tackle and hook. */
function crane(b: Builder, x: number, d: number, z: number, height: number, reach: number, color: number): void {
  b.post(x, d, z, height, 0.75, 0.6, color);
  b.box(x, d + height, z, 2, 2.2, 1.9, color, 0.9);
  const tip: Place = [x + reach, d + height + 0.6, z];
  b.lattice([x + 0.6, d + height + 0.6, z], tip, 1, 0.5, color, 0.08);
  b.detail(() => b.box(x + 0.5, d + height - 1.2, z + 1.2, 1.3, 1.5, 0.9, GLASS).rod([x - 0.6, d + height + 2.1, z], [x - 0.4, d + height + 4, z], 0.12, color, 5)
    .rod([x - 0.4, d + height + 4, z], tip, 0.04, DARK, 3).rod([x - 0.4, d + height + 4, z + 0.3], [x + reach * 0.5, d + height + 1, z + 0.2], 0.03, DARK, 3)
    .rod(tip, [tip[0], tip[1] - 3.4, z], 0.035, DARK, 3).box(tip[0], tip[1] - 4.1, z, 0.5, 0.8, 0.35, YELLOW).ladder(x - 0.8, d, z, height, STEEL));
}

/** Foremast with lights, and the store under it. */
function foremast(b: Builder, hull: Hull, x: number, height: number): void {
  const y = hull.deckAt(x);
  b.box(x - 2.5, y, 0, 4, 1.9, 5, WHITE, 0.94).lattice([x, y, 0], [x, y + height, 0], 0.9, 0.35, WHITE, 0.08);
  b.detail(() => b.rod([x, y + height * 0.8, -1.4], [x, y + height * 0.8, 1.4], 0.07, WHITE, 4).ladder(x - 0.6, y, 0, height * 0.75, STEEL));
}

/** One container with its frame and, close up, the door bars. */
function container(b: Builder, rng: Rng, x: number, y: number, z: number): void {
  const color = CONTAINERS[Math.floor(rng.next() * CONTAINERS.length)]!;
  b.of(CONTAINER, () => b.box(x, y, z, 12.2, 2.55, 2.45, color));
}

function coaster(b: Builder, spec: ShipSpec, hull: Hull): void {
  const d = spec.freeboard;
  accommodation(b, d, -33, 8, 8.5, 11.5, 0x2f5d46);
  for (let i = 0; i < 3; i++) {
    const x = -14 + i * 18;
    b.box(x, d, 0, 15.5, 1.8, 10, 0x8a8f86, 0.98);
    b.of(DECK, () => b.box(x, d + 1.8, 0, 15.2, 0.5, 9.8, 0x5f665e));
    b.detail(() => {
      for (let k = -3; k <= 3; k++) b.box(x + k * 2.2, d + 2.3, 0, 0.25, 0.2, 9.8, 0x6d746c).box(x + k * 2.2, d, 5.15, 0.16, 1.8, 0.3, 0x7a7f77).box(x + k * 2.2, d, -5.15, 0.16, 1.8, 0.3, 0x7a7f77);
      for (const side of [-1, 1]) b.rod([x - 7.5, d + 1.4, side * 5.3], [x + 7.5, d + 1.4, side * 5.3], 0.06, STEEL, 4);
    });
  }
  for (const x of [-4.8, 13.2]) crane(b, x, d, 5.9, 9, 11, YELLOW);
  lifeboat(b, -33.5, d + 4.6, 7.2, 5); lifeboat(b, -33.5, d + 4.6, -7.2, 5);
  foremast(b, hull, 39, 8);
  b.detail(() => { for (const side of [-1, 1]) b.of(SOFT, () => { for (let i = 0; i < 3; i++) b.add(cylinder(0.55, 0.4), 0x17191a, new Matrix4().makeRotationX(Math.PI / 2).setPosition(-22 + i * 19, d - 1.2, side * (spec.beam / 2 + 0.25))); }); });
  deckGear(b, hull, -0.97, 0.66, 0xe2e5e2);
}

function freighter(b: Builder, spec: ShipSpec, hull: Hull): void {
  const d = spec.freeboard;
  const rng = new Rng(4);
  accommodation(b, d, -71, 15, 15.5, 24, 0x1f4e6b);
  lifeboat(b, -71, d + 7.5, 14, 8); lifeboat(b, -71, d + 7.5, -14, 8);
  for (let bay = 0; bay < 9; bay++) {
    const x = -49.5 + bay * 13.3;
    const across = halfBreadth(spec, x + 6) > 13 ? 9 : 7;
    b.box(x, d, 0, 12.6, 0.9, across * 2.62, 0x6b7274);
    for (let row = 0; row < across; row++) {
      const tiers = 2 + Math.floor(rng.next() * 2.4);
      for (let t = 0; t < tiers; t++) container(b, rng, x, d + 0.9 + t * 2.65, (row - (across - 1) / 2) * 2.62);
    }
    bridgeBetween(b, x + 6.65, d, (across * 2.62) / 2, 5.4);
  }
  for (const x of [-42.8, -2.9, 37]) crane(b, x, d, 12.6, 15, 24, YELLOW);
  foremast(b, hull, 78, 11);
  deckGear(b, hull, -0.98, 0.72, 0xe2e5e2);
}

/** Narrow walkway between two stacks, from which the crew lash the containers. */
function bridgeBetween(b: Builder, x: number, d: number, half: number, height: number): void {
  if (!b.fine) return;
  for (let z = -half; z <= half + 0.1; z += 2.62) b.rod([x, d, z], [x, d + height, z], 0.09, 0x9a6a2c, 4);
  for (const y of [2.7, 5.4]) if (y <= height) b.box(x, d + y, 0, 0.8, 0.1, half * 2, 0x777e80).rail([[x - 0.35, d + y, -half], [x - 0.35, d + y, half]], 0x9a6a2c);
  for (let z = -half; z < half - 2.7; z += 5.24) b.rod([x, d + 0.9, z], [x, d + height, z + 2.62], 0.04, STEEL, 3);
}

function tanker(b: Builder, spec: ShipSpec, hull: Hull): void {
  const d = spec.freeboard;
  const pipe = 0xa9b0ae;
  accommodation(b, d, -87, 15, 17, 27, 0x3b2f38);
  lifeboat(b, -87, d + 6, 15.5, 8); lifeboat(b, -87, d + 6, -15.5, 8);
  // Pipes along the deck, manifolds amidships, tank hatches
  for (const z of [-2.4, -0.8, 0.8, 2.4]) {
    b.barrel(-74, d + 1.6, z, 150, 0.45, pipe, 1);
    b.detail(() => { for (let x = -68; x < 76; x += 12) b.barrel(x, d + 1.6, z, 0.3, 0.62, 0x7f8785, 1); });
  }
  for (let x = -70; x < 76; x += 14) b.box(x, d, 0, 1, 1.1, 7, 0x6a7270);
  for (const x of [-4, 0, 4]) {
    b.rod([x, d + 1.6, -15], [x, d + 1.6, 15], 0.45, pipe, 12);
    for (const side of [-1, 1]) b.rod([x, d + 1.6, side * 15], [x, d + 1.6, side * 15.5], 0.7, 0xb03a2a, 12).box(x, d, side * 13, 0.7, 1.2, 0.7, 0x6a7270);
  }
  for (let x = -62; x < 70; x += 18) for (const z of [-9, 9]) {
    b.post(x, d, z, 1.3, 1.5, 1.5, 0xb9683f);
    b.detail(() => b.post(x, d + 1.3, z, 0.15, 1.65, 1.65, 0x8f5233).post(x + 3, d, z, 2.6, 0.14, 0.14, pipe).ball(x + 3, d + 2.7, z, 0.28, 0.2, 0.28, 0xb03a2a)
      .rod([x + 1.5, d + 0.5, z], [x + 1.5, d + 0.5, Math.sign(z) * 2.8], 0.12, pipe, 6));
  }
  b.detail(() => {
    // Raised walkway from the crew block to the bow
    b.box(0, d + 2.9, 4.6, 148, 0.12, 1.3, 0x8b9391).rail([[-74, d + 3, 4], [74, d + 3, 4]], STEEL).rail([[-74, d + 3, 5.2], [74, d + 3, 5.2]], STEEL);
    for (let x = -72; x <= 74; x += 7.3) b.rod([x, d, 4.6], [x, d + 2.9, 4.6], 0.1, 0x8b9391, 5);
    for (let x = -50; x <= 60; x += 27.5) b.post(x, d + 3, 5.9, 1.4, 0.18, 0.18, 0xb03a2a).rod([x, d + 4.4, 5.9], [x + 1.6, d + 5, 5.9], 0.13, 0xb03a2a, 7);
    // Stiffeners across the deck
    for (let x = -66; x < 74; x += 4.5) for (const side of [-1, 1]) b.box(x, d, side * 11.3, 0.22, 0.3, 7.5, 0x74382d);
  });
  for (const z of [-8, 8]) crane(b, 0, d, z, 11, 12, YELLOW);
  foremast(b, hull, 92, 10);
  deckGear(b, hull, -0.98, 0.8, 0xe2e5e2);
}

function containerShip(b: Builder, spec: ShipSpec, hull: Hull): void {
  const d = spec.freeboard;
  const rng = new Rng(9);
  accommodation(b, d, -78, 12, 29, 30, 0x27333b);
  lifeboat(b, -78, d + 9, 17, 8); lifeboat(b, -78, d + 9, -17, 8);
  const stack = (x: number, highest: number): void => {
    const across = Math.min(13, 2 * Math.floor((halfBreadth(spec, x + 6) - 1.3) / 2.62) + 1);
    b.box(x, d, 0, 12.6, 0.9, across * 2.62, 0x6b7274);
    for (let row = 0; row < across; row++) {
      const tiers = highest - Math.floor(rng.next() * 2);
      for (let t = 0; t < tiers; t++) container(b, rng, x, d + 0.9 + t * 2.65, (row - (across - 1) / 2) * 2.62);
    }
    bridgeBetween(b, x + 6.7, d, (across * 2.62) / 2, 8.2);
  };
  for (let i = 0; i < 2; i++) stack(-112 + i * 13.4, 5);
  for (let i = 0; i < 12; i++) stack(-60 + i * 13.4, i > 9 ? 4 : 6);
  foremast(b, hull, 118, 12);
  deckGear(b, hull, -0.98, 0.75, 0xe2e5e2);
}

const DESIGNS = new Map<ShipSpec, Design>([
  [WARSHIP, { hull: { side: GREY, deck: 0x50585e, flare: 0.35, sheer: 2.2 }, funnel: [-4, 17.5, 0], radar: [5, 29.4, 0], make: destroyer }],
  [FRIGATE, { hull: { side: 0x8b969d, deck: 0x50585e, flare: 0.35, sheer: 2 }, funnel: [-14, 17.8, 0], radar: [-20, 15.6, 0], make: frigate }],
  [PATROL_SHIP, { hull: { side: 0x98a3a8, deck: 0x565e63, flare: 0.35, sheer: 1.6 }, funnel: [-11, 12.7, 0], radar: [-1, 20.9, 0], make: patrol }],
  [SUBMARINE, { hull: null, funnel: [6, 7.8, 0], make: submarine }],
  [COASTER, { hull: { side: 0x2f5d46, deck: 0x6e4a35, flare: 0.15, sheer: 1.6, bulwark: 0.66 }, funnel: funnelOf(3.5, -33, 8, 8.5), radar: [-32, 23, 0], make: coaster }],
  [CARGO_SHIP, { hull: { side: 0x1f4e6b, deck: 0x7a3b2e, flare: 0.12, sheer: 2, bulwark: 0.72, bulb: true }, funnel: funnelOf(6, -71, 15, 15.5), radar: [-70, 32.5, 0], cargo: 6, make: freighter }],
  [TANKER, { hull: { side: 0x3b2f38, deck: 0x7d3d31, flare: 0.08, sheer: 2, bulwark: 0.8, bulb: true }, funnel: funnelOf(5, -87, 15, 17), radar: [-86, 33, 0], make: tanker }],
  [CONTAINER_SHIP, { hull: { side: 0x27333b, deck: 0x69402f, flare: 0.25, sheer: 3, bulwark: 0.75, bulb: true }, funnel: funnelOf(8, -78, 12, 29), radar: [-77, 48, 0], cargo: 13, make: containerShip }],
]);

export const MODELLED: readonly ShipSpec[] = [...DESIGNS.keys()];

interface Shapes { fine: BufferGeometry; simple: BufferGeometry; radar: BufferGeometry | null; turrets: { mount: BufferGeometry; barrel: BufferGeometry }[] }
const shapes = new Map<ShipSpec, Shapes>();

/** Lights that every ship shows at night: red to port, green to starboard, white aft and aloft. */
function lights(b: Builder, spec: ShipSpec, [x, y]: Place): void {
  b.post(x, y - 1, 0, 4, 0.14, 0.1, DARK).lamp(x, y + 3, 0, 0.4, 0xfff2d8).lamp(spec.submarine ? 1.2 : -spec.length * 0.49, spec.freeboard + (spec.submarine ? 5.5 : 1.5), 0, 0.35, 0xfff2d8);
  // The side lights stand in small open boxes at the edge of the deck.
  const z = spec.submarine ? 1.4 : spec.beam / 2 - 0.35;
  const at = spec.length * 0.12;
  const deck = spec.freeboard + (spec.submarine ? 3.5 : 0);
  for (const side of [-1, 1]) {
    b.lamp(at, deck + 1.75, side * z, b.fine ? 0.2 : 0.35, side < 0 ? 0xff2a1a : 0x1aff5a);
    b.detail(() => b.box(at - 0.35, deck + 1.35, side * z, 0.1, 0.8, 0.9, DARK).box(at, deck + 1.35, side * (z - 0.4), 0.8, 0.8, 0.1, DARK).rod([at, deck, side * (z - 0.2)], [at, deck + 1.4, side * (z - 0.2)], 0.07, DARK, 4));
  }
}

/** Made once for each class and shared by all its ships. */
export function shapesOf(spec: ShipSpec): Shapes {
  let s = shapes.get(spec);
  if (s) return s;
  const design = DESIGNS.get(spec);
  if (!design) throw new Error(`No model for ${spec.name}`);
  const whole = (fine: boolean): BufferGeometry => {
    const b = new Builder(fine);
    const hull = new Hull(spec, design.hull ?? { side: GREY, deck: GREY, flare: 0, sheer: 0 });
    if (design.hull) hull.addTo(b);
    design.make(b, spec, hull);
    lights(b, spec, design.funnel);
    return b.geometry();
  };
  let radar: BufferGeometry | null = null;
  if (design.radar) {
    const wide = armed(spec) ? 4.6 : 3.4;
    radar = new Builder().box(0, 0.35, 0, 0.5, 0.55, wide, armed(spec) ? DARK : 0xe2e5e2).post(0, -0.4, 0, 0.8, 0.22, 0.22, DARK).geometry();
  }
  s = {
    fine: whole(true), simple: whole(false), radar,
    turrets: (spec.guns ?? []).map((gun) => {
      const mount = new Builder();
      turret(mount, gun.calibre);
      const barrel = new Builder();
      gunBarrel(barrel, gun.calibre, gun.barrelLength);
      return { mount: mount.geometry(), barrel: barrel.geometry() };
    }),
  };
  shapes.set(spec, s);
  return s;
}

export function buildShip(spec: ShipSpec): ShipModel {
  const s = shapesOf(spec);
  const design = DESIGNS.get(spec)!;
  const wear = newWear(spec.submarine ? 0.08 : armed(spec) ? 0.22 : 0.7);
  wear.uSections.value.set(-spec.length / 2, spec.length / spec.compartments);
  const skin = modelMaterial(wear);
  const fittings = modelMaterial(newWear(wear.uAge.value));
  const root = new Group();
  const part = (g: BufferGeometry, material: MeshStandardMaterial, to: Group): Mesh => {
    const mesh = new Mesh(g, material);
    mesh.castShadow = mesh.receiveShadow = true;
    to.add(mesh);
    return mesh;
  };
  const fine = [part(s.fine, skin, root)];
  const simple = part(s.simple, skin, root);
  let radar: Mesh | null = null;
  if (s.radar && design.radar) {
    radar = part(s.radar, fittings, root);
    radar.position.set(...design.radar);
    fine.push(radar);
  }
  const turrets = (spec.guns ?? []).map((gun, i) => {
    const mount = new Group();
    mount.position.set(gun.pivot.x, gun.pivot.y, gun.pivot.z);
    part(s.turrets[i]!.mount, fittings, mount);
    const barrel = new Group();
    part(s.turrets[i]!.barrel, fittings, barrel);
    mount.add(barrel);
    root.add(mount);
    return { mount, barrel, length: gun.barrelLength };
  });
  return { root, fine, simple, turrets, radar, funnel: [...design.funnel], cargo: design.cargo ?? 0, hull: design.hull && new Hull(spec, design.hull), wear, materials: [skin, fittings] };
}
