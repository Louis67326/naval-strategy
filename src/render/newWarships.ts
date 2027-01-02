import { Matrix4 } from 'three';
import { halfBreadth, type ShipSpec } from '../sim/shipSpec';
import { GLASS, type Builder } from './builder';
import type { Hull } from './hull';
import { LIVERY, METAL, SOFT } from './material';
import {
  DARK, FLIGHT_DECK, GREY, LIGHT, ORANGE, STEEL, YELLOW, cells, closeIn, crane, cylinder, deckGear, dome, door, flightDeck, house, launch, louvres, mast, panel, rafts,
  slab, whip, type Place,
} from './shipParts';
import { submarine } from './warships';

const WHITE_PAINT = 0xd8dcdf;
const sides = [-1, 1] as const;

/** Wheelhouse with windows all round and a rail on the roof. */
function bridge(b: Builder, x: number, y: number, long: number, high: number, wide: number, taper = 0.92): void {
  b.box(x, y, 0, long, high, wide, LIGHT, taper).box(x + 0.25, y + high * 0.32, 0, long, high * 0.4, wide * 1.015, GLASS, 0.96).fence(x, y + high, 0, long * 0.8, wide * 0.8);
}
function uptake(b: Builder, x: number, y: number, long: number, high: number, wide: number, pipes = 2): void {
  b.box(x, y, 0, long, high, wide, GREY, 0.78).box(x, y + high - 0.1, 0, long * 0.72, 0.8, wide * 0.72, DARK);
  b.detail(() => { for (let i = 0; i < pipes; i++) b.of(METAL, () => b.post(x + (i - (pipes - 1) / 2) * long * 0.3, y + high + 0.5, 0, 0.9, wide * 0.1, wide * 0.1, 0x2a2d2f)); });
  for (const s of sides) louvres(b, x, y + high * 0.35, s * wide * 0.47, long * 0.6, high * 0.35);
}
/** Under a gun that stands higher than the deck. */
const stand = (b: Builder, hull: Hull, x: number, top: number, r: number): void => { const y = hull.deckAt(x) - 0.4; b.post(x, y, 0, top - y, r * 1.1, r, GREY); };
/** Yellow frame over the stern. */
function gantry(b: Builder, x: number, y: number, wide: number, high: number): void {
  for (const s of sides) b.rod([x + 2.5, y, s * wide], [x - 1, y + high, s * wide], 0.22, YELLOW, 6);
  b.rod([x - 1, y + high, -wide], [x - 1, y + high, wide], 0.22, YELLOW, 6);
}

export function gunboat(b: Builder, spec: ShipSpec, hull: Hull): void {
  const d = spec.freeboard;
  house(b, 0.5, d, 14, 2.7, 6.2, GREY, 0.93);
  bridge(b, 2.5, d + 2.7, 8, 2.3, 5.4);
  b.lattice([-1, d + 4.6, 0], [-1.6, d + 9.6, 0], 1.2, 0.4, GREY, 0.07);
  for (const [h, w] of [[7, 3.2], [8.6, 2]] as const) b.rod([-1.3, d + h, -w / 2], [-1.3, d + h, w / 2], 0.07, DARK, 5);
  uptake(b, -4.6, d + 2.7, 3, 1.6, 2.6, 1);
  for (const s of sides) { rafts(b, -3, d, s * 3.5, 1); whip(b, -4, d + 2.7, s * 2.4, 5); dome(b, -2.6, d + 2.7, s * 1.9, 0.4); }
  launch(b, -19, d + 0.7, 0.9);
  stand(b, hull, 14, 3.4, 1.2);
  deckGear(b, hull, -0.97, 0.985, STEEL);
}

