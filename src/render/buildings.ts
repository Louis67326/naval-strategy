import type { Rng } from '../sim/math';
import { GLASS, type Builder } from './builder';
import { CONTAINER, GLAZED, MASONRY, METAL, PAVED, RUBBLE, SOFT, WINDOWS } from './material';
import { CONTAINERS } from './shipParts';
import { ConeGeometry, IcosahedronGeometry, Matrix4, Quaternion, Vector3 } from 'three';

/** Houses, offices and harbour buildings. Each stands on y, with its front towards +X unless it says otherwise. */

/** What the people of one town like to build with. */
export interface Style { walls: readonly number[]; roofs: readonly number[]; trim: number; rise: number; stone: boolean }
export const STYLES: readonly Style[] = [
  { walls: [0xe8e2d2, 0xe2c9a4, 0xd9b08c, 0xeee9dc], roofs: [0xa8563a, 0x94492f, 0xb56a48], trim: 0x5b7a72, rise: 0.42, stone: false },
  { walls: [0x9c3f32, 0xc79a4a, 0xe4e2da, 0x5e7a86, 0x3f6a58], roofs: [0x3c4246, 0x4a4540, 0x5a3a33], trim: 0xf0eee6, rise: 0.85, stone: false },
  { walls: [0x9a5a44, 0x8a4c3c, 0xa8705a, 0xc2a88c], roofs: [0x4b4f54, 0x5b4a44], trim: 0xe9e5da, rise: 0.7, stone: true },
  { walls: [0xb9b3a6, 0xa8a399, 0xd8d4ca, 0xc7bba4], roofs: [0x565c61, 0x6e5a4c, 0x47525a], trim: 0x38505e, rise: 0.62, stone: true },
];
const pick = <T>(rng: Rng, list: readonly T[]): T => list[Math.floor(rng.next() * list.length)]!;
type Face = 'x' | '-x' | 'z' | '-z';

/** Rows of windows on one wall of a box that is centred on x and z. */
function windows(b: Builder, x: number, y: number, z: number, sx: number, sz: number, floors: number, faces: Face, trim: number, skip = -1): void {
  const wide = faces.endsWith('x') ? sz : sx;
  const n = Math.max(1, Math.floor(wide / 2.9));
  const s = faces.startsWith('-') ? -1 : 1;
  for (let f = 0; f < floors; f++) for (let i = 0; i < n; i++) {
    if (f === 0 && i === skip) continue;
    const a = ((i + 0.5) / n - 0.5) * wide;
    const at = (out: number): [number, number] => (faces.endsWith('x') ? [x + s * (sx / 2 + out), z + a] : [x + a, z + s * (sz / 2 + out)]);
    const [fx, fz] = at(0.03);
    const [gx, gz] = at(0.06);
    b.pane(fx, y + f * 3 + 0.85, fz, 1.35, 1.6, faces, trim).pane(gx, y + f * 3 + 0.97, gz, 1.1, 1.36, faces, GLASS);
  }
}

/** A family house: one or two floors, often with a wing, a chimney and a porch. */
export function house(b: Builder, rng: Rng, style: Style, w: number, d: number, floors: number): void {
  const wall = pick(rng, style.walls);
  const roof = pick(rng, style.roofs);
  const h = floors * 3;
  const rise = (d / 2) * style.rise;
  const hip = rng.next() < 0.3 ? d * 0.35 : 0;
  const wing = rng.next() < 0.45;
  b.of(style.stone ? MASONRY : b.kind, () => {
    b.box(0, -3, 0, d, h + 3, w, wall).gable(0, h, 0, d, rise, w, roof, wall, 'z', hip);
    if (wing) b.box(d * 0.45, -3, w * 0.22, d * 0.6, h + 2.4, w * 0.46, wall).gable(d * 0.4, h - 0.6, w * 0.22, d * 0.7, rise * 0.7, w * 0.46, roof, wall, 'x');
  });
  b.detail(() => {
    const door = wing ? 0 : Math.floor(Math.max(1, Math.floor(w / 2.9)) / 2);
    if (wing) { windows(b, d * 0.45, 0, w * 0.22, d * 0.6, w * 0.46, floors, 'x', style.trim); b.pane(d / 2 + 0.05, 0, -w * 0.2, 1.1, 2.1, 'x', style.trim); } else windows(b, 0, 0, 0, d, w, floors, 'x', style.trim, door);
    windows(b, 0, 0, 0, d, w, floors, '-x', style.trim);
    for (const f of ['z', '-z'] as const) windows(b, 0, 0, 0, d, w, floors, f, style.trim);
    b.box(-d * 0.2, h + rise * 0.3, w * 0.28, 0.8, rise * 0.7 + 1.1, 0.8, 0x7a4a3a);
    if (!wing) b.pane(d / 2 + 0.05, 0, ((door + 0.5) / Math.max(1, Math.floor(w / 2.9)) - 0.5) * w, 1.1, 2.1, 'x', style.trim).box(d / 2 + 0.9, 2.3, 0, 1.8, 0.15, 2.6, roof);
    // Hedge round the front garden
    for (const side of [-1, 1]) b.of(SOFT, () => b.box(d / 2 + 3, -0.5, side * (w / 2 + 1.2), 6, 1.5, 0.7, 0x35532a));
  });
}

