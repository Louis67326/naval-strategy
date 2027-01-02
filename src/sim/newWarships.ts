import { KNOT, vec } from './math';
import { DEG, gun127, gun76, load, type GunSpec, type ShipSpec } from './shipSpec';

/** The warships of milestone 15, each built round a weapon of its own. */

/** Two quick barrels against boats, drones and, at a pinch, missiles. Too light to trouble a large ship, and short of range. */
const autocannon = (x: number, y: number, facing = 0, z = 0): GunSpec => ({
  name: '35 mm autocannon', calibre: 35, barrels: 2, shellCost: 40, facing,
  pivot: vec(x, y, z), barrelLength: 2.9,
  muzzleSpeed: 1050, drag: 2.4e-4, reload: 0.3,
  traverseRate: 100 * DEG, elevationRate: 70 * DEG,
  maxTraverse: 150 * DEG, minElevation: -12 * DEG, maxElevation: 80 * DEG,
  dispersion: 0.0024, reach: 2600, flak: true,
});
/** Eight rockets at once, which come down all over the place. */
const rockets = (x: number, y: number, facing = 0): GunSpec => ({
  name: 'Rocket battery', calibre: 160, barrels: 8, shellCost: 1200, facing,
  pivot: vec(x, y, 0), barrelLength: 3.4,
  muzzleSpeed: 380, drag: 2.5e-5, reload: 16,
  traverseRate: 25 * DEG, elevationRate: 15 * DEG,
  maxTraverse: 140 * DEG, minElevation: -2 * DEG, maxElevation: 55 * DEG,
  dispersion: 0.011, reach: 7000,
});
/** Counts as a heavy gun when it meets armour. */
const railgun = (x: number, y: number): GunSpec => ({
  name: 'Railgun', calibre: 210, barrels: 1, shellCost: 9000, facing: 0,
  pivot: vec(x, y, 0), barrelLength: 11,
  muzzleSpeed: 2300, drag: 1.2e-5, reload: 14,
  traverseRate: 14 * DEG, elevationRate: 12 * DEG,
  maxTraverse: 145 * DEG, minElevation: -8 * DEG, maxElevation: 30 * DEG,
  dispersion: 0.0005, reach: 13_000, rail: true,
});

export const GUNBOAT: ShipSpec = {
  name: 'Gunboat',
  length: 48, beam: 8.8, draft: 2.4, freeboard: 3, kg: 2.35,
  bowStart: 0, sternBreadth: 0.9,
  maxSpeed: 30 * KNOT, acceleration: 0.42, engineLag: 3,
  maxRudder: 32 * DEG, rudderRate: 12 * DEG,
  turnGain: 0.75, turnLag: 0.8,
  superstructure: [{ min: vec(-6, 3, -3), max: vec(8, 9.5, 3) }],
  guns: [autocannon(14, 4.6), autocannon(-13, 4.6, Math.PI)],
  stores: load({ chaff: 2 }),
  compartments: 7, repairTeams: 2, pumps: 0.9, crossFlood: 40, flammability: 1.2, engineRoom: -9,
};

export const TORPEDO_BOAT: ShipSpec = {
  name: 'Torpedo boat',
  length: 42, beam: 8, draft: 2.1, freeboard: 2.9, kg: 2.24,
  bowStart: 0, sternBreadth: 0.92,
  maxSpeed: 40 * KNOT, acceleration: 0.6, engineLag: 2.5,
  maxRudder: 22.6 * DEG, rudderRate: 13 * DEG,
  turnGain: 0.68, turnLag: 0.8,
  superstructure: [{ min: vec(-5, 2.9, -2.6), max: vec(6, 8.5, 2.6) }],
  guns: [autocannon(-10.5, 4.3, Math.PI)],
  stores: load({ heavy: 4, chaff: 3, smoke: 2 }),
  compartments: 7, repairTeams: 1, pumps: 0.8, crossFlood: 40, flammability: 1.4, engineRoom: -9,
};

export const ROCKET_SHIP: ShipSpec = {
  name: 'Rocket ship',
  length: 88, beam: 14, draft: 4, freeboard: 4.8, kg: 4,
  bowStart: 0.05, sternBreadth: 0.88,
  maxSpeed: 27 * KNOT, acceleration: 0.3, engineLag: 4,
  maxRudder: 35 * DEG, rudderRate: 10 * DEG,
  turnGain: 0.78, turnLag: 0.85,
  superstructure: [{ min: vec(-3, 4.8, -5), max: vec(6, 15, 5) }, { min: vec(-14, 4.8, -5), max: vec(-3, 8.7, 5) }],
  guns: [rockets(23, 7), rockets(-26, 7, Math.PI), autocannon(-9, 10.4, Math.PI)],
  stores: load({ chaff: 5, noisemakers: 3 }),
  compartments: 8, repairTeams: 3, pumps: 2, crossFlood: 50, flammability: 1.6, engineRoom: -10,
};

