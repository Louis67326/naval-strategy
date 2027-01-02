import { Matrix4, TorusGeometry, Vector3 } from 'three';
import { Rng } from '../sim/math';
import { halfBreadth, type ShipSpec } from '../sim/shipSpec';
import { GLASS, type Builder } from './builder';
import type { Hull } from './hull';
import { CONTAINER, DECK, LIVERY, METAL, RUBBLE, SOFT, WINDOWS } from './material';
import {
  DARK, LIGHT, STEEL, WHITE, YELLOW, accommodation, chimney, crane, cylinder, deckGear, dome, door, fenders, flightDeck, foremast,
  launch, lifeboat, rafts, slab, stack, tyres, whip, type Place,
} from './shipParts';

const PIPE = 0xa9b0ae;
const RED = 0xb03a2a;
const WOOD = 0xa9814f;
const RAIL = 0xe2e5e2;
const both = (make: (side: number) => void): void => { make(-1); make(1); };
const round = (b: Builder, n: number): number => (b.fine ? n : Math.max(5, Math.round(n / 3)));
const acrossShip = (x: number, y: number, z: number): Matrix4 => new Matrix4().makeRotationX(Math.PI / 2).setPosition(x, y, z);

// ---- Shared pieces -----------------------------------------------------------------

/** Glazed wheelhouse the width of the ship, with its mast. Returns the height of its roof. */
function wheelhouse(b: Builder, x: number, y: number, length: number, width: number, high = 3.1, mast = 7): number {
  b.box(x, y, 0, length, high, width, WHITE, 0.97).box(x + 0.15, y + high * 0.36, 0, length, high * 0.42, width + 0.1, GLASS, 0.985).box(x, y + high, 0, length + 0.6, 0.25, width + 0.5, WHITE);
  const top = y + high + 0.25;
  b.fence(x, top, 0, length - 0.4, width - 0.4);
  b.lattice([x - 1, top, 0], [x - 1.4, top + mast, 0], 1, 0.4, WHITE, 0.08);
  for (const [h, w] of [[0.55, 0.3], [0.85, 0.18]] as const) b.rod([x - 1.2, top + mast * h, -w * width], [x - 1.2, top + mast * h, w * width], 0.08, WHITE, 5);
  dome(b, x - length * 0.3, top, width * 0.34, Math.min(0.9, width / 14));
  b.detail(() => both((s) => whip(b, x - 1, top, s * width * 0.42, 5)));
  return top;
}

/** Cabin decks one above the other, with galleries along both sides. */
function decks(b: Builder, from: number, to: number, y: number, floors: number, width: number, color = WHITE, floor = 2.9): number {
  const [x, long] = [(from + to) / 2, to - from];
  b.of(WINDOWS, () => b.box(x, y - 0.4, 0, long, floors * floor + 0.4, width, color));
  b.detail(() => {
    for (let i = 1; i <= floors; i++) {
      const at = y + i * floor;
      b.box(x, at - 0.1, 0, long + 1, 0.16, width + 1.5, 0xe6e9e6);
      if (i < floors) both((s) => b.rail([[from, at, s * (width / 2 + 0.7)], [to, at, s * (width / 2 + 0.7)]], 0xc9d3d6));
      // Walls between the balconies
      for (let k = from + 3.4; k < to; k += 6.8) both((s) => b.box(k, at - floor, s * (width / 2 + 0.36), 0.12, floor - 0.1, 0.72, 0xdfe3e0));
    }
  });
  return y + floors * floor;
}

/** Pipes, manifolds and hatches over the tanks of a tanker. */
function tankDeck(b: Builder, spec: ShipSpec, d: number, from: number, to: number, lines: readonly number[], lids: number): void {
  const half = spec.beam / 2;
  const middle = (from + to) / 2;
  lines.forEach((color, i) => {
    const z = (i - (lines.length - 1) / 2) * 1.25;
    b.barrel(from, d + 1.5, z, to - from, 0.36, color, 1);
    b.detail(() => { for (let x = from + 6; x < to; x += 11) b.barrel(x, d + 1.5, z, 0.28, 0.5, 0x7f8785, 1); });
  });
  for (let x = from + 3; x < to; x += 11) b.box(x, d, 0, 0.8, 1.1, lines.length * 1.25 + 0.8, 0x6a7270);
  for (const k of [-4.5, -1.5, 1.5, 4.5]) {
    b.rod([middle + k, d + 1.5, -half + 2.2], [middle + k, d + 1.5, half - 2.2], 0.36, PIPE, round(b, 12));
    both((s) => b.rod([middle + k, d + 1.5, s * (half - 2.2)], [middle + k, d + 1.5, s * (half - 1.7)], 0.56, RED, round(b, 12)).box(middle + k, d, s * (half - 3), 0.6, 1.1, 0.6, 0x6a7270));
  }
  for (let i = 0; i < lids; i++) both((s) => {
    const [x, z] = [from + ((i + 0.5) * (to - from)) / lids, s * half * 0.56];
    if (Math.abs(x - middle) < 6.5) return;
    b.post(x, d, z, 1.2, 1.2, 1.2, 0xb9683f);
    b.detail(() => b.post(x, d + 1.2, z, 0.14, 1.35, 1.35, 0x8f5233).post(x + 2.4, d, z, 2.3, 0.12, 0.12, PIPE).ball(x + 2.4, d + 2.4, z, 0.25, 0.18, 0.25, RED)
      .rod([x + 1.2, d + 0.5, z], [x + 1.2, d + 0.5, s * lines.length * 0.7], 0.1, PIPE, 6));
  });
  b.detail(() => {
    const z = lines.length * 0.63 + 1.9;
    b.box(middle, d + 2.7, z, to - from, 0.12, 1.2, 0x8b9391).rail([[from, d + 2.8, z - 0.6], [to, d + 2.8, z - 0.6]], STEEL).rail([[from, d + 2.8, z + 0.6], [to, d + 2.8, z + 0.6]], STEEL);
    for (let x = from; x <= to; x += 7.5) b.rod([x, d, z], [x, d + 2.7, z], 0.09, 0x8b9391, 5);
    for (let x = from + 8; x < to; x += 5) both((s) => b.box(x, d, s * half * 0.62, 0.2, 0.28, half * 0.55, 0x74382d));
  });
  crane(b, middle, d, -half * 0.45, 9, 9, YELLOW);
}

/** Cloth between four corners, filled by the wind from behind. */
function sail(b: Builder, low: readonly [Vector3, Vector3], high: readonly [Vector3, Vector3], belly: number, color = 0xe9e4d2): void {
  const [n, m] = b.fine ? [10, 7] : [3, 2];
  const at = (i: number, j: number): Vector3 => {
    const [u, v] = [i / n, j / m];
    const p = low[0].clone().lerp(low[1], u).lerp(high[0].clone().lerp(high[1], u), v);
    p.x += belly * Math.sin(Math.PI * u) * (0.35 + 0.65 * Math.sin(Math.PI * Math.min(1, 0.15 + v)));
    return p;
  };
  const [back, front] = [new Vector3(-1e4, 20, 0), new Vector3(1e4, 20, 0)];
  b.of(SOFT, () => {
    for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) {
      const four = [at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)];
      b.face(four, back, color).face(four, front, color);
    }
  });
}

const netDrum = (b: Builder, x: number, y: number, z: number, wide: number, color: number): void => {
  b.of(SOFT, () => b.add(cylinder(1.25, wide), color, acrossShip(x, y + 1.6, z)));
  for (const s of [-1, 1]) b.add(cylinder(1.75, 0.18), DARK, acrossShip(x, y + 1.6, z + (s * wide) / 2)).box(x, y, z + s * (wide / 2 + 0.35), 1.4, 1.9, 0.35, YELLOW);
};
/** Frame over a stern: two legs and a beam. */
function gantry(b: Builder, x: number, y: number, half: number, height: number, lean: number, color = YELLOW, r = 0.38): void {
  both((s) => b.rod([x, y, s * half], [x - lean, y + height, s * half * 0.86], r, color, round(b, 12)).rod([x + 3, y, s * half], [x - lean * 0.55, y + height * 0.6, s * half * 0.92], r * 0.6, color, round(b, 9)));
  b.rod([x - lean, y + height, -half * 0.86], [x - lean, y + height, half * 0.86], r * 1.1, color, round(b, 12));
  b.detail(() => both((s) => b.rod([x - lean, y + height - 0.4, s * half * 0.5], [x - lean, y + height - 1.6, s * half * 0.5], 0.06, DARK, 4).ball(x - lean, y + height - 1.8, s * half * 0.5, 0.35, 0.45, 0.2, DARK)));
}

// ---- Cargo -----------------------------------------------------------------------------

