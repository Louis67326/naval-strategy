import { KNOT, clamp, vec } from './math';
import { halfBreadth, type ShipSpec } from './shipSpec';

const DEG = Math.PI / 180;
type Box = ShipSpec['superstructure'][number];
/** Part of a ship above its deck: from x to x, as high as y above the water, and so wide. */
const block = (from: number, to: number, bottom: number, top: number, wide: number, stow?: true): Box =>
  ({ min: vec(from, bottom, -wide / 2), max: vec(to, top, wide / 2), ...(stow ? { stow } : {}) });

interface Plan extends Partial<ShipSpec> { name: string; length: number; beam: number; draft: number; freeboard: number; knots: number; above: Box[]; engineRoom: number }
/**
 * An ordinary merchant hull. What is not given follows from its size, as it does for the ships drawn up one by one:
 * long ships answer slowly, and the weight lies as low as keeps the roll comfortable.
 */
/** Height of the weight that gives this hull a comfortable roll: quick enough to right itself, and not so quick that it shakes. */
function weightHeight(plan: Plan): number {
  const { length, beam, draft, bowStart = 0.5, sternBreadth = 0.87 } = plan;
  let volume = 0;
  let stiffness = 0;
  for (let i = 0; i < 200; i++) {
    const half = halfBreadth({ length, beam, bowStart, sternBreadth } as ShipSpec, ((i + 0.5) / 200 - 0.5) * length);
    volume += 2 * half * draft;
    stiffness += (2 / 3) * half ** 3;
  }
  return draft / 2 + stiffness / volume - Math.max(0.095 * beam, 0.0031 * beam ** 2);
}
function merchant({ knots, above, ...plan }: Plan): ShipSpec {
  const { length, beam } = plan;
  return {
    bowStart: 0.5, sternBreadth: 0.87,
    kg: weightHeight(plan as Plan),
    maxSpeed: knots * KNOT, acceleration: 0.0078 * knots * (1 - length / 1100), engineLag: 3 + length / 28,
    maxRudder: 35 * DEG, rudderRate: clamp(10.5 - length / 42, 3, 10) * DEG,
    turnGain: 0.75 - length / 2600, turnLag: 0.8 + length / 430,
    compartments: clamp(Math.round(6.5 + length / 60), 8, 12), repairTeams: length < 100 ? 2 : 3, pumps: 0.9 + (length * beam) / 1900, crossFlood: 20, flammability: 1,
    superstructure: above, ...plan,
  };
}

// ---- Cargo --------------------------------------------------------------------------

export const HARBOUR_BARGE = merchant({
  name: 'Harbour barge', length: 62, beam: 13, draft: 3.2, freeboard: 2.3, knots: 9, bowStart: 0.72, sternBreadth: 0.95, engineRoom: -25,
  above: [block(-28, -21, 2.3, 9, 9)],
});
export const SAILING_FREIGHTER = merchant({
  name: 'Sailing freighter', length: 88, beam: 14.5, draft: 5, freeboard: 3.4, knots: 12.5, bowStart: 0.3, sternBreadth: 0.75, engineRoom: -32,
  above: [block(-38, -29, 3.4, 10, 9.5)],
});
export const FAST_COURIER = merchant({
  name: 'Fast courier', length: 64, beam: 11.5, draft: 2.8, freeboard: 3.4, knots: 36, maxRudder: 23 * DEG, turnGain: 0.7, kg: 3.2, bowStart: 0, sternBreadth: 0.92, acceleration: 0.42, engineLag: 3, engineRoom: -20,
  above: [block(-6, 12, 3.4, 11, 7.5), block(-25, -8, 3.4, 7.4, 7.5)],
});
export const TIMBER_CARRIER = merchant({
  name: 'Timber carrier', length: 145, beam: 23, draft: 8, freeboard: 5, knots: 14.5, engineRoom: -58,
  above: [block(-67, -54, 5, 23, 18), block(-50, 52, 5, 13, 20, true)],
});
export const CHEMICAL_TANKER = merchant({
  name: 'Chemical tanker', length: 142, beam: 23, draft: 8.5, freeboard: 5, knots: 15, bowStart: 0.6, engineRoom: -57, flammability: 1.8, crossFlood: 40,
  above: [block(-66, -51, 5, 24, 18)],
});
export const FUEL_TANKER = merchant({
  name: 'Fuel tanker', length: 183, beam: 32, draft: 11, freeboard: 5.5, knots: 15, bowStart: 0.68, engineRoom: -76, flammability: 2, crossFlood: 40,
  above: [block(-86, -70, 5.5, 27, 24)],
});
export const CEMENT_CARRIER = merchant({
  name: 'Cement carrier', length: 118, beam: 20, draft: 7.2, freeboard: 4.6, knots: 13, bowStart: 0.6, engineRoom: -45,
  above: [block(-55, -43, 4.6, 20, 15), block(-36, 40, 4.6, 8, 13)],
});
export const SHORT_SEA_CONTAINER = merchant({
  name: 'Short-sea container ship', length: 152, beam: 24, draft: 8, freeboard: 5.6, knots: 19.5, engineRoom: -58,
  above: [block(46, 58, 5.6, 27, 19), block(-69, 42, 5.6, 17, 21, true)],
});
export const ORE_CARRIER = merchant({
  name: 'Ore carrier', length: 292, beam: 46, draft: 17, freeboard: 7, knots: 14.5, bowStart: 0.74, engineRoom: -125, turnLag: 1.6,
  above: [block(-137, -117, 7, 34, 32), block(-106, 118, 7, 10, 18)],
});
export const GIANT_GAS_CARRIER = merchant({
  name: 'Giant gas carrier', length: 345, beam: 54, draft: 12.5, freeboard: 11, knots: 19.5, bowStart: 0.6, engineRoom: -150, flammability: 2.4, crossFlood: 30, turnLag: 1.6,
  above: [block(-163, -140, 11, 45, 40), block(-132, 132, 11, 19, 40)],
});
export const NUCLEAR_FREIGHTER = merchant({
  name: 'Nuclear freighter', length: 282, beam: 35, draft: 11, freeboard: 9, knots: 31, bowStart: 0.15, sternBreadth: 0.85, acceleration: 0.19, engineRoom: -70, pumps: 8,
  above: [block(-88, -58, 9, 36, 28), block(-136, -92, 9, 22, 28, true), block(-50, 96, 9, 25, 29, true)],
});
export const HEAVY_LIFT_SHIP = merchant({
  name: 'Heavy-lift ship', length: 158, beam: 27, draft: 8.4, freeboard: 5.5, knots: 16.5, engineRoom: 50,
  above: [block(50, 64, 5.5, 28, 22)],
});
export const LIVESTOCK_CARRIER = merchant({
  name: 'Livestock carrier', length: 138, beam: 22, draft: 7, freeboard: 7, knots: 18, sternBreadth: 0.92, engineRoom: -50,
  above: [block(-62, 38, 7, 20, 20), block(38, 50, 7, 23, 17)],
});

