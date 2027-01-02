import { BufferGeometry } from 'three';
import { Builder, type Slot } from './builder';
import { CONTAINER } from './material';

/** All the containers a kind of ship can have on deck, in the order in which they are loaded. */
export interface DeckCargo {
  count: number;
  /** Every one of them. Ships draw the first part of this. */
  whole: BufferGeometry;
  /** Corners to draw for the first n containers. */
  corners: number[];
  /** Height of the highest of the first n. */
  tops: number[];
  /** Shapes given back by ships that are gone. */
  spare: BufferGeometry[];
}

const HEIGHT = 2.55;

/** Always from the bottom up, so that none hangs in the air, and some bays before others, as in real harbours. */
export function loadingOrder(slots: readonly Slot[]): Slot[] {
  const bays = [...new Set(slots.map((s) => s.x))].sort((a, b) => a - b);
  // The golden ratio spreads each next bay as far as it can from the others, so the ship stays level.
  const turn = new Map(bays.map((x, i) => [x, (i * 0.618034) % 1]));
  const floors = new Map(bays.map((x) => [x, Math.min(...slots.filter((s) => s.x === x).map((s) => s.y))]));
  const when = (s: Slot): number => Math.round((s.y - floors.get(s.x)!) / 2.65) + 1.7 * turn.get(s.x)! + Math.abs(s.z) * 0.012;
  return [...slots].sort((a, b) => when(a) - when(b) || a.z - b.z);
}

export function deckCargo(slots: readonly Slot[]): DeckCargo | null {
  if (!slots.length) return null;
  const b = new Builder(false);
  const corners = [0];
  const tops = [0];
  for (const s of loadingOrder(slots)) {
    b.of(CONTAINER, () => b.box(s.x, s.y, s.z, 12.2, HEIGHT, 2.45, s.color));
    if (s.cooled) b.box(s.x - 6.15, s.y + 0.25, s.z, 0.14, 1.9, 1.9, 0x4a5256).box(s.x - 6.24, s.y + 1.1, s.z, 0.08, 0.8, 0.8, 0x23282b);
    corners.push(b.triangles * 3);
    tops.push(Math.max(tops.at(-1)!, s.y + HEIGHT));
  }
  return { count: slots.length, whole: b.geometry(), corners, tops, spare: [] };
}

/** How many containers stand on deck when this share of the hold is taken. */
export const containersFor = (count: number, share: number): number => (share <= 0 ? 0 : Math.max(1, Math.min(count, Math.round(share * count))));

/** A shape of its own for one ship, which shares everything but how much of it is drawn. */
export function deckOf(cargo: DeckCargo): BufferGeometry {
  const spare = cargo.spare.pop();
  if (spare) return spare;
  const g = new BufferGeometry();
  for (const [name, a] of Object.entries(cargo.whole.attributes)) g.setAttribute(name, a);
  g.boundingSphere = cargo.whole.boundingSphere ?? (cargo.whole.computeBoundingSphere(), cargo.whole.boundingSphere);
  return g;
}