/** Town houses wall to wall, with shops below. */
export function terrace(b: Builder, rng: Rng, style: Style, w: number, d: number): void {
  const n = Math.max(2, Math.round(w / 7));
  const unit = w / n;
  for (let i = 0; i < n; i++) {
    const z = (i - (n - 1) / 2) * unit;
    const wall = pick(rng, style.walls);
    const floors = 3 + Math.floor(rng.next() * 2);
    const h = floors * 3 + 0.6;
    const roof = pick(rng, style.roofs);
    b.of(style.stone ? MASONRY : b.kind, () => {
      b.box(0, -3, z, d, h + 3, unit, wall);
      b.gable(0, h, z, d, d * 0.3, unit, roof, wall, rng.next() < 0.3 ? 'x' : 'z');
    });
    b.detail(() => {
      windows(b, 0, 3.6, z, d, unit, floors - 1, 'x', style.trim);
      windows(b, 0, 0.3, z, d, unit, floors, '-x', style.trim);
      b.pane(d / 2 + 0.05, 0.5, z - unit * 0.12, unit * 0.62, 2.2, 'x', GLASS).pane(d / 2 + 0.05, 0, z + unit * 0.34, 1, 2.3, 'x', style.trim);
      const shade = pick(rng, [0xb5533c, 0x2f6f5f, 0x2f5f8f, 0xd9a441, 0xe9e5da]);
      b.box(d / 2 + 0.8, 2.85, z - unit * 0.12, 1.6, 0.14, unit * 0.7, shade);
      b.box(-d * 0.15, h + d * 0.1, z + unit * 0.3, 0.9, d * 0.2 + 1.2, 0.9, 0x7a4a3a);
    });
  }
  if (b.fine) for (const f of ['z', '-z'] as const) windows(b, 0, 3.6, 0, d, w, 2, f, style.trim);
}

