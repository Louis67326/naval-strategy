import { Vector3 } from 'three';
import type { PlantKind } from '../sim/estate';
import { BREAKWATER, PIERS, PIER_END, PIER_HALF } from '../sim/harbour';
import type { Port } from '../sim/land';
import { Rng } from '../sim/math';
import { CARS, STYLES, car, church, containers, hall, house, lighthouse, lorry, office, paving, rocks, shed, terrace } from './buildings';
import type { Builder } from './builder';
import { METAL, PAVED, RUBBLE, SOFT } from './material';
import { factory, goodsYard, plainYard, type Smoke } from './yards';

/** Height of quays and piers over the sea. */
export const DECK_HEIGHT = 4;

type Lot = { x: number; z: number; y: number; angle: number } & (
  | { kind: 'house'; w: number; d: number; floors: number }
  | { kind: 'terrace'; w: number; d: number }
  | { kind: 'office'; height: number }
  | { kind: 'church' | 'hall' });
export interface Road { points: { x: number; z: number }[]; width: number }
/** Everything a town consists of, in its own frame: x out to sea, z along the shore. */
export interface TownPlan {
  seed: number;
  big: boolean;
  length: number;
  lots: Lot[];
  roads: Road[];
  works: { kind: PlantKind; x: number; z: number; y: number }[];
  trees: { x: number; z: number; size: number }[];
  /** Where each pier meets the land. */
  roots: number[];
}
export type Ground = (x: number, z: number) => number;

export const quayLength = (port: Port): number => (port.maxLength > 250 ? 460 : port.maxLength > 150 ? 320 : 200);

/** Industry stands along the shore on either side of the town, as near the water as the ground allows. */
function factorySite(place: number, length: number, ground: Ground): { x: number; z: number } {
  const z = (place % 2 ? -1 : 1) * (length / 2 + 85 + 150 * (place >> 1));
  let x = -110;
  while (x > -700 && Math.min(ground(x + 45, z), ground(x, z - 45), ground(x, z + 45)) < 2.5) x -= 20;
  return { x, z };
}