/** One open hold, a cabin aft and tyres all round. */
export function barge(b: Builder, spec: ShipSpec, hull: Hull): void {
  const d = spec.freeboard;
  b.of(WINDOWS, () => b.box(-25, d - 0.4, 0, 7, 3.2, 8.6, WHITE));
  wheelhouse(b, -24.5, d + 2.8, 4.6, 5.6, 2.7, 4);
  chimney(b, d, -29, 4.6, 2, 0x35506a);
  // Coaming, and a cargo of gravel under covers that are half rolled back
  both((s) => b.box(2, d - 0.3, s * 5, 44, 1.9, 0.35, 0x59636a));
  for (const x of [-20, 24]) b.box(x, d - 0.3, 0, 0.35, 1.9, 10.3, 0x59636a);
  b.box(2, d, 0, 43.6, 0.3, 9.8, 0x3f4446);
  b.of(CONTAINER, () => b.box(-9.5, d + 1.6, 0, 21, 0.9, 10.6, 0x6f8f7a, 0.96).box(18.5, d + 1.6, 0, 11, 1, 10.8, 0x6f8f7a, 0.96));
  b.of(RUBBLE, () => b.box(7, d + 0.2, 0, 12, 1.2, 9.4, 0x9a8f7c, 0.7));
  b.detail(() => {
    both((s) => {
      for (let x = -18; x <= 22; x += 4) b.box(x, d, s * 5.3, 0.16, 1.5, 0.4, 0x6a7478);
      b.rod([-20, d + 1.2, s * 5.35], [24, d + 1.2, s * 5.35], 0.06, STEEL, 4);
      for (const x of [-26.6, -23]) b.post(x, d + 1.3, s * 4.34, 0.1, 0.1, 0.1, DARK);
      door(b, -25, d, s * 4.4, 'x');
    });
    b.box(-16, d, 5.9, 3, 0.5, 0.7, WOOD).of(SOFT, () => b.add(new TorusGeometry(0.7, 0.16, 7, 20), 0xb9a57a, acrossShip(26, d + 0.2, -2)));
    b.box(-27.4, d + 2.8, 2.4, 1.6, 0.8, 1.6, 0x9aa19e);
  });
  launch(b, -19, d + 3, 0);
  tyres(b, spec, -29, -20, 3, d - 0.9);
  tyres(b, spec, 17, 26, 3, d - 0.9);
  fenders(b, hull, -0.99, 0.985, 0.3, 0.2);
  foremast(b, hull, 27, 5);
  deckGear(b, hull, -0.97, 0.985, RAIL);
}

/** Three masts of square sails on a slender white hull, with hatches between them. */
export function sailer(b: Builder, spec: ShipSpec, hull: Hull): void {
  const d = spec.freeboard;
  b.of(WINDOWS, () => b.box(-33, d - 0.4, 0, 9, 3.3, 8.4, WHITE)).box(-33, d + 2.9, 0, 10, 0.3, 9.4, WOOD);
  wheelhouse(b, -33.4, d + 3.2, 4.4, 5.4, 2.6, 0.9);
  const foot = (x: number): number => hull.deckAt(x);
  const masts = [-20, 3, 25] as const;
  masts.forEach((x, n) => {
    const height = [34, 37, 34][n]!;
    const y = foot(x);
    b.post(x, y, 0, height, 0.5, 0.18, WOOD);
    let low = y + 5.2;
    [10.6, 9.6, 8.2, 6.2].forEach((half, k) => {
      const tall = [8.2, 7.4, 6.4, 5][k]! * (height / 37);
      const up = half - 1.3;
      b.rod([x + 0.5, low, -half], [x + 0.5, low, half], 0.16, WOOD, round(b, 9));
      sail(b, [new Vector3(x + 0.7, low + 0.2, -half + 0.4), new Vector3(x + 0.7, low + 0.2, half - 0.4)], [new Vector3(x + 0.7, low + tall, -up + 0.4), new Vector3(x + 0.7, low + tall, up - 0.4)], 2.3);
      low += tall + 0.35;
    });
    b.detail(() => {
      // Shrouds with their rungs, and stays to the next mast
      both((s) => {
        for (const k of [-1.6, 0, 1.6]) b.rod([x - 0.8 + k, y, s * (halfBreadth(spec, x) - 0.3)], [x, y + height * 0.72, 0], 0.045, DARK, 3);
        for (let h = 0.08; h < 0.6; h += 0.055) { const z = (halfBreadth(spec, x) - 0.3) * (1 - h / 0.72); b.rod([x - 0.8 - 1.6 * (1 - h / 0.72), y + height * h, s * z], [x - 0.8 + 1.6 * (1 - h / 0.72), y + height * h, s * z], 0.03, DARK, 3); }
      });
      const next = masts[n + 1];
      b.rod([x, y + height * 0.9, 0], next === undefined ? [spec.length / 2 + 8, d + 4.6, 0] : [next, foot(next) + 6, 0], 0.045, DARK, 3);
      b.box(x, y, 0, 1.6, 1, 2.4, WOOD);
    });
  });
  // Bowsprit with two staysails
  b.rod([39, hull.deckAt(40) + 0.4, 0], [spec.length / 2 + 9, d + 4.8, 0], 0.32, WOOD, round(b, 10));
  for (const [x, y, top] of [[51, d + 4.4, 25], [44, d + 3.6, 20]] as const) {
    const four = [new Vector3(x, y, 0), new Vector3(28.5, y + 1.6, 0.3), new Vector3(26.5, d + top, 0)];
    b.of(SOFT, () => b.face(four, new Vector3(36, 12, -1e4), 0xe9e4d2).face(four, new Vector3(36, 12, 1e4), 0xe9e4d2));
  }
  for (const x of [-9, 14]) {
    b.box(x, d, 0, 13, 1.4, 7.4, WOOD, 0.98);
    b.of(DECK, () => b.box(x, d + 1.4, 0, 12.6, 0.35, 7, 0x6f7f76));
    b.detail(() => { for (let k = -2; k <= 2; k++) b.box(x + k * 2.5, d + 1.75, 0, 0.2, 0.14, 7, 0x59665f); });
  }
  both((s) => lifeboat(b, -33, d + 3.4, s * 5.4, 5));
  b.detail(() => both((s) => { b.box(-28.3, d, s * 4.6, 1, 1, 1.6, WOOD); rafts(b, -26, d, s * 5, 1); }));
  deckGear(b, hull, -0.97, 0.985, RAIL);
}

/** A knife of a hull with water jets at the stern, and a few boxes of something valuable. */
export function courier(b: Builder, spec: ShipSpec, hull: Hull): void {
  const d = spec.freeboard;
  slab(b, [[13, -2], [13, 2], [9, 3.9], [-7, 3.9], [-7, -3.9], [9, -3.9]], d - 0.3, d + 3.1, 0xe7ebe8, LIGHT);
  b.box(10.6, d + 1.3, 0, 4.6, 1.1, 5.4, GLASS, 0.96);
  const top = wheelhouse(b, 3, d + 3.1, 8, 6.4, 2.8, 4.6);
  both((s) => b.of(LIVERY, () => b.box(-5.2, d + 3.1, s * 2.4, 3.4, 2.4, 1.4, 0xd8a02c, 0.7)));
  // Cargo in a long low case with sliding lids
  b.of(CONTAINER, () => b.box(-16.5, d, 0, 17, 3.6, 7.4, 0xe3e8e8, 0.96));
  b.detail(() => {
    for (let k = 0; k < 6; k++) b.box(-23.5 + k * 2.8, d + 3.6, 0, 0.25, 0.2, 7, 0x9aa5a8);
    both((s) => {
      for (let k = 0; k < 4; k++) b.box(-22.6 + k * 4, d + 0.6, s * 3.72, 2.8, 2.4, 0.1, 0xb9c3c5);
      for (const x of [-3, 1, 5]) b.box(x, d + 1.3, s * 3.95, 2.4, 0.9, 0.1, GLASS);
      rafts(b, 2, top, s * 2.3, 1);
      b.of(METAL, () => b.add(cylinder(0.8, 1.6), DARK, new Matrix4().makeRotationZ(Math.PI / 2).setPosition(-31.6, 0.2, s * 2.2)));
      louvres2(b, -26.4, d, s * 2.6);
    });
  });
  crane(b, -27.5, d, 0, 4, 7, YELLOW);
  foremast(b, hull, 24, 3.6);
  deckGear(b, hull, -0.97, 0.985, RAIL);
}
const louvres2 = (b: Builder, x: number, y: number, z: number): void => { b.box(x, y, z, 1.8, 1.6, 1.8, 0x59636a); for (let k = 1; k < 5; k++) b.box(x, y + k * 0.32, z, 1.9, 0.08, 1.9, 0x8d9498); };

/** Bundles of planks and logs stacked high between uprights. */
export function timberCarrier(b: Builder, spec: ShipSpec, hull: Hull): void {
  const d = spec.freeboard;
  const rng = new Rng(61);
  accommodation(b, d, -60.5, 12, 15.5, 18, 0x2f5f4a);
  both((s) => lifeboat(b, -60.5, d + 6.5, s * 10.4, 7));
  for (let i = 0; i < 6; i++) {
    const x = -41.5 + i * 17.4;
    const half = Math.min(9.6, halfBreadth(spec, x + 7) - 0.9, halfBreadth(spec, x - 7) - 0.9);
    b.box(x, d, 0, 14.4, 1.6, half * 2, 0x6b7274, 0.98);
    for (let layer = 0; layer < 3; layer++) {
      const y = d + 1.7 + layer * 2.1;
      if (i % 3 === 1) {
        // Round logs
        if (b.fine) for (let z = -half + 0.7; z < half - 0.4; z += 1.35) b.rod([x - 6.9, y + 0.7 + layer * -0.75, z + (layer % 2) * 0.65], [x + 6.9 - rng.next(), y + 0.7 + layer * -0.75, z + (layer % 2) * 0.65], 0.66, [0x8a6238, 0x7a5530, 0x94703f][Math.floor(rng.next() * 3)]!, 9);
        else if (layer === 0) b.box(x, y, 0, 13.8, 3.8, half * 2 - 0.4, 0x8a6238, 0.9);
      } else for (let k = 0; k < (b.fine ? 3 : 1); k++) for (let z = -half + 1.4; z < half - 1; z += 2.75) {
        const wide = b.fine ? 4.5 : 13.8;
        b.box(b.fine ? x - 4.65 + k * 4.65 : x, y, z, wide, 2, 2.6, [0xc49a5c, 0xb58a4c, 0xd0aa70, 0xe6e9e6, 0x4f7f9f][Math.floor(rng.next() * (layer === 2 ? 5 : 3))]!);
      }
    }
    b.detail(() => {
      // Uprights, and chains over the top
      both((s) => { for (const k of [-6, -2, 2, 6]) b.rod([x + k, d, s * (half + 0.25)], [x + k, d + 8.6, s * (half + 0.25)], 0.16, 0xc9a02c, 6); });
      for (const k of [-4, 0, 4]) b.rod([x + k, d + 8.1, -half], [x + k, d + 8.1, half], 0.06, DARK, 3);
    });
  }
  for (const i of [0, 2, 4]) crane(b, -32.8 + i * 17.4, d, 0, 14, 17, 0xe8a23c);
  foremast(b, hull, 62, 9);
  deckGear(b, hull, -0.97, 0.74, RAIL);
}

