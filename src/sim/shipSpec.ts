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
  superstructure: { min: Vec3; max: Vec3; /** Containers on deck: as high as the ship is full. */ stow?: true }[];
  guns?: GunSpec[];
  /** Full load of other weapons and decoys. */
  stores?: Readonly<Stores>;
  /** Quality of the sonar: 1 is a good surface set. Ships without one hear nothing. */
  sonar?: number;
  /** Has a close-in gun that shoots at missiles by itself. */
  closeIn?: boolean;
  submarine?: boolean;
  /** Share of a hit that armour keeps out, 0..1. Nothing helps against torpedoes. */
  armour?: number;
  /** Noise under water compared with other ships of the kind. */
  quiet?: number;
  /** Reach of the radar compared with other ships of the kind. */
  radar?: number;
  /** Better than the usual interceptors: shields other ships too. */
  shield?: { reach: number; kill: number; reload: number; salvo: number };
  /** Helicopters aboard. They drop the torpedoes this ship carries. */
  helicopters?: number;
  /** Its aircraft are jets, which fire the missiles this ship carries. */
  jets?: boolean;
  /** Its helicopters can carry a boarding party. */
  boarders?: boolean;
  /** Burns missiles and drones out of the air, one at a time and in clear weather only. */
  laser?: boolean;
  /** Can blind radars and seekers. */
  jammer?: boolean;
  /** How large it looks to a radar compared with other ships of its size. */
  stealth?: number;
  /** Hears mines in time, and can lift them. */
  mineSonar?: boolean;
  /** What a ship built to help others does. */
  work?: 'tow' | 'salvage' | 'supply' | 'fish' | 'carry' | 'fight' | 'survey' | 'mend' | 'dredge';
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
  /** Very fast missiles for short ranges. */
  supersonic: number;
  /** Slow missiles that reach across the map. */
  cruise: number;
  /** Small unmanned aircraft, to look or to strike. */
  drones: number;
  /** Large guided torpedoes. */
  heavy: number;
  /** Small torpedoes that stop torpedoes. */
  hardkill: number;
  /** Patterns of depth charges, thrown by rocket. */
  charges: number;
  mines: number;
  /** Floats that make a smoke screen. */
  smoke: number;
}
export type StoreKind = keyof Stores;
/** A full list of stores from the few that a ship does carry. */
export const load = (some: Partial<Stores>): Stores => ({
  missiles: 0, interceptors: 0, torpedoes: 0, chaff: 0, noisemakers: 0, supersonic: 0, cruise: 0, drones: 0, heavy: 0, hardkill: 0, charges: 0, mines: 0, smoke: 0, ...some,
});
/** What a ship attacks others with. */
export const STRIKES = ['missiles', 'supersonic', 'cruise', 'drones', 'torpedoes', 'heavy', 'charges'] as const;
export type Strike = (typeof STRIKES)[number];

/** Any ship built to fight, with or without a gun. */
export const armed = (spec: ShipSpec): boolean => spec.guns !== undefined || spec.stores !== undefined;

export interface GunSpec {
  name: string;
  /** Millimetres. */
  calibre: number;
  /** Shells in each salvo. */
  barrels: number;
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
  /** Does not open fire further off than this, metres. */
  reach?: number;
  /** Also shoots at drones and missiles by itself. */
  flak?: boolean;
  /** Driven by the ship's engine, and silent when that is badly damaged. */
  rail?: boolean;
}

export const DEG = Math.PI / 180;

export const gun127 = (x: number, y: number, facing = 0): GunSpec => ({
  name: '127 mm gun', calibre: 127, barrels: 1, shellCost: 1500, facing,
  pivot: vec(x, y, 0), barrelLength: 7,
  muzzleSpeed: 800, drag: 7.5e-5, reload: 3,
  traverseRate: 30 * DEG, elevationRate: 20 * DEG,
  maxTraverse: 145 * DEG, minElevation: -12 * DEG, maxElevation: 60 * DEG,
  dispersion: 0.0008,
});
export const gun76 = (x: number, y: number, facing = 0): GunSpec => ({
  name: '76 mm gun', calibre: 76, barrels: 1, shellCost: 500, facing,
  pivot: vec(x, y, 0), barrelLength: 4.7,
  muzzleSpeed: 900, drag: 1.3e-4, reload: 1,
  traverseRate: 60 * DEG, elevationRate: 35 * DEG,
  maxTraverse: 145 * DEG, minElevation: -12 * DEG, maxElevation: 75 * DEG,
  dispersion: 0.0011,
});