export function torpedoBoat(b: Builder, spec: ShipSpec, hull: Hull): void {
  const d = spec.freeboard;
  house(b, 0.5, d, 11, 2.2, 5, GREY, 0.9);
  bridge(b, 1.5, d + 2.2, 6.5, 2, 4.4, 0.85);
  b.lattice([-1.4, d + 3.8, 0], [-2.4, d + 8, 0], 1, 0.35, GREY, 0.06);
  for (const [h, w] of [[6.2, 2.8], [7.3, 1.8]] as const) b.rod([-2, d + h, -w / 2], [-2, d + h, w / 2], 0.06, DARK, 5);
  for (const s of sides) {
    // Two long tubes on each side, pointing a little outwards
    for (const [x, z] of [[9, 1.5], [-4, 2.95]] as const) {
      b.of(METAL, () => b.rod([x - 4, d + 0.85, s * z], [x + 4, d + 1.05, s * (z + 0.3)], 0.42, GREY, b.fine ? 16 : 6).rod([x + 3.9, d + 1.04, s * (z + 0.3)], [x + 4.4, d + 1.06, s * (z + 0.32)], 0.47, DARK, b.fine ? 16 : 6));
      b.detail(() => { for (const k of [-2.6, 0, 2.4]) b.box(x + k, d, s * (z + 0.15), 0.4, 0.6, 0.9, DARK); b.ball(x - 4, d + 0.85, s * z, 0.45, 0.42, 0.42, DARK); });
    }
    b.detail(() => b.of(METAL, () => b.rod([-19.8, d - 1.3, s * 1.6], [-21.6, d - 1.5, s * 1.6], 0.35, 0x2a2d2f, 12)));
    whip(b, -3, d + 2.2, s * 2, 4.5);
  }
  b.box(-16, d, 0, 5, 1.1, 4, GREY, 0.85).box(-16, d + 1.1, 0, 3.4, 0.2, 2.6, DARK);
  rafts(b, -14.5, d + 1.2, 0, 1);
  deckGear(b, hull, -0.97, 0.985, STEEL);
}

export function rocketShip(b: Builder, spec: ShipSpec, hull: Hull): void {
  const d = spec.freeboard;
  house(b, -4, d, 20, 3.9, 10.4, GREY, 0.95);
  house(b, 1.5, d + 3.9, 9, 3, 8.6, LIGHT, 0.94);
  bridge(b, 2, d + 6.9, 7.5, 2.5, 8);
  mast(b, -2, d + 5, 11, 2.4);
  // Rockets are loaded from flat armoured stores beside each launcher.
  for (const x of [13.5, -18]) {
    b.box(x, d - 0.2, 0, 7.5, 2, 8, GREY, 0.94);
    b.detail(() => { for (const z of [-2.4, 0, 2.4]) b.box(x, d + 1.8, z, 5.6, 0.2, 1.7, DARK); });
  }
  uptake(b, -34, d, 5, 4, 5);
  stand(b, hull, 23, 5, 2.6); stand(b, hull, -26, 5, 2.6);
  for (const s of sides) {
    rafts(b, -12, d + 3.9, s * 4.2, 1); whip(b, -6, d + 3.9, s * 4.4, 7); dome(b, -5.5, d + 3.9, s * 3.2, 0.6);
    launch(b, -36, d + 0.8, s * 4.6);
  }
  deckGear(b, hull, -0.97, 0.985, STEEL);
}

/** No corner that would send a radar beam straight back. */
export function stealth(b: Builder, spec: ShipSpec, hull: Hull): void {
  const d = spec.freeboard;
  b.box(-3, d - 0.3, 0, 38, 6.3, 11, GREY, 0.8);
  b.box(3, d + 5.9, 0, 17, 2.6, 7.6, LIGHT, 0.78).box(3.4, d + 6.7, 0, 16, 0.9, 7.4, GLASS, 0.93);
  b.box(-3, d + 7, 0, 6, 9, 4.6, GREY, 0.35);
  b.box(-14, d + 5.9, 0, 9, 1.6, 6, DARK, 0.8);
  for (const s of sides) {
    panel(b, -3, d + 9, s * 1.95, 1.7);
    b.detail(() => {
      for (const x of [-17, -8, 2, 9]) b.box(x, d + 0.4, s * 5.2, 1, 2, 0.35, 0x6e7981);
      for (let i = 0; i < 9; i++) b.box(-14 + i * 0.9 - 3.6, d + 7.45, s * 1.5, 0.45, 0.12, 2, 0x1d2124);
      for (const x of [-20, -5, 7]) b.box(x, d + 3.4, s * 4.9, 2.4, 0.8, 0.3, 0x23282b);
      b.of(SOFT, () => b.ball(-3 + s * 1.6, d + 15.6, 0, 0.5, 0.6, 0.5, 0xdfe3e3));
    });
  }
  // Square jammer faces on the corners of the roof
  for (const s of sides) for (const x of [-9, 9.6]) b.box(x, d + 5.6, s * 3.3, 1.4, 1.5, 1.4, LIGHT, 0.7);
  cells(b, -31, d, 0, 4, 2);
  stand(b, hull, 25, 6.4, 1.8);
  // Smooth hatches over ropes and anchors in place of winches and rails
  b.detail(() => { for (const x of [-38, -24.5, 15, 33]) for (const s of sides) b.box(x, hull.deckAt(x), s * Math.min(2.2, halfBreadth(spec, x) * 0.5), 2.6, 0.12, 1.5, 0x6e7981).box(x, hull.deckAt(x) + 0.12, s * Math.min(2.2, halfBreadth(spec, x) * 0.5), 2, 0.06, 1, 0x77828a); });
  b.detail(() => { for (let x = -40; x < 34; x += 2) for (const s of sides) b.post(x, hull.deckAt(x), s * (halfBreadth(spec, x) - 0.3), 0.12, 0.1, 0.1, DARK); });
}

