import { SHIP_CLASSES, type Group, type ShipClass } from '../sim/catalog';
import { GOODS } from '../sim/market';
import { KNOT } from '../sim/math';
import { STORE_NAME } from '../sim/ordnance';
import type { ShipSpec } from '../sim/shipSpec';
import { moneyText } from '../sim/trade';
import type { World } from '../sim/world';

/** What the buyer is looking for. */
export interface Wish {
  group: Group;
  /** Highest price, or null for any. 'money' is what the player has. */
  price: number | 'money' | null;
  /** Harbour it must fit, 'all' of them, or null for any. */
  harbour: number | 'all' | null;
  sort: Sort;
}
export type Sort = 'price' | 'size' | 'speed' | 'value';
export const SORTS: readonly [Sort, string][] = [['price', 'Cheapest first'], ['size', 'Largest first'], ['speed', 'Fastest first'], ['value', 'Most for the money']];
export const PRICES: readonly [Wish['price'], string][] = [[null, 'Any price'], ['money', 'What I can pay now'], [500_000, 'Up to $500,000'], [2_000_000, 'Up to $2,000,000'], [5_000_000, 'Up to $5,000,000']];

const toughness = (c: ShipClass): number => Math.sqrt((c.spec.length * c.spec.beam * c.spec.draft) / (1 - 0.6 * (c.spec.armour ?? 0)));
const gunnery = (c: ShipClass): number => Math.sqrt((c.spec.guns ?? []).reduce((a, g) => a + (g.barrels * (g.calibre / 127) ** 2) / g.reload, 0));
const missiles = (c: ShipClass): number => { const s = c.spec.stores; return s ? s.missiles + s.supersonic + s.cruise + 0.3 * s.drones : 0; };
const torpedoes = (c: ShipClass): number => { const s = c.spec.stores; return s ? s.torpedoes + 2 * s.heavy + 0.3 * s.charges : 0; };
/** What is worth comparing between ships of one group. */
export const MEASURES: Record<Group, [string, (c: ShipClass) => number][]> = {
  cargo: [['Hold', (c) => c.capacity], ['Speed', (c) => c.spec.maxSpeed], ['Tonnes for the price', (c) => c.capacity / c.price], ['Tonnes for the fuel', (c) => Math.min(c.capacity / c.fuel, 60)]],
  people: [['Passengers', (c) => c.cabins!], ['Speed', (c) => c.spec.maxSpeed], ['Comfort', (c) => c.comfort!], ['Passengers for the price', (c) => c.cabins! / c.price]],
  fishing: [['Hold', (c) => c.capacity], ['Speed', (c) => c.spec.maxSpeed], ['Tonnes for the price', (c) => c.capacity / c.price]],
  support: [['Speed', (c) => c.spec.maxSpeed], ['Toughness', toughness]],
  war: [
    ['Speed', (c) => c.spec.maxSpeed], ['Toughness', toughness], ['Guns', gunnery],
    ['Missiles', missiles], ['Torpedoes', torpedoes],
    ['Missile defence', (c) => c.spec.stores?.interceptors ?? 0], ['Sonar', (c) => c.spec.sonar ?? 0]],
};
export const most = (group: Group, of: (c: ShipClass) => number): number => Math.max(...SHIP_CLASSES.filter((c) => c.group === group).map(of));
/** How good a ship is at everything its group is for, against the best of its group. */
const merit = (c: ShipClass): number => MEASURES[c.group].reduce((a, [, of]) => a + of(c) / most(c.group, of), 0);

const fits = (spec: ShipSpec, world: World, harbour: Wish['harbour']): boolean => {
  const { ports } = world.land!;
  return harbour === null || (harbour === 'all' ? ports : ports.filter((p) => p.id === harbour)).every((p) => p.maxLength >= spec.length);
};
/** Lowest price at any yard, or at one yard. */
export const priceOf = (world: World, c: ShipClass, portId?: number): number =>
  Math.min(...world.yards(c.id).filter((y) => portId === undefined || y.port.id === portId).map((y) => y.price), portId === undefined ? Infinity : c.price * 10);