export function planTown(port: Port, plants: readonly PlantKind[], ground: Ground): TownPlan {
  const rng = new Rng(100 + port.id);
  const length = quayLength(port);
  const big = port.maxLength > 250;
  const works = plants.map((kind, i) => { const s = factorySite(i, length, ground); return { kind, ...s, y: ground(s.x, s.z) }; });
  const rows = big ? 7 : port.maxLength > 150 ? 5 : 4;
  const middle = rng.range(-50, 50);
  const bend = rng.range(0, 6);
  const street = (row: number, z: number): number => -64 - 58 * row - (row ? 9 * Math.sin(z / 120 + bend) + 5 * Math.sin(z / 47 + bend * 2) : 0);
  const half = (row: number): number => (length * 0.5 + 125) * (1 - 0.42 * (row / rows) ** 1.5);
  const dry = (x: number, z: number): boolean => { const h = ground(x, z); return h > 2 && h < 75; };
  const free = (x: number, z: number): boolean => !works.some((w) => Math.abs(w.x - x) < 74 && Math.abs(w.z - z) < 84);
  const roads: Road[] = [];
  const lots: Lot[] = [];
  const trees: TownPlan['trees'] = [];
  const crossings = Array.from({ length: 2 * Math.ceil(half(0) / 88) + 1 }, (_, i) => middle + (i - Math.ceil(half(0) / 88)) * 88);
  const along = (road: Road, points: { x: number; z: number }[]): void => {
    // Broken off where there is water or a factory.
    let part: { x: number; z: number }[] = [];
    for (const p of [...points, null]) {
      if (p && dry(p.x, p.z) && free(p.x, p.z)) { part.push(p); continue; }
      if (part.length > 2) roads.push({ ...road, points: part });
      part = [];
    }
  };
  for (let row = 0; row < rows; row++) {
    const n = Math.ceil((2 * half(row)) / 12);
    along({ points: [], width: row === 0 ? 10 : 7 }, Array.from({ length: n + 1 }, (_, i) => { const z = -half(row) + (2 * half(row) * i) / n; return { x: street(row, z), z }; }));
  }
  for (const z of crossings) {
    const last = Array.from({ length: rows }, (_, r) => r).filter((r) => Math.abs(z) < half(r)).at(-1);
    if (last === undefined) continue;
    const end = street(last, z);
    const n = Math.ceil((-34 - end) / 12);
    if (n > 1) along({ points: [], width: 7 }, Array.from({ length: n + 1 }, (_, i) => ({ x: -34 + ((end + 34) * i) / n, z })));
  }
  // The church and the town hall take the best places first.
  const taken: { x: number; z: number; r: number }[] = [];
  const landmark = (kind: 'church' | 'hall', x: number, z: number, angle: number): void => {
    if (!dry(x, z) || !free(x, z)) return;
    lots.push({ kind, x, z, y: ground(x, z), angle });
    taken.push({ x, z, r: 26 });
    for (let i = 0; i < 12; i++) { const a = (i / 12) * 6.283; trees.push({ x: x + 23 * Math.cos(a), z: z + 27 * Math.sin(a), size: rng.range(0.5, 0.75) }); }
  };
  landmark('church', street(Math.min(rows - 1, 3), middle + 44) + 29, middle + 44, 0);
  if (rows > 4) landmark('hall', street(1, middle - 44) + 27, middle - 44, 0);
  for (let row = 0; row < rows; row++) for (const side of [-1, 1]) {
    if (row === 0 && side > 0) continue; // the harbour's side of the quay road
    let z = -half(row) + 8;
    while (z < half(row)) {
      const x0 = street(row, z);
      const central = Math.hypot(x0 + 150, (z - middle) * 0.8);
      const core = central < (big ? 120 : 0) && rng.next() < 0.62;
      const inner = central < (big ? 210 : rows > 4 ? 130 : 90) && rng.next() < 0.8;
      const d = core ? 22 : inner ? 11 : rng.range(8.5, 11);
      const w = core ? 26 : inner ? rng.range(20, 34) : rng.range(9, 15);
      const mid = z + w / 2;
      const x = street(row, mid) + side * (4.5 + (core || inner ? 2 : rng.range(4, 7)) + d / 2);
      z += w + (core ? 9 : inner ? 3 : rng.range(5, 15));
      if (crossings.some((c) => Math.abs(c - mid) < w / 2 + 5) || taken.some((t) => Math.hypot(t.x - x, t.z - mid) < t.r + w / 2) || !dry(x, mid) || !free(x, mid)) continue;
      const slope = (street(row, mid + 3) - street(row, mid - 3)) / 6;
      const corners = [[-d, -w], [-d, w], [d, -w], [d, w]].map(([a, b]) => ground(x + a! / 2, mid + b! / 2));
      const y = Math.max(...corners);
      if (y - Math.min(...corners) > 3.5) continue;
      const at = { x, z: mid, y, angle: Math.atan(slope) + (side < 0 ? 0 : Math.PI) };
      if (core) lots.push({ ...at, kind: 'office', height: rng.range(16, 62) * (1 - central / 300), angle: 0 });
      else if (inner) lots.push({ ...at, kind: 'terrace', w, d });
      else {
        lots.push({ ...at, kind: 'house', w, d, floors: rng.next() < 0.55 ? 2 : 1 });
        const back = x + side * (d / 2 + 6);
        if (rng.next() < 0.75) trees.push({ x: back + rng.range(-3, 3), z: mid + rng.range(-5, 5), size: rng.range(0.35, 0.75) });
      }
      if (core || inner) trees.push({ x: street(row, mid) + side * 5, z: mid + w / 2 + 1, size: 0.42 });
    }
  }
  const roots = PIERS.map((z) => {
    if (Math.abs(z) < length / 2 - 5) return 30;
    let x = 40;
    while (x > -300 && ground(x, z) < 2.6) x -= 6;
    return x;
  });
  return { seed: 100 + port.id, big, length, lots, roads, works, trees: trees.filter((t) => dry(t.x, t.z)), roots };
}