// ---- Passengers ------------------------------------------------------------------------

export const FERRY = merchant({
  name: 'Ferry', length: 112, beam: 20, draft: 5.2, freeboard: 5.5, knots: 19, bowStart: 0.35, sternBreadth: 0.95, engineRoom: -25,
  above: [block(-48, 32, 5.5, 14, 18.5), block(18, 32, 14, 18, 18)],
});
export const FAST_FERRY = merchant({
  name: 'Fast ferry', length: 82, beam: 20, draft: 3.1, freeboard: 4.6, knots: 38, maxRudder: 23 * DEG, turnGain: 0.72, kg: 6.4, bowStart: 0.2, sternBreadth: 0.98, acceleration: 0.42, engineLag: 3, engineRoom: -28,
  above: [block(-32, 22, 4.6, 11, 18), block(6, 18, 11, 14, 11)],
});
export const CRUISE_SHIP = merchant({
  name: 'Cruise ship', length: 300, beam: 38, draft: 8.6, freeboard: 11, knots: 21, bowStart: 0.4, sternBreadth: 0.94, acceleration: 0.16, engineRoom: -60, repairTeams: 5, pumps: 8,
  above: [block(-132, 100, 11, 41, 35)],
});
export const OCEAN_LINER = merchant({
  name: 'Ocean liner', length: 312, beam: 37, draft: 10.5, freeboard: 13, knots: 30, bowStart: 0.05, sternBreadth: 0.8, acceleration: 0.19, engineRoom: -40, repairTeams: 5, pumps: 9,
  above: [block(-105, 78, 13, 33, 30)],
});

// ---- Fishing ---------------------------------------------------------------------------

export const TRAWLER = merchant({
  name: 'Trawler', length: 42, beam: 11.5, draft: 4.4, freeboard: 3.2, knots: 13, bowStart: 0.2, work: 'fish', engineRoom: -2,
  above: [block(1, 12, 3.2, 11, 8)],
});
export const FACTORY_TRAWLER = merchant({
  name: 'Factory trawler', length: 112, beam: 19, draft: 7, freeboard: 6, knots: 15.5, bowStart: 0.3, sternBreadth: 0.95, work: 'fish', engineRoom: 5,
  above: [block(0, 32, 6, 21, 16), block(-20, 0, 6, 12, 15)],
});

// ---- Work at sea -------------------------------------------------------------------------

export const HALF_SUBMERSIBLE = merchant({
  name: 'Half-submersible ship', length: 216, beam: 44, draft: 9.5, freeboard: 5, knots: 15, bowStart: 0.72, sternBreadth: 1, work: 'carry', engineRoom: 82,
  above: [block(78, 98, 5, 36, 38)],
});
export const FIREBOAT = merchant({
  name: 'Fireboat', length: 46, beam: 11.5, draft: 3.6, freeboard: 3.4, knots: 24, maxRudder: 27 * DEG, bowStart: 0.15, work: 'fight', acceleration: 0.32, engineLag: 3, rudderRate: 13 * DEG, engineRoom: -6,
  above: [block(-3, 12, 3.4, 12, 7.5)],
});
export const SURVEY_SHIP = merchant({
  name: 'Survey ship', length: 92, beam: 18, draft: 6, freeboard: 5, knots: 16, bowStart: 0.3, work: 'survey', engineRoom: -6,
  above: [block(0, 28, 5, 21, 14.5)],
});
export const REPAIR_SHIP = merchant({
  name: 'Repair ship', length: 165, beam: 26, draft: 8.2, freeboard: 7, knots: 18, bowStart: 0.35, work: 'mend', engineRoom: -40, repairTeams: 6,
  above: [block(-20, 18, 7, 25, 20), block(-62, -24, 7, 13, 19)],
});
export const DREDGER = merchant({
  name: 'Dredger', length: 116, beam: 23, draft: 7, freeboard: 4.2, knots: 12.5, bowStart: 0.62, work: 'dredge', engineRoom: -42,
  above: [block(30, 43, 4.2, 22, 17)],
});
