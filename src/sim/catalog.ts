import { GOODS, type GoodId } from './market';
import {
  BATTLESHIP, BULK_CARRIER, CARGO_SHIP, CAR_CARRIER, COASTER, CONTAINER_SHIP, CORVETTE, CRUISER, FEEDER, FRIGATE, GAS_CARRIER, GIANT,
  HELICOPTER_CARRIER, MISSILE_BOAT, PATROL_SHIP, REEFER, SALVAGE_SHIP, SMALL_SUBMARINE, SUBMARINE, SUPERTANKER, SUPPLY_SHIP, TANKER, TUG,
  WARSHIP, type ShipSpec,
} from './shipSpec';
import {
  AIRCRAFT_CARRIER, AIR_DEFENCE, ARSENAL_SHIP, GUNBOAT, MINEHUNTER, MINELAYER, MISSILE_SUBMARINE, RAILGUN_CRUISER, ROCKET_SHIP, STEALTH_CORVETTE,
  SUBMARINE_HUNTER, TORPEDO_BOAT,
} from './newWarships';
import {
  CEMENT_CARRIER, CHEMICAL_TANKER, CRUISE_SHIP, DREDGER, FACTORY_TRAWLER, FAST_COURIER, FAST_FERRY, FERRY, FIREBOAT, FUEL_TANKER, GIANT_GAS_CARRIER,
  HALF_SUBMERSIBLE, HARBOUR_BARGE, HEAVY_LIFT_SHIP, LIVESTOCK_CARRIER, NUCLEAR_FREIGHTER, OCEAN_LINER, ORE_CARRIER, REPAIR_SHIP, SAILING_FREIGHTER,
  SHORT_SEA_CONTAINER, SURVEY_SHIP, TIMBER_CARRIER, TRAWLER,
} from './newMerchants';

export type Group = 'cargo' | 'people' | 'fishing' | 'support' | 'war';
export interface ShipClass {
  id: string;
  group: Group;
  spec: ShipSpec;
  /** Cargo capacity in tonnes. */
  capacity: number;
  price: number;
  /** Seconds from order to delivery. */
  buildTime: number;
  /** Money per kilometre sailed. */
  fuel: number;
  refuses: GoodId[];
  /** Goods this ship is built for take less room in it than in others. */
  stows?: Partial<Record<GoodId, number>>;
  /** Seconds alongside to unload and load, when working a route. */
  turnaround: number;
  summary: string;
  /** Passengers it takes, and how well they live aboard: 1 is a seat on deck. */
  cabins?: number;
  comfort?: number;
  /** Fresh food does not go off aboard. */
  freezes?: boolean;
}

const only = (...goods: GoodId[]): GoodId[] => GOODS.map((g) => g.id).filter((id) => !goods.includes(id));
const DRY: GoodId[] = ['oil', 'gas', 'food', 'chemicals', 'fuel', 'livestock'];
const cargo = (id: string, spec: ShipSpec, capacity: number, price: number, buildTime: number, fuel: number, turnaround: number, refuses: GoodId[], summary: string): ShipClass =>
  ({ id, group: 'cargo', spec, capacity, price, buildTime, fuel, turnaround, refuses, summary });
const people = (id: string, spec: ShipSpec, cabins: number, comfort: number, price: number, buildTime: number, fuel: number, summary: string): ShipClass =>
  ({ id, group: 'people', spec, capacity: 0, price, buildTime, fuel, turnaround: 30, refuses: only(), cabins, comfort, summary });
const other = (group: Group, id: string, spec: ShipSpec, price: number, buildTime: number, fuel: number, summary: string, capacity = 0): ShipClass =>
  ({ id, group, spec, capacity, price, buildTime, fuel, turnaround: 25, refuses: only(), summary });

