import { LatheGeometry, Matrix4, Vector2, Vector3, type BufferGeometry } from 'three';
import type { Rng } from '../sim/math';
import { halfBreadth, type GunSpec, type ShipSpec } from '../sim/shipSpec';
import { Builder, GLASS } from './builder';
import type { Hull } from './hull';
import { DECK, LIVERY, METAL, SOFT, WINDOWS } from './material';

export type Place = [number, number, number];

export const GREY = 0x7d8890;
export const LIGHT = 0x97a1a8;
export const DARK = 0x3a4147;
export const WHITE = 0xd9dcd8;
export const STEEL = 0xaab2b5;
export const YELLOW = 0xe0a030;
export const ORANGE = 0xd8521a;
export const ROPE = 0x8a7a5a;
export const FLIGHT_DECK = 0x43494e;
export const CONTAINERS = [0xa63d2f, 0x2f6f9f, 0xc98a2b, 0x3f7d57, 0xb9bdbb, 0x7b4a8c, 0x2c4a63];

// ---- Parts shared by several ships --------------------------------------------

export const upright = new Matrix4().makeRotationX(Math.PI / 2);

/** Mooring posts, winches, anchors and rails that every ship has along its deck. */
export function deckGear(b: Builder, hull: Hull, railFrom: number, railTo: number, color: number): void {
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
  // Not aft where a helicopter lands.
  for (const s of railFrom > -0.8 ? [0.78] : [-0.9, 0.78]) {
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
export const cylinder = (r: number, height: number): BufferGeometry => new LatheGeometry(
  [new Vector2(0, -height / 2), new Vector2(r, -height / 2), new Vector2(r, -height / 2), new Vector2(r, height / 2), new Vector2(r, height / 2), new Vector2(0, height / 2)], 14);

/** White drums with inflatable rafts, in a row along the ship. */
export function rafts(b: Builder, x: number, y: number, z: number, n: number): void {
  if (!b.fine) return;
  for (let i = 0; i < n; i++) b.of(SOFT, () => b.barrel(x + i * 1.9, y + 0.55, z, 1.4, 0.36, 0xe4e6e2, 1)).box(x + 0.7 + i * 1.9, y, z, 0.9, 0.25, 0.9, DARK);
}
export const whip = (b: Builder, x: number, y: number, z: number, height: number): void => { if (b.fine) b.rod([x, y, z], [x - height * 0.04, y + height, z], 0.05, DARK, 4); };
export function door(b: Builder, x: number, y: number, z: number, along: 'x' | 'z'): void {
  if (b.fine) b.box(x, y + 0.2, z, along === 'x' ? 0.85 : 0.12, 1.9, along === 'x' ? 0.12 : 0.85, DARK);
}

/** Covered orange lifeboat hanging from its arms. */
export function lifeboat(b: Builder, x: number, y: number, z: number, length: number): void {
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
export function launch(b: Builder, x: number, y: number, z: number): void {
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
export const dome = (b: Builder, x: number, y: number, z: number, r: number): void => {
  b.post(x, y, z, r * 0.8, r * 0.5, r * 0.5, LIGHT).of(SOFT, () => b.ball(x, y + r * 1.5, z, r, r, r, 0xe6e8e6));
};

/** Gun that shoots down missiles by itself: drum, white dome and short barrels. */
export function closeIn(b: Builder, x: number, y: number, z: number, facing: number): void {
  b.post(x, y, z, 1.1, 1.3, 1.1, LIGHT).box(x, y + 1, z, 1.5, 1.5, 1.9, LIGHT, 0.85).of(SOFT, () => b.post(x, y + 2.2, z, 1.4, 0.75, 0.75, 0xe4e7e7).ball(x, y + 3.6, z, 0.75, 0.75, 0.75, 0xe4e7e7));
  b.of(METAL, () => b.rod([x, y + 1.7, z], [x + facing * 2.6, y + 1.9, z], 0.16, DARK, 8));
}

/** Two crossed rows of missile tubes. */
export function tubes(b: Builder, x: number, y: number, z: number): void {
  if (!b.fine) { b.box(x, y, z, 4, 2.2, 5, GREY); return; }
  for (const side of [-1, 1]) for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) {
    const a: Place = [x + side * 0.6 - 0.2, y + 0.9 + j * 0.85, z - side * 2.4];
    const dx = i * 0.95 + side * 1.1;
    b.rod([a[0] + dx, a[1], a[2]], [a[0] + dx, a[1] + 1.1, a[2] + side * 4.8], 0.4, GREY, 10)
      .rod([a[0] + dx, a[1] + 1.06, a[2] + side * 4.65], [a[0] + dx, a[1] + 1.13, a[2] + side * 4.95], 0.44, DARK, 10);
  }
  for (const k of [-1.3, 1.3]) b.box(x, y, z + k, 4, 0.9, 0.4, DARK);
}

/** Width of one hatch. */
export const HATCH = 1.45;
export const HATCH_PAINT = 0x59636a;
/** Hatches over missiles that leave straight up. */
export function cells(b: Builder, x: number, y: number, z: number, long: number, wide: number): void {
  b.box(x + (long - 1) * 0.95, y, z, long * 1.95, 0.35, wide * 1.95, GREY);
  for (let i = 0; i < long; i++) for (let j = 0; j < wide; j++) {
    const at: Place = [x + i * 1.9, y + 0.35, z + (j - (wide - 1) / 2) * 1.9];
    b.box(...at, HATCH, 0.14, HATCH, HATCH_PAINT);
    b.hatches.push(at);
  }
}

export function flightDeck(b: Builder, x: number, y: number, length: number, width: number): void {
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
export function louvres(b: Builder, x: number, y: number, z: number, length: number, height: number): void {
  if (!b.fine) return;
  b.box(x, y, z, length, height, 0.1, 0x23282b);
  for (let k = 0.15; k < height; k += 0.3) b.box(x, y + k, z + Math.sign(z) * 0.07, length, 0.1, 0.12, GREY);
}

/** Square radar panel let into a wall. */
export const panel = (b: Builder, x: number, y: number, z: number, size: number): void => {
  b.box(x, y, z, size, size, 0.3, 0x626d74).box(x, y + size * 0.08, z + Math.sign(z) * 0.1, size * 0.84, size * 0.84, 0.2, 0x8f9aa0);
};

/** Deckhouse: walls, doors, a rail round the roof. */
export function house(b: Builder, x: number, y: number, length: number, height: number, width: number, color: number, taper = 0.95): void {
  // Reaches a little below the deck, so that no light gets in under the bevelled edge.
  b.box(x, y - 0.4, 0, length, height + 0.4, width, color, taper);
  b.fence(x, y + height, 0, length * taper - 0.5, width * taper - 0.5);
  for (const side of [-1, 1]) for (const f of [-0.3, 0.28]) door(b, x + length * f, y, side * (width / 2 - width * (1 - taper) * 0.08), 'x');
}

/** Lattice-work warship mast with its yards, aerials and lights. */
export function mast(b: Builder, x: number, y: number, height: number, wide: number): void {
  b.box(x, y, 0, wide, height * 0.55, wide, GREY, 0.55).lattice([x, y + height * 0.5, 0], [x, y + height, 0], wide * 0.5, wide * 0.2, LIGHT, 0.1);
  b.ladder(x - wide * 0.42, y, 0, height * 0.55, STEEL);
  for (const [h, w] of [[0.42, 8], [0.6, 9.5], [0.8, 5.5]] as const) {
    b.rod([x, y + height * h, -w / 2], [x, y + height * h, w / 2], 0.14, DARK, 6);
    if (b.fine) for (let k = -2; k <= 2; k++) if (k) b.rod([x, y + height * h - 0.5, (k * w) / 4.4], [x, y + height * h + 1.1, (k * w) / 4.4], 0.06, DARK, 4);
  }
  b.detail(() => b.box(x + wide * 0.45, y + height * 0.34, 0, 1.3, 0.25, 2.6, DARK).ball(x + wide * 0.55, y + height * 0.34 + 0.75, 0, 0.55, 0.5, 0.55, 0xdfe3e3));
  for (const side of [-1, 1]) if (b.fine) b.rod([x, y + height * 0.6, side * 4.2], [x - 9, y - 1, side * 5.5], 0.02, DARK, 3);
}

// ---- Guns ------------------------------------------------------------------

/** Gunhouse and barrel sized to the calibre, on a fixed ring. */
export function turret(b: Builder, { calibre, flak, rail, barrels }: GunSpec): void {
  if (flak) {
    b.post(0, -1.7, 0, 1.2, 1.1, 1, GREY).box(-0.2, -0.6, 0, 2.6, 1.5, 1.9, LIGHT, 0.74).box(-0.9, 0.9, 0, 0.8, 0.9, 0.9, GREY, 0.8);
    b.detail(() => b.box(-0.5, 1.1, 0, 0.14, 0.5, 0.6, GLASS).box(-0.9, -0.9, 1, 1.2, 0.9, 0.5, DARK).box(-0.9, -0.9, -1, 1.2, 0.9, 0.5, DARK));
    return;
  }
  if (rail) { railTurret(b); return; }
  if (barrels === 8) {
    b.post(0, -3, 0, 1.7, 2.5, 2.2, GREY).box(0, -1.4, 0, 3.4, 0.5, 5.4, DARK);
    for (const s of [-1, 1]) b.box(0, -1, s * 2.5, 2.2, 2, 0.5, LIGHT, 0.7);
    return;
  }
  if (calibre > 200) { heavyTurret(b); return; }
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
/** How far a mount reaches down below its barrels. */
export const footing = ({ calibre, flak, rail, barrels }: GunSpec): number => (flak ? 1.7 : rail ? 4.5 : barrels === 8 ? 3 : calibre > 200 ? 9.5 : (2.8 * calibre) / 127);
function railTurret(b: Builder): void {
  b.post(0, -4.5, 0, 2.9, 4.2, 3.9, GREY);
  b.box(-1.5, -1.7, 0, 11.5, 3.5, 7, LIGHT, 0.7).box(-5, 1.4, 0, 3.2, 0.8, 3.6, GREY, 0.8);
  b.detail(() => {
    for (const s of [-1, 1]) { for (let i = 0; i < 6; i++) b.box(-5 + i * 1, -1.1, s * 3.15, 0.35, 1.6, 0.5, DARK); b.rod([-5.5, 1.2, s * 1.4], [2.6, 1, s * 1], 0.2, 0xa8552a, 8); }
    b.ladder(-7.3, -1.6, 0, 3, STEEL);
  });
}
/** Three heavy guns in an armoured house with sloping sides, on an armoured tower that goes down into the ship. */
function heavyTurret(b: Builder): void {
  b.post(0, -9.5, 0, 7.6, 5.4, 5.4, GREY);
  b.box(-1.5, -1.9, 0, 15, 3.9, 12.5, LIGHT, 0.86).box(6.2, -1.7, 0, 3.4, 2.7, 10.4, GREY, 0.72);
  b.box(-5.2, 0.1, 0, 1.6, 1.3, 15, GREY, 0.96);
  b.detail(() => {
    for (const side of [-1, 1]) b.box(-5.2, 0.2, side * 7.55, 1, 0.9, 0.12, GLASS).ladder(-8.6, -1.8, side * 3, 3.6, STEEL);
    for (const z of [-3, 0, 3]) b.box(-1, 1.95, z, 1.2, 0.3, 1, DARK);
    b.fence(-1.5, 2, 0, 11.5, 9.6);
  });
}
/** All the barrels of a turret. Heavy ones lie apart as the shells leave them. */
export function gunBarrels(b: Builder, { calibre, barrelLength: length, barrels, flak, rail }: GunSpec): void {
  if (flak) {
    for (const z of [-0.18, 0.18]) b.of(METAL, () => b.barrel(0, 0, z, length, 0.07, DARK, 0.9).barrel(0.6, 0, z, 0.9, 0.13, GREY, 0.9).barrel(length - 0.25, 0, z, 0.3, 0.11, DARK, 1));
    return;
  }
  if (rail) {
    // Two rails one above the other, in square clamps
    b.of(METAL, () => b.box(length / 2 + 0.6, 0.2, 0, length - 1.2, 0.42, 0.75, GREY, 0.97).box(length / 2 + 0.6, -0.62, 0, length - 1.2, 0.42, 0.75, GREY, 0.97).box(length / 2 + 0.6, -0.2, 0, length - 1.3, 0.4, 0.4, 0x1d2124));
    for (let i = 0; i < 6; i++) b.box(2 + i * 1.65, -0.8, 0, 0.45, 1.6, 1.15, i % 2 ? LIGHT : DARK, 0.95);
    return;
  }
  if (barrels === 8) {
    b.box(0.9, -1.15, 0, 4.4, 2.3, 4.3, GREY, 0.97);
    for (let i = 0; i < 2; i++) for (let j = 0; j < 4; j++) b.rod([length - 0.5, -0.52 + i * 1.04, (j - 1.5) * 1.02], [length - 0.22, -0.52 + i * 1.04, (j - 1.5) * 1.02], 0.42, DARK, b.fine ? 14 : 5);
    return;
  }
  if (barrels === 1) { gunBarrel(b, calibre, length); return; }
  for (let i = 0; i < barrels; i++) {
    const z = ((i - (barrels - 1) / 2) * calibre * 7) / 1000;
    b.of(SOFT, () => b.ball(6.8, 0, z, 1.5, 1.05, 1.05, 0x2b3033));
    b.of(METAL, () => b.barrel(5.5, 0, z, 5, 0.72, GREY, 0.85).barrel(9, 0, z, length - 9, 0.56, GREY, 0.68).barrel(length - 0.5, 0, z, 0.5, 0.43, DARK, 1));
  }
}
function gunBarrel(b: Builder, calibre: number, length: number): void {
  const k = calibre / 127;
  b.of(METAL, () => b.barrel(0, 0, 0, length, 0.2 * k, DARK, 0.85).barrel(1.5 * k, 0, 0, 2.1 * k, 0.42 * k, GREY, 0.8)
    .barrel(length * 0.56, 0, 0, 0.9 * k, 0.29 * k, GREY, 1).barrel(length - 0.45 * k, 0, 0, 0.5 * k, 0.26 * k, DARK, 1));
}

// ---- Merchant ships -----------------------------------------------------------

/** Crew block with a glazed bridge and wings, galleries on every floor, and the funnel behind it. Returns the funnel top. */
export const funnelOf = (d: number, x: number, length: number, height: number): Place => [x - length / 2 - 2.5, d + height * 1.1 + 1, 0];
export function accommodation(b: Builder, d: number, x: number, length: number, height: number, width: number, hullColor: number, funnel = true): void {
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
  if (!funnel) return;
  const [fx, fy] = funnelOf(d, x, length, height);
  chimney(b, d, fx, fy - d - 1, width * 0.3, hullColor);
}

/** Funnel of a merchant ship, in the colour of its hull with a yellow band. */
export function chimney(b: Builder, d: number, fx: number, fh: number, fw: number, hullColor: number): void {
  b.of(LIVERY, () => b.box(fx, d, 0, 5, fh, fw, hullColor, 0.85)).box(fx, d + fh - 2.5, 0, 4.72, 1.4, fw * 0.95, YELLOW, 0.96);
  b.detail(() => {
    for (const [dx, dz, r] of [[-0.8, 0, 0.55], [0.7, 0.5, 0.35], [0.7, -0.5, 0.35]] as const) b.of(METAL, () => b.post(fx + dx, d + fh, dz * 1.5, 1.5, r, r, 0x26292b));
    b.fence(fx, d + fh, 0, 4, fw * 0.8).ladder(fx - 2.5, d, 0, fh * 0.9, STEEL);
    louvres(b, fx, d + fh * 0.45, fw * 0.47, 3, 2.6); louvres(b, fx, d + fh * 0.45, -fw * 0.47, 3, 2.6);
  });
}

/** Jib crane with cab, tackle and hook. */
export function crane(b: Builder, x: number, d: number, z: number, height: number, reach: number, color: number): void {
  b.post(x, d, z, height, 0.75, 0.6, color);
  b.box(x, d + height, z, 2, 2.2, 1.9, color, 0.9);
  const tip: Place = [x + reach, d + height + 0.6, z];
  b.lattice([x + 0.6, d + height + 0.6, z], tip, 1, 0.5, color, 0.08);
  b.detail(() => b.box(x + 0.5, d + height - 1.2, z + 1.2, 1.3, 1.5, 0.9, GLASS).rod([x - 0.6, d + height + 2.1, z], [x - 0.4, d + height + 4, z], 0.12, color, 5)
    .rod([x - 0.4, d + height + 4, z], tip, 0.04, DARK, 3).rod([x - 0.4, d + height + 4, z + 0.3], [x + reach * 0.5, d + height + 1, z + 0.2], 0.03, DARK, 3)
    .rod(tip, [tip[0], tip[1] - 3.4, z], 0.035, DARK, 3).box(tip[0], tip[1] - 4.1, z, 0.5, 0.8, 0.35, YELLOW).ladder(x - 0.8, d, z, height, STEEL));
}

/** Foremast with lights, and the store under it. */
export function foremast(b: Builder, hull: Hull, x: number, height: number): void {
  const y = hull.deckAt(x);
  b.box(x - 2.5, y, 0, 4, 1.9, 5, WHITE, 0.94).lattice([x, y, 0], [x, y + height, 0], 0.9, 0.35, WHITE, 0.08);
  b.detail(() => b.rod([x, y + height * 0.8, -1.4], [x, y + height * 0.8, 1.4], 0.07, WHITE, 4).ladder(x - 0.6, y, 0, height * 0.75, STEEL));
}

/** Width of a row of containers, and height of a layer. */
const ROW = 2.62;
const LAYER = 2.65;
/** Hatch cover with room for a block of containers on it. `uneven` rows differ by up to that many layers when the ship is full. */
export function bay(b: Builder, rng: Rng, x: number, d: number, across: number, highest: number, uneven = 2, bridge = 5.4): void {
  const wide = across * ROW;
  b.box(x, d, 0, 12.6, 0.9, wide, 0x6b7274);
  // Seen when there is nothing on it: panels, and the sockets that hold the lowest containers
  b.detail(() => {
    for (let z = -wide / 2 + 2 * ROW; z < wide / 2 - 1; z += 2 * ROW) b.box(x, d + 0.9, z, 12.4, 0.07, 0.16, 0x4f5658);
    for (let row = 0; row < across; row++) for (const e of [-5.8, 5.8]) b.box(x + e, d + 0.9, (row - (across - 1) / 2) * ROW, 0.3, 0.06, 1.9, 0xa08a3a);
  });
  for (let row = 0; row < across; row++) {
    const layers = highest - Math.floor(rng.next() * uneven);
    for (let t = 0; t < layers; t++) b.containers.push({ x, y: d + 0.9 + t * LAYER, z: (row - (across - 1) / 2) * ROW, color: CONTAINERS[Math.floor(rng.next() * CONTAINERS.length)]! });
  }
  bridgeBetween(b, x + 6.7, d, wide / 2, bridge);
}
/** How many containers side by side fit on deck here. */
export const abreast = (spec: ShipSpec, x: number, most: number): number =>
  Math.min(most, 2 * Math.floor((Math.min(halfBreadth(spec, x + 6), halfBreadth(spec, x - 6)) - 1.3) / ROW) + 1);
/** The same, as wide as the deck allows. */
export const stack = (b: Builder, rng: Rng, spec: ShipSpec, x: number, d: number, most: number, highest: number, bridge = 5.4): void =>
  bay(b, rng, x, d, abreast(spec, x, most), highest, 2, bridge);

/** Narrow walkway between two stacks, from which the crew lash the containers. */
export function bridgeBetween(b: Builder, x: number, d: number, half: number, height: number): void {
  if (!b.fine) return;
  for (let z = -half; z <= half + 0.1; z += 2.62) b.rod([x, d, z], [x, d + height, z], 0.09, 0x9a6a2c, 4);
  for (const y of [2.7, 5.4]) if (y <= height) b.box(x, d + y, 0, 0.8, 0.1, half * 2, 0x777e80).rail([[x - 0.35, d + y, -half], [x - 0.35, d + y, half]], 0x9a6a2c);
  for (let z = -half; z < half - 2.7; z += 5.24) b.rod([x, d + 0.9, z], [x, d + height, z + 2.62], 0.04, STEEL, 3);
}


/** Upright walls and a flat roof over a convex outline of points [x, z]. */
export function slab(b: Builder, outline: readonly (readonly [number, number])[], y0: number, y1: number, color: number, roof = color, sides = b.kind): void {
  const n = outline.length;
  const middle = new Vector3(outline.reduce((a, p) => a + p[0], 0) / n, (y0 + y1) / 2, outline.reduce((a, p) => a + p[1], 0) / n);
  const at = (i: number, y: number): Vector3 => new Vector3(outline[i % n]![0], y, outline[i % n]![1]);
  b.of(sides, () => { for (let i = 0; i < n; i++) b.face([at(i, y0), at(i + 1, y0), at(i + 1, y1), at(i, y1)], middle, color); });
  b.of(DECK, () => b.face(outline.map((_, i) => at(i, y1)), middle, roof));
  b.face(outline.map((_, i) => at(i, y0)), middle, color);
}

/** Thick rubber fenders along the sides, at the height of the deck. */
export function fenders(b: Builder, hull: Hull, from: number, to: number, drop: number, r: number): void {
  b.of(SOFT, () => {
    for (const side of [-1, 1]) {
      const line = hull.line(from, to, side, -r * 0.5);
      for (let i = 1; i < line.length; i++) {
        const [p, q] = [line[i - 1]!, line[i]!];
        b.rod([p[0], p[1] - drop, p[2]], [q[0], q[1] - drop, q[2]], r, 0x17191a, b.fine ? 8 : 4);
      }
    }
  });
}
/** A row of old tyres hung over the side. */
export function tyres(b: Builder, spec: ShipSpec, from: number, to: number, n: number, y: number): void {
  b.detail(() => b.of(SOFT, () => {
    for (let i = 0; i < n; i++) for (const side of [-1, 1]) {
      const x = from + ((to - from) * i) / (n - 1);
      b.add(cylinder(0.55, 0.4), 0x17191a, new Matrix4().makeRotationX(Math.PI / 2).setPosition(x, y, side * (halfBreadth(spec, x) + 0.25)));
    }
  }));
}
/** Three short torpedo tubes on a turning mount, pointing out over the side. */
export function torpedoTubes(b: Builder, x: number, y: number, z: number): void {
  const out = Math.sign(z);
  b.post(x, y, z, 0.7, 0.9, 0.8, DARK);
  for (const [dx, dy] of [[-0.4, 0.9], [0.4, 0.9], [0, 1.55]] as const) b.rod([x + dx - 1.6, y + dy, z - out * 0.7], [x + dx + 2, y + dy, z + out * 0.9], 0.3, GREY, b.fine ? 12 : 5);
}
