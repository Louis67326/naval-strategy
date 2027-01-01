import { DataTexture, LinearFilter, RGBAFormat } from 'three';
import type { Land } from '../sim/land';
import type { Point } from '../sim/navigation';
import { Rng, clamp } from '../sim/math';
import { SHORE_SPAN } from './glsl';
import { groundHeight, noise, smooth } from './terrain';
import { quayLength } from './town';

/** What an island is like. The amounts run from 0 to 1. */
interface Character {
  name: string;
  farm: number; wood: number; rock: number;
  /** Share of firs, palms and bushes among the trees; the rest are broad-leaved. */
  fir: number; palm: number; bush: number;
  /** Tint of the grass: 1 leaves it as it is. */
  tint: readonly [number, number, number];
  snow: number;
  streams: number;
}
const FARMED: Character = { name: 'farmed', farm: 1, wood: 0.5, rock: 0.15, fir: 0.15, palm: 0, bush: 0.25, tint: [1, 1, 1], snow: 0, streams: 5 };
const MOUNTAINS: Character = { name: 'mountainous', farm: 0.7, wood: 0.75, rock: 0.5, fir: 0.7, palm: 0, bush: 0.08, tint: [0.82, 0.88, 1], snow: 1, streams: 7 };
const SANDY: Character = { name: 'sandy', farm: 0.1, wood: 0.35, rock: 0.1, fir: 0, palm: 0.65, bush: 0.3, tint: [1.45, 1.12, 0.95], snow: 0, streams: 0 };
const WOODED: Character = { name: 'wooded', farm: 0.4, wood: 1, rock: 0.2, fir: 0.35, palm: 0, bush: 0.12, tint: [0.85, 1, 0.9], snow: 0, streams: 6 };
const ROCKY: Character = { name: 'rocky', farm: 0, wood: 0.12, rock: 1, fir: 0.2, palm: 0, bush: 0.7, tint: [1.1, 0.92, 0.95], snow: 0, streams: 2 };
const MOOR: Character = { name: 'heath', farm: 0.3, wood: 0.55, rock: 0.5, fir: 0.65, palm: 0, bush: 0.25, tint: [1.35, 0.9, 1.15], snow: 0.2, streams: 5 };
/** In the order of the islands. */
const CHARACTERS: readonly Character[] = [MOUNTAINS, FARMED, SANDY, WOODED, ROCKY, MOOR, ROCKY, SANDY];
/** Islands built later take turns. */
const LATER: readonly Character[] = [FARMED, WOODED, SANDY, MOOR, ROCKY];
export const characterOf = (island: number): Character => CHARACTERS[island] ?? LATER[(island - CHARACTERS.length) % LATER.length]!;

export interface Use { farm: number; wood: number; town: number; rock: number; who: Character }

/** What the ground at this place is used for. */
export function landUse(land: Land, x: number, z: number): Use {
  let best = Infinity;
  let island = 0;
  land.islands.forEach((i, n) => { const d = Math.hypot((x - i.x) / i.rx, (z - i.z) / i.rz); if (d < best) { best = d; island = n; } });
  const who = characterOf(island);
  let town = 0;
  let wild = 1;
  for (const p of land.ports) {
    const [dx, dz] = [x - p.quay.x, z - p.quay.z];
    const out = dx * p.seaward.x + dz * p.seaward.z;
    const along = Math.abs(dz * p.seaward.x - dx * p.seaward.z);
    const rows = p.maxLength > 250 ? 7 : p.maxLength > 150 ? 5 : 4;
    const deep = 80 + 58 * rows;
    const wide = quayLength(p) * 0.5 + 130;
    if (out < 40 && out > -deep - 80) town = Math.max(town, smooth(wide + 60, wide - 30, along) * smooth(-deep - 70, -deep + 20, out));
    wild = Math.min(wild, smooth(deep + 40, deep + 260, Math.hypot(Math.max(0, along - wide * 0.7), out)));
  }
  const shore = -land.shoreDistance(x, z);
  const h = land.height(x, z);
  const slope = Math.hypot(land.height(x + 30, z) - h, land.height(x, z + 30) - h) / 30;
  const patch = noise(x / 900 + 3, z / 900 + 7) * 0.65 + noise(x / 330, z / 330 + 5) * 0.35;
  const farm = who.farm * smooth(0.28, 0.42, patch + 0.14 * who.farm) * smooth(0.26, 0.13, slope) * smooth(90, 170, shore) * smooth(95, 60, h) * (1 - town);
  const grove = noise(x / 420 + 31, z / 420) * 0.55 + noise(x / 130, z / 130 + 17) * 0.45;
  const wood = smooth(0.66 - 0.42 * who.wood, 0.78 - 0.4 * who.wood, grove) * smooth(45, 110, shore) * smooth(300, 210, h) * smooth(0.95, 0.6, slope) * (1 - farm) * wild;
  return { farm, wood, town, rock: who.rock, who };
}

