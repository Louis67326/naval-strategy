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
  guns?: GunSpec[];
  /** Full load of other weapons and decoys. */
  stores?: Readonly<Stores>;
  /** Quality of the sonar: 1 is a good surface set. Ships without one hear nothing. */
  sonar?: number;
  /** Has a close-in gun that shoots at missiles by itself. */
  closeIn?: boolean;
  submarine?: boolean;
  /** Watertight compartments along the length. */
  compartments: number;
  repairTeams: number;
  /** Pumping rate with everything working, m^3/s. */
  pumps: number;
  /** Seconds for water to cross from one side to the other. Open holds are fast. */
  crossFlood: number;
  flammability: number;
  /** Position of the machinery along the length. */
  engineRoom: number;
}

/** Things a warship carries and uses up. */
export interface Stores {
  missiles: number;
  /** Small missiles that shoot down missiles. */
  interceptors: number;
  torpedoes: number;
  /** Clouds of foil that draw missiles away. */
  chaff: number;
  /** Noisy floats that draw torpedoes away. */
  noisemakers: number;
}
export type StoreKind = keyof Stores;

/** Any ship built to fight, with or without a gun. */
export const armed = (spec: ShipSpec): boolean => spec.guns !== undefined || spec.stores !== undefined;

export interface GunSpec {
  name: string;
  /** Millimetres. */
  calibre: number;
  shellCost: number;
  /** Direction the mount faces at rest: 0 is the bow, PI the stern. */
  facing: number;
  pivot: Vec3;
  barrelLength: number;
  muzzleSpeed: number;
  /** Air drag per metre: 0.5 * rho * Cd * area / mass. */
  drag: number;
  reload: number;
  traverseRate: number;
  elevationRate: number;
  /** Largest angle either side of the facing. */
  maxTraverse: number;
  minElevation: number;
  maxElevation: number;
  /** Standard deviation of each shot, radians. */
  dispersion: number;
}

const DEG = Math.PI / 180;

const gun127 = (x: number, y: number, facing = 0): GunSpec => ({
  name: '127 mm gun', calibre: 127, shellCost: 1500, facing,
  pivot: vec(x, y, 0), barrelLength: 7,
  muzzleSpeed: 800, drag: 7.5e-5, reload: 3,
  traverseRate: 30 * DEG, elevationRate: 20 * DEG,
  maxTraverse: 145 * DEG, minElevation: -12 * DEG, maxElevation: 60 * DEG,
  dispersion: 0.0008,
});
const gun76 = (x: number, y: number, facing = 0): GunSpec => ({
  name: '76 mm gun', calibre: 76, shellCost: 500, facing,
  pivot: vec(x, y, 0), barrelLength: 4.7,
  muzzleSpeed: 900, drag: 1.3e-4, reload: 1,
  traverseRate: 60 * DEG, elevationRate: 35 * DEG,
  maxTraverse: 145 * DEG, minElevation: -12 * DEG, maxElevation: 75 * DEG,
  dispersion: 0.0011,
});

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
  guns: [gun127(50, 9.3), gun76(-40, 15.5, Math.PI)],
  stores: { missiles: 8, interceptors: 16, torpedoes: 6, chaff: 8, noisemakers: 6 }, sonar: 1.1, closeIn: true,
  compartments: 12, repairTeams: 5, pumps: 5, crossFlood: 60, flammability: 1, engineRoom: -15,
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
  compartments: 7, repairTeams: 2, pumps: 3, crossFlood: 15, flammability: 1.2, engineRoom: -65,
};

export const COASTER: ShipSpec = {
  name: 'Coaster',
  length: 90, beam: 15, draft: 5.5, freeboard: 3.5, kg: 4.6,
  bowStart: 0.5, sternBreadth: 0.85,
  maxSpeed: 13 * KNOT, acceleration: 0.14, engineLag: 6,
  maxRudder: 35 * DEG, rudderRate: 7 * DEG,
  turnGain: 0.7, turnLag: 1.1,
  superstructure: [
    { min: vec(-41, 3.5, -6), max: vec(-28, 16, 6) },
    { min: vec(-25, 3.5, -5), max: vec(30, 6, 5) },
  ],
  compartments: 9, repairTeams: 2, pumps: 1.5, crossFlood: 15, flammability: 1, engineRoom: -33,
};