/** Lines in many colours: every tank has a pipe of its own. */
export function chemicalTanker(b: Builder, spec: ShipSpec, hull: Hull): void {
  const d = spec.freeboard;
  accommodation(b, d, -58.5, 14, 15.5, 18.5, 0x7a4f2f);
  both((s) => lifeboat(b, -58.5, d + 6, s * 10.8, 7));
  tankDeck(b, spec, d, -48, 56, [0xd8a02c, PIPE, 0x3f8a6a, PIPE, 0x3f6f9a, RED], 9);
  // Round steel tanks on deck
  both((s) => { for (const x of [-41, -28]) { b.of(METAL, () => b.barrel(x, d + 2.3, s * 7.4, 10, 1.7, 0xd2d7d6, 1)); for (const k of [2, 8]) b.box(x + k, d, s * 7.4, 0.5, 1.4, 2.6, 0x8b9391); } });
  foremast(b, hull, 61, 9);
  deckGear(b, hull, -0.98, 0.78, RAIL);
}

export function fuelTanker(b: Builder, spec: ShipSpec, hull: Hull): void {
  const d = spec.freeboard;
  accommodation(b, d, -78, 15, 18, 25, 0x8f2f2a);
  both((s) => lifeboat(b, -78, d + 6, s * 14.4, 8));
  tankDeck(b, spec, d, -64, 74, [PIPE, 0x8d3a2c, PIPE, 0x8d3a2c], 8);
  b.detail(() => { for (let i = 0; i < 24; i++) { const [s, t] = [(i / 24) * 2 * Math.PI, ((i + 1) / 24) * 2 * Math.PI]; b.rod([40 + 6 * Math.cos(s), d + 0.25, -9 + 6 * Math.sin(s)], [40 + 6 * Math.cos(t), d + 0.25, -9 + 6 * Math.sin(t)], 0.2, YELLOW, 3); } });
  foremast(b, hull, 82, 10);
  deckGear(b, hull, -0.98, 0.82, RAIL);
}

/** Domed lids over the tanks, and fat pipes that blow the cement ashore. */
export function cementCarrier(b: Builder, spec: ShipSpec, hull: Hull): void {
  const d = spec.freeboard;
  const dust = 0xb9b6ab;
  accommodation(b, d, -49, 11, 13, 15.5, 0x3f5a6a);
  both((s) => lifeboat(b, -49, d + 5.4, s * 9.3, 6));
  b.box(2, d - 0.3, 0, 76, 2.1, 14, dust, 0.98);
  b.detail(() => { for (let x = -32; x < 38; x += 4) both((s) => b.box(x, d, s * 7.2, 0.2, 1.7, 0.4, 0x8f8d84)); b.fence(2, d + 1.8, 0, 75, 13.4); });
  for (let i = 0; i < 5; i++) both((s) => {
    const [x, z] = [-28 + i * 15, s * 3.5];
    b.post(x, d + 1.8, z, 1, 2.9, 2.9, dust).ball(x, d + 2.7, z, 2.9, 1.1, 2.9, 0xcac7bb);
    b.detail(() => b.post(x, d + 3.6, z, 0.7, 0.6, 0.6, RED).fence(x, d + 3.3, z, 2.4, 2.4));
  });
  b.barrel(-38, d + 3.1, 0, 78, 0.5, 0x6f8f9f, 1);
  for (let i = 0; i < 5; i++) b.rod([-28 + i * 15, d + 3.1, -3], [-28 + i * 15, d + 3.1, 3], 0.32, 0x6f8f9f, round(b, 10));
  // Tower with the filters, and the arm of the hose
  b.of(CONTAINER, () => b.box(9.5, d + 1.8, 0, 7.5, 8.6, 9, 0xd6d2c4)).box(9.5, d + 10.4, 0, 8, 0.4, 9.6, 0x8d9294).fence(9.5, d + 10.8, 0, 7.4, 9);
  b.detail(() => { for (const z of [-2.6, 0, 2.6]) b.post(9.5, d + 10.8, z, 2, 0.7, 0.5, 0x9aa19e); b.ladder(5.6, d + 1.8, 2, 8.6); });
  crane(b, -5, d + 1.6, 0, 10, 16, YELLOW);
  foremast(b, hull, 49, 8);
  deckGear(b, hull, -0.97, 0.78, RAIL);
}

/** Bridge right forward, out of the way of the containers behind it. */
export function shortSea(b: Builder, spec: ShipSpec, hull: Hull): void {
  const d = spec.freeboard;
  const rng = new Rng(71);
  const fore = d + 0.6;
  b.of(WINDOWS, () => b.box(52, fore - 1, 0, 11, 15, 17, WHITE));
  wheelhouse(b, 52.5, fore + 14, 8, 21, 3.2, 6);
  b.detail(() => { for (let k = 1; k < 5; k++) b.box(51.6, fore + k * 2.9 - 1, 0, 12.6, 0.15, 18.4, 0xbfc4c1).fence(51.6, fore + k * 2.9 - 0.9, 0, 12.4, 18.2); });
  both((s) => lifeboat(b, 51, fore + 5.5, s * 9.8, 6));
  b.box(-70.5, d, 0, 5.5, 5, 16, WHITE, 0.97).fence(-70.5, d + 5, 0, 5, 15);
  chimney(b, d + 5, -70.5, 8, 6, 0x35708a);
  for (let i = 0; i < 8; i++) stack(b, rng, spec, -60.5 + i * 13.5, d, 9, 4);
  foremast(b, hull, 66, 7);
  deckGear(b, hull, -0.98, 0.985, RAIL);
}

/** Nine holds of ore under heavy lids, and a belt that empties them. */
export function oreCarrier(b: Builder, spec: ShipSpec, hull: Hull): void {
  const d = spec.freeboard;
  accommodation(b, d, -127, 18, 23, 34, 0x6a3a2a);
  both((s) => lifeboat(b, -127, d + 8, s * 19, 9));
  for (let i = 0; i < 9; i++) {
    const x = -96 + i * 25;
    b.box(x, d, 0, 17, 2.4, 19, 0x8a5242, 0.98);
    both((s) => b.of(DECK, () => b.box(x, d + 2.4, s * 4.8, 16.6, 0.9, 9.3, 0x9a6250)));
    b.detail(() => {
      for (let k = -3; k <= 3; k++) { b.box(x + k * 2.4, d + 3.3, 0, 0.3, 0.25, 18.6, 0x84503f); both((s) => b.box(x + k * 2.4, d, s * 9.8, 0.2, 2.4, 0.5, 0x7a4638)); }
      both((s) => { for (const k of [-7, 7]) b.rod([x + k, d + 0.5, s * 10], [x + k, d + 0.5, s * 15], 0.18, 0x8a5242, 5); b.post(x + 12.5, d, s * 8, 2.2, 0.5, 0.5, 0xd9d4c4).ball(x + 12.5, d + 2.4, s * 8, 0.8, 0.5, 0.8, 0xd9d4c4); });
    });
    b.detail(() => both((s) => { for (let k = -2; k < 3; k++) b.box(x + k * 5, d, s * 17, 0.28, 0.35, 9, 0x6a3a2e); }));
  }
  b.detail(() => both((s) => { b.barrel(-112, d + 0.6, s * 12.4, 236, 0.22, PIPE, 1); b.barrel(-112, d + 0.6, s * 13.2, 236, 0.16, RED, 1); }));
  // Hose cranes
  both((s) => crane(b, -8.5, d, s * 15, 10, 12, YELLOW));
  foremast(b, hull, 133, 13);
  deckGear(b, hull, -0.98, 0.86, RAIL);
}

/** Tanks hidden under one long flat cover, with the pipes running over it. */
export function giantGas(b: Builder, spec: ShipSpec, hull: Hull): void {
  const d = spec.freeboard;
  const cover = 0xb9a98a;
  accommodation(b, d, -151, 18, 33, 42, 0x27506a);
  both((s) => lifeboat(b, -151, d + 10, s * 23, 9));
  for (let i = 0; i < 5; i++) {
    const x = -105 + i * 53;
    const half = Math.min(20, halfBreadth(spec, x + 25) - 2);
    slab(b, [[x - 25, -half], [x + 25, -half], [x + 25, half], [x - 25, half]], d - 0.3, d + 5, cover, 0x8f8268);
    b.of(DECK, () => b.box(x, d + 5, 0, 50, 2.6, half * 2, 0x8f8268, 0.9));
    b.post(x - 17, d + 7.4, 0, 4, 2.2, 2, WHITE).box(x - 11, d + 7.4, 0, 5, 2.2, 7, WHITE);
    b.detail(() => {
      b.fence(x, d + 7.6, 0, 45, half * 1.8);
      for (let k = -4; k <= 4; k++) both((s) => b.box(x + k * 5.5, d, s * (half + 0.3), 0.3, 5, 0.6, 0x9f9174));
      b.ladder(x - 19.4, d + 7.4, 0, 4, STEEL);
    });
  }
  for (const z of [-2.2, -0.8, 0.8, 2.2]) b.barrel(-136, d + 9.8, z, 262, 0.45, [0xdfe3e0, PIPE, 0xdfe3e0, 0xc9a23c][Math.round((z + 2.2) / 1.47)]!, 1);
  for (let x = -130; x < 126; x += 12) b.box(x, d + 7.4, 0, 1, 2, 7, 0x8b9391);
  for (const k of [-7, -3.5, 0, 3.5, 7]) both((s) => {
    b.rod([-26 + k, d + 9.8, 0], [-26 + k, d + 9.8, s * 22], 0.5, 0xdfe3e0, round(b, 12)).rod([-26 + k, d + 9.8, s * 22], [-26 + k, d + 9.8, s * 23], 0.85, RED, round(b, 12));
  });
  both((s) => b.box(-26, d, s * 22.6, 20, 9, 1.6, 0x8b9391, 0.96));
  b.detail(() => { for (let x = -128; x < 124; x += 6) for (const z of [-2.2, 2.2]) b.barrel(x, d + 9.8, z, 0.3, 0.65, 0x7f8785, 1); b.box(-5, d + 10.9, 4.4, 255, 0.14, 1.4, 0x8b9391).rail([[-132, d + 11, 3.7], [122, d + 11, 3.7]], STEEL).rail([[-132, d + 11, 5.1], [122, d + 11, 5.1]], STEEL); });
  both((s) => crane(b, -40, d + 7.4, s * 12, 9, 12, YELLOW));
  foremast(b, hull, 157, 13);
  deckGear(b, hull, -0.98, 0.83, RAIL);
}