export function hunter(b: Builder, spec: ShipSpec, hull: Hull): void {
  const d = spec.freeboard;
  house(b, 14, d, 29, 5, 12.6, GREY, 0.94);
  house(b, 16, d + 5, 20, 3.8, 10.6, LIGHT, 0.92);
  bridge(b, 18, d + 8.8, 12, 2.7, 10);
  mast(b, 7, d + 9, 13, 3.4);
  uptake(b, -6, d, 9, 9, 6.5);
  house(b, -23, d, 21, 7, 12.6, GREY, 0.96); // hangar
  b.detail(() => {
    b.box(-33.4, d + 0.3, 0, 0.3, 5.6, 7, DARK);
    for (let k = 1; k < 9; k++) b.box(-33.6, d + 0.3 + k * 0.6, 0, 0.2, 0.08, 7, GREY);
  });
  // Rockets that throw depth charges: a fan of twelve short tubes on each side before the bridge
  for (const s of sides) {
    const x = 33.5;
    const y = hull.deckAt(x);
    b.post(x, y, s * 2.6, 1, 1.3, 1.1, GREY);
    for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) b.rod([x - 1, y + 1.2 + j * 0.75, s * 2.6 + (i - 1) * 0.8], [x + 1.6, y + 2.3 + j * 0.75, s * 2.6 + (i - 1) * 0.95], 0.34, j ? LIGHT : GREY, b.fine ? 12 : 5);
    launch(b, -1, d + 0.9, s * 6.9); rafts(b, -20, d, s * 6.9, 4); whip(b, -28, d + 7, s * 5.4, 8); whip(b, 25, d + 5, s * 4.6, 6);
    dome(b, -15, d + 7, s * 3.4, 0.8);
  }
  closeIn(b, -30, d + 7, 0, -1);
  flightDeck(b, -48, d, 27, 13);
  // Sonar on a cable, let out through the stern
  b.add(cylinder(1.5, 3.4), ORANGE, new Matrix4().makeRotationX(Math.PI / 2).setPosition(-62.6, d + 1.7, 0)).box(-62.6, d, 1.5, 2, 1.8, 0.3, DARK).box(-62.6, d, -1.5, 2, 1.8, 0.3, DARK);
  stand(b, hull, 46, 7.4, 1.8);
  deckGear(b, hull, -0.46, 0.985, STEEL);
}

export function minelayer(b: Builder, spec: ShipSpec, hull: Hull): void {
  const d = spec.freeboard;
  house(b, 9, d, 25, 5, 11.4, GREY, 0.94);
  house(b, 11, d + 5, 17, 3.2, 9.6, LIGHT, 0.92);
  bridge(b, 12, d + 8.2, 10, 2.6, 9);
  mast(b, 3, d + 7, 11, 2.6);
  uptake(b, -1, d + 5, 6, 4, 4.6);
  // Two rails with the mines on them, running out over the stern
  for (const s of sides) {
    for (const k of [-0.55, 0.55]) b.box(-27, d, s * 3.6 + k, 46, 0.25, 0.14, DARK);
    for (let i = 0; i < 15; i++) {
      const x = -7 - i * 2.7;
      b.box(x, d + 0.2, s * 3.6, 1.7, 0.45, 1.5, 0x59636a);
      b.of(SOFT, () => { if (b.fine) b.ball(x, d + 1.4, s * 3.6, 0.85, 0.85, 0.85, 0x2f3436); else b.box(x, d + 0.6, s * 3.6, 1.4, 1.4, 1.4, 0x2f3436); });
      b.detail(() => { for (const [dx, dz] of [[0.5, 0.5], [-0.5, 0.5], [0.5, -0.5], [-0.5, -0.5]] as const) b.rod([x + dx, d + 1.85, s * 3.6 + dz], [x + dx * 1.5, d + 2.25, s * 3.6 + dz * 1.5], 0.07, 0x7a8288, 5); });
    }
    b.rod([-50, d, s * 3.6], [-52.5, d - 1.2, s * 3.6], 0.3, YELLOW, 5);
    rafts(b, 0, d + 5, s * 4.5, 2); whip(b, 1, d + 5, s * 5, 7); dome(b, 18, d + 8.2, s * 3, 0.7);
  }
  crane(b, -6, d, 0, 6, -9, YELLOW);
  launch(b, 24, d + 0.9, 3.8);
  stand(b, hull, 33, 6.2, 1.8);
  deckGear(b, hull, -0.9, 0.985, STEEL);
}