export const TANKER: ShipSpec = {
  name: 'Tanker',
  length: 210, beam: 34, draft: 11, freeboard: 5, kg: 11,
  bowStart: 0.68, sternBreadth: 0.85,
  maxSpeed: 15 * KNOT, acceleration: 0.09, engineLag: 12,
  maxRudder: 35 * DEG, rudderRate: 4 * DEG,
  turnGain: 0.65, turnLag: 1.5,
  superstructure: [{ min: vec(-97, 5, -14), max: vec(-76, 27, 14) }],
  compartments: 10, repairTeams: 2, pumps: 4, crossFlood: 40, flammability: 2, engineRoom: -87,
};

export const CONTAINER_SHIP: ShipSpec = {
  name: 'Container ship',
  length: 260, beam: 36, draft: 12, freeboard: 8, kg: 11.4,
  bowStart: 0.5, sternBreadth: 0.9,
  maxSpeed: 22 * KNOT, acceleration: 0.13, engineLag: 12,
  maxRudder: 35 * DEG, rudderRate: 4 * DEG,
  turnGain: 0.65, turnLag: 1.3,
  superstructure: [
    { min: vec(-86, 8, -16), max: vec(-70, 42, 16) },
    { min: vec(-118, 8, -16), max: vec(-88, 25, 16) },
    { min: vec(-66, 8, -16), max: vec(92, 25, 16) },
  ],
  compartments: 9, repairTeams: 3, pumps: 6, crossFlood: 15, flammability: 1.2, engineRoom: -75,
};

export const PATROL_SHIP: ShipSpec = {
  name: 'Patrol ship',
  length: 80, beam: 13, draft: 3.8, freeboard: 4.7, kg: 3.7,
  bowStart: 0.05, sternBreadth: 0.85,
  maxSpeed: 26 * KNOT, acceleration: 0.34, engineLag: 4,
  maxRudder: 35 * DEG, rudderRate: 10 * DEG,
  turnGain: 0.8, turnLag: 0.8,
  superstructure: [{ min: vec(-18, 4.7, -5), max: vec(14, 15, 5) }],
  guns: [gun76(24, 7.2)],
  stores: { missiles: 0, interceptors: 0, torpedoes: 0, chaff: 4, noisemakers: 3 }, sonar: 0.5,
  compartments: 7, repairTeams: 3, pumps: 1.8, crossFlood: 50, flammability: 1, engineRoom: -12,
};

export const FRIGATE: ShipSpec = {
  name: 'Frigate',
  length: 125, beam: 16, draft: 4.8, freeboard: 5.8, kg: 4.7,
  bowStart: 0, sternBreadth: 0.8,
  maxSpeed: 29 * KNOT, acceleration: 0.34, engineLag: 5,
  maxRudder: 35 * DEG, rudderRate: 9 * DEG,
  turnGain: 0.8, turnLag: 0.8,
  superstructure: [
    { min: vec(-4, 5.8, -6), max: vec(26, 17, 6) },
    { min: vec(-36, 5.8, -6), max: vec(-8, 12, 6) },
  ],
  guns: [gun127(42, 8.6)],
  stores: { missiles: 4, interceptors: 8, torpedoes: 4, chaff: 6, noisemakers: 5 }, sonar: 1, closeIn: true,
  compartments: 10, repairTeams: 4, pumps: 3.5, crossFlood: 60, flammability: 1, engineRoom: -14,
};

export const SUBMARINE: ShipSpec = {
  name: 'Submarine',
  length: 72, beam: 8, draft: 6, freeboard: 1.8, kg: 3.2,
  bowStart: 0.55, sternBreadth: 0.35,
  maxSpeed: 20 * KNOT, acceleration: 0.2, engineLag: 5,
  maxRudder: 35 * DEG, rudderRate: 8 * DEG,
  turnGain: 0.75, turnLag: 0.9,
  superstructure: [{ min: vec(2, 1.8, -1.5), max: vec(13, 7.5, 1.5) }],
  stores: { missiles: 0, interceptors: 0, torpedoes: 10, chaff: 0, noisemakers: 6 }, sonar: 1.4, submarine: true,
  compartments: 8, repairTeams: 3, pumps: 2, crossFlood: 60, flammability: 0.8, engineRoom: -20,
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
