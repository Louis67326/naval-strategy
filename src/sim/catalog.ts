import { GOODS, type GoodId } from './market';
import {
  BATTLESHIP, BULK_CARRIER, CARGO_SHIP, CAR_CARRIER, COASTER, CONTAINER_SHIP, CORVETTE, CRUISER, FEEDER, FRIGATE, GAS_CARRIER, GIANT,
  HELICOPTER_CARRIER, MISSILE_BOAT, PATROL_SHIP, REEFER, SALVAGE_SHIP, SMALL_SUBMARINE, SUBMARINE, SUPERTANKER, SUPPLY_SHIP, TANKER, TUG,
  WARSHIP, type ShipSpec,
} from './shipSpec';

export type Group = 'cargo' | 'support' | 'war';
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
}

const only = (...goods: GoodId[]): GoodId[] => GOODS.map((g) => g.id).filter((id) => !goods.includes(id));
const DRY: GoodId[] = ['oil', 'gas', 'food'];
const cargo = (id: string, spec: ShipSpec, capacity: number, price: number, buildTime: number, fuel: number, turnaround: number, refuses: GoodId[], summary: string): ShipClass =>
  ({ id, group: 'cargo', spec, capacity, price, buildTime, fuel, turnaround, refuses, summary });
const other = (group: Group, id: string, spec: ShipSpec, price: number, buildTime: number, fuel: number, summary: string, capacity = 0): ShipClass =>
  ({ id, group, spec, capacity, price, buildTime, fuel, turnaround: 25, refuses: only(), summary });

export const SHIP_CLASSES: readonly ShipClass[] = [
  cargo('coaster', COASTER, 3000, 150_000, 120, 120, 25, [...DRY, 'vehicles'], 'The cheapest way to start. Fits every port.'),
  cargo('feeder', FEEDER, 6000, 300_000, 180, 220, 20, DRY, 'Fast, and the largest ship that fits every port.'),
  cargo('freighter', CARGO_SHIP, 12000, 400_000, 240, 400, 25, DRY, 'Carries all dry goods at a low price.'),
  cargo('bulk', BULK_CARRIER, 30000, 700_000, 300, 500, 40, only('grain', 'coal'), 'The cheapest way to move grain and coal. Takes nothing else.'),
  cargo('reefer', REEFER, 8000, 800_000, 300, 450, 25, only('food', 'grain', 'machinery', 'electronics'), 'The only ship for fresh food, which pays very well if it arrives quickly.'),
  cargo('tanker', TANKER, 25000, 900_000, 360, 650, 35, only('oil'), 'Carries crude oil only.'),
  { ...cargo('carcarrier', CAR_CARRIER, 15000, 1_400_000, 360, 700, 8, only('vehicles'), 'Vehicles drive on and off in seconds, and it holds twice as many as others its size.'), stows: { vehicles: 1.5 } },
  cargo('gas', GAS_CARRIER, 20000, 2_000_000, 420, 800, 35, only('gas'), 'The only ship for liquid gas, which pays well.'),
  cargo('container', CONTAINER_SHIP, 40000, 2_500_000, 480, 1100, 30, DRY, 'Fast, with a huge hold. Needs a deep port.'),
  cargo('supertanker', SUPERTANKER, 90000, 4_000_000, 600, 1300, 60, only('oil'), 'More oil than three tankers. Large ports only, and slow to stop.'),
  cargo('giant', GIANT, 120000, 8_000_000, 720, 2600, 60, DRY, 'The largest and fastest cargo ship. Large ports only, and slow to turn.'),

  other('support', 'tug', TUG, 200_000, 120, 120, 'Pulls ships off the ground, fights fire and flooding aboard them, and tows them home.'),
  other('support', 'salvage', SALVAGE_SHIP, 900_000, 240, 250, 'Brings up part of the cargo from wrecks. What it finds is yours to sell.', 6000),
  other('support', 'supply', SUPPLY_SHIP, 2_000_000, 360, 700, 'Stays with a warship and refuels, rearms and repairs it at sea.'),

  other('war', 'patrol', PATROL_SHIP, 300_000, 240, 350, 'The cheapest warship: a fast-firing 76 mm gun and a few decoys.'),
  other('war', 'missileboat', MISSILE_BOAT, 900_000, 240, 400, 'Four missiles on the fastest hull afloat. One hit can sink it.'),
  other('war', 'corvette', CORVETTE, 1_000_000, 300, 550, 'Hunts submarines: the best sonar on any ship, 8 torpedoes and a 76 mm gun.'),
  other('war', 'smallsub', SMALL_SUBMARINE, 1_500_000, 360, 300, 'Almost silent, but slow and with only 4 torpedoes.'),
  other('war', 'frigate', FRIGATE, 1_800_000, 420, 900, 'A bit of everything: a gun, 4 missiles, 4 torpedoes, sonar and missile defence.'),
  other('war', 'submarine', SUBMARINE, 3_000_000, 540, 700, 'Hides under water and carries 10 torpedoes. Quiet when slow. No gun.'),
  other('war', 'destroyer', WARSHIP, 4_000_000, 600, 1500, 'Two guns, 8 missiles and 6 torpedoes. Strong against everything.'),
  other('war', 'cruiser', CRUISER, 8_000_000, 720, 2000, 'The best defence against missiles. Protects every ship near it, and carries 16 missiles of its own.'),
  other('war', 'carrier', HELICOPTER_CARRIER, 12_000_000, 780, 2400, 'Four helicopters find ships and submarines far away and drop torpedoes on them. No gun.'),
  other('war', 'battleship', BATTLESHIP, 15_000_000, 900, 3200, 'Nine heavy guns and thick armour. Helpless against submarines: it cannot hear them.'),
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
export const trades = (type: ShipClass): boolean => type.group === 'cargo';
