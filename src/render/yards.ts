import { ConeGeometry } from 'three';
import type { PlantKind } from '../sim/estate';
import type { GoodId } from '../sim/market';
import type { Rng } from '../sim/math';
import { CARS, car, containers, shed, tank } from './buildings';
import { GLASS, type Builder } from './builder';
import { CONTAINER, MASONRY, METAL, PAVED, RUBBLE, SOFT, WINDOWS } from './material';

/** Yards on the quay and factories behind it. What a harbour deals in can be seen from the sea. */

const heap = (b: Builder, x: number, y: number, z: number, r: number, h: number, colour: number): void => {
  b.of(RUBBLE, () => b.add(new ConeGeometry(r, h, b.fine ? 18 : 8, b.fine ? 3 : 1).translate(x, y + h / 2, z), colour));
};
/** Covered belt on legs. */
function belt(b: Builder, from: readonly [number, number, number], to: readonly [number, number, number]): void {
  b.rod(from, to, 1.1, 0x6f7a80, 4);
  const n = Math.max(1, Math.round(Math.hypot(to[0] - from[0], to[2] - from[2]) / 12));
  for (let i = 0; i <= n; i++) {
    const at = (k: number): number => from[k]! + ((to[k]! - from[k]!) * i) / n;
    if (at(1) > 5) for (const s of [-1, 1]) b.rod([at(0) + s, 3.5, at(2) + s], [at(0), at(1), at(2)], 0.2, 0x59636a, 4);
  }
}