/** Long and narrow. No funnel: only a thick-walled house over the reactor, with its yellow sign. */
export function nuclearFreighter(b: Builder, spec: ShipSpec, hull: Hull): void {
  const d = spec.freeboard;
  const rng = new Rng(83);
  // A rounded bridge front, swept back like that of a liner
  slab(b, [[-60, -6], [-60, 6], [-65, 13], [-87, 14], [-87, -14], [-65, -13]], d - 0.4, d + 13, WHITE, LIGHT, WINDOWS);
  slab(b, [[-62, -5], [-62, 5], [-67, 12], [-85, 13], [-85, -13], [-67, -12]], d + 13, d + 20, WHITE, LIGHT, WINDOWS);
  wheelhouse(b, -69, d + 20, 10, 31, 3.3, 9);
  b.of(LIVERY, () => b.box(-82, d + 20, 0, 9, 8, 12, 0xe7ebe8, 0.72));
  both((s) => {
    lifeboat(b, -76, d + 8, s * 15.4, 9);
    // Three yellow blades round a black dot
    b.detail(() => { const z = s * 5.5; for (let k = 0; k < 3; k++) { const a = Math.PI / 2 + (k * 2 * Math.PI) / 3; b.rod([-82 + 0.8 * Math.cos(a), d + 24 + 0.8 * Math.sin(a), z], [-82 + 2.3 * Math.cos(a), d + 24 + 2.3 * Math.sin(a), z], 0.75, YELLOW, 6); } b.rod([-82, d + 24, z - s * 0.2], [-82, d + 24, z + s * 0.5], 0.5, DARK, 10); });
  });
  b.detail(() => { b.fence(-74, d + 13, 0, 25, 25); for (let k = 0; k < 6; k++) b.box(-83, d + 20, -9 + k * 3.6, 2, 1.4, 1.6, 0xb4bcbe); });
  for (let i = 0; i < 3; i++) stack(b, rng, spec, -126 + i * 13.5, d, 11, 4);
  for (let i = 0; i < 11; i++) stack(b, rng, spec, -46 + i * 13.5, d, 11, i < 8 ? 6 : 5);
  foremast(b, hull, 112, 11);
  deckGear(b, hull, -0.98, 0.985, RAIL);
}

/** A lifting mast as thick as a tower, with a long hook arm. */
function heavyCrane(b: Builder, x: number, d: number, z: number, aim: -1 | 1): void {
  const color = 0xd8502a;
  b.post(x, d, z, 15, 2.1, 1.7, color).box(x, d + 15, z, 5, 4, 4.6, color, 0.9).box(x + aim * 2.2, d + 12.6, z * 0.72, 1.8, 2.2, 1.6, GLASS);
  b.post(x, d + 19, z, 7, 0.9, 0.5, color);
  const tip: Place = [x + aim * 33, d + 21, z * 0.5];
  b.lattice([x + aim * 2, d + 17, z], tip, 3, 1.3, color, 0.15);
  b.detail(() => {
    for (const k of [-0.5, 0.5]) b.rod([x, d + 26, z + k], [tip[0], tip[1] + 0.8, tip[2] + k], 0.07, DARK, 4);
    for (const k of [-0.4, 0.4]) b.rod([tip[0], tip[1], tip[2] + k], [tip[0], d + 11, tip[2] + k], 0.06, DARK, 4);
    b.box(tip[0], d + 8.6, tip[2], 1.6, 2.6, 1, YELLOW).ladder(x - 2, d, z, 15, STEEL);
    for (let k = 0; k < 4; k++) b.post(x, d + 3 + k * 3.4, z, 0.25, 2.15, 2.15, 0xb0401f);
  });
}
export function heavyLift(b: Builder, spec: ShipSpec, hull: Hull): void {
  const d = spec.freeboard;
  accommodation(b, hull.deckAt(57), 57, 12, 18, 21, 0xd8a02c, false);
  both((s) => lifeboat(b, 56, d + 8, s * 12, 7));
  chimney(b, d, 47.5, 15, 4.4, 0xd8a02c);
  b.of(DECK, () => b.box(-14, d, 0, 108, 1.1, 21.5, 0x59665f));
  b.detail(() => { for (let x = -66; x < 40; x += 6) b.box(x, d + 1.1, 0, 0.2, 0.05, 21, 0x47524c); });
  heavyCrane(b, -8, d, 11.2, -1); heavyCrane(b, 32, d, 11.2, -1);
  // Three heavy pieces on their way: a boiler, a generator and a locomotive
  b.of(METAL, () => b.barrel(-60, d + 5.3, 0, 20, 3.6, 0x9aa5a8, 1));
  for (const x of [-56, -45]) b.box(x, d + 1.1, 0, 2, 2.6, 7.4, WOOD);
  b.box(-26, d + 1.1, 0, 14, 1, 8, WOOD).box(-26, d + 2.1, 0, 11, 5, 6, 0x3f7f6a, 0.9).post(-24, d + 7, 0, 2, 1.4, 1.1, 0x9aa5a8);
  b.box(8, d + 2, 0, 17, 1.2, 3.2, DARK).box(6.5, d + 3.2, 0, 12, 2.5, 2.9, 0xa8322a).box(14.5, d + 3.2, 0, 3.8, 3.5, 3.2, 0xa8322a).box(14.7, d + 5, 0, 3.9, 1.1, 3.3, GLASS);
  b.detail(() => {
    for (let k = 0; k < 7; k++) both((s) => b.add(cylinder(0.55, 0.3), 0x2b2f31, acrossShip(0.8 + k * 2.3, d + 1.7, s * 1.5)));
    for (const [x, l] of [[-50, 9], [-26, 7], [8, 8]] as const) both((s) => { for (const k of [-1, 1]) b.rod([x + k * l, d + 1.1, s * 9], [x + k * l * 0.6, d + 5, s * 3], 0.07, DARK, 4); });
    for (let k = 0; k < 4; k++) b.box(-27 + k * 1.8, d + 7, -1.6, 0.8, 0.6, 1.4, 0x2f5f4f);
    b.fence(-26, d + 7, 0, 9.5, 5);
  });
  foremast(b, hull, 70, 8);
  deckGear(b, hull, -0.97, 0.985, RAIL);
}

/** Open decks of pens, one above the other, with fans on the roof. */
export function livestockCarrier(b: Builder, spec: ShipSpec, hull: Hull): void {
  const d = spec.freeboard;
  const [from, to] = [-60, 36];
  const half = 9.6;
  b.box((from + to) / 2, d - 0.3, 0, to - from, 12.6, half * 2 - 3.4, 0x7f8a80);
  for (let i = 0; i <= 4; i++) {
    const y = d + i * 3.1;
    b.box((from + to) / 2, y - 0.2, 0, to - from, 0.3, half * 2, 0xe4e7e0);
    if (i < 4) both((s) => {
      for (let x = from + 0.4; x <= to; x += b.fine ? 4 : 12) b.box(x, y, s * (half - 0.3), 0.3, 2.9, 0.3, 0xdfe3df);
      b.detail(() => {
        for (const h of [0.5, 1, 1.5]) b.rod([from, y + h, s * (half - 0.15)], [to, y + h, s * (half - 0.15)], 0.05, 0x9aa5a0, 4);
        // Cattle looking out
        for (let x = from + 2; x < to - 1; x += 4) if (Math.sin(x * 12.9 + i * 78.2 + s) > -0.35) b.of(SOFT, () => b.box(x, y + 0.5, s * (half - 1.1), 1.9, 1, 0.8, [0x6a4630, 0x2b2724, 0xd9d2c2][Math.abs(Math.round(x + i)) % 3]!, 0.9).box(x + 1.1, y + 1.1, s * (half - 1), 0.6, 0.6, 0.5, 0x59402f));
      });
    });
  }
  const roof = d + 12.5;
  b.fence((from + to) / 2, roof, 0, to - from - 0.6, half * 2 - 0.6);
  for (let i = 0; i < 9; i++) both((s) => { b.post(from + 8 + i * 9.6, roof, s * 5.6, 2, 0.9, 0.7, 0xe4e7e0).ball(from + 8 + i * 9.6, roof + 2.1, s * 5.6, 1.2, 0.6, 1.2, 0xd0d5cf); });
  for (const x of [-34, -6]) b.of(METAL, () => b.post(x, roof, 0, 4, 2.2, 2.2, 0xc9cfc9));
  chimney(b, roof, -54, 7, 5, 0x2f6f6a);
  b.of(WINDOWS, () => b.box(43.5, d - 0.3, 0, 12, 13, 17, WHITE));
  wheelhouse(b, 44, d + 12.7, 9, 20, 3.2, 6);
  both((s) => lifeboat(b, 43, d + 8, s * 9.9, 6));
  b.detail(() => both((s) => { b.box(-10, d - 1.6, s * (spec.beam / 2 + 0.1), 5, 3.4, 0.2, 0x59636a); b.ladder(38, d, s * 8.8, 12, STEEL); }));
  crane(b, 20, roof, 6, 5, 9, YELLOW);
  foremast(b, hull, 58, 7);
  deckGear(b, hull, -0.97, 0.985, RAIL);
}