/** Ships on sale that are what the buyer wants. */
export function findShips(world: World, wish: Wish, portId?: number): ShipClass[] {
  const limit = wish.price === 'money' ? world.trade!.money : wish.price ?? Infinity;
  const order: Record<Sort, (c: ShipClass) => number> = {
    price: (c) => c.price, size: (c) => -(c.capacity || c.cabins || c.spec.length), speed: (c) => -c.spec.maxSpeed,
    value: (c) => -(c.group === 'cargo' || c.group === 'fishing' ? c.capacity / c.price : merit(c) / Math.sqrt(c.price)),
  };
  return SHIP_CLASSES.filter((c) => c.group === wish.group && fits(c.spec, world, wish.harbour) && priceOf(world, c, portId) <= limit)
    .sort((a, b) => order[wish.sort](a) - order[wish.sort](b));
}

export interface Row { label: string; values: [string, string]; /** Which of the two is better, if it can be said. */ better: 0 | 1 | null }
/** Two ships side by side. */
export function compare(world: World, a: ShipClass, b: ShipClass): Row[] {
  const rows: Row[] = [];
  /** `high`: whether more is better, or null if neither is. */
  const add = (label: string, of: (c: ShipClass) => number, text: (n: number, c: ShipClass) => string, high: boolean | null = true): void => {
    const [x, y] = [of(a), of(b)];
    if (!x && !y) return;
    rows.push({ label, values: [text(x, a), text(y, b)], better: high === null || Math.abs(x - y) < 1e-9 ? null : (x > y) === high ? 0 : 1 });
  };
  const t = (n: number): string => (n ? `${n.toLocaleString('en-US')} t` : 'None');
  const count = (n: number): string => (n ? String(n) : 'None');
  const harbours = world.land!.ports;
  add('Price', (c) => c.price, moneyText, false);
  add('Hold', (c) => c.capacity, t);
  add('Passengers', (c) => c.cabins ?? 0, count);
  add('Comfort', (c) => c.comfort ?? 0, (n) => (n ? `${Math.round(100 * n)}%` : 'None'));
  add('Speed', (c) => c.spec.maxSpeed, (n) => `${Math.round(n / KNOT)} knots`);
  add('Length', (c) => c.spec.length, (n) => `${n} m`, null);
  add('Harbours it fits', (c) => harbours.filter((p) => p.maxLength >= c.spec.length).length, (n) => `${n} of ${harbours.length}`);
  add('Fuel for a kilometre', (c) => c.fuel, (n) => (n ? moneyText(n) : 'Needs none'), false);
  add('Time to build', (c) => c.buildTime, (n) => `${Math.ceil(n / 60)} min`, false);
  if (a.capacity && b.capacity) add('Kinds of goods', (c) => GOODS.length - c.refuses.length, (n, c) => (c.group !== 'cargo' ? c.group === 'fishing' ? 'Only its catch' : 'Only what it raises' : `${n} of ${GOODS.length}`));
  const top = Math.max(toughness(a), toughness(b));
  add('Toughness', toughness, (n) => `${Math.round((100 * n) / top)}%`);
  add('Guns', gunnery, (_, c) => { const g = c.spec.guns; return g?.length ? `${g.reduce((s, x) => s + x.barrels, 0)} × ${Math.max(...g.map((x) => x.calibre))} mm` : 'None'; });
  for (const k of ['missiles', 'supersonic', 'cruise', 'drones', 'torpedoes', 'heavy', 'charges', 'mines'] as const) add(STORE_NAME[k], (c) => c.spec.stores?.[k] ?? 0, count);
  add('Missile defence', (c) => c.spec.stores?.interceptors ?? 0, count);
  add('Sonar', (c) => c.spec.sonar ?? 0, (n) => (n ? `${Math.round(n * 100)}%` : 'None'));
  add('Aircraft', (c) => c.spec.helicopters ?? 0, (n, c) => (n ? `${n} ${c.spec.jets ? 'jets' : n > 1 ? 'helicopters' : 'helicopter'}` : 'None'));
  const fittings = (c: ShipClass): string[] => [c.spec.laser && 'Laser', c.spec.jammer && 'Jammer', c.spec.stealth && 'Hard to see', c.spec.mineSonar && 'Mine sonar'].filter((x): x is string => !!x);
  add('Special', (c) => fittings(c).length, (_, c) => fittings(c).join(', ') || 'None', null);
  return rows;
}