/** A strip of road laid over the ground. */
export function pave(b: Builder, road: Road, ground: Ground, lift: number, colour: number, marks = true): void {
  const { points, width } = road;
  const edge = points.map((p, i) => {
    const a = points[Math.max(0, i - 1)]!;
    const c = points[Math.min(points.length - 1, i + 1)]!;
    const l = Math.hypot(c.x - a.x, c.z - a.z) || 1;
    const [nx, nz] = [(c.z - a.z) / l, -(c.x - a.x) / l];
    const at = (s: number, up = 0): Vector3 => { const [x, z] = [p.x + nx * s, p.z + nz * s]; return new Vector3(x, Math.max(ground(x, z), ground(p.x, p.z) - 0.3) + lift + up, z); };
    return { l: at(-width / 2), r: at(width / 2), m: at(-0.1, 0.05), n: at(0.1, 0.05) };
  });
  for (let i = 1; i < edge.length; i++) {
    const [p, q] = [edge[i - 1]!, edge[i]!];
    paving(b, [p.l, p.r, q.r], colour);
    paving(b, [p.l, q.r, q.l], colour);
    if (marks && b.fine && i % 2) paving(b, [p.m, p.n, q.n, q.m], 0xd8d6cc);
  }
}

/** Where lamp posts stand along the quay. */
export function posts(length: number): number[] {
  const n = Math.round(length / 65);
  return Array.from({ length: n }, (_, i) => (i - (n - 1) / 2) * (length / n));
}

const ARMS = [1, -1] as const;
/** Height of the light at the end of the breakwater. */
export const LIGHT: { x: number; y: number; z: number } = { x: BREAKWATER.at(-1)!.out, y: 30, z: BREAKWATER.at(-1)!.along };

