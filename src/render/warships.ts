import { LatheGeometry, Matrix4, Vector2 } from 'three';
import { halfBreadth, type ShipSpec } from '../sim/shipSpec';
import { GLASS, type Builder } from './builder';
import type { Hull } from './hull';
import { DECK, LIVERY, METAL, SIDE, SOFT } from './material';
import {
  DARK, FLIGHT_DECK, GREY, LIGHT, STEEL, YELLOW, cells, closeIn, crane, cylinder, deckGear, dome, door, flightDeck, house, launch, louvres, mast, panel, rafts,
  slab, torpedoTubes, tubes, whip,
} from './shipParts';

export function destroyer(b: Builder, spec: ShipSpec, hull: Hull): void {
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

export function frigate(b: Builder, spec: ShipSpec, hull: Hull): void {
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

export function patrol(b: Builder, spec: ShipSpec, hull: Hull): void {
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

export function submarine(b: Builder, spec: ShipSpec): void {
  const black = 0x262b2f;
  const r = spec.beam / 2;
  const middle = spec.freeboard - r;
  const top = spec.freeboard;
  // Drawn for the larger submarine, and shrunk for the other.
  const k = spec.length / 72;
  const h = (spec.superstructure[0]!.max.y - top) / 5.7;
  const w = spec.beam / 8;
  // A round body, blunt at the bow and drawn out to a point at the stern.
  const n = b.fine ? 64 : 24;
  const profile = Array.from({ length: n + 1 }, (_, i) => {
    const s = -1 + (2 * i) / n;
    const wide = s > 0.6 ? Math.sqrt(Math.max(0, 1 - ((s - 0.6) / 0.4) ** 2)) : s < -0.3 ? 1 - ((-0.3 - s) / 0.7) ** 2 * 0.94 : 1;
    return new Vector2(Math.max(0.02, r * wide), (s * spec.length) / 2);
  });
  b.of(SIDE, () => b.add(new LatheGeometry(profile, b.fine ? 48 : 16), black, new Matrix4().makeRotationZ(-Math.PI / 2).setPosition(0, middle, 0)));
  b.of(LIVERY, () => {
    // Fin: a round nose and a sharp tail
    for (const [x, rx] of [[11, 1.6], [8.6, 3.2], [5.4, 4.2]] as const) b.add(cylinder(1, 6.6 * h), black, new Matrix4().makeScale(rx * k, 1, 1.25 * w).setPosition((x - 1) * k, top + 2.6 * h, 0));
  });
  b.of(SOFT, () => b.box(-3 * k, top - 0.15, 0, 50 * k, 0.3, 2.4 * w, 0x1b1f22));
  b.box(9 * k, top + 3.2 * h, 0, 2.4 * k, 0.35, 9 * w, black).box(-31 * k, middle - 4.5 * w, 0, 4 * k, 9 * w, 0.6, black, 0.8).box(-31 * k, middle - 0.3, 0, 4 * k, 0.6, 11 * w, black, 0.9);
  const roof = top + 5.8 * h;
  b.of(METAL, () => b.post(9 * k, roof, 0, 3.6 * h, 0.18, 0.12, GREY).post(7.4 * k, roof, 0.35, 2.4 * h, 0.25, 0.2, GREY).post(6 * k, roof, -0.3, 3 * h, 0.14, 0.1, DARK));
  b.detail(() => {
    b.box(9 * k + 0.1, roof + 3.4 * h, 0, 0.5, 0.45, 0.4, GLASS).ball(7.4 * k, roof + 2.6 * h, 0.35, 0.34, 0.4, 0.34, LIGHT);
    for (const x of [-18, 22]) b.post(x * k, top + 0.1, 0, 0.14, 0.6, 0.6, 0x31373b);
    for (let i = 0; i < 26; i++) for (const side of [-1, 1]) b.box((-25 + i * 1.8) * k, top - 0.62 * w, side * 2.45 * w, 0.9 * k, 0.18, 0.1, 0x0d0f10);
    for (const side of [-1, 1]) for (let i = 0; i < 7; i++) b.box((4.3 + i * 0.9) * k, top + 4.3 * h, side * 1.22 * w, 0.4 * k, 0.35, 0.1, GLASS);
    b.ladder(4.5 * k, top, 1.3 * w, 5.6 * h, DARK, 'x');
  });
}

/** Small, low and fast: a wheelhouse, a gun in front and missiles behind. */
export function missileBoat(b: Builder, spec: ShipSpec, hull: Hull): void {
  const d = spec.freeboard;
  house(b, 3.5, d, 15, 3.2, 6.6, GREY, 0.92);
  b.box(5, d + 3.2, 0, 9, 2.3, 5.8, LIGHT, 0.88).box(5.3, d + 3.9, 0, 9, 0.95, 5.85, GLASS, 0.93).fence(4.5, d + 5.5, 0, 6.5, 4.4);
  b.lattice([1.5, d + 5.4, 0], [0.6, d + 10.5, 0], 1.3, 0.5, GREY, 0.07);
  for (const [h, w] of [[7.6, 3.6], [9.4, 2.4]] as const) b.rod([1, d + h, -w / 2], [1, d + h, w / 2], 0.07, DARK, 5);
  b.post(16.5, hull.deckAt(16.5) - 0.2, 0, 0.9, 1.9, 1.6, GREY);
  for (const side of [-1, 1]) {
    // Two missile tubes on each side, firing forward and outward
    for (const k of [0, 1]) {
      const x = -15 + k * 1.5;
      b.rod([x - 2.2, d + 0.9 + k * 0.1, side * 0.9], [x + 2.6, d + 2.1 + k * 0.1, side * 3.5], 0.46, GREY, b.fine ? 14 : 5)
        .rod([x + 2.5, d + 2.07 + k * 0.1, side * 3.44], [x + 2.72, d + 2.13 + k * 0.1, side * 3.57], 0.5, DARK, b.fine ? 14 : 5);
    }
    b.box(-14, d, side * 2.2, 3.6, 0.9, 0.35, DARK);
    louvres(b, -7, d + 0.4, side * 2.05, 3, 1.2);
    rafts(b, -23, d, side * 3.2, 1);
    whip(b, -3, d + 3.2, side * 2.6, 5);
    b.detail(() => b.of(METAL, () => b.post(-2.6, d + 3.2, side * 2.4, 1, 0.12, 0.12, DARK).rod([-3.2, d + 4.3, side * 2.4], [-1.2, d + 4.4, side * 2.4], 0.06, DARK, 6)));
    b.detail(() => { for (let i = 0; i < 3; i++) b.rod([9.5, d + 3.3, side * (2.2 + i * 0.3)], [10.2, d + 4.1, side * (2.4 + i * 0.35)], 0.11, DARK, 8); });
  }
  b.box(-7, d, 0, 5, 1.9, 4, GREY, 0.85).box(-7, d + 1.9, 0, 3.4, 0.25, 2.6, DARK);
  b.detail(() => { for (const z of [-0.8, 0.8]) b.of(METAL, () => b.rod([-26.5, d - 1.3, z * 2], [-28.3, d - 1.5, z * 2], 0.35, 0x2a2d2f, 12)); });
  deckGear(b, hull, -0.97, 0.985, STEEL);
}

/** A small escort that lives for hunting submarines: torpedoes along the sides and a sonar on a cable astern. */
export function corvette(b: Builder, spec: ShipSpec, hull: Hull): void {
  const d = spec.freeboard;
  house(b, 7.5, d, 23, 4.4, 10.4, GREY, 0.93);
  b.box(10, d + 4.4, 0, 14, 2.9, 9, LIGHT, 0.92).box(10.3, d + 5.3, 0, 14, 1.15, 9.1, GLASS, 0.95).fence(9.5, d + 7.3, 0, 11, 7.4);
  mast(b, 2.5, d + 5, 11, 2.7);
  b.of(SOFT, () => b.ball(11, d + 8.3, 0, 1.2, 1.2, 1.2, 0xdfe3e3));
  house(b, -14, d, 16, 4, 9, GREY);
  b.box(-10.5, d + 4, 0, 6, 4, 4.6, GREY, 0.76).box(-10.5, d + 7.9, 0, 4.2, 0.7, 3.2, DARK);
  b.post(30, hull.deckAt(30) - 0.3, 0, 1.2, 2.2, 1.8, GREY);
  for (const side of [-1, 1]) {
    torpedoTubes(b, -25.5, d, side * 4.2);
    torpedoTubes(b, -2, d, side * 5.1);
    rafts(b, -20, d + 4, side * 3.2, 2);
    whip(b, -21, d + 4, side * 3.9, 7);
    louvres(b, -10.5, d + 4.5, side * 2.15, 3.5, 2);
    dome(b, -5.5, d + 4, side * 3, 0.6);
    b.detail(() => b.of(METAL, () => b.post(4, d + 4.4, side * 4.3, 1.1, 0.14, 0.14, DARK).rod([3.4, d + 5.6, side * 4.3], [5.5, d + 5.7, side * 4.3], 0.07, DARK, 6)));
  }
  // Drum with the sonar cable, and the frame that lowers it
  b.add(cylinder(1.7, 3), 0x59636a, new Matrix4().makeRotationX(Math.PI / 2).setPosition(-36, d + 1.9, 0)).box(-36, d, 1.8, 3, 2, 0.35, DARK).box(-36, d, -1.8, 3, 2, 0.35, DARK);
  for (const z of [-2.2, 2.2]) b.rod([-43, d, z], [-46.4, d + 4, z], 0.22, YELLOW, 6);
  b.rod([-46.4, d + 4, -2.2], [-46.4, d + 4, 2.2], 0.22, YELLOW, 6);
  launch(b, -32, d + 0.8, 4);
  deckGear(b, hull, -0.97, 0.985, STEEL);
}

/** Long ranks of missile hatches and the largest radar panels afloat. */
export function cruiser(b: Builder, spec: ShipSpec, hull: Hull): void {
  const d = spec.freeboard;
  house(b, 20, d, 36, 7, 17.6, GREY, 0.95);
  house(b, 21, d + 7, 30, 7.5, 15.5, LIGHT, 0.9);
  b.box(25, d + 14.5, 0, 17, 3, 13.4, LIGHT, 0.93).box(25.3, d + 15.4, 0, 17, 1.2, 13.55, GLASS, 0.96).fence(24.5, d + 17.5, 0, 14, 11.4);
  for (const side of [-1, 1]) {
    panel(b, 27, d + 8, side * 7.6, 5.4);
    panel(b, 13, d + 8, side * 7.6, 5.4);
    panel(b, -38, d + 7.6, side * 4.7, 3.6);
    louvres(b, -9, d + 4, side * 4.3, 7, 4);
    louvres(b, -30, d + 9.6, side * 3.1, 5, 2.6);
    launch(b, -4, d + 0.9, side * 8.7);
    rafts(b, -46, d, side * 9.2, 6);
    rafts(b, 40, d, side * 8, 3);
    whip(b, 7, d + 7, side * 7.5, 10);
    whip(b, -47, d + 6, side * 6, 9);
    torpedoTubes(b, -51.5, d, side * 6.6);
    b.box(26, d + 14.2, side * 7.6, 5, 0.3, 2.4, GREY).rail([[23.5, d + 14.5, side * 6.9], [23.5, d + 14.5, side * 8.7], [28.5, d + 14.5, side * 8.7], [28.5, d + 14.5, side * 6.9]]);
    dome(b, 7.5, d + 14.5, side * 4, 1.1);
    // Radars that guide the small missiles
    b.post(34.5, d + 14.5, side * 3.4, 1.2, 0.5, 0.4, DARK).of(SOFT, () => b.ball(34.7, d + 16.3, side * 3.4, 0.5, 1.1, 1.1, 0xc9cfd1));
  }
  mast(b, 11, d + 14, 18, 4.8);
  b.box(-9, d, 0, 13, 11.5, 9.4, GREY, 0.78).box(-9, d + 11.4, 0, 9.6, 1, 6.8, DARK);
  house(b, -32, d, 32, 6, 15, GREY);
  house(b, -38, d + 6, 13, 6, 10, LIGHT, 0.92);
  b.box(-27, d + 6, 0, 9, 7, 7, GREY, 0.8).box(-27, d + 12.9, 0, 6.8, 0.9, 5.2, DARK);
  mast(b, -39, d + 12, 10, 2.6);
  b.detail(() => { for (const [x, y] of [[-9, d + 12], [-27, d + 13.4]] as const) for (const k of [-2.4, 0, 2.4]) b.of(METAL, () => b.post(x + k, y, 0, 1.1, 0.8, 0.8, 0x2a2d2f)); });
  closeIn(b, 37, d + 7, 0, 1);
  closeIn(b, -45.5, d + 6, 0, -1);
  tubes(b, -17.5, d, 5.6); tubes(b, 0.3, d, 0);
  cells(b, 42, hull.deckAt(46) - 0.1, 0, 8, 6);
  cells(b, -56, d, 0, 3, 6);
  house(b, -62, d, 8, 2.7, 8, GREY, 0.94);
  flightDeck(b, -79, d, 23, 16);
  deckGear(b, hull, -0.6, 0.985, STEEL);
}

/** Where helicopters stand on the deck of a carrier. */
export const HELIPADS: readonly (readonly [number, number])[] = [[-76, -4], [-48, -4], [32, -4], [60, -4], [4, -5]];
/** A flat deck from end to end over a hangar, with everything else in a tower to starboard. */
export function carrier(b: Builder, spec: ShipSpec, hull: Hull): void {
  const d = spec.freeboard;
  const edge: [number, number][] = [[-99, 15], [-90, 16.6], [66, 16.6], [90, 11], [101, 7.5]];
  slab(b, [...edge, ...edge.map(([x, z]): [number, number] => [x, -z]).reverse()], d - 1, d + 0.5, GREY, FLIGHT_DECK, LIVERY);
  const top = d + 0.5;
  const white = 0xd8dcdf;
  b.box(0, top, -4, 186, 0.05, 0.35, white).box(0, top, -12.5, 172, 0.05, 0.25, 0xd6b13c);
  b.detail(() => {
    for (const [x, z] of HELIPADS) for (let i = 0; i < 24; i++) {
      const [s, t] = [(i / 24) * 2 * Math.PI, ((i + 1) / 24) * 2 * Math.PI];
      b.rod([x + 6 * Math.cos(s), top, z + 6 * Math.sin(s)], [x + 6 * Math.cos(t), top, z + 6 * Math.sin(t)], 0.12, white, 3);
    }
    for (const side of [-1, 1]) for (let x = -88; x < 64; x += 3) {
      b.rod([x, top - 0.2, side * 16.6], [x, top, side * 18], 0.05, DARK, 3).rod([x, top, side * 18], [x + 3, top, side * 18], 0.04, DARK, 3).rod([x, top - 0.1, side * 17.3], [x + 3, top - 0.1, side * 17.3], 0.03, DARK, 3);
    }
    // Lift to the hangar, and the joints of the deck
    b.box(-28, top, -6, 15, 0.04, 9, 0x353a3e);
    for (const [x, z, sx, sz] of [[-28, -10.5, 15, 0.15], [-28, -1.5, 15, 0.15], [-35.5, -6, 0.15, 9], [-20.5, -6, 0.15, 9]] as const) b.box(x, top + 0.03, z, sx, 0.05, sz, 0xd6b13c);
  });
  // Openings of the hangar and galleries under the deck
  for (const side of [-1, 1]) {
    for (let i = 0; i < 6; i++) b.box(-70 + i * 24, d - 6.5, side * (Math.min(16, halfBreadth(spec, -70 + i * 24)) + 0.05), 9, 3.6, 0.3, 0x23282b);
    for (const x of [-58, 14]) b.detail(() => launch(b, x, d - 5.6, side * 16.9));
  }
  // The tower
  const z = 11.6;
  b.box(2, top, z, 48, 6, 7, GREY, 0.97).box(4, top + 6, z, 38, 4.6, 6.4, LIGHT, 0.95).box(13, top + 10.6, z, 17, 3, 7.4, LIGHT, 0.95).box(13.2, top + 11.5, z, 17, 1.2, 7.5, GLASS, 0.97);
  b.box(-12, top + 6, z, 10, 8.5, 4.8, GREY, 0.8).box(-12, top + 14.4, z, 7.4, 0.8, 3.6, DARK);
  b.box(-4, top + 10.6, z, 7, 2.6, 5, GREY, 0.95).box(-4.2, top + 11.2, z - 0.1, 7, 1, 5.1, GLASS, 0.98);
  b.fence(4, top + 10.6, z, 36, 6).fence(13, top + 13.6, z, 15, 6);
  b.lattice([6, top + 13.5, z], [6, top + 26, z], 2.6, 0.8, GREY, 0.11);
  for (const [h, w] of [[17, 6], [20.5, 7], [23.5, 4]] as const) b.rod([6, top + h, z - w / 2], [6, top + h, z + w / 2], 0.13, DARK, 6);
  b.detail(() => {
    for (const k of [-2, 0, 2]) b.of(METAL, () => b.post(-12 + k, top + 15, z, 1.1, 0.7, 0.7, 0x2a2d2f));
    for (const x of [-16, 0, 12, 20]) door(b, x, top, z - 3.5, 'x');
    for (const x of [-18, -6, 10, 22]) b.box(x, top + 2.6, z - 3.5, 2.4, 0.9, 0.12, 0x23282b);
    b.ladder(-21.9, top, z, 6, STEEL);
  });
  dome(b, 19, top + 13.6, z + 1.8, 1); dome(b, -19, top + 6, z, 1.2); dome(b, 24, top + 6, z, 0.9);
  for (const x of [-20, 23]) whip(b, x, top + 6, z + 2.6, 9);
  closeIn(b, 31.5, top, 13, 1); closeIn(b, -92, top, 11, -1); closeIn(b, 84, top, -7, 1);
  cells(b, -88, top, -10, 3, 2);
  b.detail(() => { for (const x of [-26, 30]) b.box(x, top, 13, 3.2, 1.5, 1.7, YELLOW).box(x + 0.9, top + 1.5, 13, 1, 0.7, 1.4, GLASS); });
  void hull;
}

/** Nine heavy guns, a tower mast, two funnels and rows of small turrets. */
export function battleship(b: Builder, spec: ShipSpec, hull: Hull): void {
  const d = spec.freeboard;
  const teak = 0x8d7350;
  house(b, -2, d, 64, 5, 22, GREY, 0.97);
  house(b, 0, d + 5, 48, 4, 15, LIGHT, 0.96);
  house(b, 2, d + 9, 38, 4, 11, GREY, 0.95);
  b.of(DECK, () => b.box(-2, d + 4.96, 0, 61.5, 0.1, 21, teak));
  // Forward tower with the bridge, and the great rangefinder on top
  b.box(14, d + 13, 0, 17, 5, 11, LIGHT, 0.92).box(16.5, d + 18, 0, 11, 2.8, 12.5, LIGHT, 0.95).box(16.8, d + 18.8, 0, 11, 1.1, 12.6, GLASS, 0.97)
    .box(13, d + 20.8, 0, 9, 7, 7, GREY, 0.85).fence(16, d + 20.8, 0, 11, 11);
  b.post(13, d + 27.8, 0, 2.6, 3.2, 2.8, LIGHT).box(13, d + 28.6, 0, 1.8, 1.4, 14, GREY, 0.97);
  b.lattice([9, d + 27, 0], [8, d + 41, 0], 1.9, 0.6, GREY, 0.1);
  for (const [h, w] of [[33, 9], [37, 6]] as const) b.rod([8.5, d + h, -w / 2], [8.5, d + h, w / 2], 0.14, DARK, 6);
  // Funnels, leaning back a little
  for (const x of [-1, -19]) {
    b.post(x, d + 9, 0, 11, 3.9, 3.4, GREY).post(x, d + 19.8, 0, 1.4, 3.7, 3.7, DARK);
    b.detail(() => { for (const y of [13, 16]) b.post(x, d + y, 0, 0.3, 4, 4, LIGHT); b.ladder(x - 3.8, d + 9, 0, 10, STEEL); });
  }
  // After tower with a second rangefinder
  b.box(-29, d + 9, 0, 8, 7, 7, LIGHT, 0.9).post(-29, d + 16, 0, 1.8, 2.3, 2, GREY).box(-29, d + 16.5, 0, 1.4, 1.1, 10, GREY);
  b.lattice([-25, d + 13, 0], [-25, d + 30, 0], 1.6, 0.5, GREY, 0.09);
  const barrels = (x: number, y: number, z: number): void => {
    // Twin small turrets along the sides
    const out = Math.sign(z);
    b.post(x, y - 1.2, z, 1.4, 2.4, 2.3, GREY).box(x, y, z, 4.8, 2.3, 3.8, LIGHT, 0.84);
    b.of(METAL, () => { for (const k of [-0.7, 0.7]) b.rod([x + k, y + 1.3, z + out * 1.4], [x + k, y + 1.9, z + out * 6], 0.13, DARK, b.fine ? 8 : 4); });
  };
  for (const side of [-1, 1]) {
    for (const x of [-25, -14, 8, 19]) barrels(x, d + 5.1, side * 8.8);
    barrels(-3, d + 1, side * 13);
    closeIn(b, 26, d + 5, side * 6, 1);
    closeIn(b, -31.5, d + 5, side * 5, -1);
    launch(b, -37, d + 0.9, side * 11);
    rafts(b, -34, d + 5, side * 9, 3); rafts(b, 2, d + 9, side * 4.6, 4);
    whip(b, 20, d + 13, side * 4, 9); whip(b, -32, d + 9, side * 3, 8);
    dome(b, 21, d + 13, side * 3.6, 0.9);
    // Small guns behind shields
    for (const x of [88, 96, -84, -92, -100]) {
      const z = side * Math.max(1.8, halfBreadth(spec, x) - 3);
      const y = hull.deckAt(x);
      b.post(x, y, z, 1, 1.1, 0.9, GREY).box(x + 0.4, y + 0.9, z, 0.2, 1.3, 2, LIGHT);
      b.of(METAL, () => { for (const k of [-0.4, 0.4]) b.rod([x - 0.6, y + 1.5, z + k], [x + 2.8, y + 2.1, z + k], 0.07, DARK, b.fine ? 6 : 3); });
    }
  }
  // Breakwater on the foredeck
  for (const side of [-1, 1]) b.rod([92, hull.deckAt(92) + 0.5, side * 0.5], [86, hull.deckAt(88) + 0.5, side * 9], 0.55, GREY, 4);
  crane(b, -122, d, 0, 5, -7, GREY);
  deckGear(b, hull, -0.97, 0.985, STEEL);
}