export interface Way { kind: 'road' | 'stream'; points: Point[] }

/** Roads between harbours that share an island, and streams that run down from the hills. */
export function layWays(land: Land): Way[] {
  const ways: Way[] = [];
  const rng = new Rng(77);
  land.islands.forEach((island, n) => {
    const at = (a: number, r: number): Point => ({ x: island.x + Math.cos(a) * island.rx * r, z: island.z + Math.sin(a) * island.rz * r });
    /** Share of the way out from the middle that lies this far from the coast. */
    const inland = (a: number, metres: number): number => {
      let [low, high] = [0, 1.4];
      for (let i = 0; i < 18; i++) { const mid = (low + high) / 2; const p = at(a, mid); if (-land.shoreDistance(p.x, p.z) > metres) low = mid; else high = mid; }
      return low;
    };
    const ports = land.ports.filter((p) => p.island === n);
    const angles = ports.map((p) => Math.atan2((p.quay.z - island.z) / island.rz, (p.quay.x - island.x) / island.rx)).sort((a, b) => a - b);
    // Along the coast from each harbour to the next, or part of the way round the island where there is only one.
    angles.forEach((from, i) => {
      const to = angles.length > 1 ? (angles[i + 1] ?? angles[0]! + 2 * Math.PI) : from + 2.2;
      if (angles.length > 1 && to - from > 3.6) return;
      const steps = Math.ceil(((to - from) * Math.min(island.rx, island.rz)) / 45);
      const points: Point[] = [];
      for (let s = 0; s <= steps; s++) {
        const a = from + ((to - from) * s) / steps;
        const wander = 320 + 130 * noise(a * 9 + n * 5, 2.5);
        points.push(at(a, inland(a, Math.min(wander, 0.45 * Math.min(island.rx, island.rz)))));
      }
      ways.push({ kind: 'road', points });
      // Side roads down to the coast
      for (let s = 6; s < steps - 4; s += 9 + Math.floor(rng.next() * 8)) {
        const a = from + ((to - from) * s) / steps;
        const [r0, r1] = [Math.hypot((points[s]!.x - island.x) / island.rx, (points[s]!.z - island.z) / island.rz), inland(a, 50)];
        const down = Array.from({ length: 8 }, (_, k) => at(a + 0.02 * Math.sin(k * 1.1), r0 + ((r1 - r0) * k) / 7));
        // Not over a cliff
        const heights = Array.from({ length: 40 }, (_, k) => { const [p, q, t] = [down[Math.floor(k / 6)]!, down[Math.floor(k / 6) + 1]!, (k % 6) / 6]; return groundHeight(land, p.x + (q.x - p.x) * t, p.z + (q.z - p.z) * t); });
        if (heights.every((h, k) => !k || Math.abs(h - heights[k - 1]!) < 3.2)) ways.push({ kind: 'road', points: down });
      }
    });
    let wanted = characterOf(n).streams;
    for (let tries = 0; tries < 50 && wanted > 0; tries++) {
      let p = at(rng.range(0, 6.283), rng.range(0.15, 0.55));
      if (groundHeight(land, p.x, p.z) < 60) continue;
      const points = [p];
      let way = { x: 0, z: 0 };
      let done = false;
      for (let s = 0; s < 400 && !done; s++) {
        // Smooth hills lead the water, so that no crag dams it up.
        const gx = land.height(p.x + 25, p.z) - land.height(p.x - 25, p.z);
        const gz = land.height(p.x, p.z + 25) - land.height(p.x, p.z - 25);
        const l = Math.hypot(gx, gz) || 1;
        const q = land.downhill(p.x, p.z);
        way = { x: way.x * 0.6 - (gx / l) * 0.5 + q.x * 0.16, z: way.z * 0.6 - (gz / l) * 0.5 + q.z * 0.16 };
        const m = Math.hypot(way.x, way.z) || 1;
        const bend = 5 * Math.sin(s * 0.9 + n);
        p = { x: p.x + (way.x / m) * 22 - (way.z / m) * bend, z: p.z + (way.z / m) * 22 + (way.x / m) * bend };
        points.push(p);
        if (land.ports.some((o) => Math.hypot(p.x - o.quay.x, p.z - o.quay.z) < 620)) break;
        done = land.height(p.x, p.z) < 0.2;
      }
      if (!done || points.length < 20) continue;
      ways.push({ kind: 'stream', points });
      wanted--;
    }
  });
  return ways;
}

