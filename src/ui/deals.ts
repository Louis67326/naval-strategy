import { GOODS, expectedValue } from '../sim/market';
import type { Ship } from '../sim/ship';
import { YOU } from '../sim/politics';
import type { World } from '../sim/world';

/** One thing to do with a ship in harbour, and what the whole trip should bring. */
export interface Deal {
  kind: 'trip' | 'here' | 'people';
  /** Goods to buy here and sell there. Null: the cargo already aboard, or passengers. */
  good: number | null;
  tonnes: number;
  portId: number;
  /** What the goods cost here, or cost when they were bought. */
  cost: number;
  /** What selling should bring. */
  value: number;
  fuel: number;
  dues: number;
  profit: number;
  minutes: number;
}

/** Shares of the most a ship could take that are tried: a full hold is not always best where prices fall fast. */
const SHARES = [1, 0.75, 0.5, 0.25];

const lengths = new WeakMap<World, { revision: number; km: Map<string, number | null> }>();
/** Length of the way by sea, or null if there is none. */
export function seaway(world: World, from: number, to: number): number | null {
  const { revision } = world.estate!;
  let known = lengths.get(world);
  if (!known || known.revision !== revision) lengths.set(world, known = { revision, km: new Map() });
  const key = `${from}|${to}`;
  if (!known.km.has(key)) {
    const { ports } = world.land!;
    const path = world.passage(ports[from]!.centre, ports[to]!.centre, []);
    let at = ports[from]!.centre as { x: number; z: number };
    let sum = 0;
    for (const p of path ?? []) { sum += Math.hypot(p.x - at.x, p.z - at.z); at = p; }
    known.km.set(key, path ? sum / 1000 : null);
  }
  return known.km.get(key)!;
}

/** What one ship could earn from where it lies, the most money for the time first. Uses prices as last seen. */
export function deals(world: World, ship: Ship): Deal[] {
  const trade = world.trade!;
  const here = ship.dockedAt;
  const type = world.classOf(ship);
  if (here === null || !type.capacity && !type.cabins) return [];
  const hold = trade.hold(ship.id);
  const found: Deal[] = [];
  const trip = (portId: number): { fuel: number; dues: number; minutes: number } | null => {
    const km = seaway(world, here, portId);
    if (km === null) return null;
    return {
      fuel: world.estate!.freeFuel ? 0 : km * type.fuel, minutes: (km * 1000) / (0.9 * ship.spec.maxSpeed) / 60,
      dues: world.estate!.harbourOwner(portId) ? Math.round(world.estate!.duesFor(ship.spec.length) * world.companies!.duesShare(portId)) : 0,
    };
  };
  const brings = (portId: number, good: number, tonnes: number, minutes: number): number => {
    const left = Math.floor(tonnes * (1 - (GOODS[good]!.spoils ?? 0)) ** minutes);
    const value = expectedValue(good, trade.reports[portId]!.quotes[good]!.sell, left);
    return value + world.politics!.extra(YOU, portId, good, value);
  };
  const others = world.land!.ports.filter((p) => p.id !== here && p.maxLength >= ship.spec.length);

  if (type.cabins) {
    for (const p of others) {
      const t = trip(p.id);
      if (!t) continue;
      const value = world.passengers!.expected(type, here, p.id, t.minutes * 60 + 40);
      found.push({ kind: 'people', good: null, tonnes: type.cabins, portId: p.id, cost: 0, value, ...t, profit: value - t.fuel - t.dues });
    }
    return found.sort((a, b) => b.profit / (b.minutes + 1) - a.profit / (a.minutes + 1));
  }

  if (hold.length) {
    const cost = hold.reduce((a, l) => a + l.paid, 0);
    const tonnes = trade.loaded(ship.id);
    const value = hold.reduce((a, l) => a + trade.valueAt(ship.id, here, l.good, l.tonnes), 0);
    found.push({ kind: 'here', good: null, tonnes, portId: here, cost, value, fuel: 0, dues: 0, profit: value - cost, minutes: 0 });
    for (const p of others) {
      const t = trip(p.id);
      if (!t) continue;
      const there = hold.reduce((a, l) => a + brings(p.id, l.good, l.tonnes, t.minutes), 0);
      found.push({ kind: 'trip', good: null, tonnes, portId: p.id, cost, value: there, ...t, profit: there - cost - t.fuel - t.dues });
    }
    // With cargo aboard the question is where it fetches most, whatever it cost. Money now is worth more than a little extra later.
    const [sellNow, ...trips] = found as [Deal, ...Deal[]];
    trips.sort((a, b) => b.profit - a.profit);
    const ahead = sellNow.profit > 0 && sellNow.profit >= 0.7 * (trips[0]?.profit ?? 0) || !trips.length;
    return ahead ? [sellNow, ...trips] : trips.flatMap((t, i) => (i === 0 ? [t, sellNow] : [t]));
  }

  for (const p of others) {
    const t = trip(p.id);
    if (!t) continue;
    GOODS.forEach((_, good) => {
      const most = trade.maxBuy(ship.id, type, here, good);
      let best: Deal | null = null;
      for (const share of SHARES) {
        const tonnes = Math.floor(most * share);
        if (!tonnes) continue;
        const cost = trade.markets[here]!.costOf(good, tonnes);
        const value = brings(p.id, good, tonnes, t.minutes);
        const profit = value - cost - t.fuel - t.dues;
        if (profit > 0 && (!best || profit > best.profit)) best = { kind: 'trip', good, tonnes, portId: p.id, cost, value, ...t, profit };
      }
      if (best) found.push(best);
    });
  }
  // A minute more for coming in, unloading and setting out again.
  const rate = (d: Deal): number => d.profit / (d.minutes + 1);
  return found.sort((a, b) => rate(b) - rate(a));
}