export function minehunter(b: Builder, spec: ShipSpec, hull: Hull): void {
  const d = spec.freeboard;
  house(b, 4, d, 17, 3.4, 8, LIGHT, 0.94);
  bridge(b, 6, d + 3.4, 9, 2.5, 7.4);
  b.lattice([2, d + 5.8, 0], [1.6, d + 12, 0], 1.3, 0.5, GREY, 0.08);
  for (const [h, w] of [[8.5, 4], [10.6, 2.6]] as const) b.rod([1.8, d + h, -w / 2], [1.8, d + h, w / 2], 0.08, DARK, 5);
  uptake(b, -2, d + 3.4, 3.4, 2.6, 3.4, 1);
  for (const s of sides) {
    // Orange underwater robots on their cradles
    b.of(SOFT, () => b.barrel(-16, d + 0.95, s * 2.6, 3.4, 0.45, ORANGE, 0.9).ball(-12.6, d + 0.95, s * 2.6, 0.5, 0.42, 0.42, 0x23282b).ball(-16, d + 0.95, s * 2.6, 0.5, 0.45, 0.45, ORANGE));
    b.detail(() => { for (const x of [-15.4, -13.4]) b.box(x, d, s * 2.6, 0.3, 0.6, 1.2, DARK); b.box(-15.6, d + 1.35, s * 2.6, 0.6, 0.5, 0.1, ORANGE); });
    rafts(b, -6, d, s * 4.4, 1); whip(b, -3.5, d + 3.4, s * 3.2, 5);
  }
  crane(b, -9.5, d, 0, 4.5, -7, YELLOW);
  b.add(cylinder(1.1, 2.4), 0x59636a, new Matrix4().makeRotationX(Math.PI / 2).setPosition(-20.5, d + 1.2, 0));
  gantry(b, -25.5, d, 2.6, 4);
  stand(b, hull, 18.5, 4.2, 1.2);
  deckGear(b, hull, -0.97, 0.985, STEEL);
}