/** Builds the town bit by bit, so that the work can be spread over many frames. Fills `smoke` with the places that smoke. */
export function* layTown(b: Builder, port: Port, plan: TownPlan, ground: Ground, smoke: Smoke[]): Generator<void> {
  const rng = new Rng(plan.seed + 7);
  const style = STYLES[port.id % STYLES.length]!;
  const { length, big } = plan;
  const top = DECK_HEIGHT;
  // Quay, with the road, two railway tracks and lorries waiting
  b.of(PAVED, () => b.box(-1, -14, 0, 72, 18, length, 0x8f8d86));
  b.of(SOFT, () => { for (let z = -length / 2 + 6; z < length / 2; z += b.fine ? 9 : 36) b.box(35.3, 0.6, z, 0.7, 2.6, 1.1, 0x17191a); });
  for (const x of [0, 6]) {
    b.detail(() => b.of(RUBBLE, () => b.box(x, top, 0, 3.4, 0.16, length - 8, 0x6a625a)));
    for (const s of [-0.75, 0.75]) b.of(METAL, () => b.box(x + s, top + 0.1, 0, 0.12, 0.2, length - 8, 0x8a8f92));
  }
  for (let k = 0, z = -length * 0.3; k < (big ? 9 : 5); k++, z += 14.5) {
    b.box(0, top + 1, z, 2.7, 0.4, 13, 0x2b2f31);
    const c = [0x7a4a3a, 0x3f5f6f, 0x8f7a3c][k % 3]!;
    if (k % 3 === 2) b.of(SOFT, () => b.rod([0, top + 2.6, z - 5.8], [0, top + 2.6, z + 5.8], 1.35, 0x23282d, b.fine ? 12 : 6)); else b.box(0, top + 1.4, z, 2.6, 2.4, 12, c);
  }
  for (let k = 0; k < (big ? 10 : 4); k++) lorry(b, rng, 13 + (k % 2) * 7, top, rng.range(-0.45, 0.45) * length, k % 2 ? 1 : -1);
  for (const z of posts(length)) {
    b.post(29, top, z, 15, 0.35, 0.2, 0x4c5558).box(24.5, 18.6, z, 9, 0.3, 0.3, 0x4c5558).lamp(20, 18.2, z, 0.9, 0xffd9a0);
  }
  yield;
  // One yard for each of the main goods, and ordinary sheds in between
  const places = Math.max(3, Math.floor(length / 62));
  const goods = [...new Set([...port.makes, ...port.needs])];
  for (let i = 0; i < places; i++) {
    const z = (i - (places - 1) / 2) * (length / places);
    const good = goods[i];
    if (good && i < places - (big ? 1 : 0)) goodsYard(b, rng, good, top, z); else plainYard(b, rng, top, z, big);
    yield;
  }
  // Piers on piles
  for (const [i, z] of PIERS.entries()) {
    const from = plan.roots[i]!;
    const long = PIER_END - from;
    b.of(PAVED, () => b.box(from + long / 2, top - 1.6, z, long, 1.6, PIER_HALF * 2, 0x99978f));
    for (let x = Math.max(from, 20) + 10; x < PIER_END; x += b.fine ? 22 : 66) for (const s of b.fine ? [-9, 0, 9] : [0]) b.post(x, -9, z + s, 11.6, 0.9, 0.9, 0x6f6d66);
    for (let x = PIER_END - 20; x > 340; x -= b.fine ? 14 : 42) for (const s of [-1, 1]) {
      b.of(SOFT, () => b.box(x, 0.2, z + s * (PIER_HALF + 0.5), 1.4, 3.3, 1, 0x17191a));
      b.detail(() => b.post(x + 6, top, z + s * (PIER_HALF - 0.9), 0.7, 0.28, 0.36, 0x2b2f31));
    }
    for (const s of [-1, 1]) for (const k of [1.2, 10.4]) b.of(METAL, () => b.box(PIER_END - 105, top, z + s * k, 200, 0.14, 0.16, 0x8a8f92));
    for (let x = from + 30; x < 400; x += 62) b.post(x, top, z, 11, 0.25, 0.16, 0x4c5558).lamp(x, top + 11, z, 0.6, 0xffd9a0);
    // Goods waiting in the middle of the pier, with room for lorries on both sides
    for (let x = 96, k = 0; x < 330; x += 31, k++) {
      if (k % 4 === 3) { b.turned(x + 6, top, z, Math.PI / 2, () => shed(b, rng, 9, 26, 5)); continue; }
      b.turned(x, top, z - 2.7, Math.PI / 2, () => containers(b, rng, 0, 0, 0, 3, 2, big ? 3 : 2));
    }
    for (let k = 0; k < 4; k++) b.turned(rng.range(90, 420), top, z + (k % 2 ? 9 : -9), Math.PI / 2, () => lorry(b, rng, 0, 0, 0, k % 2 ? 1 : -1));
    b.post(PIER_END - 3, top, z, 6, 0.3, 0.2, 0xe9e5da).lamp(PIER_END - 3, top + 6.3, z, 0.5, i % 2 ? 0xff3a22 : 0x2aff6a);
    yield;
  }
  // Breakwaters of heaped rock, with a lighthouse on one and a beacon on the other
  for (const arm of ARMS) {
    let spots: { x: number; z: number }[] = BREAKWATER.map((p) => ({ x: p.out, z: arm * p.along }));
    let root = spots[0]!.x;
    while (root > -260 && ground(root, spots[0]!.z) < 2.4) root -= 8;
    spots = [{ x: root, z: spots[0]!.z }, ...spots.filter((s) => s.x > root)];
    for (let i = 1; i < spots.length; i++) {
      const [p, q] = [spots[i - 1]!, spots[i]!];
      const l = Math.hypot(q.x - p.x, q.z - p.z);
      b.turned((p.x + q.x) / 2, 0, (p.z + q.z) / 2, -Math.atan2(q.z - p.z, q.x - p.x), () => {
        b.of(RUBBLE, () => b.box(0, -14, 0, l + 8, 17, 24, 0x8a857a, 0.62)).of(PAVED, () => b.box(0, 2.9, 0, l + 4, 0.8, 5, 0xa09d93));
      });
      const n = b.fine ? Math.round(l / 1.7) : Math.round(l / 9);
      rocks(b, rng, () => { const t = rng.next(); const s = (rng.next() < 0.5 ? -1 : 1) * rng.range(5, 11.5); return [p.x + (q.x - p.x) * t - ((q.z - p.z) / l) * s, 3.2 - Math.abs(s) * 0.34 + rng.range(-0.5, 0.5), p.z + (q.z - p.z) * t + ((q.x - p.x) / l) * s, b.fine ? rng.range(1, 2.3) : 3]; }, n, [0x8a857a, 0x77736a, 0x9a9488, 0x6a665e]);
    }
    const end = spots.at(-1)!;
    if (arm > 0) lighthouse(b, end.x, 3, end.z, 24, [0xb3361f, 0x2f5f8f, 0x23282d][port.id % 3]!);
    else b.of(METAL, () => b.post(end.x, 2, end.z, 9, 1.1, 0.8, 0x2f8a5a)).lamp(end.x, 11.6, end.z, 0.7, 0x2aff6a);
    yield;
  }
  // Pavements first, a little lower than the road
  b.detail(() => { for (const road of plan.roads) pave(b, { ...road, width: road.width + 5 }, ground, 0.18, 0xa39f95, false); });
  for (const road of plan.roads) { pave(b, road, ground, b.fine ? 0.3 : 0.6, 0x4a4b4b); yield; }
  b.detail(() => {
    for (const { points, width } of plan.roads) for (let i = 2; i < points.length; i += 3) {
      const p = points[i]!;
      const y = ground(p.x, p.z);
      const a = points[i - 1]!;
      const l = Math.hypot(p.x - a.x, p.z - a.z);
      const [nx, nz] = [(p.z - a.z) / l, -(p.x - a.x) / l];
      b.post(p.x + nx * (width / 2 + 0.8), y, p.z + nz * (width / 2 + 0.8), 5.6, 0.1, 0.07, 0x4c5558).lamp(p.x + nx * (width / 2 + 0.2), y + 5.6, p.z + nz * (width / 2 + 0.2), 0.22, 0xffd9a0);
      if (rng.next() < 0.5) b.turned(p.x - nx * (width / 2 + 0.3), y + 0.3, p.z - nz * (width / 2 + 0.3), Math.atan2(p.x - a.x, p.z - a.z), () => car(b, 0, 0, 0, CARS[Math.floor(rng.next() * CARS.length)]!));
    }
  });
  yield;
  for (const lot of plan.lots) {
    const own = new Rng(Math.round(lot.x * 31 + lot.z * 17) >>> 0);
    if (lot.kind === 'office') office(b, own, lot.x, lot.y, lot.z, lot.height);
    else b.turned(lot.x, lot.y, lot.z, lot.angle, () => {
      if (lot.kind === 'house') house(b, own, style, lot.w, lot.d, lot.floors);
      else if (lot.kind === 'terrace') terrace(b, own, style, lot.w, lot.d);
      else if (lot.kind === 'church') church(b, style, own);
      else hall(b, own, style);
    });
    if (lot.kind === 'house' && own.next() < 0.3) smoke.push({ x: lot.x, y: lot.y + lot.floors * 3 + 4.5, z: lot.z, strength: 0.12 });
    yield;
  }
  for (const w of plan.works) { smoke.push(...factory(b, rng, w.kind, w.x, w.z, w.y)); yield; }
}