/** One yard, about 56 m along the quay (z) and from 34 m behind its edge to 6 m short of the road (x from -34 to -4), at height y. */
export function goodsYard(b: Builder, rng: Rng, good: GoodId, y: number, z: number): void {
  if (good === 'grain') {
    for (let i = 0; i < 2; i++) for (let k = 0; k < 4; k++) b.of(METAL, () => b.post(-26 + i * 10.5, y, z - 20 + k * 10.5, 24, 5, 5, 0xc9cdc9)).post(-26 + i * 10.5, y + 24, z - 20 + k * 10.5, 2.4, 5.1, 0.8, 0xb4b9b6);
    b.box(-21, y, z + 21, 9, 36, 8, 0xd6d2c4);
    b.detail(() => { for (let f = 0; f < 5; f++) b.pane(-16.45, y + 5 + f * 6, z + 21, 1.4, 1.8, 'x', GLASS); });
    b.box(-21, y + 27, z - 1, 2.6, 2.2, 42, 0x8f989b);
    belt(b, [-20, y + 30, z + 21], [8, y + 16, z + 21]);
  } else if (good === 'coal') {
    for (const [dz, r] of [[-15, 12], [6, 13], [23, 8]] as const) heap(b, -20, y, z + dz, r, r * 0.72, 0x1d1c1c);
    b.box(-4, y, z - 2, 0.5, 0.4, 54, 0x59636a).box(-7.5, y, z - 2, 0.5, 0.4, 54, 0x59636a);
    b.box(-5.8, y + 0.4, z + 2, 5, 7, 5, 0xc79a2b, 0.7).lattice([-5.8, y + 8, z + 2], [-24, y + 15, z + 2], 2, 1, 0xc79a2b, 0.14).rod([-5.8, y + 7, z + 2], [-5.8, y + 17, z + 2], 0.3, 0xc79a2b, 5).rod([-5.8, y + 17, z + 2], [-22, y + 14, z + 2], 0.07, 0x3a4147, 3);
    b.of(SOFT, () => b.rod([-24, y + 13, z + 1], [-24, y + 13, z + 3], 2.3, 0x8a6a1c, 12));
  } else if (good === 'oil') {
    for (let k = 0; k < 3; k++) tank(b, -23, y, z - 19 + k * 19, 8.2, 12 + (k % 2) * 3);
    b.detail(() => b.box(-12.5, y, z, 0.4, 1.1, 56, 0xa6a296));
    for (let k = 0; k < 4; k++) b.rod([-9 + k * 0.9, y + 0.8, z - 27], [-9 + k * 0.9, y + 0.8, z + 27], 0.28, [0xb0b6b6, 0x8a3a2c, 0xb0b6b6, 0x3f6f9a][k]!, b.fine ? 8 : 3);
  } else if (good === 'gas') {
    for (const dz of [-15, 15]) {
      b.ball(-20, y + 12, z + dz, 10.5, 10.5, 10.5, 0xe9e7dd);
      for (let k = 0; k < 8; k++) { const a = (k / 8) * 6.283; b.post(-20 + 9 * Math.cos(a), y, z + dz + 9 * Math.sin(a), 12, 0.45, 0.45, 0x9aa19e); }
    }
    b.rod([-20, y + 23, z - 15], [-20, y + 23, z + 15], 0.3, 0xb0b6b6, 6);
  } else if (good === 'steel') {
    b.of(METAL, () => {
      for (let i = 0; i < 3; i++) for (let k = 0; k < 9; k++) b.rod([-31 + i * 5, y + 1.1, z - 25 + k * 2.6], [-28.2 + i * 5, y + 1.1, z - 25 + k * 2.6], 1.1, 0x7d8890, b.fine ? 14 : 6);
      for (let i = 0; i < 5; i++) b.box(-27 + (i % 2) * 11, y, z + 4 + Math.floor(i / 2) * 9, 9, 0.8 + rng.next() * 2, 6, [0x6a5a52, 0x77828a, 0x7a5a48][i % 3]!);
    });
    for (const dz of [-27, 27]) b.box(-32, y, z + dz, 1, 13, 1.4, 0xd0a02c).box(-6, y, z + dz, 1, 13, 1.4, 0xd0a02c);
    for (const dz of [-27, 27]) b.box(-19, y + 13, z + dz, 28, 1.6, 1.4, 0xd0a02c);
    b.box(-32, y + 14.6, z, 0.9, 0.7, 54, 0xd0a02c).box(-6, y + 14.6, z, 0.9, 0.7, 54, 0xd0a02c).box(-19, y + 15.3, z - 8, 28, 1.3, 2.4, 0xb98a20);
  } else if (good === 'vehicles') {
    for (let i = 0; i < 9; i++) for (let k = 0; k < 9; k++) if (rng.next() < 0.9) {
      const colour = CARS[Math.floor(rng.next() * CARS.length)]!;
      if (b.fine) car(b, -32 + i * 3, y, z - 24 + k * 6, colour); else b.box(-32 + i * 3, y + 0.3, z - 24 + k * 6, 1.8, 1, 4.2, colour);
    }
  } else if (good === 'machinery') {
    shedAt(b, rng, -25, y, z - 12, 16, 30, 8);
    for (let i = 0; i < 7; i++) b.box(-28 + (i % 3) * 6, y, z + 10 + Math.floor(i / 3) * 6, 3 + rng.next() * 2, 2 + rng.next() * 2, 3.6, [0xa98754, 0x8f7344, 0x4f7a66][i % 3]!);
    for (let k = 0; k < 3; k++) {
      // Diggers waiting to be shipped
      const dz = z - 22 + k * 9;
      b.box(-9, y + 0.1, dz, 3.4, 0.9, 4.2, 0x23282d).box(-9, y + 1, dz, 2.6, 1.9, 3, 0xe0a030).box(-8.4, y + 1.6, dz - 0.7, 1.4, 1.5, 1.2, GLASS)
        .rod([-7.6, y + 2.4, dz + 0.6], [-5, y + 5.4, dz + 0.6], 0.3, 0xe0a030, 5).rod([-5, y + 5.4, dz + 0.6], [-3.2, y + 2, dz + 0.6], 0.25, 0xe0a030, 5);
    }
  } else if (good === 'electronics') {
    b.of(CONTAINER, () => b.box(-25, y, z, 17, 9, 50, 0xe6eaea)).box(-25, y + 6.4, z, 17.3, 1, 50.3, 0x2f6fb0).box(-25, y + 9, z, 17.6, 0.7, 50.6, 0xc4cccc);
    b.detail(() => { for (let k = 0; k < 6; k++) b.pane(-16.4, y, z - 20 + k * 8, 4.2, 4.6, 'x', 0x8f9aa0).box(-25, y + 9.7, z - 20 + k * 8, 3, 1.6, 3, 0xb4bcbe); });
    containers(b, rng, -11, y, z - 18, 2, 3, 2);
  } else {
    // Cold store, with white refrigerated containers plugged in beside it
    b.of(CONTAINER, () => b.box(-26, y, z - 6, 15, 12, 40, 0xe9efef)).box(-26, y + 9, z - 6, 15.3, 1.2, 40.3, 0x3f9a6a).box(-26, y + 12, z - 6, 15.6, 0.6, 40.6, 0xc4cccc);
    b.detail(() => { for (let k = 0; k < 5; k++) b.pane(-18.4, y + 0.6, z - 21 + k * 7.5, 3.4, 3.8, 'x', 0x59636a); });
    containers(b, rng, -14, y, z - 18, 3, 3, 3, 0xe4e8e6);
  }
}
const shedAt = (b: Builder, rng: Rng, x: number, y: number, z: number, d: number, w: number, h: number): void => { b.turned(x, y, z, 0, () => shed(b, rng, d, w, h)); };
/** What stands on the quay where there is no special yard. */
export function plainYard(b: Builder, rng: Rng, y: number, z: number, big: boolean): void {
  shedAt(b, rng, -25, y, z, 17, 46, 8.5);
  containers(b, rng, -13, y, z - 20, big ? 3 : 2, 4, big ? 4 : 2);
}