export const STEALTH_CORVETTE: ShipSpec = {
  name: 'Stealth corvette',
  length: 84, beam: 13.5, draft: 3.8, freeboard: 5.2, kg: 3.9,
  bowStart: 0, sternBreadth: 0.85,
  maxSpeed: 34 * KNOT, acceleration: 0.4, engineLag: 4,
  maxRudder: 35 * DEG, rudderRate: 10 * DEG,
  turnGain: 0.78, turnLag: 0.8,
  superstructure: [{ min: vec(-22, 5.2, -4.6), max: vec(16, 13, 4.6) }],
  guns: [gun76(25, 7.7)],
  stores: load({ supersonic: 8, chaff: 6, noisemakers: 3, smoke: 3 }), jammer: true, stealth: 0.4,
  compartments: 8, repairTeams: 3, pumps: 2, crossFlood: 50, flammability: 1, engineRoom: -12,
};

export const SUBMARINE_HUNTER: ShipSpec = {
  name: 'Submarine hunter',
  length: 130, beam: 16.5, draft: 5, freeboard: 6, kg: 4.9,
  bowStart: 0, sternBreadth: 0.82,
  maxSpeed: 29 * KNOT, acceleration: 0.34, engineLag: 5,
  maxRudder: 35 * DEG, rudderRate: 9 * DEG,
  turnGain: 0.8, turnLag: 0.8,
  superstructure: [
    { min: vec(0, 6, -6), max: vec(28, 17, 6) },
    { min: vec(-34, 6, -6.5), max: vec(-4, 13.5, 6.5) },
  ],
  guns: [gun76(46, 8.7)],
  stores: load({ charges: 20, torpedoes: 6, hardkill: 6, chaff: 6, noisemakers: 8 }), sonar: 1.5, closeIn: true, helicopters: 1, boarders: true,
  compartments: 10, repairTeams: 4, pumps: 3.5, crossFlood: 60, flammability: 1, engineRoom: -14,
};

export const MINELAYER: ShipSpec = {
  name: 'Minelayer',
  length: 98, beam: 15, draft: 4.3, freeboard: 5, kg: 4.3,
  bowStart: 0.1, sternBreadth: 0.92,
  maxSpeed: 22 * KNOT, acceleration: 0.24, engineLag: 5,
  maxRudder: 35 * DEG, rudderRate: 9 * DEG,
  turnGain: 0.78, turnLag: 0.9,
  superstructure: [{ min: vec(-4, 5, -5.5), max: vec(22, 16, 5.5) }],
  guns: [gun76(33, 7.5)],
  stores: load({ mines: 30, chaff: 4, noisemakers: 3, smoke: 4 }), sonar: 0.4,
  compartments: 9, repairTeams: 3, pumps: 2.3, crossFlood: 50, flammability: 1.2, engineRoom: -8,
};

export const MINEHUNTER: ShipSpec = {
  name: 'Minehunter',
  length: 54, beam: 10.5, draft: 2.9, freeboard: 3.6, kg: 2.95,
  bowStart: 0.15, sternBreadth: 0.9,
  maxSpeed: 17 * KNOT, acceleration: 0.24, engineLag: 3,
  maxRudder: 38 * DEG, rudderRate: 13 * DEG,
  turnGain: 0.8, turnLag: 0.8,
  superstructure: [{ min: vec(-4, 3.6, -4), max: vec(13, 12, 4) }],
  guns: [autocannon(18.5, 5.4)],
  stores: load({ chaff: 2, noisemakers: 2 }), sonar: 0.6, mineSonar: true,
  compartments: 7, repairTeams: 3, pumps: 1.3, crossFlood: 40, flammability: 0.9, engineRoom: -8,
};