// ---- Passengers ------------------------------------------------------------------------------

const DECKCHAIRS = [0x3f7fae, 0xd8702a, 0xe9e4d2];
/** Rows of chairs on an open deck. */
function chairs(b: Builder, rng: Rng, from: number, to: number, y: number, z: number): void {
  b.detail(() => b.of(SOFT, () => { for (let x = from; x < to; x += 1.6) both((s) => b.box(x, y, s * z, 0.7, 0.4, 1.7, DECKCHAIRS[Math.floor(rng.next() * 3)]!, 0.9)); }));
}
function pool(b: Builder, x: number, y: number, long: number, wide: number): void {
  b.box(x, y, 0, long + 2, 0.45, wide + 2, 0xe9e5da).box(x, y + 0.45, 0, long, 0.06, wide, 0x2fa6c4);
}
/** Flared funnel of a passenger ship. */
function bigFunnel(b: Builder, x: number, y: number, height: number, long: number, wide: number, color: number, own = false): void {
  const ring = (k: number, n = 12): [number, number][] => Array.from({ length: n }, (_, i) => { const a = (i / n) * 2 * Math.PI; return [x - height * 0.12 * k + (long / 2) * Math.cos(a) * (1 - 0.12 * k), (wide / 2) * Math.sin(a)] as [number, number]; });
  for (let i = 0; i < 4; i++) slab(b, ring(i, b.fine ? 24 : 10), y + (i * height) / 4, y + ((i + 1) * height) / 4, i === 2 ? 0xe9e6da : color, DARK, i === 2 || own ? b.kind : LIVERY);
  b.detail(() => b.of(METAL, () => { for (const k of [-0.5, 0, 0.5]) b.post(x - height * 0.36 + k * long * 0.5, y + height, 0, 1.3, 0.5, 0.5, 0x26292b); }));
}

/** Doors at both ends, cars below and people above. */
export function ferry(b: Builder, spec: ShipSpec, hull: Hull): void {
  const d = spec.freeboard;
  const rng = new Rng(91);
  const outline = Array.from({ length: 10 }, (_, i) => { const e = hull.edge(-0.99 + i * 0.165); return [e.x, Math.min(e.z, spec.beam / 2) - 0.1] as [number, number]; });
  slab(b, [...outline, ...outline.map(([x, z]): [number, number] => [x, -z]).reverse()], d - 0.4, d + 3.2, WHITE, LIGHT);
  const top = decks(b, -46, 32, d + 3.2, 2, 17.6);
  b.of(DECK, () => b.box(-7, top, 0, 80, 0.15, 19, 0x4f7f6a));
  wheelhouse(b, 25, top, 9, 20.5, 3.1, 6);
  bigFunnel(b, -20, top, 7, 7, 4.5, 0x1f5f8a);
  b.of(WINDOWS, () => b.box(3, top, 0, 24, 2.8, 9, WHITE));
  both((s) => { for (const x of [-34, -8, 10]) lifeboat(b, x, top - 2.6, s * 11, 7); rafts(b, -42, top, s * 8.4, 3); });
  for (let x = -45; x < -28; x += 3.2) chairs(b, rng, x, x + 1, top + 0.15, 2.4);
  b.fence(-7, top + 0.15, 0, 78, 18.6);
  // Stern door, lowered a little, and the visor at the bow
  b.box(-56.4, d - 3.2, 0, 0.6, 6.4, 13, 0x9aa5a8).box(40, d - 0.2, 0, 14, 3.2, 9.5, WHITE, 0.72);
  b.detail(() => {
    for (let k = 0; k < 6; k++) b.box(-56.8, d - 2.8 + k, 0, 0.2, 0.2, 13, 0x6a7478);
    both((s) => { b.rod([-55, d + 3, s * 6.8], [-56.6, d + 0.6, s * 6.8], 0.1, DARK, 5); b.box(-8, d + 0.9, s * (spec.beam / 2 - 0.05), 76, 1, 0.14, 0x1f5f8a); for (let x = -44; x < 30; x += 6) b.box(x, d + 2.1, s * (spec.beam / 2 - 0.04), 2.6, 0.7, 0.14, DARK); });
  });
  deckGear(b, hull, 0.72, 0.985, RAIL);
}

/** Two narrow hulls under one roof, with the seats behind dark glass. */
export function fastFerry(b: Builder, spec: ShipSpec, hull: Hull): void {
  const d = spec.freeboard;
  slab(b, [[26, -3], [26, 3], [18, 8.6], [-34, 9.4], [-34, -9.4], [18, -8.6]], d - 0.3, d + 3.2, 0xe7ebe8, LIGHT);
  slab(b, [[22.5, -3], [22.5, 3], [15, 8], [-31, 8.8], [-31, -8.8], [15, -8]], d + 3.2, d + 6, 0xe7ebe8, LIGHT);
  const roof = d + 6;
  // Long windows
  both((s) => { b.box(-8, d + 1.1, s * 9.02, 48, 1.3, 0.35, GLASS).box(-8, d + 4, s * 8.42, 42, 1.2, 0.35, GLASS).box(-9, d + 0.1, s * 9.14, 50, 0.5, 0.25, 0xd8502a); });
  b.turned(21, d + 1.2, 0, 0, () => b.box(1.2, 0, 0, 3, 1.3, 7.4, GLASS, 0.94));
  wheelhouse(b, 9, roof, 8, 11, 2.7, 5);
  both((s) => { b.of(LIVERY, () => b.box(-20, roof, s * 7, 7, 4.2, 2.6, 0xd8502a, 0.66)); b.of(METAL, () => b.post(-21, roof + 4, s * 7, 0.9, 0.5, 0.5, DARK)); rafts(b, -10, roof, s * 7.4, 5); });
  b.detail(() => {
    b.fence(-10, roof, 0, 40, 16.6);
    for (let x = -27; x < 2; x += 4.5) b.box(x, roof, 0, 2.6, 0.9, 3, 0xb4bcbe);
    both((s) => { for (let k = 0; k < 2; k++) b.of(METAL, () => b.add(cylinder(0.9, 2), DARK, new Matrix4().makeRotationZ(Math.PI / 2).setPosition(-41.4, 0.2, s * (4 + k * 3)))); for (let x = -30; x < 14; x += 3.4) b.box(x, d + 1, s * 9.22, 0.22, 1.5, 0.1, 0xe7ebe8); });
    b.box(-37.6, d, 0, 6, 0.1, 15, 0x6f7f76);
  });
  launch(b, -36.5, d + 0.8, 7);
  foremast(b, hull, 31, 3.5);
  deckGear(b, hull, -0.97, 0.985, RAIL);
}

/** A hotel with a promenade, pools, slides and a hundred boats. */
export function cruiseShip(b: Builder, spec: ShipSpec, hull: Hull): void {
  const d = spec.freeboard;
  const rng = new Rng(101);
  const base = decks(b, -130, 96, d, 2, 35.4);
  slab(b, [[118, -3], [118, 3], [96, 17], [96, -17]], d - 0.4, d + 5.8, WHITE, LIGHT, WINDOWS);
  slab(b, [[110, -3], [110, 3], [92, 16], [92, -16]], d + 5.8, d + 14.5, WHITE, LIGHT, WINDOWS);
  // Boats hang in a row above the promenade
  both((s) => { for (let x = -104; x < 84; x += 15) lifeboat(b, x, base + 0.4, s * 18.6, 11); });
  const middle = decks(b, -126, 92, base, 5, 30.5);
  b.box(97, middle - 3.4, 0, 9, 3.4, 39, WHITE, 0.98).box(97.4, middle - 2.4, 0, 9, 1.5, 39.2, GLASS, 0.99);
  const top = decks(b, -112, 74, middle, 2, 27);
  b.of(DECK, () => b.box(-19, top, 0, 188, 0.2, 29, 0xa9855a));
  b.fence(-19, top + 0.2, 0, 186, 28);
  pool(b, 14, top + 0.2, 16, 9); pool(b, -20, top + 0.2, 11, 7);
  chairs(b, rng, -32, 30, top + 0.2, 8.6); chairs(b, rng, -32, 30, top + 0.2, 11.4);
  // Glass dome, big screen and a water slide
  b.box(44, top + 0.2, 0, 18, 4, 16, GLASS, 0.86).box(0, top + 3, 0, 0.8, 7, 12, DARK).box(0.5, top + 3.5, 0, 0.3, 6, 11, 0x3f7fae);
  both((s) => b.post(0, top, s * 5, 3.2, 0.4, 0.4, WHITE));
  b.detail(() => {
    let last: Place | null = null;
    for (let i = 0; i <= 60; i++) { const a = i * 0.32; const p: Place = [-42 + 6 * Math.cos(a), top + 14 - i * 0.21, 5.5 * Math.sin(a)]; if (last) b.of(SOFT, () => b.rod(last!, p, 0.7, 0x2f9fc0, 8)); last = p; }
    b.lattice([-42, top, 0], [-42, top + 14, 0], 2, 2, WHITE, 0.14);
    for (let k = 0; k < 9; k++) b.box(60 + (k % 3) * 4, top + 0.2, -6 + Math.floor(k / 3) * 6, 2.4, 1.6, 3, 0xb4bcbe);
    // Court with lines
    b.box(-90, top + 0.22, 0, 26, 0.06, 14, 0x3f7d57).box(-90, top + 0.3, 0, 0.25, 0.04, 14, WHITE).box(-90, top + 0.3, 7, 26, 0.04, 0.2, WHITE).box(-90, top + 0.3, -7, 26, 0.04, 0.2, WHITE);
  });
  bigFunnel(b, -66, top, 14, 16, 11, 0x1f4f7f);
  b.lattice([70, top, 0], [68, top + 13, 0], 2, 0.8, WHITE, 0.12);
  for (const [h, w] of [[7, 9], [10.5, 6]] as const) b.rod([69, top + h, -w / 2], [69, top + h, w / 2], 0.12, WHITE, 5);
  both((s) => { dome(b, 62, top, s * 9, 2.2); dome(b, -52, top, s * 8, 1.8); });
  // Terraces at the stern
  for (let k = 0; k < 4; k++) { b.of(DECK, () => b.box(-133 + k * 1.5, d + 2.9 * k, 0, 9 - k, 0.3, 32 - k, 0xa9855a)); b.fence(-133 + k * 1.5, d + 2.9 * k + 0.3, 0, 8.6 - k, 31.5 - k); }
  deckGear(b, hull, 0.8, 0.985, RAIL);
}

