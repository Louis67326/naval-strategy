import { KNOT, clamp, vec, type Vec3 } from './math';

/**
 * Design data for a class of ship.
 * Positions are in "design space": origin amidships on the design waterline,
 * +X to the bow, +Y up, +Z to starboard.
 */
export interface ShipSpec {
  name: string;
  length: number;
  beam: number;
  draft: number;
  /** Deck height above the waterline. */
  freeboard: number;
  /** Centre of gravity above the keel. */
  kg: number;
  /** 0..1 along the half-length, where the bow starts to narrow. */
  bowStart: number;
  /** Transom breadth as a fraction of beam. */
  sternBreadth: number;
  maxSpeed: number;
  /** Full-power acceleration from rest, m/s^2. */
  acceleration: number;
  /** Seconds for the engine to go from stop to full. */
  engineLag: number;
  maxRudder: number;
  rudderRate: number;
  /** Nomoto steering: turn gain and lag, both dimensionless. */
  turnGain: number;
  turnLag: number;
  /** Solid blocks above deck, used for shell hits. */
  superstructure: { min: Vec3; max: Vec3 }[];
  gun?: GunSpec;
}

export interface GunSpec {
  pivot: Vec3;
  barrelLength: number;
  muzzleSpeed: number;
  /** Air drag per metre: 0.5 * rho * Cd * area / mass. */
  drag: number;
  reload: number;
  traverseRate: number;
  elevationRate: number;
  /** Largest angle either side of the bow. */
  maxTraverse: number;
  minElevation: number;
  maxElevation: number;
  /** Standard deviation of each shot, radians. */
  dispersion: number;
}

const DEG = Math.PI / 180;

export const WARSHIP: ShipSpec = {
  name: 'Destroyer',
  length: 150, beam: 19, draft: 5.5, freeboard: 6.5, kg: 5.6,
  bowStart: 0.0, sternBreadth: 0.78,
  maxSpeed: 32 * KNOT, acceleration: 0.35, engineLag: 5,
  maxRudder: 35 * DEG, rudderRate: 9 * DEG,
  turnGain: 0.8, turnLag: 0.8,
  superstructure: [
    { min: vec(-8, 6.5, -7), max: vec(30, 19, 7) },
    { min: vec(-45, 6.5, -6), max: vec(-14, 14, 6) },
  ],
  gun: {
    pivot: vec(50, 9.3, 0), barrelLength: 7,
    muzzleSpeed: 800, drag: 7.5e-5, reload: 3,
    traverseRate: 30 * DEG, elevationRate: 20 * DEG,
    maxTraverse: 145 * DEG, minElevation: -12 * DEG, maxElevation: 60 * DEG,
    dispersion: 0.0008,
  },
};

export const CARGO_SHIP: ShipSpec = {
  name: 'Freighter',
  length: 180, beam: 28, draft: 9, freeboard: 6, kg: 9.3,
  bowStart: 0.55, sternBreadth: 0.85,
  maxSpeed: 16 * KNOT, acceleration: 0.12, engineLag: 10,
  maxRudder: 35 * DEG, rudderRate: 5 * DEG,
  turnGain: 0.65, turnLag: 1.3,
  superstructure: [
    { min: vec(-80, 6, -12), max: vec(-62, 27, 12) },
    { min: vec(-56, 6, -12), max: vec(62, 15, 12) },
  ],
};

/** Half-breadth of the hull at the waterline, at x metres from amidships. */
export function halfBreadth(spec: ShipSpec, x: number): number {
  const s = clamp(x / (spec.length / 2), -1, 1);
  let f = 1;
  if (s > spec.bowStart) f = 1 - ((s - spec.bowStart) / (1 - spec.bowStart)) ** 2;
  else if (s < -0.4) f = 1 - (1 - spec.sternBreadth) * ((-0.4 - s) / 0.6) ** 2;
  return (spec.beam / 2) * f;
}

/** Whether a design-space point lies inside the ship's solid shape. */
export function insideShip(spec: ShipSpec, p: Vec3): boolean {
  if (Math.abs(p.x) <= spec.length / 2 && p.y >= -spec.draft && p.y <= spec.freeboard
    && Math.abs(p.z) <= halfBreadth(spec, p.x)) return true;
  return spec.superstructure.some(({ min, max }) =>
    p.x >= min.x && p.x <= max.x && p.y >= min.y && p.y <= max.y && p.z >= min.z && p.z <= max.z);
}
