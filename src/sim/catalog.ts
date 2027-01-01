import type { GoodId } from './market';
import { CARGO_SHIP, COASTER, CONTAINER_SHIP, FRIGATE, PATROL_SHIP, SUBMARINE, TANKER, WARSHIP, type ShipSpec } from './shipSpec';

export interface ShipClass {
  id: string;
  spec: ShipSpec;
  /** Cargo capacity in tonnes. */
  capacity: number;
  price: number;
  /** Seconds from order to delivery. */
  buildTime: number;
  /** Money per kilometre sailed. */
  fuel: number;
  refuses: GoodId[];
  summary: string;
}

const OIL_ONLY: GoodId[] = ['grain', 'coal', 'steel', 'vehicles', 'machinery', 'electronics'];

export const SHIP_CLASSES: readonly ShipClass[] = [
  { id: 'coaster', spec: COASTER, capacity: 3000, price: 150_000, buildTime: 120, fuel: 120, refuses: ['oil', 'vehicles'],
    summary: 'Small and handy. Fits every port.' },
  { id: 'freighter', spec: CARGO_SHIP, capacity: 12000, price: 400_000, buildTime: 240, fuel: 400, refuses: ['oil'],
    summary: 'Carries everything except oil.' },
  { id: 'tanker', spec: TANKER, capacity: 25000, price: 900_000, buildTime: 360, fuel: 650, refuses: OIL_ONLY,
    summary: 'Carries crude oil only.' },
  { id: 'container', spec: CONTAINER_SHIP, capacity: 40000, price: 2_500_000, buildTime: 480, fuel: 1100, refuses: ['oil'],
    summary: 'Fast, with a huge hold. Needs a deep port.' },
  { id: 'patrol', spec: PATROL_SHIP, capacity: 0, price: 300_000, buildTime: 240, fuel: 350, refuses: [],
    summary: 'Small warship with a fast-firing 76 mm gun and a few decoys.' },
  { id: 'frigate', spec: FRIGATE, capacity: 0, price: 1_800_000, buildTime: 420, fuel: 900, refuses: [],
    summary: 'A gun, 4 missiles, 4 torpedoes, sonar, and its own missile defence.' },
  { id: 'destroyer', spec: WARSHIP, capacity: 0, price: 4_000_000, buildTime: 600, fuel: 1500, refuses: [],
    summary: 'Two guns, 8 missiles, 6 torpedoes and the strongest missile defence.' },
  { id: 'submarine', spec: SUBMARINE, capacity: 0, price: 3_000_000, buildTime: 540, fuel: 700, refuses: [],
    summary: 'Hides under water and carries 10 torpedoes. Quiet when slow. No gun.' },
];

export function shipClass(id: string): ShipClass {
  const found = SHIP_CLASSES.find((c) => c.id === id);
  if (!found) throw new Error(`Unknown ship class ${id}`);
  return found;
}