export const AIR_DEFENCE: ShipSpec = {
  name: 'Air defence destroyer',
  length: 152, beam: 20, draft: 6, freeboard: 6.8, kg: 5.95,
  bowStart: 0, sternBreadth: 0.8,
  maxSpeed: 31 * KNOT, acceleration: 0.34, engineLag: 5,
  maxRudder: 35 * DEG, rudderRate: 9 * DEG,
  turnGain: 0.8, turnLag: 0.8,
  superstructure: [
    { min: vec(0, 6.8, -7.5), max: vec(30, 21, 7.5) },
    { min: vec(-42, 6.8, -6.5), max: vec(-6, 14.5, 6.5) },
  ],
  guns: [gun127(52, 9.8)],
  stores: load({ interceptors: 36, hardkill: 6, chaff: 10, noisemakers: 6 }), sonar: 0.8, closeIn: true, laser: true, radar: 1.3,
  shield: { reach: 8500, kill: 0.55, reload: 1.8, salvo: 1 },
  compartments: 12, repairTeams: 5, pumps: 5.5, crossFlood: 60, flammability: 1, engineRoom: -16,
};

export const RAILGUN_CRUISER: ShipSpec = {
  name: 'Railgun cruiser',
  length: 172, beam: 21, draft: 6.5, freeboard: 7, kg: 6.2,
  bowStart: 0, sternBreadth: 0.8,
  maxSpeed: 31 * KNOT, acceleration: 0.32, engineLag: 6,
  maxRudder: 35 * DEG, rudderRate: 8 * DEG,
  turnGain: 0.78, turnLag: 0.85,
  superstructure: [
    { min: vec(-6, 7, -7.5), max: vec(28, 22, 7.5) },
    { min: vec(-52, 7, -7), max: vec(-12, 15.5, 7) },
  ],
  guns: [railgun(54, 11), gun76(-46, 17, Math.PI)],
  stores: load({ interceptors: 12, drones: 4, chaff: 8, noisemakers: 6 }), sonar: 0.9, closeIn: true, armour: 0.2, radar: 1.2,
  compartments: 12, repairTeams: 5, pumps: 6.5, crossFlood: 60, flammability: 1, engineRoom: -20,
};

export const ARSENAL_SHIP: ShipSpec = {
  name: 'Arsenal ship',
  length: 180, beam: 25, draft: 7.5, freeboard: 6, kg: 7.4,
  bowStart: 0.15, sternBreadth: 0.88,
  maxSpeed: 23 * KNOT, acceleration: 0.2, engineLag: 7,
  maxRudder: 35 * DEG, rudderRate: 7 * DEG,
  turnGain: 0.72, turnLag: 1,
  superstructure: [{ min: vec(-66, 6, -8), max: vec(-42, 20, 8) }],
  stores: load({ cruise: 40, drones: 6, chaff: 8, noisemakers: 6 }), sonar: 0.5,
  compartments: 12, repairTeams: 4, pumps: 6, crossFlood: 50, flammability: 1.8, engineRoom: -55,
};

export const MISSILE_SUBMARINE: ShipSpec = {
  name: 'Missile submarine',
  length: 120, beam: 12, draft: 9, freeboard: 2.7, kg: 4.8,
  bowStart: 0.55, sternBreadth: 0.35,
  maxSpeed: 23 * KNOT, acceleration: 0.17, engineLag: 6,
  maxRudder: 35 * DEG, rudderRate: 7 * DEG,
  turnGain: 0.72, turnLag: 1,
  superstructure: [{ min: vec(3.4, 2.7, -2.3), max: vec(21.6, 11.2, 2.3) }],
  stores: load({ cruise: 12, torpedoes: 6, noisemakers: 8 }), sonar: 1.4, submarine: true, quiet: 0.85,
  compartments: 9, repairTeams: 4, pumps: 4, crossFlood: 60, flammability: 0.8, engineRoom: -34,
};

export const AIRCRAFT_CARRIER: ShipSpec = {
  name: 'Aircraft carrier',
  length: 285, beam: 40, draft: 10.5, freeboard: 15, kg: 12.6,
  bowStart: 0.3, sternBreadth: 0.9,
  maxSpeed: 31 * KNOT, acceleration: 0.2, engineLag: 9,
  maxRudder: 35 * DEG, rudderRate: 6 * DEG,
  turnGain: 0.7, turnLag: 1.1,
  superstructure: [{ min: vec(-30, 15, 11), max: vec(14, 38, 18) }],
  stores: load({ missiles: 24, interceptors: 16, hardkill: 6, chaff: 12, noisemakers: 8 }), sonar: 0.5, closeIn: true, radar: 1.4, helicopters: 6, jets: true,
  compartments: 12, repairTeams: 5, pumps: 7, crossFlood: 50, flammability: 1.4, engineRoom: -30,
};