/** Long, sharp and proud, with a black hull and two red funnels. */
export function oceanLiner(b: Builder, spec: ShipSpec, hull: Hull): void {
  const d = spec.freeboard;
  const rng = new Rng(111);
  const base = decks(b, -104, 72, d, 2, 31);
  slab(b, [[90, -3], [90, 3], [72, 14.5], [72, -14.5]], d - 0.4, d + 5.8, WHITE, LIGHT, WINDOWS);
  slab(b, [[84, -4], [84, 4], [68, 14], [68, -14]], d + 5.8, d + 11.6, WHITE, LIGHT, WINDOWS);
  slab(b, [[79, -4], [79, 4], [66, 13], [66, -13]], d + 11.6, d + 14.5, WHITE, LIGHT, WINDOWS);
  const middle = decks(b, -92, 68, base, 2, 27.5);
  both((s) => { for (let x = -78; x < 56; x += 14) lifeboat(b, x, middle + 0.6, s * 14.4, 10); });
  const top = decks(b, -80, 66, middle, 1, 24);
  wheelhouse(b, 66, top, 10, 31, 3.3, 3);
  b.of(DECK, () => b.box(-10, top, 0, 138, 0.2, 25, 0xa9855a));
  b.fence(-12, top + 0.2, 0, 134, 24.4);
  bigFunnel(b, 26, top, 16, 15, 9.5, 0xa8322a, true); bigFunnel(b, -32, top, 15.4, 15, 9.5, 0xa8322a, true);
  // Raked masts with stays from end to end
  b.rod([56, top, 0], [51, top + 24, 0], 0.5, 0xc9a05a, round(b, 10)).rod([-72, top, 0], [-76, top + 19, 0], 0.45, 0xc9a05a, round(b, 10));
  b.detail(() => {
    b.rod([51, top + 23, 0], [132, d + 6, 0], 0.05, DARK, 3).rod([51, top + 23, 0], [-76, top + 18, 0], 0.05, DARK, 3).rod([-76, top + 18, 0], [-148, d + 2, 0], 0.05, DARK, 3);
    for (let x = -60; x < 56; x += 8) both((s) => b.post(x, top + 0.2, s * 9.4, 1.5, 0.5, 0.4, WHITE).ball(x + 0.3, top + 2, s * 9.4, 0.9, 0.8, 0.8, 0xa8322a));
    for (let x = -4; x < 12; x += 5) b.box(x, top + 0.2, 0, 3.4, 1.4, 6, WHITE).box(x, top + 1.6, 0, 3, 0.4, 5.4, GLASS);
  });
  pool(b, -58, top + 0.2, 10, 6);
  chairs(b, rng, -70, -46, top + 0.2, 6.4);
  for (let k = 0; k < 4; k++) { b.of(DECK, () => b.box(-112 + k * 5, d + 2.9 * k, 0, 26 - 5 * k, 0.3, 27 - k, 0xa9855a)); b.fence(-112 + k * 5, d + 2.9 * k + 0.3, 0, 25 - 5 * k, 26.4 - k); }
  // Long foredeck with a wave-breaker, hatches and derricks
  const fore = hull.deckAt(112);
  both((s) => b.turned(118, hull.deckAt(118), s * 4.2, s * 0.9, () => b.box(0, 0, 0, 10, 1.7, 0.4, WHITE)));
  for (const x of [98, 110]) { b.box(x, hull.deckAt(x), 0, 7, 1.4, 7, WHITE, 0.95); crane(b, x - 5, hull.deckAt(x), x === 98 ? 5 : -4.4, 7, 8, WHITE); }
  both((s) => b.post(126, fore + 1, s * 2, 1.4, 0.8, 0.6, DARK));
  rafts(b, 84, hull.deckAt(88), 8, 2);
  deckGear(b, hull, 0.55, 0.985, RAIL);
}

// ---- Fishing ----------------------------------------------------------------------------------

const BUOYS = [0xe06a2a, 0xe0b030, 0xe9e4d2];
export function trawler(b: Builder, spec: ShipSpec, hull: Hull): void {
  const d = spec.freeboard;
  const fore = hull.deckAt(8);
  b.of(WINDOWS, () => b.box(6, fore - 0.8, 0, 9.5, 3.7, 7, WHITE));
  wheelhouse(b, 6.6, fore + 2.9, 5.4, 6, 2.6, 5);
  chimney(b, fore, 0, 5.6, 1.7, 0x1f6f8a);
  // Mast with booms over the working deck, the net on its drum, and the frame at the stern
  b.rod([-2.6, d, 0], [-2.6, d + 12, 0], 0.3, YELLOW, round(b, 12));
  both((s) => b.rod([-2.6, d + 3, s * 0.3], [-9, d + 10, s * 3.4], 0.17, YELLOW, round(b, 9)));
  b.detail(() => { both((s) => b.rod([-2.6, d + 11.7, 0], [-9, d + 10, s * 3.4], 0.04, DARK, 3).rod([-9, d + 10, s * 3.4], [-9, d + 3, s * 3.4], 0.04, DARK, 3)); b.rod([-2.6, d + 11.8, 0], [8, fore + 9, 0], 0.04, DARK, 3).ladder(-2.9, d, 0, 11, STEEL); });
  netDrum(b, -13.4, d, 0, 5, 0x2f8a6a);
  gantry(b, -17.6, d, 4.4, 5.4, 1.4);
  b.of(DECK, () => b.box(-9, d, 0, 19, 0.16, 9.4, 0x7a6248));
  both((s) => { b.rod([-19.8, d + 0.9, s * 4.7], [-19.8, d + 3.3, s * 4.7], 0.9, 0x8a4a2c, round(b, 6)); });
  b.detail(() => {
    b.box(-7, d + 0.1, 0, 3, 1, 3, 0x59665f).box(-7, d + 1.1, 0, 2.6, 0.15, 2.6, 0x3f4a44);
    for (let i = 0; i < 12; i++) b.box(-3.4 - (i % 3) * 1.1, d + 0.15 + Math.floor(i / 6) * 0.5, 3 - (Math.floor(i / 3) % 2) * 7 + 0.3, 1, 0.45, 0.75, [0x3f7fae, 0xd8702a, 0xe9e4d2][i % 3]!);
    for (let i = 0; i < 9; i++) b.of(SOFT, () => b.ball(-10 + (i % 3) * 0.7, d + 0.5 + (i % 2) * 0.5, 3.4 + Math.floor(i / 3) * 0.45, 0.34, 0.34, 0.34, BUOYS[i % 3]!));
    b.of(SOFT, () => { for (let k = 0; k < 7; k++) b.rod([-14, d + 2.4 - k * 0.06, -2 + k * 0.66], [-19, d + 5, -1.4 + k * 0.46], 0.05, 0x2f8a6a, 3); for (let i = 0; i < 4; i++) b.add(new TorusGeometry(0.9 - i * 0.16, 0.08, 6, 20), 0xb9a57a, acrossShip(-15.6, d + 0.25 + i * 0.1, -3.6)); });
    both((s) => { for (const x of [3, 6, 9]) b.box(x, fore + 1, s * 3.53, 0.8, 0.7, 0.08, GLASS); door(b, 1.9, fore, s * 3.55, 'x'); });
  });
  rafts(b, 2.4, fore + 2.9, -2.6, 1);
  launch(b, 1, fore + 3.1, 2.4);
  tyres(b, spec, -19, -14, 2, d - 1.1);
  foremast(b, hull, 15.5, 3);
  deckGear(b, hull, -0.96, 0.985, RAIL);
}