export function airDefence(b: Builder, spec: ShipSpec, hull: Hull): void {
  const d = spec.freeboard;
  house(b, 15, d, 31, 6.5, 15.6, GREY, 0.94);
  // One great slanted tower with a radar on each face
  b.box(15, d + 6.4, 0, 22, 8, 13, LIGHT, 0.78);
  b.box(15.4, d + 9.6, 0, 19.4, 1.1, 11.9, GLASS, 0.97);
  b.box(13, d + 14.3, 0, 10, 9, 8, GREY, 0.55);
  for (const s of sides) {
    panel(b, 9.5, d + 7, s * 6.1, 4.6); panel(b, 20, d + 11.4, s * 5.2, 2.2); panel(b, 13, d + 15.3, s * 3.5, 3.4);
    launch(b, -7, d + 0.9, s * 7.4); rafts(b, -37, d, s * 7.5, 5); rafts(b, 32, d, s * 6.6, 2);
    whip(b, 3, d + 6.5, s * 6.5, 9); whip(b, -40, d + 5.5, s * 5, 8); dome(b, 2.4, d + 6.5, s * 4, 0.9);
    b.box(18, d + 9.3, s * 6.9, 4, 0.3, 2, GREY).rail([[16, d + 9.6, s * 6], [16, d + 9.6, s * 7.8], [20, d + 9.6, s * 7.8], [20, d + 9.6, s * 6]]);
  }
  b.rod([13, d + 23, 0], [13, d + 28, 0], 0.25, DARK, 6);
  for (const [h, w] of [[24.4, 5], [26.4, 3]] as const) b.rod([13, d + h, -w / 2], [13, d + h, w / 2], 0.12, DARK, 6);
  house(b, -25, d, 34, 5.5, 13, GREY);
  uptake(b, -14, d + 5.5, 9, 5.5, 7, 3);
  // The laser: a ball with a glass eye on a turntable
  b.post(-26, d + 5.5, 0, 2.6, 2.6, 2.2, LIGHT).box(-26, d + 7.6, 1.9, 1.8, 2.8, 0.7, GREY, 0.9).box(-26, d + 7.6, -1.9, 1.8, 2.8, 0.7, GREY, 0.9);
  b.of(SOFT, () => b.ball(-26, d + 9.7, 0, 1.6, 1.6, 1.6, 0xe4e7e7)).rod([-27.3, d + 10.1, 0], [-27.75, d + 10.25, 0], 0.95, 0x1b3a5c, b.fine ? 18 : 6);
  closeIn(b, 28.5, d + 6.5, 0, 1);
  cells(b, 35, hull.deckAt(38) - 0.1, 0, 5, 5);
  cells(b, -40.5, d + 5.5, 0, 3, 4);
  flightDeck(b, -59, d, 30, 14.5);
  stand(b, hull, 52, 7.6, 2.9);
  deckGear(b, hull, -0.56, 0.985, STEEL);
}

export function railgunCruiser(b: Builder, spec: ShipSpec, hull: Hull): void {
  const d = spec.freeboard;
  house(b, 10, d, 36, 7, 16, GREY, 0.93);
  b.box(13, d + 6.9, 0, 26, 5.5, 13.4, LIGHT, 0.86);
  bridge(b, 15, d + 12.3, 17, 2.8, 11, 0.9);
  b.box(6, d + 12, 0, 9, 9, 7, GREY, 0.5);
  b.lattice([6, d + 20.6, 0], [6, d + 27, 0], 1.8, 0.7, GREY, 0.1);
  for (const [h, w] of [[22.5, 7], [25, 4.4]] as const) b.rod([6, d + h, -w / 2], [6, d + h, w / 2], 0.13, DARK, 6);
  house(b, -32, d, 40, 8.5, 14, GREY, 0.96);
  // Banks of capacitors with cooling fins, which feed the gun
  for (const s of sides) {
    b.detail(() => {
      for (let i = 0; i < 5; i++) { b.box(30 + i * 2.1, hull.deckAt(34) - 0.2, s * 5, 1.5, 1.9, 2.3, 0x6b767d, 0.94); for (let k = 0; k < 4; k++) b.box(29.5 + i * 2.1 + k * 0.33, hull.deckAt(34) + 1.7, s * 5, 0.1, 0.35, 2, DARK); }
    });
    b.rod([41, hull.deckAt(41) + 0.5, s * 4.6], [51, hull.deckAt(50) + 0.6, s * 2.6], 0.28, 0xa8552a, 8);
    panel(b, 20, d + 7.6, s * 6.5, 4); panel(b, 6, d + 12.8, s * 3.1, 3.4);
    launch(b, -6.5, d + 0.9, s * 8); rafts(b, -50, d, s * 8.2, 6); whip(b, -4, d + 7, s * 6.4, 10); whip(b, -50, d + 8.5, s * 5.4, 8);
    dome(b, 24, d + 12.3, s * 4, 0.9); dome(b, -16, d + 8.5, s * 4.4, 1);
  }
  uptake(b, -24, d + 8.5, 11, 6, 7.4, 3);
  closeIn(b, 24.5, d + 7, 0, 1); closeIn(b, -36, d + 8.5, 0, -1);
  cells(b, 30, hull.deckAt(32) - 0.1, 0, 3, 4);
  // Launching rail for drones
  b.rod([-61, d + 0.9, 0], [-53.5, d + 2.6, 0], 0.16, YELLOW, 5).post(-60, d, 0, 0.9, 0.3, 0.2, DARK).post(-54.5, d, 0, 2.3, 0.3, 0.2, DARK);
  flightDeck(b, -72, d, 22, 14.5);
  stand(b, hull, 54, 7.9, 4.4);
  deckGear(b, hull, -0.58, 0.985, STEEL);
}