/** Places that give off smoke. */
export type Smoke = { x: number; y: number; z: number; strength: number };

/** Each kind of factory can be told from the sea. Returns where it smokes. */
export function factory(b: Builder, rng: Rng, kind: PlantKind, x: number, z: number, y: number): Smoke[] {
  const smoke: Smoke[] = [];
  const block = (dx: number, dz: number, sx: number, sy: number, sz: number, colour: number, taper = 1): void => {
    b.box(x + dx, y - 4, z + dz, sx, sy + 4, sz, colour, taper);
  };
  const stack = (dx: number, dz: number, height: number, colour = 0x9a8f86, strength = 1): void => {
    b.of(MASONRY, () => b.post(x + dx, y - 2, z + dz, height, 3.1, 2.1, colour));
    b.post(x + dx, y + height - 8, z + dz, 1.4, 2.5, 2.45, 0xe6e2d6).post(x + dx, y + height - 11, z + dz, 1.4, 2.6, 2.55, 0xb3361f);
    b.detail(() => b.ladder(x + dx + 2.9, y, z + dz, height - 4).lamp(x + dx, y + height - 1.6, z + dz + 2.3, 0.4, 0xff3a22));
    smoke.push({ x: x + dx, y: y + height, z: z + dz, strength });
  };
  const pipe = (from: readonly [number, number, number], to: readonly [number, number, number], r = 0.5, colour = 0xb0b6b6): void => {
    b.of(METAL, () => b.rod([x + from[0], y + from[1], z + from[2]], [x + to[0], y + to[1], z + to[2]], r, colour, b.fine ? 8 : 4));
  };
  if (kind !== 'farm') {
    b.of(PAVED, () => b.box(x, y - 4, z, 108, 4.25, 128, 0x77756d));
    b.detail(() => {
      b.fence(x, y + 0.2, z, 107, 127, 0x8f9a9e);
      for (let k = 0; k < 7; k++) car(b, x + 47, y + 0.25, z - 30 + k * 3.2, CARS[Math.floor(rng.next() * CARS.length)]!);
    });
    b.turned(x + 40, y, z - 50, 0, () => b.of(WINDOWS, () => b.box(0, -3, 0, 12, 9.2, 16, 0xcfc8b8)).box(0, 6.2, 0, 12.6, 0.6, 16.6, 0x8d9294));
  }
  if (kind === 'farm') {
    // The fields themselves lie behind; here are the barn, silos and sheds
    for (let i = 0; i < 4; i++) b.of(PAVED, () => block(-15 + 30 * (i % 2), -28 + 56 * (i >> 1), 28, 0.9, 52, [0xc9a94b, 0x8fa04a, 0xb8923c, 0x7f9a45][i]!));
    b.detail(() => { for (let i = 0; i < 4; i++) for (let k = 0; k < 8; k++) block(-15 + 30 * (i % 2), -50 + 56 * (i >> 1) + k * 6.2, 27, 1.5, 1.6, [0xb8963c, 0x768c36, 0xa67f2c, 0x6a8a38][i]!, 0.9); });
    for (const dz of [-8, 8]) b.of(METAL, () => b.post(x + 40, y - 2, z + dz, 26, 6.2, 6.2, 0xd2d6d2)).post(x + 40, y + 24, z + dz, 3, 6.3, 0.8, 0xb4b9b6);
    b.turned(x + 40, y, z + 32, 0, () => b.box(0, -3, 0, 15, 10, 26, 0x9c3f2e).gable(0, 7, 0, 15, 6.5, 26, 0x5a4a44, 0x9c3f2e)
      .detail(() => b.pane(7.6, 0, 0, 5, 5, 'x', 0xe9e5da).pane(7.66, 0.3, 0, 4.3, 4.4, 'x', 0x7c3024)));
    b.turned(x + 42, y, z - 34, 0, () => b.box(0, -3, 0, 9, 8, 12, 0xe8e2d2).gable(0, 5, 0, 9, 3.5, 12, 0xa8563a, 0xe8e2d2));
  } else if (kind === 'mine') {
    heap(b, x - 25, y, z - 25, 30, 22, 0x2c2b2b); heap(b, x - 30, y, z + 42, 18, 13, 0x4a4540);
    // Winding tower with its two wheels
    for (const d of [-6, 6]) { b.rod([x + 12, y, z + 15 + d], [x + 19, y + 40, z + 15 + d * 0.3], 1, 0x8a5a40, 5).rod([x + 30, y, z + 15 + d], [x + 21, y + 40, z + 15 + d * 0.3], 1, 0x8a5a40, 5); }
    for (const h of [12, 24]) b.box(x + 21 - h * 0.05, y + h, z + 15, 13 - h * 0.25, 0.8, 9, 0x8a5a40);
    for (const d of [-1.6, 1.6]) b.of(METAL, () => b.rod([x + 20, y + 42, z + 15 + d - 0.25], [x + 20, y + 42, z + 15 + d + 0.25], 4, 0x3a4147, 20));
    b.turned(x + 24, y, z + 46, 0, () => shed(b, rng, 18, 26, 10));
    belt(b, [x + 14, y + 16, z + 15], [x - 14, y + 20, z - 18]);
  } else if (kind === 'oilfield') {
    for (const [dx, dz] of [[-30, -40], [-25, 42]] as const) {
      b.lattice([x + dx, y, z + dz], [x + dx, y + 50, z + dz], 11, 2.4, 0x59636a, 0.35);
      block(dx, dz, 15, 4, 15, 0x6b6c69);
    }
    for (let k = 0; k < 4; k++) {
      // Nodding donkeys
      const [px, pz] = [x + 14, z - 20 + k * 17];
      b.box(px, y, pz, 9, 1, 3.4, 0x8d8f88).rod([px - 1.8, y + 1, pz - 1], [px, y + 7, pz], 0.35, 0xc8402a, 5).rod([px + 1.8, y + 1, pz + 1], [px, y + 7, pz], 0.35, 0xc8402a, 5)
        .rod([px - 5, y + 8.2 - (k % 2) * 2.2, pz], [px + 5, y + 6 + (k % 2) * 2.2, pz], 0.45, 0xe0a030, 5).box(px + 5, y + 4.4 + (k % 2) * 2.2, pz, 1.4, 3, 1, 0xe0a030);
    }
    tank(b, x + 30, y, z - 34, 12, 14);
    stack(-44, 5, 40, 0x9aa1a3, 1.5);
  } else if (kind === 'munitions') {
    // Low bunkers under grass, well apart, behind a wall
    for (let i = 0; i < 4; i++) { b.of(SOFT, () => block(-20 + 38 * (i % 2), -28 + 56 * (i >> 1), 28, 8, 38, 0x4d6338, 0.62)); b.box(x - 20 + 38 * (i % 2) + 12.4, y, z - 28 + 56 * (i >> 1), 2, 5, 9, 0x9a978c).box(x - 20 + 38 * (i % 2) + 13.3, y, z - 28 + 56 * (i >> 1), 0.4, 4, 5, 0x59636a); }
    b.of(WINDOWS, () => block(0, 0, 14, 12.4, 16, 0x8d9183));
    for (const [dx, dz] of [[-50, -58], [-50, 58], [48, 58]] as const) { b.lattice([x + dx, y, z + dz], [x + dx, y + 11, z + dz], 2.4, 2.4, 0x59636a, 0.14).box(x + dx, y + 11, z + dz, 3.4, 2.8, 3.4, 0x6d7579); }
    stack(0, 14, 34, 0x8a5a48, 0.5);
  } else if (kind === 'shipyard') {
    // A dry dock with a ship on the blocks, under a great crane
    block(-5, -30, 80, 26, 40, 0x7f8f9a); block(-5, -30, 82, 4, 42, 0x3f6f9a); b.box(x - 5, y + 26, z - 30, 82, 2.5, 42, 0x5f6b72, 0.9);
    b.detail(() => { for (let k = 0; k < 5; k++) b.pane(x + 35.1, y, z - 44 + k * 7, 5.4, 15, 'x', 0x59636a); });
    const hull = [0x8a3a2c, 0x77828a, 0x9a5a34][Math.floor(rng.next() * 3)]!;
    b.box(x + 2, y + 2, z + 26, 74, 11, 17, hull, 0.96).turned(x + 39, y + 2, z + 26, 0, () => b.rod([0, 0, 0], [8, 9, 0], 2.4, hull, 6));
    for (let k = 0; k < 7; k++) b.box(x - 30 + k * 10, y, z + 26, 2, 2, 12, 0x6a5040);
    b.detail(() => { for (const s of [-1, 1]) for (let k = 0; k < 8; k++) { b.rod([x - 34 + k * 10, y, z + 26 + s * 10.5], [x - 34 + k * 10, y + 15, z + 26 + s * 10.5], 0.14, 0xb9a26a, 4); } for (const s of [-1, 1]) for (const h of [4, 8, 12]) b.box(x + 1, y + h, z + 26 + s * 10.5, 72, 0.12, 1.6, 0xb9a26a); });
    for (const dx of [-26, 26]) { for (const dz of [-6, 58]) { b.rod([x + dx - 4, y, z + dz], [x + dx, y + 48, z + dz], 1.3, 0xd8702a, 6).rod([x + dx + 4, y, z + dz], [x + dx, y + 48, z + dz], 1.3, 0xd8702a, 6); } }
    for (const dx of [-26, 26]) b.box(x + dx, y + 48, z + 26, 3, 4.6, 74, 0xd8702a);
    b.box(x, y + 50, z + 20, 56, 3, 4, 0xe9e5da).box(x + 6, y + 53, z + 20, 8, 3.4, 6, 0x3a4147);
  } else if (kind === 'fishery') {
    for (let i = 0; i < 3; i++) { const wall = [0xa8322a, 0xe9e5da, 0x3f6f96][i]!; b.turned(x - 24 + i * 24, y, z - 20, 0, () => b.box(0, -3, 0, 20, 11, 40, wall).gable(0, 8, 0, 20, 6, 40, 0x4a4f52, wall, 'x').detail(() => b.pane(10.05, 0, 0, 5, 4.4, 'x', 0x3c464b).pane(10.05, 0, 12, 4, 4, 'x', 0x3c464b))); }
    block(-10, 28, 46, 9, 20, 0xb5533c, 0.95);
    stack(20, 28, 24, 0x8a5a48, 0.7);
    for (let i = 0; i < 5; i++) { b.rod([x + 32, y, z + 6 + i * 9], [x + 32, y + 7, z + 6 + i * 9], 0.2, 0x6a5040, 4).rod([x + 46, y, z + 6 + i * 9], [x + 46, y + 7, z + 6 + i * 9], 0.2, 0x6a5040, 4); b.of(SOFT, () => b.box(x + 39, y + 2.4, z + 6 + i * 9, 14, 4.4, 0.15, [0x4f7a66, 0xb5683c, 0x4f6f9a][i % 3]!)); }
  } else if (kind === 'gasterminal') {
    for (const [dx, dz] of [[-26, -32], [8, -32], [-26, 4]] as const) {
      b.ball(x + dx, y + 16, z + dz, 14, 14, 14, 0xeceade);
      for (let k = 0; k < 9; k++) { const a = (k / 9) * 2 * Math.PI; b.post(x + dx + 12 * Math.cos(a), y - 2, z + dz + 12 * Math.sin(a), 18, 0.6, 0.6, 0x9aa19e); }
      b.detail(() => b.post(x + dx, y + 15.6, z + dz, 0.5, 14.3, 14.3, 0x3f9a6a));
    }
    b.post(x + 16, y - 2, z + 14, 24, 15, 15, 0xd9d5c8).post(x + 16, y + 22, z + 14, 4, 15, 4, 0xc9c5b8);
    pipe([-26, 1.5, -18], [-26, 1.5, -10]); pipe([-12, 1.5, -32], [-6, 1.5, -32]); pipe([8, 1.5, -18], [12, 1.5, 0], 0.7);
    block(-20, 46, 34, 9, 14, 0x8fa0a8);
    for (let k = 0; k < 4; k++) b.of(METAL, () => b.post(x - 42, y, z + 20 + k * 6, 16, 1.5, 1.5, 0xb9c0c2));
    b.post(x + 42, y - 2, z + 50, 56, 1.1, 0.8, 0xb3361f).lamp(x + 42, y + 56, z + 50, 2.2, 0xff9a3c);
  } else {
    const wall = { steelworks: 0x7a5348, carworks: 0xb9c0c2, machineworks: 0x8f7a58, electronics: 0xe3e8e8 }[kind];
    if (kind === 'electronics') {
      b.of(WINDOWS, () => b.box(x, y - 4, z, 54.4, 22.6, 85, wall));
      b.box(x, y + 18.6, z, 55, 1, 85.6, 0xc4cccc).box(x + 27.6, y + 13.5, z, 0.5, 3.2, 30, 0x2f6fb0);
      b.detail(() => { for (let k = 0; k < 9; k++) b.box(x - 12 + (k % 3) * 12, y + 19.6, z - 28 + Math.floor(k / 3) * 26, 5, 2.4, 7, 0xa9b2b5); });
      for (const dz of [-20, 20]) b.ball(x - 42, y + 6, z + dz, 6, 6, 6, 0xe9e7dd);
      return smoke;
    }
    // Saw-tooth roof: glass towards the light, tiles behind
    b.of(kind === 'carworks' ? CONTAINER : MASONRY, () => b.box(x - 4, y - 4, z, 54, 17, 90, wall));
    for (let i = 0; i < 9; i++) b.box(x - 4, y + 13, z - 40 + i * 10, 53, 4.2, 0.5, GLASS).rod([x - 30, y + 17, z - 40 + i * 10], [x + 22, y + 17, z - 40 + i * 10], 0.4, 0x59636a, 4)
      .box(x - 4, y + 13, z - 36.4 + i * 10, 53, 2.2, 6.6, 0x5f6b72, 0.94);
    b.detail(() => { for (let k = 0; k < 5; k++) b.pane(x + 23.1, y, z - 34 + k * 17, 6, 6.4, 'x', 0x3c464b); });
    const stacks = { steelworks: 3, carworks: 1, machineworks: 2 }[kind];
    for (let i = 0; i < stacks; i++) stack(-42, -34 + i * 22, kind === 'steelworks' ? 58 : 40, kind === 'steelworks' ? 0x7a5348 : 0xa8705a, kind === 'steelworks' ? 1.8 : 0.9);
    if (kind === 'steelworks') {
      // Blast furnaces with their stoves and the sloping hoist
      for (const dz of [30, 52]) {
        b.of(METAL, () => b.post(x + 36, y, z + dz, 16, 7, 7.5, 0x5a3a30).post(x + 36, y + 16, z + dz, 16, 7.5, 3.4, 0x6a463a).post(x + 36, y + 32, z + dz, 7, 2, 2, 0x5a3a30));
        b.rod([x + 10, y + 13, z + dz], [x + 34, y + 36, z + dz], 1, 0x4a4f52, 4);
        b.lamp(x + 43.2, y + 3, z + dz, 1.1, 0xff7a20);
      }
      for (let k = 0; k < 3; k++) b.post(x + 20 + k * 7, y, z + 41, 24, 2.8, 2.8, 0x8a7468).ball(x + 20 + k * 7, y + 24, z + 41, 2.8, 2, 2.8, 0x8a7468);
      heap(b, x - 30, y, z + 52, 11, 8, 0x6a3a28);
    }
    if (kind === 'carworks') for (let i = 0; i < 6; i++) for (let k = 0; k < 7; k++) if (b.fine) car(b, x + 28 + i * 3, y + 0.25, z + 10 + k * 6.4, CARS[Math.floor(rng.next() * CARS.length)]!);
    if (kind === 'machineworks') for (let i = 0; i < 6; i++) b.box(x + 34 + (i % 2) * 7, y, z + 6 + Math.floor(i / 2) * 9, 4.6, 2.6, 5, [0xa98754, 0xe0a030, 0x4f7a66][i % 3]!);
  }
  return smoke;
}