export function factoryTrawler(b: Builder, spec: ShipSpec, hull: Hull): void {
  const d = spec.freeboard;
  // Crew and bridge forward, the factory amidships, and the ramp for the net aft
  b.of(WINDOWS, () => b.box(17, d - 0.4, 0, 28, 9.4, 15.6, WHITE));
  b.of(WINDOWS, () => b.box(19, d + 9, 0, 19, 3, 13.4, WHITE)); b.fence(17, d + 9, 0, 27, 15);
  wheelhouse(b, 21, d + 12, 10, 16.5, 3.1, 7);
  b.of(CONTAINER, () => b.box(-10, d - 0.4, 0, 22, 6.2, 15, 0xdfe5e2)).fence(-10, d + 5.8, 0, 21, 14.4);
  both((s) => { chimney2(b, -1.6, d + 5.8, s * 5.2, 8, 0x1f4f7a); lifeboat(b, 12, d + 5.5, s * 9, 7); rafts(b, -16, d + 5.8, s * 6, 3); });
  gantry(b, -50, d, 7.6, 9.4, 2.4, YELLOW, 0.55); gantry(b, -27, d, 7.4, 10.5, 0, YELLOW, 0.5);
  both((s) => { b.rod([-50.6, d + 9, s * 5], [-27, d + 10.4, s * 5], 0.25, YELLOW, round(b, 8)); b.rod([-53.4, d + 1.2, s * 7.6], [-53.4, d + 4.8, s * 7.6], 1.3, 0x8a4a2c, round(b, 6)); });
  netDrum(b, -25, d, -3, 4.6, 0x2f8a6a); netDrum(b, -25, d, 3, 4.6, 0xc8702a);
  b.of(DECK, () => b.box(-38, d, 0, 32, 0.16, 15.5, 0x6a5a48)).box(-51, d + 0.05, 0, 9, 0.2, 5.4, 0x59636a);
  b.detail(() => {
    // The net spread along the deck, full of fish at the end
    b.of(SOFT, () => { for (let k = 0; k < 11; k++) b.rod([-27, d + 0.5, -4 + k * 0.8], [-45, d + 0.4, -1.5 + k * 0.3], 0.07, 0x2f8a6a, 3); b.ball(-45.4, d + 1.1, 0, 3.2, 1.2, 1.8, 0x8fa5a8); for (let i = 0; i < 14; i++) b.ball(-29 - i * 1.1, d + 0.6, 4.6 - i * 0.24, 0.35, 0.35, 0.35, BUOYS[i % 3]!); });
    for (let i = 0; i < 6; i++) b.box(-35 - (i % 3) * 2.4, d + 0.16, -6.3, 2, 1.1 + (i > 2 ? 1.1 : 0), 1.8, 0x3f7fae);
    for (let k = 0; k < 5; k++) b.box(-18 + k * 4, d + 5.8, 0, 2, 1.4, 2.4, 0xb4bcbe);
    both((s) => { for (let k = 0; k < 4; k++) b.box(-18 + k * 5, d + 1.4, s * 7.6, 2.6, 2.4, 0.12, 0x59636a); });
  });
  crane(b, 35, hull.deckAt(35), 4.5, 7, 9, YELLOW); crane(b, -20.5, d + 5.8, 6, 6, 11, YELLOW);
  foremast(b, hull, 44, 8);
  deckGear(b, hull, -0.97, 0.985, RAIL);
}
function chimney2(b: Builder, x: number, y: number, z: number, height: number, color: number): void {
  b.of(LIVERY, () => b.box(x, y, z, 2.8, height, 1.9, color, 0.9)).box(x, y + height * 0.72, z, 2.72, 0.9, 1.84, 0xe9e6da);
  b.of(METAL, () => b.post(x, y + height, z, 1.1, 0.4, 0.4, 0x26292b));
}

// ---- Work at sea -------------------------------------------------------------------------------

/** A bridge on a tall bow, two towers at the stern, and in between nothing but deck. */
export function halfSubmersible(b: Builder, spec: ShipSpec, hull: Hull): void {
  const d = spec.freeboard;
  const colour = 0xd8702a;
  const fore = Math.min(d + 12, 17);
  // Raised bow block
  slab(b, [[101, -5], [101, 5], [95, 15], [80, 19.5], [76, 19.5], [76, -19.5], [80, -19.5], [95, -15]], d - 0.4, fore, colour, 0x59665f, LIVERY);
  b.of(WINDOWS, () => b.box(87, fore, 0, 13, 13, 30, WHITE));
  wheelhouse(b, 87.5, fore + 13, 10, 41, 3.3, 8);
  b.detail(() => { for (let k = 1; k < 5; k++) b.box(86.6, fore + k * 2.9, 0, 14.6, 0.15, 31.6, 0xbfc4c1).fence(86.6, fore + k * 2.9 + 0.1, 0, 14.4, 31.4); b.fence(86, fore, 0, 18, 37); });
  both((s) => { lifeboat(b, 86, fore + 5.4, s * 16.6, 8); });
  // Towers that stay above water when the deck goes under: they can be moved, and hold the ship upright
  both((s) => {
    b.of(LIVERY, () => b.box(-98, d - 0.3, s * 17.4, 13, 22, 7, colour, 0.98)).box(-98, d + 21.7, s * 17.4, 12, 0.3, 6.6, WHITE);
    b.fence(-98, d + 22, s * 17.4, 11.6, 6.2);
    b.of(METAL, () => b.post(-100, d + 22, s * 17.4, 3, 0.7, 0.6, 0x26292b));
    b.detail(() => {
      // Scale on the side, to read how deep the deck lies
      for (let k = 0; k < 10; k++) b.box(-91.4, d + 1 + k * 2, s * 17.4, 0.12, 0.35, k % 5 ? 1.6 : 3.4, 0xe9e6da);
      b.ladder(-104.7, d, s * 17.4, 21, STEEL).box(-96, d + 22, s * 16, 2, 1.6, 1.6, DARK);
    });
  });
  b.of(DECK, () => b.box(-15, d, 0, 181, 0.2, 42.6, 0x6f5a4a));
  b.detail(() => {
    for (let x = -88; x < 74; x += 8) b.box(x, d + 0.2, 0, 0.25, 0.05, 42, 0x59463a);
    // Blocks laid out for the next ship, and stops at the edge
    for (let x = -72; x <= 42; x += 6) { b.box(x, d + 0.2, 0, 1.6, 0.5, 2.2, WOOD); both((s) => b.box(x, d + 0.2, s * 7, 1.6, 0.5, 1.4, WOOD)); }
    both((s) => { for (let x = -60; x < 70; x += 26) b.box(x, d + 0.2, s * 20.6, 1, 3, 1, YELLOW).rod([x, d + 2.8, s * 20.4], [x, d + 0.4, s * 17.6], 0.18, YELLOW, 5); b.box(-15, d + 0.2, s * 20.9, 178, 0.06, 0.4, YELLOW); });
  });
  deckGear(b, hull, 0.9, 0.985, RAIL);
}

/** Red and white, with water cannon on every roof. */
export function fireboat(b: Builder, spec: ShipSpec, hull: Hull): void {
  const d = spec.freeboard;
  b.box(3, d - 0.3, 0, 17, 3.2, 7.2, WHITE, 0.97).box(4.4, d + 2.9, 0, 10, 0.3, 6.8, RED);
  const top = wheelhouse(b, 5.6, d + 3.2, 6.6, 6.2, 2.9, 3.4);
  const cannon = (x: number, y: number, z: number, size: number, out: number): void => {
    b.of(METAL, () => b.post(x, y, z, 1.3 * size, 0.36 * size, 0.3 * size, RED).ball(x, y + 1.4 * size, z, 0.45 * size, 0.45 * size, 0.45 * size, RED)
      .rod([x, y + 1.4 * size, z], [x + 2.6 * size, y + 2.5 * size, z + out * size], 0.26 * size, 0xd8dcd9, round(b, 14)).rod([x + 2.5 * size, y + 2.46 * size, z + 0.96 * out * size], [x + 2.9 * size, y + 2.63 * size, z + 1.1 * out * size], 0.34 * size, YELLOW, round(b, 14)));
  };
  // Tower with a platform for the highest one
  b.lattice([-3, d + 2.9, 0], [-3, d + 12, 0], 2.4, 1.4, WHITE, 0.14);
  b.box(-3, d + 12, 0, 3.4, 0.25, 3.4, WHITE).fence(-3, d + 12.25, 0, 3.2, 3.2);
  cannon(-3, d + 12.25, 0, 0.9, 0);
  both((s) => {
    cannon(13.4, hull.deckAt(13.4), s * 1.9, 1.05, 0.5 * s); cannon(3.6, top, s * 2.2, 0.7, 0.8 * s); cannon(-10, d + 0.2, s * 3, 1, 1.4 * s);
    b.of(LIVERY, () => b.box(-6.6, d, s * 2.9, 2.6, 5.4, 1.5, 0xc2281f, 0.9)).box(-6.6, d + 4.2, s * 2.9, 2.5, 0.6, 1.42, 0xe9e6da);
    b.of(METAL, () => b.post(-6.6, d + 5.4, s * 2.9, 0.9, 0.3, 0.3, DARK));
    b.detail(() => {
      for (const x of [-3.6, -0.4, 2.8, 6]) b.box(x, d + 1.3, s * 3.58, 1.2, 0.9, 0.1, GLASS);
      door(b, 8.6, d, s * 3.58, 'x');
      // Hose reels and pipes along the deck
      b.rod([-12, d + 0.5, s * 4.4], [10, d + 0.5, s * 4.3], 0.16, RED, 8);
      b.of(SOFT, () => b.add(new TorusGeometry(0.62, 0.2, 7, 22), 0xe9e4d2, new Matrix4().setPosition(-1, d + 1.9, s * 3.9)));
      b.post(-14, d, s * 3.4, 1, 0.3, 0.26, RED).ball(-14, d + 1.1, s * 3.4, 0.34, 0.24, 0.34, YELLOW);
      b.ladder(-4.2, d + 2.9, s * 0.9, 9, STEEL);
    });
  });
  b.detail(() => { for (const z of [-1.8, 1.8]) b.lamp(8.4, top + 0.5, z, 0.3, 0x3f7fff); });
  launch(b, -16, d + 0.7, 0);
  fenders(b, hull, -0.99, 0.99, 0.5, 0.34);
  tyres(b, spec, -21, -15, 3, d - 1.4);
  deckGear(b, hull, -0.97, 0.985, RAIL);
}