export function arsenalShip(b: Builder, spec: ShipSpec, hull: Hull): void {
  const d = spec.freeboard;
  house(b, -54, d, 24, 7, 17, GREY, 0.93);
  house(b, -53, d + 7, 17, 3.2, 14, LIGHT, 0.92);
  bridge(b, -52, d + 10.2, 12, 2.8, 13);
  mast(b, -56, d + 11, 11, 3);
  uptake(b, -72, d, 9, 9, 7, 3);
  // Hatches nearly from end to end
  for (const x of [-32, -8, 16, 40]) for (const s of sides) cells(b, x, hull.deckAt(x + 5), s * 5, 5, 2);
  b.box(6, d, 0, 84, 1.4, 2.4, GREY, 0.9);
  b.detail(() => { for (let x = -34; x < 46; x += 8) b.box(x, d + 1.4, 0, 2, 0.5, 1.4, DARK).post(x + 4, d + 1.4, 0, 0.8, 0.25, 0.25, LIGHT); });
  for (const s of sides) {
    launch(b, -56, d + 0.9, s * 10.3); rafts(b, -49, d, s * 9.7, 3); whip(b, -63, d + 7, s * 7, 9); dome(b, -60, d + 7, s * 4.6, 1);
    b.detail(() => { for (let x = -36; x < 54; x += 6) b.rod([x, d, s * 9.5], [x, d + 0.6, s * 9.5], 0.2, DARK, 8); b.rod([-38, d + 0.5, s * 9.5], [52, d + 0.5, s * 9.5], 0.1, 0xa8552a, 5); });
  }
  b.rod([-86, d + 0.9, 3], [-79, d + 2.6, 3], 0.16, YELLOW, 5).post(-85, d, 3, 0.9, 0.3, 0.2, DARK).post(-80, d, 3, 2.3, 0.3, 0.2, DARK);
  deckGear(b, hull, -0.97, 0.985, STEEL);
}

export function missileSubmarine(b: Builder, spec: ShipSpec): void {
  submarine(b, spec);
  const top = spec.freeboard;
  // A long hump over the missile tubes behind the fin
  b.of(LIVERY, () => b.box(-19, top - 1.1, 0, 33, 1.9, 6.4, 0x262b2f, 0.86));
  cells(b, -28.5, top + 0.5, 0, 6, 2);
}

