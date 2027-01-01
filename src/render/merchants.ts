import { LatheGeometry, Matrix4, TorusGeometry, Vector2 } from 'three';
import { Rng } from '../sim/math';
import { halfBreadth, type ShipSpec } from '../sim/shipSpec';
import { GLASS, type Builder } from './builder';
import type { Hull } from './hull';
import { CONTAINER, DECK, LIVERY, METAL, SIDE, SOFT, WINDOWS } from './material';
import {
  DARK, GREY, LIGHT, STEEL, WHITE, YELLOW, accommodation, bridgeBetween, chimney, closeIn, container, crane, cylinder, deckGear, dome, door, fenders, flightDeck,
  foremast, house, launch, lifeboat, mast, rafts, slab, stack, tyres, whip,
} from './shipParts';

export function coaster(b: Builder, spec: ShipSpec, hull: Hull): void {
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

export function freighter(b: Builder, spec: ShipSpec, hull: Hull): void {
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

export function tanker(b: Builder, spec: ShipSpec, hull: Hull): void {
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

export function containerShip(b: Builder, spec: ShipSpec, hull: Hull): void {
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

/** Small container ship with cranes of its own. */
export function feeder(b: Builder, spec: ShipSpec, hull: Hull): void {
  const d = spec.freeboard;
  const rng = new Rng(21);
  accommodation(b, d, -46, 9, 13, 14.5, 0xb5532c);
  lifeboat(b, -46, d + 6, 8.6, 6); lifeboat(b, -46, d + 6, -8.6, 6);
  for (let i = 0; i < 6; i++) stack(b, rng, spec, -31 + i * 13.5, d, 6, 3);
  for (const x of [-24.2, 16.3]) crane(b, x, d, 8.2, 13, 19, 0xe8e4d8);
  foremast(b, hull, 51, 8);
  tyres(b, spec, -30, 24, 5, d - 1.4);
  deckGear(b, hull, -0.97, 0.7, 0xe2e5e2);
}

/** Wide hatches over seven holds, and grabs to empty them. */
export function bulkCarrier(b: Builder, spec: ShipSpec, hull: Hull): void {
  const d = spec.freeboard;
  accommodation(b, d, -84, 14, 18, 25, 0x7a2f2a);
  lifeboat(b, -84, d + 7, 14.5, 8); lifeboat(b, -84, d + 7, -14.5, 8);
  for (let i = 0; i < 7; i++) {
    const x = -60 + i * 22.3;
    const wide = i === 6 ? 14 : 18;
    b.box(x, d, 0, 16.5, 2.1, wide, 0x8c4b3f, 0.98);
    for (const side of [-1, 1]) {
      // Covers that roll to the sides
      b.of(DECK, () => b.box(x, d + 2.1, side * wide * 0.25, 16, 0.75, wide * 0.49, 0x9b5a4a));
      b.detail(() => {
        for (let k = -3; k <= 3; k++) b.box(x + k * 2.3, d + 2.85, side * wide * 0.25, 0.3, 0.22, wide * 0.47, 0x86493c).box(x + k * 2.3, d, side * (wide / 2 + 0.2), 0.16, 2.1, 0.4, 0x7a4035);
        b.rod([x - 6, d + 0.4, side * (wide / 2 + 0.8)], [x - 6, d + 0.4, side * (wide / 2 + 6)], 0.14, 0x8c4b3f, 4).rod([x + 6, d + 0.4, side * (wide / 2 + 0.8)], [x + 6, d + 0.4, side * (wide / 2 + 6)], 0.14, 0x8c4b3f, 4);
      });
    }
  }
  for (const i of [0, 2, 4]) {
    const x = -48.9 + i * 22.3;
    b.box(x, d, 0, 3.6, 3, 9, 0xd9d4c4);
    crane(b, x, d + 2, 0, 13, 19, 0xe0c060);
    // Grab lying on deck
    b.box(x, d, 11.5, 2.4, 1.8, 2, 0x3a4147, 0.7).box(x, d + 1.8, 11.5, 0.8, 0.8, 0.8, YELLOW);
  }
  b.detail(() => { for (const z of [-14, 14]) b.barrel(-72, d + 0.5, z * 0.96, 148, 0.16, 0xa9b0ae, 1); });
  foremast(b, hull, 90, 10);
  deckGear(b, hull, -0.98, 0.82, 0xe2e5e2);
}

/** White and slender, with cooled holds and a few cooled containers. */
export function reefer(b: Builder, spec: ShipSpec, hull: Hull): void {
  const d = spec.freeboard;
  accommodation(b, d, -51, 14, 14.5, 18, 0xe7ebe8);
  lifeboat(b, -51, d + 6.5, 10.5, 7); lifeboat(b, -51, d + 6.5, -10.5, 7);
  for (let i = 0; i < 4; i++) {
    const x = -29 + i * 22;
    b.box(x, d, 0, 13, 2.6, 13, 0xdfe5e2, 0.98);
    b.of(DECK, () => b.box(x, d + 2.6, 0, 12.6, 0.35, 12.6, 0x6f8f86));
    b.detail(() => { for (let k = -2; k <= 2; k++) b.box(x + k * 2.5, d + 2.95, 0, 0.25, 0.18, 12.4, 0x5f7d75); });
    // White containers, with the cooler at one end
    if (i < 3) for (const k of [-1.31, 1.31]) {
      b.of(CONTAINER, () => b.box(x, d + 2.95, k, 12.2, 2.55, 2.45, 0xe9ecea));
      b.detail(() => b.box(x - 6.15, d + 3.2, k, 0.12, 1.9, 1.9, 0x4a5256).post(x - 6.25, d + 4.2, k, 0.1, 0.6, 0.6, DARK));
    }
    // Derricks in pairs between the hatches
    if (i < 3) for (const side of [-1, 1]) {
      const at = x + 11;
      b.post(at, d, side * 4.6, 13, 0.6, 0.45, 0xe8c24a).rod([at + 0.4, d + 3, side * 4.6], [at + 10.5, d + 10, side * 3.4], 0.24, 0xe8c24a, b.fine ? 8 : 4);
      b.detail(() => b.rod([at, d + 13, side * 4.6], [at + 10.5, d + 10, side * 3.4], 0.04, DARK, 3).rod([at + 10.5, d + 10, side * 3.4], [at + 10.5, d + 6, side * 3.4], 0.04, DARK, 3)
        .box(at, d, side * 4.6, 2, 1.1, 2, 0xdfe5e2));
    }
    if (i < 3) b.rod([x + 11, d + 12.2, -4.6], [x + 11, d + 12.2, 4.6], 0.3, 0xe8c24a, b.fine ? 8 : 4);
  }
  for (const side of [-1, 1]) for (let i = 0; i < 4; i++) b.detail(() => b.post(-38.5 + i * 1, d, side * (7 + i * 0.6), 2, 0.3, 0.3, 0xdfe5e2).ball(-38.5 + i, d + 2.1, side * (7 + i * 0.6), 0.5, 0.35, 0.5, 0xdfe5e2));
  foremast(b, hull, 62, 10);
  deckGear(b, hull, -0.97, 0.72, 0xe2e5e2);
}

/** A floating car park: walls up to the roof, a ramp at the stern and the bridge right forward. */
export function carCarrier(b: Builder, spec: ShipSpec, hull: Hull): void {
  const d = spec.freeboard;
  const roof = d + 14;
  const side = Array.from({ length: 13 }, (_, i) => {
    const e = hull.edge(-0.985 + (i / 12) * 1.715);
    return [e.x, Math.min(e.z, spec.beam / 2) - 0.1] as [number, number];
  });
  slab(b, [...side, ...side.map(([x, z]): [number, number] => [x, -z]).reverse()], d - 0.4, roof, 0x2b5f8a, 0x6d8a7c, SIDE);
  const wide = (x: number): number => Math.min(hull.edge(x / 95).z, spec.beam / 2) - 0.1;
  for (const s of [-1, 1]) {
    // White band, and the vents of the car decks
    b.box(-18, d + 11.2, s * (spec.beam / 2 - 0.05), 128, 1.6, 0.12, 0xe4e7e3);
    b.detail(() => {
      for (let i = 0; i < 16; i++) b.box(-84 + i * 8.2, d + 8, s * (spec.beam / 2 - 0.05), 3.4, 1.1, 0.14, 0x23282b);
      for (let i = 0; i < 20; i++) b.box(-80 + i * 7.4, roof, s * 11, 1.7, 1.5, 1.7, 0xdfe3df).box(-80 + i * 7.4, roof + 1.5, s * 11, 2.2, 0.3, 2.2, 0xcfd4d0);
      b.rail([[-92, roof, s * 15], [44, roof, s * 15]]);
      // Door amidships with its ramp folded up
      b.box(-6, d - 5, s * (spec.beam / 2 + 0.05), 7, 6, 0.25, 0x24506f).box(-6, d - 5, s * (spec.beam / 2 + 0.15), 0.25, 6, 0.2, 0x1b3c54);
    });
    lifeboat(b, 46, roof + 0.4, s * (wide(46) - 0.9), 7);
  }
  // Bridge across the whole width
  b.of(WINDOWS, () => b.box(54, roof, 0, 15, 3.2, 25, WHITE));
  b.box(55.5, roof + 3.2, 0, 11, 3, 29, WHITE, 0.99).box(55.7, roof + 4.1, 0, 11, 1.3, 29.1, GLASS, 0.995).fence(55.5, roof + 6.2, 0, 10, 27);
  b.lattice([54, roof + 6, 0], [54, roof + 13, 0], 1.2, 0.5, WHITE, 0.08);
  for (const [h, w] of [[9, 8], [11.5, 5]] as const) b.rod([54, roof + h, -w / 2], [54, roof + h, w / 2], 0.09, WHITE, 5);
  dome(b, 49, roof + 3.2, 8, 0.9); dome(b, 49, roof + 3.2, -8, 0.7);
  chimney(b, roof, -72, 7, 9, 0x2b5f8a);
  b.detail(() => b.fence(-60, roof, 0, 6, 5).box(-60, roof, 0, 5, 2.5, 4, WHITE).box(-20, roof + 0.02, 0, 22, 0.05, 14, 0x4f7a66));
  // The great ramp on the starboard quarter, folded up against the stern
  b.box(-96.1, d - 7, 6, 1, 17, 11, 0xc9cfcb).box(-96.7, d + 8, 6, 0.5, 9, 10, 0xb5bcb8);
  b.detail(() => {
    for (let k = 0; k < 8; k++) b.box(-96.75, d - 6 + k * 2, 6, 0.2, 0.3, 11, 0x8a928e);
    for (const z of [1, 11]) b.rod([-94.5, roof, z], [-96.6, d + 8, z], 0.07, DARK, 4);
  });
  const fore = hull.deckAt(80);
  b.box(78, fore, 0, 4, 1.8, 6, WHITE, 0.94).lattice([82, fore, 0], [82, fore + 9, 0], 0.9, 0.35, WHITE, 0.08);
  deckGear(b, hull, 0.77, 0.985, 0xe2e5e2);
}

/** Four round tanks that stand half out of the deck. */
export function gasCarrier(b: Builder, spec: ShipSpec, hull: Hull): void {
  const d = spec.freeboard;
  const shell = 0xd9c49a;
  accommodation(b, d, -98, 17, 24, 31, 0x8f3b2b);
  lifeboat(b, -98, d + 8, 17.5, 8); lifeboat(b, -98, d + 8, -17.5, 8);
  const seg = b.fine ? 48 : 16;
  [-62, -25.5, 11, 47.5].forEach((x, i) => {
    const r = i === 3 ? 15 : 16.5;
    const y = d + 1;
    const profile = Array.from({ length: (b.fine ? 20 : 7) + 1 }, (_, k, a = (k / (b.fine ? 20 : 7)) * (Math.PI / 2)) => new Vector2(Math.max(0.01, r * Math.cos(a)), r * Math.sin(a)));
    b.add(new LatheGeometry(profile, seg), shell, new Matrix4().makeTranslation(x, y, 0));
    b.post(x, d, 0, 1.4, r + 0.5, r + 0.3, 0xb9a477);
    b.post(x, y + r - 0.3, 0, 2, 2.4, 2.2, 0xc7ccc8);
    b.detail(() => {
      b.fence(x, y + r + 1.7, 0, 3.4, 3.4);
      // Stairs over the curve, and seams between the plates
      for (let k = 0; k < 14; k++) {
        const [s, t] = [(k / 14) * 1.45, ((k + 1) / 14) * 1.45];
        for (const z of [-0.6, 0.6]) b.rod([x - (r + 0.3) * Math.cos(s), y + (r + 0.3) * Math.sin(s), z], [x - (r + 0.3) * Math.cos(t), y + (r + 0.3) * Math.sin(t), z], 0.06, STEEL, 4);
        for (const m of [1, 2, 3, 5, 6, 7]) {
          const q = (m / 8) * 2 * Math.PI;
          const at = (v: number): [number, number, number] => [x + (r + 0.02) * Math.cos(v) * Math.cos(q), y + (r + 0.02) * Math.sin(v), (r + 0.02) * Math.cos(v) * Math.sin(q)];
          b.rod(at(s), at(t), 0.06, 0xbfa97c, 3);
        }
      }
    });
  });
  // Walkway and pipes over the tops, and the loading arms amidships
  const high = d + 18.6;
  b.box(-7, high, 0, 128, 0.25, 2.6, 0x9aa19e);
  for (const z of [-0.8, 0.1, 0.9]) b.barrel(-71, high + 0.7, z, 128, 0.3, 0xdfe3e0, 1);
  b.rail([[-71, high + 0.25, 1.3], [57, high + 0.25, 1.3]], STEEL).rail([[-71, high + 0.25, -1.3], [57, high + 0.25, -1.3]], STEEL);
  for (const x of [-80, -43.7, -7.2, 29.3, 64]) b.lattice([x, d, 0], [x, high, 0], 2.2, 1.6, 0x9aa19e, 0.13);
  for (const side of [-1, 1]) {
    for (const x of [-9.4, -7.2, -5]) b.rod([x, d + 3.4, 0], [x, d + 3.4, side * 18], 0.4, 0xdfe3e0, b.fine ? 12 : 4).rod([x, d + 3.4, side * 18], [x, d + 3.4, side * 18.7], 0.65, 0xb03a2a, b.fine ? 12 : 4);
    b.box(-7.2, d, side * 17, 8, 2.6, 2.4, 0x8b9391);
  }
  crane(b, -2, d, 14, 9, 8, YELLOW);
  b.box(74, d, 0, 8, 4, 12, WHITE, 0.96);
  foremast(b, hull, 104, 11);
  deckGear(b, hull, -0.98, 0.76, 0xe2e5e2);
}

/** The large tanker: nothing but a deck of pipes as long as three football fields. */
export function supertanker(b: Builder, spec: ShipSpec, hull: Hull): void {
  const d = spec.freeboard;
  const pipe = 0xa9b0ae;
  accommodation(b, d, -140, 17, 22, 46, 0x232a33);
  lifeboat(b, -140, d + 8, 25, 9); lifeboat(b, -140, d + 8, -25, 9);
  for (const z of [-4, -2, 0, 2, 4]) {
    b.barrel(-120, d + 2, z, 256, 0.6, pipe, 1);
    b.detail(() => { for (let x = -112; x < 134; x += 18) b.barrel(x, d + 2, z, 0.4, 0.82, 0x7f8785, 1); });
  }
  for (let x = -116; x < 136; x += 18) b.box(x, d, 0, 1.2, 1.4, 11, 0x6a7270);
  for (const x of [-9, -3, 3, 9]) {
    b.rod([x, d + 2, -25], [x, d + 2, 25], 0.6, pipe, b.fine ? 12 : 4);
    for (const side of [-1, 1]) b.rod([x, d + 2, side * 25], [x, d + 2, side * 25.7], 0.95, 0xb03a2a, b.fine ? 12 : 5).box(x, d, side * 22, 1, 1.6, 1, 0x6a7270);
  }
  for (let x = -100; x < 125; x += 32) for (const z of [-17, 17]) {
    b.post(x, d, z, 1.6, 2, 2, 0xb9683f);
    b.detail(() => b.post(x, d + 1.6, z, 0.2, 2.2, 2.2, 0x8f5233).post(x + 5, d, z, 3.2, 0.18, 0.18, pipe).ball(x + 5, d + 3.3, z, 0.35, 0.25, 0.35, 0xb03a2a).rod([x + 2, d + 0.7, z], [x + 2, d + 0.7, Math.sign(z) * 4.4], 0.17, pipe, 6));
  }
  b.detail(() => {
    b.box(6, d + 3.6, 7.5, 254, 0.14, 1.5, 0x8b9391).rail([[-120, d + 3.7, 6.8], [133, d + 3.7, 6.8]], STEEL).rail([[-120, d + 3.7, 8.2], [133, d + 3.7, 8.2]], STEEL);
    for (let x = -118; x <= 132; x += 10) b.rod([x, d, 7.5], [x, d + 3.6, 7.5], 0.13, 0x8b9391, 5);
    for (let x = -95; x <= 125; x += 44) b.post(x, d + 3.7, 9.2, 1.7, 0.22, 0.22, 0xb03a2a).rod([x, d + 5.4, 9.2], [x + 2, d + 6.2, 9.2], 0.16, 0xb03a2a, 7);
    for (let x = -115; x < 125; x += 6) for (const side of [-1, 1]) b.box(x, d, side * 18, 0.28, 0.35, 16, 0x6a3429);
    // Landing circle for a helicopter, painted on deck
    for (let i = 0; i < 28; i++) { const [s, t] = [(i / 28) * 2 * Math.PI, ((i + 1) / 28) * 2 * Math.PI]; b.rod([70 + 8 * Math.cos(s), d + 0.3, 17 + 8 * Math.sin(s)], [70 + 8 * Math.cos(t), d + 0.3, 17 + 8 * Math.sin(t)], 0.25, YELLOW, 3); }
  });
  for (const z of [-14, 14]) crane(b, 0, d, z, 14, 15, YELLOW);
  foremast(b, hull, 150, 13);
  deckGear(b, hull, -0.98, 0.87, 0xe2e5e2);
}

/** Bridge far forward, engine and funnel far aft, and containers everywhere between. */
export function giant(b: Builder, spec: ShipSpec, hull: Hull): void {
  const d = spec.freeboard;
  const rng = new Rng(33);
  accommodation(b, d, 66, 13, 40, 44, 0x1d5c63, false);
  lifeboat(b, 66, d + 10, 23.6, 9); lifeboat(b, 66, d + 10, -23.6, 9);
  b.of(WINDOWS, () => b.box(-114, d, 0, 14, 20, 36, WHITE));
  b.box(-114, d + 20, 0, 13, 2.5, 30, WHITE, 0.96).fence(-114, d + 22.5, 0, 11, 27);
  chimney(b, d + 22, -114, 10, 14, 0x1d5c63);
  for (let i = 0; i < 4; i++) stack(b, rng, spec, -169 + i * 13.5, d, 17, 7, i === 0);
  for (let i = 0; i < 12; i++) stack(b, rng, spec, -98 + i * 13.5, d, 17, i < 9 ? 8 : 7);
  for (let i = 0; i < 5; i++) stack(b, rng, spec, 83 + i * 13.5, hull.deckAt(83 + i * 13.5) - 0.3, 17, 6 - Math.floor(i / 2), i === 4);
  foremast(b, hull, 162, 13);
  deckGear(b, hull, -0.98, 0.8, 0xe2e5e2);
}

// ---- Support ships -------------------------------------------------------------

/** Nearly all engine: a high wheelhouse to see all round, a towing winch and rubber on every edge. */
export function tug(b: Builder, spec: ShipSpec, hull: Hull): void {
  const d = spec.freeboard;
  b.box(3, d - 0.3, 0, 15, 3.1, 7.6, WHITE, 0.97).box(4, d + 2.8, 0, 10, 2.5, 6.4, WHITE, 0.95);
  b.box(5, d + 5.3, 0, 6.4, 2.7, 5.6, WHITE, 0.9).box(5, d + 6, 0, 6.45, 1.35, 5.65, GLASS, 0.95).box(5, d + 8, 0, 6.6, 0.25, 5.8, YELLOW);
  b.fence(3, d + 2.8, 0, 14, 7).fence(4.5, d + 5.3, 0, 9, 6);
  b.lattice([2.6, d + 8.2, 0], [2.2, d + 14, 0], 1, 0.4, WHITE, 0.07);
  for (const [h, w] of [[10.5, 3.4], [12.6, 2.2]] as const) b.rod([2.4, d + h, -w / 2], [2.4, d + h, w / 2], 0.07, WHITE, 5);
  for (const side of [-1, 1]) {
    b.of(LIVERY, () => b.box(-2.6, d + 2.7, side * 2.3, 2, 5, 1.5, 0xb8402a, 0.9)).box(-2.6, d + 6.5, side * 2.3, 1.95, 0.6, 1.45, 0xe9e6da);
    b.of(METAL, () => b.post(-2.6, d + 7.6, side * 2.3, 1, 0.35, 0.35, 0x26292b));
    b.detail(() => {
      for (const x of [-1, 4, 8]) b.post(x, d + 0.9, side * 3.78, 0.1, 0.1, 0.1, DARK).box(x, d + 1.1, side * 3.78, 0.9, 0.8, 0.1, GLASS);
      door(b, 1.4, d, side * 3.8, 'x');
      // Fire monitors: this is how it fights fires aboard other ships
      b.of(METAL, () => b.post(8.4, d + 5.3, side * 2.5, 1, 0.16, 0.16, 0xb03a2a).rod([8.2, d + 6.3, side * 2.5], [10.2, d + 7.1, side * 2.7], 0.16, 0xb03a2a, 10));
      b.of(SOFT, () => b.ball(-0.6, d + 3.9, side * 3.1, 0.45, 0.45, 0.14, 0xe06a2a));
    });
  }
  rafts(b, 0, d + 2.8, -2.8, 1);
  // Towing winch, hook and guide rail over the open after deck
  b.box(-6.3, d, 0, 2.6, 0.5, 4, DARK).of(SOFT, () => b.add(cylinder(1.05, 2.8), 0xb9a57a, new Matrix4().makeRotationX(Math.PI / 2).setPosition(-6.3, d + 1.4, 0)));
  b.detail(() => { for (const z of [-1.5, 1.5]) b.add(cylinder(1.45, 0.16), YELLOW, new Matrix4().makeRotationX(Math.PI / 2).setPosition(-6.3, d + 1.4, z)); });
  b.post(-9.6, d, 0, 1.5, 0.4, 0.34, YELLOW).rod([-9.6, d + 1.2, 0], [-10.6, d + 1.1, 0], 0.22, YELLOW, 8);
  const arch: [number, number, number][] = Array.from({ length: 11 }, (_, i) => { const a = (i / 10) * Math.PI; return [-15, d + 2.3 * Math.sin(a), 4.9 * Math.cos(a)]; });
  for (let i = 1; i < arch.length; i++) b.rod(arch[i - 1]!, arch[i]!, 0.17, YELLOW, b.fine ? 8 : 4);
  b.detail(() => b.of(SOFT, () => { for (let i = 0; i < 4; i++) b.add(new TorusGeometry(1 - i * 0.16, 0.1, 6, 24), 0xb9a57a, new Matrix4().makeRotationX(Math.PI / 2).setPosition(-12.4, d + 0.1 + i * 0.1, -2.6)); }));
  fenders(b, hull, -0.99, 0.99, 0.45, 0.42);
  // The bow is for pushing
  b.of(SOFT, () => {
    const at = (s: number, side: number): [number, number, number] => { const e = hull.edge(s); return [e.x + 0.25, e.y - 0.8, side * e.z]; };
    for (const side of [-1, 1]) for (const [s, t] of [[0.86, 0.94], [0.94, 0.995]] as const) b.rod(at(s, side), at(t, side), 0.75, 0x17191a, b.fine ? 12 : 5);
  });
  tyres(b, spec, -14, 9, 7, d - 1.3);
  deckGear(b, hull, -0.97, 0.985, 0xe2e5e2);
}

/** A heavy crane and a frame over the stern, to lift from the sea bed. */
export function salvageShip(b: Builder, spec: ShipSpec, hull: Hull): void {
  const d = spec.freeboard;
  accommodation(b, d, 18, 16, 10.5, 14.5, 0xd8702a, false);
  for (const side of [-1, 1]) {
    lifeboat(b, 16, d + 5.4, side * 8.4, 6);
    b.of(LIVERY, () => b.box(7.6, d, side * 4.6, 3, 11, 2.2, 0xd8702a, 0.92)).box(7.6, d + 9, side * 4.6, 2.9, 1, 2.1, 0xe9e6da);
    b.of(METAL, () => b.post(7.6, d + 10.8, side * 4.6, 1.2, 0.45, 0.45, 0x26292b));
    // Frame over the stern
    b.rod([-35, d, side * 6], [-39.5, d + 9.5, side * 5], 0.5, YELLOW, b.fine ? 10 : 4).rod([-31, d + 0.4, side * 6], [-37.4, d + 5.4, side * 5.4], 0.28, 0xc9cfd1, b.fine ? 10 : 4);
  }
  b.rod([-39.5, d + 9.5, -5], [-39.5, d + 9.5, 5], 0.55, YELLOW, b.fine ? 10 : 4);
  b.rod([-39.5, d + 9.2, 0], [-39.3, d + 3, 0], 0.07, DARK, 4).box(-39.3, d + 2, 0, 1, 1, 0.8, YELLOW);
  // Crane with its boom laid along the deck
  b.post(-8, d, 5.4, 8, 2, 1.7, WHITE).box(-8, d + 8, 5.4, 4.6, 3.6, 3.8, YELLOW, 0.94).box(-9.4, d + 8.6, 3.3, 1.5, 1.9, 1.2, GLASS);
  b.lattice([-10, d + 10.6, 5.4], [-33, d + 15, 1.5], 2, 0.9, YELLOW, 0.11).rod([-6.6, d + 11.4, 5.4], [-7, d + 15.5, 5.4], 0.22, YELLOW, 6);
  b.detail(() => b.rod([-7, d + 15.5, 5.4], [-33, d + 15, 1.5], 0.05, DARK, 3).rod([-7, d + 15.5, 5], [-22, d + 13, 3.2], 0.05, DARK, 3).rod([-33, d + 15, 1.5], [-33, d + 6.5, 1.5], 0.05, DARK, 3).box(-33, d + 5.5, 1.5, 0.9, 1, 0.6, YELLOW).ladder(-10, d, 5.4, 8, STEEL));
  // Work deck: planks, a diving bell, a robot in its cage and things brought up
  b.of(DECK, () => b.box(-16, d, 0, 42, 0.18, 14.4, 0x6f5a42));
  b.post(0.5, d, -4, 0.5, 1.7, 1.7, DARK).ball(0.5, d + 2, -4, 1.5, 1.6, 1.5, 0xe0a030);
  b.detail(() => {
    for (let k = 0; k < 6; k++) { const a = (k / 6) * 2 * Math.PI; b.ball(0.5 + 1.45 * Math.cos(a), d + 2, -4 + 1.45 * Math.sin(a), 0.28, 0.28, 0.28, GLASS); }
    for (const z of [-7, -4.4]) for (const x of [-7.4, -4.4]) b.rod([x, d, z], [x, d + 3, z], 0.1, 0xb03a2a, 5);
    b.box(-5.9, d + 2.95, -5.7, 3.2, 0.15, 2.8, 0xb03a2a).box(-5.9, d + 0.5, -5.7, 2.2, 0.9, 1.5, 0xe6b032).box(-5.9, d + 1.4, -5.7, 2.3, 0.45, 1.6, 0xd8dcd9);
    for (const [x, z, c] of [[-14, -5.4, 0x6a4a35], [-18.4, -5, 0x59422f], [-16, -2.4, 0x7b5a3d]] as const) b.of(CONTAINER, () => b.box(x, d + 0.2, z, 3.6, 2, 2.2, c));
    b.of(SOFT, () => { for (let i = 0; i < 5; i++) b.add(new TorusGeometry(1.3 - i * 0.18, 0.12, 6, 24), 0x2f6f9f, new Matrix4().makeRotationX(Math.PI / 2).setPosition(-24, d + 0.3 + i * 0.1, -4.6)); });
    b.add(cylinder(1.3, 3), 0x59636a, new Matrix4().makeRotationX(Math.PI / 2).setPosition(-28, d + 1.6, -4)).box(-28, d, -5.7, 2.6, 1.7, 0.3, YELLOW).box(-28, d, -2.3, 2.6, 1.7, 0.3, YELLOW);
  });
  tyres(b, spec, -32, 20, 8, d - 1.4);
  deckGear(b, hull, -0.97, 0.985, 0xe2e5e2);
}

/** Half tanker, half warehouse, with masts that pass hoses and loads across while under way. */
export function supplyShip(b: Builder, spec: ShipSpec, hull: Hull): void {
  const d = spec.freeboard;
  const grey = 0xa3adb3;
  house(b, -58, d, 24, 8, 21.5, grey);
  b.of(WINDOWS, () => b.box(-58, d + 8, 0, 20, 7, 18, grey));
  house(b, -57, d + 15, 16, 4, 14, LIGHT, 0.95);
  b.of(LIVERY, () => b.box(-64, d + 15, 0, 7, 8, 7, GREY, 0.85)).box(-64, d + 22.9, 0, 5.6, 0.7, 5.6, DARK);
  b.detail(() => { for (const k of [-1.3, 1.3]) b.of(METAL, () => b.post(-64, d + 23.4, k, 1.2, 0.7, 0.7, 0x2a2d2f)); });
  // Bridge forward
  house(b, 45, d, 15, 7.5, 18, grey);
  b.box(46, d + 7.5, 0, 12, 3, 20, LIGHT, 0.97).box(46.3, d + 8.5, 0, 12, 1.25, 20.1, GLASS, 0.98).fence(46, d + 10.5, 0, 10, 17.5);
  mast(b, 41.5, d + 10, 13, 2.6);
  for (const x of [-27, -4, 19]) {
    for (const side of [-1, 1]) {
      b.box(x, d, side * 7, 2, 17, 2, grey, 0.75);
      b.rod([x, d + 15.5, side * 7], [x, d + 13.6, side * 14], 0.35, grey, b.fine ? 8 : 4).rod([x, d + 10.6, side * 7.4], [x, d + 13.4, side * 13.4], 0.2, grey, b.fine ? 8 : 4);
      b.detail(() => {
        // Hose hanging in bights under the arm
        b.of(SOFT, () => { for (let k = 0; k < 3; k++) for (let i = 0; i < 6; i++) { const z = (t: number): number => side * (7.6 + (k + t) * 1.9); const y = (t: number): number => d + 13.8 - k * 0.5 - 7 * t * (1 - t) * 4 * 0.5; b.rod([x + 0.5, y(i / 6), z(i / 6)], [x + 0.5, y((i + 1) / 6), z((i + 1) / 6)], 0.18, 0x17191a, 7); } });
        b.box(x + 2.6, d, side * 8, 2.4, 1.6, 2.6, DARK).ladder(x - 1.1, d, side * 7, 15, STEEL);
      });
    }
    b.box(x, d + 15.6, 0, 1.7, 1.5, 15.4, grey);
  }
  for (const x of [-15.5, 7.5]) {
    b.box(x, d, 0, 13, 1.6, 9, GREY);
    for (const k of [-1.3, 1.3]) b.of(CONTAINER, () => b.box(x, d + 1.6, k, 12.2, 2.55, 2.45, k < 0 ? 0x5d6b5a : 0x6b7780));
  }
  for (const z of [-4.8, 4.8]) b.barrel(-44, d + 1, z, 80, 0.35, 0xa9b0ae, 1);
  for (const side of [-1, 1]) {
    lifeboat(b, -56, d + 9, side * 11.6, 8);
    launch(b, 31, d + 0.9, side * 9.5);
    rafts(b, -44, d, side * 11.6, 4); rafts(b, 40, d + 7.5, side * 7.6, 2);
    dome(b, -52, d + 19, side * 4.6, 1.1);
    whip(b, 51, d + 7.5, side * 7.5, 8); whip(b, -68, d + 8, side * 9.5, 9);
    for (const x of [58, 66]) b.detail(() => b.box(x, hull.deckAt(x), side * 4, 3.4, 1.3, 2.4, 0x6f7c74));
  }
  closeIn(b, 49, d + 10.5, 0, 1);
  b.detail(() => { b.box(-70.1, d + 0.4, 0, 0.3, 6, 8, DARK); for (let k = 1; k < 10; k++) b.box(-70.3, d + 0.4 + k * 0.6, 0, 0.2, 0.08, 8, GREY); });
  flightDeck(b, -84.5, d, 26, 19);
  deckGear(b, hull, -0.68, 0.985, STEEL);
}