/** Offices and flats. The pattern of windows has steps of 3.4 by 3.1 m, so x, y and z must be given where the town stands. */
export function office(b: Builder, rng: Rng, x: number, y: number, z: number, height: number): void {
  const grid = (v: number, step: number): number => Math.round(v / step) * step;
  const n = 4 + 2 * Math.floor(rng.next() * 2);
  const m = 4 + 2 * Math.floor(rng.next() * 3);
  const [sx, sz] = [n * 3.4, m * 3.4];
  const [cx, cz] = [grid(x, 3.4), grid(z, 3.4)];
  const base = grid(y + 4.2, 3.1);
  const top = base + Math.max(2, Math.round(height / 3.1)) * 3.1;
  const wall = pick(rng, [0xd9d5c9, 0xb9c0c2, 0xc8b79c, 0x8d979c, 0xe6e6e0]);
  const kind = rng.next();
  // Glazed entrance floor under everything
  b.box(cx, y - 4, cz, sx - 1.4, base - y + 4, sz - 1.4, GLASS).box(cx, base - 0.35, cz, sx + 0.8, 0.5, sz + 0.8, 0xa9aeb0);
  b.detail(() => { for (const i of [-1, 1]) for (const k of [-1, 0, 1]) b.box(cx + i * (sx / 2 - 0.5), y - 2, cz + k * (sz / 2 - 0.5), 0.7, base - y + 2, 0.7, 0xa9aeb0); });
  if (kind < 0.4) {
    // Glass front with a slab at every floor
    b.box(cx, base, cz, sx - 0.5, top - base, sz - 0.5, GLASS);
    for (let f = base; f < top; f += b.fine ? 3.1 : 12.4) b.box(cx, f, cz, sx, 0.55, sz, wall);
    for (const i of [-1, 1]) for (const k of [-1, 1]) b.box(cx + (i * sx) / 2, base, cz + (k * sz) / 2, 0.8, top - base, 0.8, wall);
  } else if (kind < 0.7 && top - base > 25) {
    const step = base + Math.round((top - base) / 9.3) * 6.2;
    b.of(WINDOWS, () => b.box(cx, base, cz, sx, step - base, sz, wall).box(cx, step, cz, sx - 6.8, top - step, sz - 6.8, wall));
    b.box(cx, step, cz, sx + 0.3, 0.9, sz + 0.3, 0x8d9294);
  } else {
    b.of(WINDOWS, () => b.box(cx, base, cz, sx, top - base, sz, wall));
    b.detail(() => { for (let f = base + 3.1; f < top; f += 3.1) for (const s of [-1, 1]) b.box(cx + s * (sx / 2 + 0.55), f - 0.12, cz, 1.1, 0.18, sz * 0.72, 0xc9cccb).box(cx + s * (sx / 2 + 1.05), f, cz, 0.08, 0.9, sz * 0.72, 0x8fa5ad); });
  }
  const roofed = kind < 0.7 && kind >= 0.4 && top - base > 25 ? 6.8 : 0;
  b.box(cx, top, cz, sx - roofed + 0.3, 0.9, sz - roofed + 0.3, 0x8d9294).box(cx - 1, top + 0.9, cz + 1.5, (sx - roofed) * 0.4, 2.8, (sz - roofed) * 0.35, 0xb4b9ba);
  b.detail(() => {
    for (let i = 0; i < 3; i++) b.box(cx + rng.range(-0.25, 0.25) * (sx - roofed), top + 0.9, cz - rng.range(0.15, 0.35) * (sz - roofed), 1.8, 1.3, 1.5, 0x9aa1a3);
    b.rod([cx - 1, top + 3.6, cz + 1.5], [cx - 1, top + 11, cz + 1.5], 0.09, 0xc9ced0, 4).lamp(cx - 1, top + 11, cz + 1.5, 0.35, 0xff3a22);
  });
}

export function church(b: Builder, style: Style, rng: Rng): void {
  const wall = style.stone ? 0xa8a194 : 0xe9e5da;
  const roof = pick(rng, style.roofs);
  b.of(MASONRY, () => {
    b.box(0, -3, 0, 11, 12, 24, wall).gable(0, 9, 0, 11, 8, 24, roof, wall);
    b.box(0, -3, -15, 6.5, 25, 6.5, wall);
  });
  b.add(new ConeGeometry(5, 15, 4).rotateY(Math.PI / 4).translate(0, 29.5, -15), 0x3f6f62).rod([0, 36.5, -15], [0, 40, -15], 0.12, 0xd9b04a, 4).rod([0, 38.8, -16], [0, 38.8, -14], 0.12, 0xd9b04a, 4);
  b.detail(() => {
    for (const s of ['x', '-x'] as const) for (let i = 0; i < 5; i++) b.pane((s === 'x' ? 1 : -1) * 5.55, 2, -6 + i * 4, 1.2, 4.6, s, GLASS);
    for (const s of ['x', '-x'] as const) b.pane((s === 'x' ? 1 : -1) * 3.3, 16, -15, 1.6, 3.2, s, 0x2a2622).pane((s === 'x' ? 1 : -1) * 3.3, 11.5, -15, 2.2, 2.2, s, 0xece7d8);
    b.pane(0, 0, -18.3, 2.4, 3.8, '-z', 0x4a3424).pane(0, 5.5, -18.3, 2, 4, '-z', GLASS);
  });
}