const gun406 = (x: number, y: number, facing = 0): GunSpec => ({
  name: '406 mm guns', calibre: 406, barrels: 3, shellCost: 6000, facing,
  pivot: vec(x, y, 0), barrelLength: 17,
  muzzleSpeed: 780, drag: 1.6e-5, reload: 20,
  traverseRate: 5 * DEG, elevationRate: 10 * DEG,
  maxTraverse: 145 * DEG, minElevation: -4 * DEG, maxElevation: 45 * DEG,
  dispersion: 0.0022,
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
  stores: load({ missiles: 8, interceptors: 16, torpedoes: 6, chaff: 8, noisemakers: 6 }), sonar: 1.1, closeIn: true,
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
    { min: vec(-56, 6, -12), max: vec(62, 15, 12), stow: true },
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
    { min: vec(-118, 8, -16), max: vec(-88, 25, 16), stow: true },
    { min: vec(-66, 8, -16), max: vec(92, 25, 16), stow: true },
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
  stores: load({ chaff: 4, noisemakers: 3 }), sonar: 0.5,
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
  stores: load({ missiles: 4, interceptors: 8, torpedoes: 4, chaff: 6, noisemakers: 5 }), sonar: 1, closeIn: true,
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
  stores: load({ torpedoes: 10, noisemakers: 6 }), sonar: 1.4, submarine: true,
  compartments: 8, repairTeams: 3, pumps: 2, crossFlood: 60, flammability: 0.8, engineRoom: -20,
};

// ---- Cargo ships added with milestone 10 ----------------------------------------

export const FEEDER: ShipSpec = {
  name: 'Feeder',
  length: 118, beam: 19, draft: 6.5, freeboard: 4.5, kg: 5.9,
  bowStart: 0.5, sternBreadth: 0.88,
  maxSpeed: 18 * KNOT, acceleration: 0.16, engineLag: 7,
  maxRudder: 35 * DEG, rudderRate: 7 * DEG,
  turnGain: 0.7, turnLag: 1.1,
  superstructure: [
    { min: vec(-54, 4.5, -8), max: vec(-41, 21, 8) },
    { min: vec(-38, 4.5, -8), max: vec(40, 12, 8), stow: true },
  ],
  compartments: 9, repairTeams: 2, pumps: 2, crossFlood: 15, flammability: 1.1, engineRoom: -45,
};

export const BULK_CARRIER: ShipSpec = {
  name: 'Bulk carrier',
  length: 200, beam: 32, draft: 12, freeboard: 6, kg: 10,
  bowStart: 0.68, sternBreadth: 0.85,
  maxSpeed: 14 * KNOT, acceleration: 0.08, engineLag: 12,
  maxRudder: 35 * DEG, rudderRate: 4 * DEG,
  turnGain: 0.65, turnLag: 1.5,
  superstructure: [
    { min: vec(-93, 6, -13), max: vec(-76, 27, 13) },
    { min: vec(-70, 6, -9), max: vec(80, 9, 9) },
  ],
  compartments: 11, repairTeams: 2, pumps: 3.5, crossFlood: 15, flammability: 0.9, engineRoom: -83,
};

export const REEFER: ShipSpec = {
  name: 'Refrigerated ship',
  length: 150, beam: 22, draft: 8, freeboard: 6, kg: 7.1,
  bowStart: 0.3, sternBreadth: 0.85,
  maxSpeed: 21 * KNOT, acceleration: 0.16, engineLag: 8,
  maxRudder: 35 * DEG, rudderRate: 6 * DEG,
  turnGain: 0.68, turnLag: 1.1,
  superstructure: [
    { min: vec(-60, 6, -10), max: vec(-42, 24, 10) },
    { min: vec(-38, 6, -8), max: vec(48, 9, 8) },
  ],
  compartments: 9, repairTeams: 2, pumps: 2.5, crossFlood: 20, flammability: 1, engineRoom: -50,
};

export const CAR_CARRIER: ShipSpec = {
  name: 'Car carrier',
  length: 190, beam: 32, draft: 9, freeboard: 11, kg: 10.2,
  bowStart: 0.5, sternBreadth: 0.95,
  maxSpeed: 20 * KNOT, acceleration: 0.14, engineLag: 9,
  maxRudder: 35 * DEG, rudderRate: 5 * DEG,
  turnGain: 0.65, turnLag: 1.2,
  superstructure: [
    { min: vec(-93, 11, -15.5), max: vec(66, 25, 15.5) },
    { min: vec(52, 25, -14), max: vec(64, 29, 14) },
  ],
  compartments: 9, repairTeams: 2, pumps: 3.5, crossFlood: 10, flammability: 1.6, engineRoom: -72,
};

export const GAS_CARRIER: ShipSpec = {
  name: 'Gas carrier',
  length: 240, beam: 40, draft: 11, freeboard: 8, kg: 12.6,
  bowStart: 0.55, sternBreadth: 0.85,
  maxSpeed: 19 * KNOT, acceleration: 0.11, engineLag: 10,
  maxRudder: 35 * DEG, rudderRate: 4 * DEG,
  turnGain: 0.65, turnLag: 1.3,
  superstructure: [
    { min: vec(-111, 8, -16), max: vec(-88, 34, 16) },
    { min: vec(-78, 8, -15), max: vec(82, 24, 15) },
  ],
  compartments: 10, repairTeams: 3, pumps: 5, crossFlood: 30, flammability: 2.4, engineRoom: -99,
};

export const SUPERTANKER: ShipSpec = {
  name: 'Supertanker',
  length: 330, beam: 58, draft: 16, freeboard: 8.5, kg: 16,
  bowStart: 0.75, sternBreadth: 0.85,
  maxSpeed: 14 * KNOT, acceleration: 0.065, engineLag: 15,
  maxRudder: 35 * DEG, rudderRate: 3 * DEG,
  turnGain: 0.65, turnLag: 1.7,
  superstructure: [{ min: vec(-153, 8.5, -25), max: vec(-128, 40, 25) }],
  compartments: 11, repairTeams: 3, pumps: 9, crossFlood: 50, flammability: 2, engineRoom: -140,
};

export const GIANT: ShipSpec = {
  name: 'Giant container ship',
  length: 366, beam: 51, draft: 15, freeboard: 13, kg: 14.2,
  bowStart: 0.5, sternBreadth: 0.92,
  maxSpeed: 23 * KNOT, acceleration: 0.11, engineLag: 14,
  maxRudder: 35 * DEG, rudderRate: 3 * DEG,
  turnGain: 0.6, turnLag: 1.6,
  superstructure: [
    { min: vec(58, 13, -24), max: vec(74, 58, 24) },
    { min: vec(-122, 13, -23), max: vec(-106, 46, 23) },
    { min: vec(-172, 13, -23), max: vec(-124, 34, 23), stow: true },
    { min: vec(-103, 13, -24), max: vec(55, 36, 24), stow: true },
    { min: vec(77, 13, -20), max: vec(140, 30, 20), stow: true },
  ],
  compartments: 12, repairTeams: 4, pumps: 10, crossFlood: 15, flammability: 1.2, engineRoom: -112,
};

// ---- Support ships ----------------------------------------------------------------

export const TUG: ShipSpec = {
  name: 'Tug',
  length: 40, beam: 12, draft: 4.2, freeboard: 3.2, kg: 3.4,
  bowStart: 0.3, sternBreadth: 0.85,
  maxSpeed: 14 * KNOT, acceleration: 0.25, engineLag: 3,
  maxRudder: 40 * DEG, rudderRate: 14 * DEG,
  turnGain: 0.8, turnLag: 0.8,
  superstructure: [{ min: vec(-4, 3.2, -3.8), max: vec(11, 12, 3.8) }],
  work: 'tow',
  compartments: 8, repairTeams: 2, pumps: 2, crossFlood: 20, flammability: 0.9, engineRoom: -5,
};

export const SALVAGE_SHIP: ShipSpec = {
  name: 'Salvage ship',
  length: 80, beam: 18, draft: 5.5, freeboard: 4, kg: 5.4,
  bowStart: 0.4, sternBreadth: 0.95,
  maxSpeed: 15 * KNOT, acceleration: 0.18, engineLag: 5,
  maxRudder: 35 * DEG, rudderRate: 9 * DEG,
  turnGain: 0.75, turnLag: 1,
  superstructure: [
    { min: vec(8, 4, -7.5), max: vec(28, 19, 7.5) },
    { min: vec(-12, 4, 3), max: vec(-4, 16, 8.5) },
  ],
  work: 'salvage',
  compartments: 8, repairTeams: 3, pumps: 3, crossFlood: 20, flammability: 0.9, engineRoom: -5,
};

export const SUPPLY_SHIP: ShipSpec = {
  name: 'Supply ship',
  length: 200, beam: 27, draft: 10, freeboard: 7, kg: 8.3,
  bowStart: 0.3, sternBreadth: 0.85,
  maxSpeed: 22 * KNOT, acceleration: 0.16, engineLag: 8,
  maxRudder: 35 * DEG, rudderRate: 6 * DEG,
  turnGain: 0.68, turnLag: 1.1,
  superstructure: [
    { min: vec(-70, 7, -11), max: vec(-46, 27, 11) },
    { min: vec(38, 7, -9), max: vec(52, 20, 9) },
    { min: vec(-42, 7, -4), max: vec(34, 12, 4) },
  ],
  work: 'supply',
  compartments: 11, repairTeams: 5, pumps: 5, crossFlood: 30, flammability: 1.4, engineRoom: -58,
};

// ---- Warships -----------------------------------------------------------------------

export const MISSILE_BOAT: ShipSpec = {
  name: 'Missile boat',
  length: 56, beam: 9.5, draft: 2.6, freeboard: 3.4, kg: 2.5,
  bowStart: 0, sternBreadth: 0.9,
  maxSpeed: 38 * KNOT, acceleration: 0.5, engineLag: 3,
  maxRudder: 30 * DEG, rudderRate: 12 * DEG,
  turnGain: 0.7, turnLag: 0.8,
  superstructure: [{ min: vec(-4, 3.4, -3.3), max: vec(11, 10.5, 3.3) }],
  guns: [gun76(16.5, 5.3)],
  stores: load({ missiles: 4, chaff: 4 }),
  compartments: 7, repairTeams: 2, pumps: 1, crossFlood: 40, flammability: 1.3, engineRoom: -12,
};

export const CORVETTE: ShipSpec = {
  name: 'Corvette',
  length: 95, beam: 13.5, draft: 4, freeboard: 5, kg: 3.9,
  bowStart: 0, sternBreadth: 0.82,
  maxSpeed: 30 * KNOT, acceleration: 0.36, engineLag: 4,
  maxRudder: 35 * DEG, rudderRate: 10 * DEG,
  turnGain: 0.8, turnLag: 0.8,
  superstructure: [
    { min: vec(-4, 5, -5), max: vec(19, 14, 5) },
    { min: vec(-22, 5, -4.5), max: vec(-6, 10, 4.5) },
  ],
  guns: [gun76(30, 7.4)],
  stores: load({ torpedoes: 8, chaff: 4, noisemakers: 8 }), sonar: 1.25,
  compartments: 9, repairTeams: 3, pumps: 2.5, crossFlood: 50, flammability: 1, engineRoom: -14,
};

export const CRUISER: ShipSpec = {
  name: 'Cruiser',
  length: 185, beam: 22, draft: 7, freeboard: 7.5, kg: 6.5,
  bowStart: 0, sternBreadth: 0.78,
  maxSpeed: 32 * KNOT, acceleration: 0.33, engineLag: 6,
  maxRudder: 35 * DEG, rudderRate: 8 * DEG,
  turnGain: 0.78, turnLag: 0.85,
  superstructure: [
    { min: vec(6, 7.5, -8.5), max: vec(38, 26, 8.5) },
    { min: vec(-48, 7.5, -7.5), max: vec(-2, 17, 7.5) },
  ],
  guns: [gun127(66, 10.4), gun127(-61, 13, Math.PI)],
  stores: load({ missiles: 16, interceptors: 48, torpedoes: 6, chaff: 12, noisemakers: 8 }), sonar: 1.1, closeIn: true, radar: 1.25,
  shield: { reach: 9500, kill: 0.62, reload: 1.2, salvo: 2 },
  compartments: 12, repairTeams: 6, pumps: 7, crossFlood: 60, flammability: 1, engineRoom: -20,
};

export const HELICOPTER_CARRIER: ShipSpec = {
  name: 'Helicopter carrier',
  length: 200, beam: 32, draft: 7.5, freeboard: 13, kg: 10,
  bowStart: 0.25, sternBreadth: 0.9,
  maxSpeed: 28 * KNOT, acceleration: 0.22, engineLag: 7,
  maxRudder: 35 * DEG, rudderRate: 7 * DEG,
  turnGain: 0.72, turnLag: 1,
  superstructure: [{ min: vec(-22, 13, 8), max: vec(26, 31, 15) }],
  stores: load({ interceptors: 12, torpedoes: 16, chaff: 8, noisemakers: 8 }), sonar: 0.8, closeIn: true, radar: 1.25, helicopters: 4,
  compartments: 11, repairTeams: 6, pumps: 7, crossFlood: 50, flammability: 1.3, engineRoom: -20,
};

export const SMALL_SUBMARINE: ShipSpec = {
  name: 'Small submarine',
  length: 46, beam: 6, draft: 4.6, freeboard: 1.5, kg: 2.4,
  bowStart: 0.55, sternBreadth: 0.35,
  maxSpeed: 16 * KNOT, acceleration: 0.2, engineLag: 4,
  maxRudder: 35 * DEG, rudderRate: 9 * DEG,
  turnGain: 0.78, turnLag: 0.9,
  superstructure: [{ min: vec(0, 1.5, -1.2), max: vec(8, 5.6, 1.2) }],
  stores: load({ torpedoes: 4, noisemakers: 3 }), sonar: 1.15, submarine: true, quiet: 0.45,
  compartments: 8, repairTeams: 2, pumps: 1.2, crossFlood: 60, flammability: 0.8, engineRoom: -12,
};

export const BATTLESHIP: ShipSpec = {
  name: 'Battleship',
  length: 260, beam: 34, draft: 10.5, freeboard: 8, kg: 9.8,
  bowStart: 0, sternBreadth: 0.7,
  maxSpeed: 28 * KNOT, acceleration: 0.22, engineLag: 9,
  maxRudder: 35 * DEG, rudderRate: 6 * DEG,
  turnGain: 0.72, turnLag: 1,
  superstructure: [
    { min: vec(-34, 8, -11), max: vec(30, 21, 11) },
    { min: vec(4, 21, -6), max: vec(24, 40, 6) },
  ],
  guns: [gun406(70, 12), gun406(45, 17.5), gun406(-58, 12, Math.PI)],
  stores: load({ chaff: 8 }), closeIn: true, armour: 0.8,
  compartments: 12, repairTeams: 7, pumps: 9, crossFlood: 60, flammability: 0.7, engineRoom: -10,
};

/** Half-breadth of the hull at the waterline, at x metres from amidships. */
export function halfBreadth(spec: ShipSpec, x: number): number {
  const s = clamp(x / (spec.length / 2), -1, 1);
  let f = 1;
  if (s > spec.bowStart) f = 1 - ((s - spec.bowStart) / (1 - spec.bowStart)) ** 2;
  else if (s < -0.4) f = 1 - (1 - spec.sternBreadth) * ((-0.4 - s) / 0.6) ** 2;
  return (spec.beam / 2) * f;
}

/** Whether a design-space point lies inside the ship's solid shape. `laden` is the share of its hold that is full. */
export function insideShip(spec: ShipSpec, p: Vec3, laden = 1): boolean {
  if (Math.abs(p.x) <= spec.length / 2 && p.y >= -spec.draft && p.y <= spec.freeboard
    && Math.abs(p.z) <= halfBreadth(spec, p.x)) return true;
  return spec.superstructure.some(({ min, max, stow }) =>
    p.x >= min.x && p.x <= max.x && p.y >= min.y && p.y <= (stow ? min.y + (max.y - min.y) * laden : max.y) && p.z >= min.z && p.z <= max.z);
}