export const SHIP_CLASSES: readonly ShipClass[] = [
  cargo('barge', HARBOUR_BARGE, 1200, 80_000, 60, 60, 20, [...DRY, 'vehicles'], 'The cheapest ship there is. Slow, but it pays for itself in no time.'),
  cargo('coaster', COASTER, 3000, 150_000, 120, 120, 25, [...DRY, 'vehicles'], 'The cheapest way to start. Fits every port.'),
  cargo('sailer', SAILING_FREIGHTER, 2000, 280_000, 180, 0, 20, [...DRY, 'vehicles'], 'The wind is free: it never burns a drop of fuel.'),
  cargo('cement', CEMENT_CARRIER, 10000, 300_000, 180, 200, 10, only('cement'), 'Blows cement ashore through hoses in seconds. Fits every port.'),
  cargo('feeder', FEEDER, 6000, 300_000, 180, 220, 20, DRY, 'Fast, and the largest ship that fits every port.'),
  cargo('freighter', CARGO_SHIP, 12000, 400_000, 240, 400, 25, DRY, 'Carries all dry goods at a low price.'),
  cargo('timber', TIMBER_CARRIER, 18000, 500_000, 240, 330, 30, only('timber', 'steel'), 'Stacks timber high on deck, and carries far more of it than others.'),
  cargo('courier', FAST_COURIER, 1200, 500_000, 180, 240, 8, only('electronics', 'food', 'machinery'), 'The fastest cargo ship. Small loads of what is worth most.'),
  cargo('livestock', LIVESTOCK_CARRIER, 6000, 650_000, 240, 380, 25, only('livestock'), 'Airy decks for thousands of animals. Nothing else can carry them.'),
  cargo('bulk', BULK_CARRIER, 30000, 700_000, 300, 500, 40, only('grain', 'coal'), 'The cheapest way to move grain and coal. Takes nothing else.'),
  cargo('shortsea', SHORT_SEA_CONTAINER, 15000, 800_000, 300, 480, 12, DRY, 'Containers at 19 knots, and short enough for middle-sized harbours.'),
  cargo('reefer', REEFER, 8000, 800_000, 300, 450, 25, only('food', 'grain', 'machinery', 'electronics'), 'The only ship for fresh food, which pays very well if it arrives quickly.'),
  cargo('tanker', TANKER, 25000, 900_000, 360, 650, 35, only('oil'), 'Carries crude oil only.'),
  { ...cargo('heavylift', HEAVY_LIFT_SHIP, 14000, 900_000, 300, 480, 30, only('machinery', 'vehicles', 'steel'), 'Two huge cranes set whole machines on deck: three times the machinery of others its size.'), stows: { machinery: 1.5 } },
  cargo('chemical', CHEMICAL_TANKER, 16000, 1_000_000, 360, 420, 30, only('chemicals', 'fuel'), 'The only ship for chemicals. Its steel tanks can take refined fuel as well.'),
  cargo('fueltanker', FUEL_TANKER, 34000, 1_100_000, 360, 600, 35, only('fuel'), 'The cheapest way to move refined fuel. Takes nothing else.'),
  { ...cargo('carcarrier', CAR_CARRIER, 15000, 1_400_000, 360, 700, 8, only('vehicles'), 'Vehicles drive on and off in seconds, and it holds twice as many as others its size.'), stows: { vehicles: 1.5 } },
  cargo('gas', GAS_CARRIER, 20000, 2_000_000, 420, 800, 35, only('gas'), 'The only ship for liquid gas, which pays well.'),
  cargo('container', CONTAINER_SHIP, 40000, 2_500_000, 480, 1100, 30, DRY, 'Fast, with a huge hold. Needs a deep port.'),
  cargo('ore', ORE_CARRIER, 100000, 3_000_000, 540, 1250, 60, only('coal', 'steel'), 'Coal or steel by the mountain. Large ports only.'),
  cargo('supertanker', SUPERTANKER, 90000, 4_000_000, 600, 1300, 60, only('oil'), 'More oil than three tankers. Large ports only, and slow to stop.'),
  cargo('giantgas', GIANT_GAS_CARRIER, 50000, 5_500_000, 660, 1600, 50, only('gas'), 'As much gas as two and a half gas carriers, in tanks under a flat deck.'),
  cargo('giant', GIANT, 120000, 8_000_000, 720, 2600, 60, DRY, 'The largest and fastest cargo ship. Large ports only, and slow to turn.'),

  cargo('nuclear', NUCLEAR_FREIGHTER, 30000, 9_000_000, 780, 0, 25, DRY, 'Containers at 31 knots, and it never needs fuel.'),

  people('ferry', FERRY, 1000, 1, 500_000, 240, 280, 'A thousand passengers a trip, at a low price.'),
  people('fastferry', FAST_FERRY, 450, 1.1, 900_000, 240, 450, 'Skims along at 38 knots. People pay well to be there sooner.'),
  people('cruise', CRUISE_SHIP, 4000, 2, 6_000_000, 720, 2000, 'Four thousand passengers, pools and a theatre. Large ports only.'),
  people('liner', OCEAN_LINER, 2600, 2.4, 9_000_000, 840, 3200, 'Fast and grand: every ticket costs more than on any other ship.'),

  { ...other('fishing', 'trawler', TRAWLER, 180_000, 150, 70, 'Fishes by itself, sells its catch and goes out again.', 300), turnaround: 15 },
  { ...other('fishing', 'factorytrawler', FACTORY_TRAWLER, 2_000_000, 420, 300, 'Eight times the catch of a trawler, frozen on board so that it never goes off.', 2400), freezes: true },

  other('support', 'tug', TUG, 200_000, 120, 120, 'Pulls ships off the ground, fights fire and flooding aboard them, and tows them home.'),
  other('support', 'fireboat', FIREBOAT, 350_000, 180, 160, 'Races to ships on fire and puts them out from alongside, at 24 knots.'),
  other('support', 'survey', SURVEY_SHIP, 700_000, 240, 200, 'Charts the sea floor for a fee, and finds rich wrecks that nobody else knows of.'),
  other('support', 'salvage', SALVAGE_SHIP, 900_000, 240, 250, 'Brings up part of the cargo from wrecks. What it finds is yours to sell.', 6000),
  other('support', 'dredger', DREDGER, 1_200_000, 300, 260, 'Deepens a small harbour that you own, so that larger ships can use it.'),
  other('support', 'repair', REPAIR_SHIP, 1_500_000, 360, 500, 'A dockyard at sea: mends any ship four times as fast as a supply ship, for half of what a harbour asks.'),
  other('support', 'supply', SUPPLY_SHIP, 2_000_000, 360, 700, 'Stays with a warship and refuels, rearms and repairs it at sea.'),
  other('support', 'halfsub', HALF_SUBMERSIBLE, 3_000_000, 480, 900, 'Sinks its deck under a ship in trouble, lifts it out of the water and carries it home.'),

  other('war', 'gunboat', GUNBOAT, 150_000, 120, 180, 'The cheapest warship. Two autocannons that riddle small ships and drones, but only from close by.'),
  other('war', 'patrol', PATROL_SHIP, 300_000, 240, 350, 'The cheapest ship with a real gun, a fast-firing 76 mm, and a few decoys.'),
  other('war', 'minehunter', MINEHUNTER, 600_000, 240, 200, 'Hears mines in time and lifts them. The council pays for every old mine it clears.'),
  other('war', 'torpedoboat', TORPEDO_BOAT, 700_000, 240, 350, 'Four heavy torpedoes at 40 knots: the quickest way to hit something large.'),
  other('war', 'rocketship', ROCKET_SHIP, 800_000, 300, 500, 'Sixteen rockets at a time. They seldom hit, but few crews hold out under them.'),
  other('war', 'missileboat', MISSILE_BOAT, 900_000, 240, 400, 'Four missiles on the fastest hull afloat. One hit can sink it.'),
  other('war', 'corvette', CORVETTE, 1_000_000, 300, 550, 'Hunts submarines: good sonar at a low price, 8 torpedoes and a 76 mm gun.'),
  other('war', 'minelayer', MINELAYER, 1_100_000, 300, 500, 'Lays 30 mines to close a stretch of sea. They never harm your own ships.'),
  other('war', 'smallsub', SMALL_SUBMARINE, 1_500_000, 360, 300, 'Almost silent, but slow and with only 4 torpedoes.'),
  other('war', 'frigate', FRIGATE, 1_800_000, 420, 900, 'A bit of everything: a gun, 4 missiles, 4 torpedoes, sonar and missile defence.'),
  other('war', 'stealth', STEALTH_CORVETTE, 2_400_000, 420, 700, 'Radar sees it late. Eight supersonic missiles that few ships can stop, a jammer and smoke.'),
  other('war', 'hunter', SUBMARINE_HUNTER, 2_800_000, 480, 900, 'The best sonar afloat, rocket depth charges, and a helicopter that can also take surrendered ships.'),
  other('war', 'submarine', SUBMARINE, 3_000_000, 540, 700, 'Hides under water and carries 10 torpedoes. Quiet when slow. No gun.'),
  other('war', 'destroyer', WARSHIP, 4_000_000, 600, 1500, 'Two guns, 8 missiles and 6 torpedoes. Strong against everything.'),
  other('war', 'airdefence', AIR_DEFENCE, 5_000_000, 600, 1500, 'A laser and 36 interceptors guard every ship near it against missiles and drones.'),
  other('war', 'missilesub', MISSILE_SUBMARINE, 6_500_000, 720, 1300, 'Fires 12 cruise missiles from under water, then slips away. Needs others to find its targets.'),
  other('war', 'cruiser', CRUISER, 8_000_000, 720, 2000, 'The best defence against missiles. Protects every ship near it, and carries 16 missiles of its own.'),
  other('war', 'railcruiser', RAILGUN_CRUISER, 9_000_000, 720, 2000, 'A railgun that goes through armour from 13 km, and drones to look for targets.'),
  other('war', 'arsenal', ARSENAL_SHIP, 11_000_000, 720, 1900, '40 cruise missiles that reach 18 km, and hardly anything to defend itself with.'),
  other('war', 'carrier', HELICOPTER_CARRIER, 12_000_000, 780, 2400, 'Four helicopters find ships and submarines far away and drop torpedoes on them. No gun.'),
  other('war', 'battleship', BATTLESHIP, 15_000_000, 900, 3200, 'Nine heavy guns and thick armour. Helpless against submarines: it cannot hear them.'),
  other('war', 'aircraftcarrier', AIRCRAFT_CARRIER, 30_000_000, 1200, 5000, 'Six jets find and strike ships anywhere near, each with a missile. Keep others round it.'),
];

export function shipClass(id: string): ShipClass {
  const found = SHIP_CLASSES.find((c) => c.id === id);
  if (!found) throw new Error(`Unknown ship class ${id}`);
  return found;
}

/** Room one tonne of these goods takes in this kind of ship, in tonnes of capacity. */
export function bulkIn(type: ShipClass, good: number): number {
  const g = GOODS[good]!;
  return type.stows?.[g.id] ?? g.bulk;
}
/** Can be given a trade route. */
export const trades = (type: ShipClass): boolean => type.group === 'cargo' || type.group === 'people';