const USE_SIZE = 440;
const WAY_SIZE = 1100;
/** Distances from a road or stream are kept up to this many metres. */
export const WAY_REACH = 48;
const smoothTexture = (data: Uint8Array, size: number): DataTexture => {
  const t = new DataTexture(data, size, size, RGBAFormat);
  t.magFilter = t.minFilter = LinearFilter;
  t.needsUpdate = true;
  return t;
};

/** Maps of the whole region for the ground: what it is used for, its tint, and where roads and streams run. */
export function landMaps(land: Land, ways: readonly Way[]): { use: DataTexture; tint: DataTexture; ways: DataTexture } {
  const use = new Uint8Array(USE_SIZE * USE_SIZE * 4);
  const tint = new Uint8Array(USE_SIZE * USE_SIZE * 4);
  for (let j = 0, o = 0; j < USE_SIZE; j++) for (let i = 0; i < USE_SIZE; i++, o += 4) {
    const x = ((i + 0.5) / USE_SIZE - 0.5) * SHORE_SPAN;
    const z = ((j + 0.5) / USE_SIZE - 0.5) * SHORE_SPAN;
    if (land.shoreDistance(x, z) > 60) { tint[o] = tint[o + 1] = tint[o + 2] = 128; continue; }
    const u = landUse(land, x, z);
    use.set([255 * u.farm, 255 * u.wood, 255 * u.town, 255 * u.rock], o);
    tint.set([...u.who.tint.map((c) => c * 128), 255 * u.who.snow], o);
  }
  // Signed distances: between two pixels on either side of a line, the picture passes through zero exactly on the line.
  const near = new Float32Array(WAY_SIZE * WAY_SIZE * 2).fill(WAY_REACH);
  const signed = new Float32Array(WAY_SIZE * WAY_SIZE * 2).fill(WAY_REACH);
  const pixel = SHORE_SPAN / WAY_SIZE;
  const grid = (v: number): number => v / pixel + WAY_SIZE / 2 - 0.5;
  for (const { kind, points } of ways) {
    const layer = kind === 'road' ? 0 : 1;
    for (let k = 1; k < points.length; k++) {
      const [a, b] = [points[k - 1]!, points[k]!];
      const [dx, dz] = [b.x - a.x, b.z - a.z];
      const l2 = dx * dx + dz * dz || 1;
      for (let j = Math.max(0, Math.ceil(grid(Math.min(a.z, b.z) - WAY_REACH))); j <= Math.min(WAY_SIZE - 1, grid(Math.max(a.z, b.z) + WAY_REACH)); j++) {
        for (let i = Math.max(0, Math.ceil(grid(Math.min(a.x, b.x) - WAY_REACH))); i <= Math.min(WAY_SIZE - 1, grid(Math.max(a.x, b.x) + WAY_REACH)); i++) {
          const x = (i + 0.5 - WAY_SIZE / 2) * pixel - a.x;
          const z = (j + 0.5 - WAY_SIZE / 2) * pixel - a.z;
          const t = clamp((x * dx + z * dz) / l2, 0, 1);
          const d = Math.hypot(x - t * dx, z - t * dz);
          const o = (j * WAY_SIZE + i) * 2 + layer;
          if (d >= near[o]!) continue;
          near[o] = d;
          signed[o] = d * (x * dz - z * dx > 0 ? 1 : -1);
        }
      }
    }
  }
  const lines = new Uint8Array(WAY_SIZE * WAY_SIZE * 4);
  for (let p = 0; p < WAY_SIZE * WAY_SIZE; p++) for (const layer of [0, 1]) {
    lines[p * 4 + layer] = Math.round(127.5 + (127.5 * signed[p * 2 + layer]!) / WAY_REACH);
    lines[p * 4 + 2 + layer] = Math.round((255 * near[p * 2 + layer]!) / WAY_REACH);
  }
  return { use: smoothTexture(use, USE_SIZE), tint: smoothTexture(tint, USE_SIZE), ways: smoothTexture(lines, WAY_SIZE) };
}