/** Town hall with a clock tower, and steps towards the sea. */
export function hall(b: Builder, rng: Rng, style: Style): void {
  const wall = 0xded6c4;
  const roof = pick(rng, style.roofs);
  b.of(MASONRY, () => b.box(0, -3, 0, 15, 14, 34, wall).gable(0, 11, 0, 15, 4.5, 34, roof, wall, 'z', 5).box(3, -3, 0, 7, 29, 7, wall));
  b.box(3, 26, 0, 7.8, 0.6, 7.8, 0xbab3a2).gable(3, 26.6, 0, 7, 6, 7, 0x3f6f62, wall, 'z', 3.9);
  for (const f of ['x', '-x', 'z', '-z'] as const) b.pane(3 + (f.endsWith('x') ? (f === 'x' ? 3.56 : -3.56) : 0), 20, f.endsWith('z') ? (f === 'z' ? 3.56 : -3.56) : 0, 3.6, 3.6, f, 0xf3efe2);
  b.detail(() => {
    windows(b, 0, 1, 0, 15, 34, 3, 'x', 0xf0ebdd, 5); windows(b, 0, 1, 0, 15, 34, 3, '-x', 0xf0ebdd);
    b.pane(6.58, 21.7, 0, 0.25, 1.5, 'x', 0x22262a).pane(6.6, 21.7, 0.6, 1.2, 0.25, 'x', 0x22262a).pane(6.58, 0, 0, 2.4, 4, 'x', 0x4a3424);
    for (let i = 0; i < 4; i++) b.box(8 + i * 0.6, -0.4, 0, 0.6, 1 - i * 0.25, 9, 0xbdb7a8);
  });
}

/** Long shed with a pitched or curved roof and big doors towards the sea. */
export function shed(b: Builder, rng: Rng, d: number, w: number, h: number): void {
  const wall = pick(rng, [0x8fa0a8, 0x8a5a48, 0xa79f8c, 0x5f7f78, 0xb7bcb8]);
  const brick = wall === 0x8a5a48;
  b.of(brick ? MASONRY : CONTAINER, () => b.box(0, -3, 0, d, h + 3, w, wall).gable(0, h, 0, d, d * 0.16, w, brick ? 0x59514c : 0x6b7478, wall));
  b.detail(() => {
    const n = Math.floor(w / 9);
    for (let i = 0; i < n; i++) {
      const z = ((i + 0.5) / n - 0.5) * w;
      b.box(d / 2 + 0.06, 0, z, 0.18, 5, 5, 0x3c464b).box(d / 2 + 1, 5.4, z, 2, 0.18, 6, 0x59605f);
      b.of(METAL, () => b.post(0, h + d * 0.16 - 0.3, z, 1.2, 0.6, 0.6, 0x9aa1a3));
    }
    for (const s of ['z', '-z'] as const) b.pane(0, h * 0.55, (s === 'z' ? 1 : -1) * (w / 2 + 0.06), d * 0.5, 1.6, s, GLASS);
  });
}

/** Round tank with a stair round it and a rail on top. */
export function tank(b: Builder, x: number, y: number, z: number, r: number, h: number, colour = 0xdedbd0): void {
  b.post(x, y - 3, z, h + 3, r, r, colour).post(x, y + h, z, 0.8, r, r * 0.3, colour);
  if (!b.fine) return;
  for (let i = 0; i < 22; i++) {
    const a = (i / 22) * 2.4;
    b.box(x + (r + 0.5) * Math.cos(a), y + (i / 22) * h, z + (r + 0.5) * Math.sin(a), 1, 0.1, 1, 0x9aa1a3);
  }
  for (const q of [0.33, 0.66, 1]) b.post(x, y + h * q - 0.15, z, 0.2, r + 0.08, r + 0.08, 0xb4b2a8);
}