/** Where jets stand when they are not flying. */
export const JET_PADS: readonly (readonly [number, number])[] = [[46, 15], [64, 14], [82, 12], [-52, 15], [-70, 15], [-88, 14]];
export function aircraftCarrier(b: Builder, spec: ShipSpec, hull: Hull): void {
  const d = spec.freeboard;
  const top = d + 0.5;
  slab(b, [[-140, 21], [-118, 25], [50, 25], [104, 17], [141, 11], [141, -11], [100, -15], [62, -30], [-76, -30], [-112, -23], [-140, -20]], d - 1.2, top, GREY, FLIGHT_DECK, LIVERY);
  // Sponsons under the overhang, so that it grows out of the hull
  for (const [x, long, s] of [[-10, 130, -1], [-34, 150, 1]] as const) b.box(x, d - 5, s * 20.5, long, 4, 7, GREY, 0.98);
  const line = (x1: number, z1: number, x2: number, z2: number, r: number, color = WHITE_PAINT): void => { b.rod([x1, top + 0.01, z1], [x2, top + 0.01, z2], r, color, 4); };
  // The angled landing strip and the two catapults at the bow
  line(-136, 2, 58, -28, 0.3); line(-136, 14, 62, -10, 0.3); line(-136, 8, 60, -19, 0.18, YELLOW);
  for (const [z1, z2] of [[8.5, 6], [-4.5, -6]] as const) b.box(95, top, (z1 + z2) / 2, 86, 0.05, 0.5, DARK);
  b.detail(() => {
    for (const x of [-92, -84, -76, -68]) line(x, 9 - (x + 92) * 0.13, x - 1.6, -5 - (x + 92) * 0.13, 0.07, 0x1b1e20); // arrester wires
    for (const [x, z1] of [[-118, -1], [-112, -2]] as const) for (let k = 0; k < 7; k++) line(x + 2, z1 + k * 2, x + 9, z1 + k * 2 - 1, 0.3);
    for (const x of [48, 54]) b.turned(x, top + 1.2, 7, Math.PI / 2, () => b.box(0, 0, 0, 9, 2.6, 0.3, 0x59636a, 0.95));
    for (const s of sides) for (let x = -112; x < 48; x += 4) {
      const z = s * (s < 0 ? (x < -76 ? 23 + (x + 112) * 0.19 : 30) : 25);
      b.rod([x, top - 0.2, z], [x, top, z + s * 1.5], 0.05, DARK, 3).rod([x, top, z + s * 1.5], [x + 4, top, z + s * 1.5], 0.04, DARK, 3);
    }
    // Lifts at the edge of the deck
    for (const x of [30, -44]) for (const [dx, dz, sx, sz] of [[0, -6.5, 16, 0.2], [0, 6.5, 16, 0.2], [-8, 0, 0.2, 13], [8, 0, 0.2, 13]] as const) b.box(x + dx, top, 18.3 + dz, sx, 0.06, sz, YELLOW);
    for (const pad of JET_PADS) for (const k of [-1, 1]) line(pad[0] - 5, pad[1] + k * 5.4, pad[0] + 5, pad[1] + k * 5.4, 0.08, 0xd6b13c);
  });
  // Openings of the hangar, clear of the name
  for (const s of sides) for (const x of [-112, -18, 6, 30]) b.box(x, d - 9.5, s * (Math.min(19.9, halfBreadth(spec, x)) + 0.1), 12, 4, 0.3, 0x23282b);
  // The island
  const z = 15.5;
  b.box(-8, top, z, 38, 8, 7, GREY, 0.95).box(-7, top + 8, z, 29, 4.4, 7.4, LIGHT, 0.97).box(-5, top + 12.4, z, 22, 3.2, 9, LIGHT, 0.95).box(-4.8, top + 13.3, z, 22, 1.3, 9.1, GLASS, 0.97);
  b.box(-4, top + 15.6, z, 13, 5.4, 7, GREY, 0.85);
  for (const [x, s] of [[-4, -1], [-4, 1]] as const) b.box(x, top + 16.3, z + s * 3.35, 4, 3.8, 0.35, 0x8f9aa0, 0.96);
  b.box(-20, top + 8, z, 10, 9, 5.4, GREY, 0.82).box(-20, top + 16.9, z, 7.6, 0.9, 4, DARK);
  b.fence(-5, top + 15.6, z, 20, 7).fence(-7, top + 8, z, 27, 6.4);
  b.lattice([-4, top + 21, z], [-4, top + 34, z], 2.8, 0.8, GREY, 0.12);
  for (const [h, w] of [[24, 8], [28, 9], [31, 5]] as const) b.rod([-4, top + h, z - w / 2], [-4, top + h, z + w / 2], 0.14, DARK, 6);
  b.detail(() => {
    for (const k of [-2.4, 0, 2.4]) b.of(METAL, () => b.post(-20 + k, top + 17.6, z, 1.2, 0.8, 0.8, 0x2a2d2f));
    for (const x of [-22, -10, 2]) door(b, x, top, z - 3.45, 'x');
    for (let i = 0; i < 9; i++) b.box(-22 + i * 3.4, top + 4.6, z - 3.4, 1.6, 0.8, 0.12, 0x23282b);
    b.ladder(-26.9, top, z, 7.5, STEEL);
    for (const x of [14, -32]) b.box(x, top, 20, 3.4, 1.5, 1.8, YELLOW).box(x + 1, top + 1.5, 20, 1, 0.8, 1.5, GLASS);
  });
  const domes: Place[] = [[3, top + 15.6, z - 2.6], [3, top + 15.6, z + 2.6], [-25, top + 8, z]];
  for (const [x, y, zz] of domes) dome(b, x, y, zz, 1.1);
  for (const x of [-26, 10]) whip(b, x, top + 8, z + 2.8, 9);
  closeIn(b, -134, top, -16, -1); closeIn(b, 90, top, -12.5, 1); closeIn(b, 20, top, 22.5, 1);
  cells(b, -130, top, 18.5, 4, 2); cells(b, 54, top, -24.5, 4, 2);
  launch(b, 18, d - 9, 20.4); launch(b, 18, d - 9, -20.4);
  void hull;
}