/** Winches, a little submarine under the frame at the stern, and a landing deck over the bow. */
export function surveyShip(b: Builder, spec: ShipSpec, hull: Hull): void {
  const d = spec.freeboard;
  b.of(WINDOWS, () => b.box(13, d - 0.4, 0, 27, 6.6, 14, WHITE)); b.fence(13, d + 6.2, 0, 26, 13.4);
  b.of(WINDOWS, () => b.box(15, d + 6.2, 0, 19, 5.8, 11.6, WHITE)); b.fence(15, d + 12, 0, 18, 11);
  wheelhouse(b, 17, d + 12, 9, 14.6, 3, 8);
  both((s) => { lifeboat(b, 8, d + 6.8, s * 8, 6); chimney2(b, 1.8, d + 6.2, s * 4.6, 7, 0x1f7f8a); dome(b, 9, d + 12, s * 4, 1.3); });
  // Landing deck on legs
  const y = hull.deckAt(37) + 3;
  b.turned(36, 0, 0, 0, () => { b.post(0, y, 0, 0.35, 7, 7, 0x3f5f56); });
  b.detail(() => { for (let i = 0; i < 20; i++) { const [s, t] = [(i / 20) * 2 * Math.PI, ((i + 1) / 20) * 2 * Math.PI]; b.rod([36 + 4 * Math.cos(s), y + 0.38, 4 * Math.sin(s)], [36 + 4 * Math.cos(t), y + 0.38, 4 * Math.sin(t)], 0.14, YELLOW, 3); } both((s) => { for (const x of [32, 40]) b.rod([x, hull.deckAt(x), s * 3], [x, y, s * 4.4], 0.18, WHITE, 6); }); });
  gantry(b, -40, d, 6.4, 9.4, 3.4, 0xe0a030, 0.55);
  b.of(DECK, () => b.box(-22, d, 0, 42, 0.18, 14.6, 0x4f6f66));
  // Yellow diving boat with a round window
  b.of(SOFT, () => b.ball(-31, d + 2.4, 0, 3.6, 1.6, 1.5, 0xe6b032)).ball(-28.4, d + 2.5, 0, 1.15, 1.15, 1.15, GLASS).box(-31, d + 3.7, 0, 1.6, 1.1, 1, 0xe6b032, 0.8).box(-34.3, d + 2.2, 0, 0.9, 0.4, 3.2, 0xe6b032);
  both((s) => b.box(-31, d + 0.2, s * 1.2, 5, 0.6, 0.4, DARK));
  for (const [x, z, c] of [[-10, -4.6, 0x2f6f9f], [-10, 4.6, 0xe9ecea], [-17, 4.6, 0xd8702a]] as const) b.of(CONTAINER, () => b.box(x, d + 0.2, z, 6, 2.6, 2.5, c));
  b.detail(() => {
    for (const z of [-3.8, 0]) { b.add(cylinder(1.3, 2.6), 0x59636a, acrossShip(-18.6, d + 1.7, z)); both((s) => b.add(cylinder(1.75, 0.14), YELLOW, acrossShip(-18.6, d + 1.7, z + s * 1.3))); }
    for (let i = 0; i < 5; i++) b.of(SOFT, () => b.ball(-25, d + 0.7, -6 + i * 1.1, 0.5, 0.5, 0.5, BUOYS[i % 3]!));
    for (let k = 0; k < 4; k++) b.post(-37, d, 3.4 + k * 0.7, 2.6, 0.25, 0.25, 0x9aa19e);
  });
  crane(b, -22, d, 5.6, 7, 12, 0xe0a030);
  launch(b, 20, d + 7, 6.8);
  foremast(b, hull, 42.5, 4);
  deckGear(b, hull, -0.96, 0.985, RAIL);
}

/** Workshops under a long roof, with cranes that reach over the ship alongside. */
export function repairShip(b: Builder, spec: ShipSpec, hull: Hull): void {
  const d = spec.freeboard;
  const grey = 0xa9b1ad;
  accommodation(b, d, 0, 30, 15, 19.5, 0x3f6f5a, false);
  chimney(b, d, -19, 20, 7, 0x3f6f5a);
  both((s) => { lifeboat(b, -4, d + 6.4, s * 11.6, 8); lifeboat(b, 8, d + 6.4, s * 11.6, 8); rafts(b, -14, d + 15, s * 5, 3); });
  // Workshop with a saw-tooth roof
  b.of(CONTAINER, () => b.box(-43, d - 0.3, 0, 37, 6.2, 18, grey));
  for (let k = 0; k < 6; k++) b.box(-58 + k * 6, d + 5.9, 0, 0.4, 2.2, 17, GLASS).box(-55.6 + k * 6, d + 5.9, 0, 4.6, 1.2, 17, 0x6f7a78, 0.9);
  b.detail(() => both((s) => { for (let k = 0; k < 4; k++) { b.box(-56 + k * 9, d, s * 9.06, 5, 4.6, 0.14, 0x4f5b60); for (let j = 0; j < 7; j++) b.box(-56 + k * 9, d + 0.3 + j * 0.62, s * 9.16, 5, 0.08, 0.06, 0x8b9391); } }));
  for (const x of [-66, 24, 52]) both((s) => crane(b, x, hull.deckAt(x), s * 7.4, 12, x > 40 ? -17 : 17, YELLOW));
  // Spare parts: plates, pipes, a propeller and a shaft
  b.of(DECK, () => b.box(38, d, 0, 30, 0.2, 19, 0x6f5a42));
  for (let k = 0; k < 4; k++) b.of(METAL, () => b.box(30, d + 0.2 + k * 0.35, -4, 8, 0.25, 5, [0x77828a, 0x8a7468][k % 2]!));
  b.of(METAL, () => { for (let k = 0; k < 6; k++) b.barrel(27, d + 0.7 + Math.floor(k / 3) * 0.9, 3 + (k % 3) * 0.95, 12, 0.44, 0x8b9391, 1); });
  b.turned(46, d + 0.3, 0, 0, () => { b.post(0, 0, 0, 1.6, 0.9, 0.7, 0xb98a3c); for (let k = 0; k < 5; k++) { const a = (k / 5) * 2 * Math.PI; b.of(METAL, () => b.ball(2.1 * Math.cos(a), 0.9, 2.1 * Math.sin(a), 1 + 0.9 * Math.abs(Math.cos(a)), 0.22, 1 + 0.9 * Math.abs(Math.sin(a)), 0xc99a48)); } });
  b.detail(() => {
    for (let k = 0; k < 5; k++) b.box(34 + k * 2.2, d + 0.2, 7.6, 1.6, 1.3, 1.6, [0xa98754, 0x3f7fae, 0xd8702a][k % 3]!);
    both((s) => launch(b, 16, d + 1, s * 11));
    for (let k = 0; k < 8; k++) b.of(METAL, () => b.post(21.5, d, -4 + k * 0.9, 1.7, 0.2, 0.2, [0x3f6f9a, RED][k % 2]!));
  });
  flightDeck(b, -73, d + 0.1, 15, 18);
  foremast(b, hull, 70, 9);
  deckGear(b, hull, -0.97, 0.985, RAIL);
}

/** A hopper full of wet sand, and the long pipe along the side that sucks it up. */
export function dredger(b: Builder, spec: ShipSpec, hull: Hull): void {
  const d = spec.freeboard;
  const colour = 0x2f6f9a;
  b.of(WINDOWS, () => b.box(36.5, d - 0.4, 0, 12, 12.6, 15, WHITE)); wheelhouse(b, 37, d + 12.2, 9, 19, 3.1, 6);
  b.detail(() => { for (let k = 1; k < 4; k++) b.box(36, d + k * 3, 0, 13.4, 0.15, 16.4, 0xbfc4c1).fence(36, d + k * 3 + 0.1, 0, 13.2, 16.2); });
  both((s) => lifeboat(b, 36, d + 6.6, s * 9.2, 6));
  // The hopper
  both((s) => b.box(-4, d - 0.3, s * 7.6, 62, 3, 0.5, 0xc9a02c));
  for (const x of [-35, 27]) b.box(x, d - 0.3, 0, 0.5, 3, 15.6, 0xc9a02c);
  b.of(RUBBLE, () => b.box(-4, d, 0, 61, 1.5, 14.6, 0x9a8560, 0.97));
  b.detail(() => { for (let k = 0; k < 7; k++) { b.of(RUBBLE, () => b.ball(-28 + k * 8, d + 1.4, (k % 2) * 4 - 2, 5, 0.9, 4, 0xa9946c)); } for (let x = -32; x < 26; x += 4) both((s) => b.box(x, d, s * 8, 0.2, 2.6, 0.5, 0xa8841f)); });
  for (const x of [-24, -4, 16]) b.box(x, d + 2.7, 0, 1.2, 0.8, 15.6, 0xc9a02c);
  b.barrel(-40, d + 4.3, 0, 74, 0.6, 0x8b4a30, 1);
  for (const x of [-30, -14, 2, 18]) b.rod([x, d + 4.3, 0], [x, d + 2.4, 3.4], 0.5, 0x8b4a30, round(b, 12));
  // Suction pipe in its three hoists on the starboard side
  const z = spec.beam / 2 + 0.3;
  b.rod([-44, d + 1.4, z], [20, d + 1.4, z], 0.75, 0x8b4a30, round(b, 16)).box(-47.5, d + 0.1, z, 5, 2.2, 3, 0x59636a, 0.8);
  for (const x of [-42, -10, 20]) {
    b.box(x, d, z - 3, 1.6, 6, 1.4, colour, 0.9).rod([x, d + 5.8, z - 3.2], [x, d + 5, z + 0.8], 0.4, colour, round(b, 9));
    b.detail(() => b.rod([x, d + 5, z + 0.6], [x, d + 2.1, z], 0.07, DARK, 4).add(cylinder(0.8, 1.2), 0x59636a, acrossShip(x, d + 0.9, z - 5)));
  }
  b.detail(() => { for (const x of [-30, -20, 0, 10]) b.rod([x - 0.2, d + 1.4, z], [x + 0.2, d + 1.4, z], 1.05, 0x6a3a26, 14); });
  b.of(WINDOWS, () => b.box(-45, d, -1, 11, 6, 14, WHITE)); b.fence(-45, d + 6, -1, 10.6, 13.6);
  chimney2(b, -47, d + 6, -5, 7, colour); chimney2(b, -47, d + 6, 3, 7, colour);
  crane(b, 27.5, d + 2.6, -4, 9, -18, YELLOW);
  rafts(b, -43, d + 6, -5.5, 2);
  // Nozzle at the bow that throws the sand ashore
  b.of(METAL, () => b.rod([46, hull.deckAt(46), 0], [50, hull.deckAt(50) + 3, 0], 0.6, 0x8b4a30, round(b, 14)).rod([50, hull.deckAt(50) + 3, 0], [56, hull.deckAt(56) + 4.5, 0], 0.45, 0x8b4a30, round(b, 14)));
  foremast(b, hull, 47.5, 6);
  deckGear(b, hull, -0.97, 0.985, RAIL);
}