/** Lorry with a container, standing along z. */
export function lorry(b: Builder, rng: Rng, x: number, y: number, z: number, way = 1): void {
  const cab = pick(rng, [0xc8402a, 0xe9e7df, 0x2f5f8f, 0xd9a441]);
  b.box(x, y + 0.55, z + way * 5.4, 2.3, 2.3, 2.1, cab, 0.92).box(x, y + 0.5, z - way * 1.4, 2.2, 0.35, 11, 0x2b2f31);
  b.of(CONTAINER, () => b.box(x, y + 0.9, z - way * 1.9, 2.4, 2.5, 10, pick(rng, CONTAINERS)));
  b.detail(() => {
    b.box(x, y + 1.7, z + way * 6.35, 2, 0.8, 0.2, GLASS);
    for (const k of [5.4, -1, -4.6, -5.9]) for (const s of [-1, 1]) b.of(SOFT, () => b.rod([x + s * 0.85, y + 0.5, z + way * k], [x + s * 1.15, y + 0.5, z + way * k], 0.5, 0x17191a, 8));
  });
}
export const CARS = [0xd8d9d6, 0x23282d, 0x9aa1a5, 0xa8322a, 0x2f5f8f, 0x3f6a58, 0xe0b030, 0x6d7579];
/** Car along z. */
export function car(b: Builder, x: number, y: number, z: number, colour: number): void {
  b.box(x, y + 0.3, z, 1.75, 0.65, 4.2, colour).box(x, y + 0.95, z - 0.2, 1.5, 0.55, 2.3, GLASS, 0.8);
}

/** Blocks of containers in a yard: `across` by `along` stacks. */
export function containers(b: Builder, rng: Rng, x: number, y: number, z: number, across: number, along: number, most: number, colour?: number): void {
  b.of(CONTAINER, () => {
    for (let i = 0; i < across; i++) for (let k = 0; k < along; k++) {
      const n = Math.floor(rng.next() * (most + 1));
      const [px, pz] = [x + i * 2.7, z + k * 12.9];
      if (!b.fine) { if (n) b.box(px, y, pz, 2.5, n * 2.6, 12.2, colour ?? pick(rng, CONTAINERS)); continue; }
      for (let t = 0; t < n; t++) b.box(px, y + t * 2.6, pz, 2.45, 2.55, 12.2, colour ?? pick(rng, CONTAINERS));
    }
  });
}

/** Loose stone: a few lumps, no two alike. */
export function rocks(b: Builder, rng: Rng, place: () => [number, number, number, number], n: number, colours: readonly number[]): void {
  const shape = new IcosahedronGeometry(1, 0);
  b.of(RUBBLE, () => {
    for (let i = 0; i < n; i++) {
      const [x, y, z, r] = place();
      const turn = new Quaternion().setFromAxisAngle(new Vector3(rng.range(-1, 1), 1, rng.range(-1, 1)).normalize(), rng.range(0, 6));
      b.add(shape.clone(), pick(rng, colours), new Matrix4().compose(new Vector3(x, y, z), turn, new Vector3(r * rng.range(0.8, 1.4), r * rng.range(0.6, 0.9), r)));
    }
  });
}

/** White tower with red bands. Returns the height of its light. */
export function lighthouse(b: Builder, x: number, y: number, z: number, height: number, band: number): number {
  b.of(MASONRY, () => b.post(x, y - 4, z, 5.5, 5.4, 5, 0x8f8d86));
  const at = (t: number): number => 3.1 - 1.2 * t;
  for (let i = 0; i < 5; i++) b.post(x, y + 1.5 + (i * height) / 5, z, height / 5, at(i / 5), at((i + 1) / 5), i % 2 ? band : 0xf0eee6);
  const top = y + 1.5 + height;
  b.post(x, top, z, 0.4, 3, 3, 0x3a4147).of(GLAZED, () => b.post(x, top + 0.4, z, 2.4, 1.5, 1.5, GLASS)).post(x, top + 2.8, z, 1.5, 1.9, 0.2, band).lamp(x, top + 1.6, z, 1.1, 0xfff0c8);
  b.detail(() => {
    for (let k = 0; k < 12; k++) { const a = (k / 12) * 6.283; b.rod([x + 2.9 * Math.cos(a), top + 0.4, z + 2.9 * Math.sin(a)], [x + 2.9 * Math.cos(a), top + 1.5, z + 2.9 * Math.sin(a)], 0.05, 0x3a4147, 3); }
    for (let k = 1; k < 4; k++) b.pane(x + at(k / 4) + 0.1, y + 1.5 + (k * height) / 4.4, z, 0.8, 1.4, 'x', GLASS);
    b.pane(x - at(0) - 0.08, y + 1.5, z, 1.2, 2.3, '-x', 0x4a3424);
  });
  return top + 1.6;
}

export const paving = (b: Builder, points: readonly Vector3[], colour: number): void => { b.of(PAVED, () => b.face(points, new Vector3(points[0]!.x, points[0]!.y - 50, points[0]!.z), colour)); };
