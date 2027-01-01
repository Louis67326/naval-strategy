import type { Port } from './land';

/**
 * Where piers, berths and breakwaters lie, in metres from the quay: `out` to sea and `along` the shore.
 * Every harbour is laid out the same way.
 */
export const PIER_HALF = 12;
/** Piers reach this far out. Beyond it a ship can move sideways freely. */
export const PIER_END = 565;
/** Each pier serves the ships on both sides of it. */
export const PIERS = [55, -165, 275, -385] as const;
const FENDER = 2.5;
const BERTH_OUT = 500;
/** Berth: pier it belongs to, and on which side of it. */
const PLACES = new Map<number, readonly [number, number]>([[0, [0, -1]], [1, [0, 1]], [-1, [1, 1]], [-2, [1, -1]], [2, [2, -1]], [3, [2, 1]], [-3, [3, 1]]]);
export const BERTHS = [...PLACES.keys()];

export interface Spot { out: number; along: number }
/** Middle of a ship tied up at this berth. */
export function berthSpot(n: number, beam: number): Spot & { /** Which side of the pier, seen from ashore. */ side: number; pier: number } {
  const [pier, side] = PLACES.get(n) ?? PLACES.get(0)!;
  return { out: BERTH_OUT, along: PIERS[pier]! + side * (PIER_HALF + FENDER + beam / 2), side, pier };
}
export const toSea = (port: Port, { out, along }: Spot): { x: number; z: number } => ({
  x: port.quay.x + port.seaward.x * out - port.seaward.z * along, z: port.quay.z + port.seaward.z * out + port.seaward.x * along,
});
export function fromSea(port: Port, x: number, z: number): Spot {
  const dx = x - port.quay.x;
  const dz = z - port.quay.z;
  return { out: dx * port.seaward.x + dz * port.seaward.z, along: dz * port.seaward.x - dx * port.seaward.z };
}

/** The two arms of rock that keep the waves out: lines through these points, mirrored for the other side. */
export const BREAKWATER: readonly Spot[] = [{ out: -20, along: 480 }, { out: 95, along: 480 }, { out: 160, along: 455 }];
const ROCK_HALF = 9;
export function onBreakwater(port: Port, x: number, z: number): boolean {
  const { out, along } = fromSea(port, x, z);
  const side = Math.abs(along);
  if (out < 0 || out > 175 || side < 400 || side > 500) return false;
  return BREAKWATER.slice(1).some((b, i) => {
    const a = BREAKWATER[i]!;
    const [dx, dz] = [b.out - a.out, b.along - a.along];
    const t = Math.min(1, Math.max(0, ((out - a.out) * dx + (side - a.along) * dz) / (dx * dx + dz * dz)));
    return Math.hypot(out - a.out - t * dx, side - a.along - t * dz) < ROCK_HALF;
  });
}
