import { bulkIn, shipClass, type ShipClass } from './catalog';
import type { Land, Port } from './land';
import { GOODS, Market, type Quote } from './market';
import { YOU, type Politics } from './politics';

export const STARTING_MONEY = 60_000;
export const MAX_FLEET = 16;
const ADVANCE = 20_000;
const RESALE = 0.25;

/** One kind of goods in a hold. `paid` is what the whole lot cost, and `here` how much was bought at which port last. */
export interface Lot { good: number; tonnes: number; paid: number; here?: { portId: number; tonnes: number } }
export interface Order { classId: string; portId: number; readyAt: number }
/** Prices as the player last saw them. */
export interface Report { time: number; quotes: Quote[] }

export interface TradeState {
  money: number;
  stocks: number[][];
  reports: Report[];
  holds: [shipId: number, lots: Lot[]][];
  orders: Order[];
}

export type Result = { ok: true; message: string; profit?: number } | { ok: false; message: string };
const fail = (message: string): Result => ({ ok: false, message });
const tonnesText = (t: number): string => `${t.toLocaleString('en-US')} t`;
export const moneyText = (m: number): string => `$${Math.round(m).toLocaleString('en-US')}`;

/** The player's money, cargo and orders, and every port's market. Knows nothing of physics. */
export class Trade {
  money: number;
  readonly markets: Market[];
  readonly reports: Report[];
  readonly orders: Order[];
  private readonly holds: Map<number, Lot[]>;
  /** Agreements, disputes and subsidies that change what a sale brings. */
  politics: Pick<Politics, 'extra' | 'sold'> | null = null;

  constructor(readonly land: Land, saved?: TradeState) {
    this.money = saved?.money ?? STARTING_MONEY;
    this.markets = land.ports.map((p) => new Market(p.id, saved?.stocks[p.id], p));
    this.reports = saved ? structuredCloneOf(saved.reports).map((r, i) => ({ ...r, quotes: quotesOf(this.markets[i]!).map((q, g) => r.quotes[g] ?? q) })) : this.markets.map((m) => ({ time: 0, quotes: quotesOf(m) }));
    this.orders = saved ? structuredCloneOf(saved.orders) : [];
    this.holds = new Map(saved ? structuredCloneOf(saved.holds) : []);
  }

  save(): TradeState {
    return structuredCloneOf({
      money: this.money, stocks: this.markets.map((m) => m.stock), reports: this.reports,
      holds: [...this.holds], orders: this.orders,
    });
  }

  /** A new harbour opens its market. */
  openPort(port: Port, time: number): void {
    const market = new Market(port.id, undefined, port);
    this.markets.push(market);
    this.reports.push({ time, quotes: quotesOf(market) });
  }

  port(id: number): Port { return this.land.ports[id]!; }
  hold(shipId: number): readonly Lot[] { return this.holds.get(shipId) ?? []; }
  loaded(shipId: number): number { return this.hold(shipId).reduce((s, l) => s + l.tonnes, 0); }
  /** Room taken up, in tonnes of capacity. */
  filled(shipId: number, type: ShipClass): number { return this.hold(shipId).reduce((s, l) => s + l.tonnes * bulkIn(type, l.good), 0); }
  carrying(shipId: number, good: number): number { return this.hold(shipId).find((l) => l.good === good)?.tonnes ?? 0; }

  /** Most the ship could buy here, limited by space and money. */
  maxBuy(shipId: number, type: ShipClass, portId: number, good: number): number {
    if (type.refuses.includes(GOODS[good]!.id)) return 0;
    const market = this.markets[portId]!;
    let hi = Math.floor(Math.max(0, type.capacity - this.filled(shipId, type)) / bulkIn(type, good));
    if (market.costOf(good, hi) <= this.money) return hi;
    let lo = 0;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (market.costOf(good, mid) <= this.money) lo = mid; else hi = mid;
    }
    return lo;
  }

  buy(shipId: number, type: ShipClass, portId: number, good: number, tonnes: number): Result {
    if (!Number.isInteger(tonnes) || tonnes <= 0) return fail('Choose how much to buy.');
    if (tonnes > this.maxBuy(shipId, type, portId, good)) return fail('Not enough money or space.');
    const market = this.markets[portId]!;
    const cost = market.costOf(good, tonnes);
    this.money -= cost;
    market.take(good, tonnes);
    const lots = this.holds.get(shipId) ?? [];
    const lot = lots.find((l) => l.good === good);
    if (lot) { lot.tonnes += tonnes; lot.paid += cost; } else lots.push({ good, tonnes, paid: cost });
    const bought = lots.find((l) => l.good === good)!;
    bought.here = { portId, tonnes: tonnes + (bought.here?.portId === portId ? bought.here.tonnes : 0) };
    this.holds.set(shipId, lots);
    return { ok: true, message: `Bought ${tonnesText(tonnes)} of ${GOODS[good]!.name.toLowerCase()} for ${moneyText(cost)}.` };
  }

  /** Goods aboard that were not bought in this very port. Only these count for contracts and bonuses. */
  brought(shipId: number, portId: number, good: number): number {
    const lot = this.hold(shipId).find((l) => l.good === good);
    return !lot ? 0 : Math.max(0, lot.tonnes - (lot.here?.portId === portId ? lot.here.tonnes : 0));
  }
  /** What a sale would bring, with everything that has been agreed. */
  valueAt(shipId: number, portId: number, good: number, tonnes: number): number {
    const value = this.markets[portId]!.valueOf(good, tonnes);
    return value + (this.politics?.extra(YOU, portId, good, this.counted(shipId, portId, good, tonnes, value)) ?? 0);
  }
  /** The part of a sale's value that bonuses are paid on. */
  private counted(shipId: number, portId: number, good: number, tonnes: number, value: number): number {
    return tonnes > 0 ? (value * Math.min(tonnes, this.brought(shipId, portId, good))) / tonnes : 0;
  }
  /** Takes goods out of the hold, and returns what they cost. */
  handOver(shipId: number, good: number, tonnes: number): number {
    const lots = this.holds.get(shipId)!;
    const lot = lots.find((l) => l.good === good)!;
    const paid = (lot.paid * tonnes) / lot.tonnes;
    lot.tonnes -= tonnes;
    lot.paid -= paid;
    if (lot.here) lot.here.tonnes = Math.min(lot.here.tonnes, lot.tonnes);
    this.holds.set(shipId, lots.filter((l) => l.tonnes > 0));
    return paid;
  }

  sell(shipId: number, portId: number, good: number, tonnes: number): Result {
    if (!Number.isInteger(tonnes) || tonnes <= 0) return fail('Choose how much to sell.');
    const lots = this.holds.get(shipId) ?? [];
    const lot = lots.find((l) => l.good === good);
    if (!lot || lot.tonnes < tonnes) return fail('You are not carrying that much.');
    const market = this.markets[portId]!;
    const counted = this.counted(shipId, portId, good, tonnes, market.valueOf(good, tonnes));
    const value = this.valueAt(shipId, portId, good, tonnes);
    this.money += value;
    market.add(good, tonnes);
    const paid = this.handOver(shipId, good, tonnes);
    this.politics?.sold(YOU, portId, good, tonnes, counted);
    const profit = Math.round(value - paid);
    return {
      ok: true, profit,
      message: `Sold ${tonnesText(tonnes)} of ${GOODS[good]!.name.toLowerCase()} for ${moneyText(value)}: `
        + `${profit >= 0 ? 'profit' : 'loss'} ${moneyText(Math.abs(profit))}.`,
    };
  }

  fleetFull(ships: number): string | null { return ships + this.orders.length >= MAX_FLEET ? `Your fleet is limited to ${MAX_FLEET} ships.` : null; }
  order(classId: string, portId: number, time: number, fleetSize: number, price = shipClass(classId).price): Result {
    const type = shipClass(classId);
    if (!this.port(portId).shipyard) return fail('There is no shipyard here.');
    if (type.spec.length > this.port(portId).maxLength) return fail('This yard is too small for that ship.');
    const full = this.fleetFull(fleetSize);
    if (full) return fail(full);
    if (price > this.money) return fail('You cannot afford that ship yet.');
    this.money -= price;
    this.orders.push({ classId, portId, readyAt: time + type.buildTime });
    return { ok: true, message: `${type.spec.name} ordered. Ready at ${this.port(portId).name} in ${Math.ceil(type.buildTime / 60)} min.` };
  }

  /** A share of everything in the hold is destroyed. What is left keeps its cost. */
  loseCargo(shipId: number, share: number): void {
    const lots = this.holds.get(shipId);
    if (!lots) return;
    for (const lot of lots) lot.tonnes = Math.floor(lot.tonnes * (1 - share));
    this.holds.set(shipId, lots.filter((l) => l.tonnes > 0));
  }
  /** A minute at sea: fresh goods go off. What is left keeps its cost. */
  spoil(shipId: number): void {
    const lots = this.holds.get(shipId);
    if (!lots?.some((l) => GOODS[l.good]!.spoils)) return;
    for (const lot of lots) lot.tonnes -= Math.ceil(lot.tonnes * (GOODS[lot.good]!.spoils ?? 0));
    this.holds.set(shipId, lots.filter((l) => l.tonnes > 0));
  }
  /** Goods brought up from the sea bed. */
  find(shipId: number, good: number, tonnes: number): void {
    const lots = this.holds.get(shipId) ?? [];
    const lot = lots.find((l) => l.good === good);
    if (lot) lot.tonnes += tonnes; else lots.push({ good, tonnes, paid: 0 });
    this.holds.set(shipId, lots);
  }
  /** Cargo that cost nothing. */
  seize(shipId: number, cargo: readonly Lot[]): void { this.holds.set(shipId, cargo.map((l) => ({ ...l, paid: 0 }))); }
  /** Cargo that comes with a ship, at what it cost. */
  stow(shipId: number, cargo: readonly Lot[]): void { this.holds.set(shipId, cargo.map((l) => ({ ...l }))); }
  forget(shipId: number): void { this.holds.delete(shipId); }

  /** Second-hand price of a ship in this condition. */
  resale(type: ShipClass, share: number): number { return Math.floor(type.price * Math.max(0.1, RESALE - share)); }
  repairCost(type: ShipClass, share: number): number { return Math.ceil(type.price * share); }

  /** Removes and returns orders that are finished. */
  takeDeliveries(time: number): Order[] {
    const ready = this.orders.filter((o) => o.readyAt <= time);
    if (ready.length) this.orders.splice(0, this.orders.length, ...this.orders.filter((o) => o.readyAt > time));
    return ready;
  }

  /** Fuel and shells are paid as you go, and never leave you in debt. */
  payRunning(amount: number): void { this.money = Math.max(0, this.money - amount); }

  /** Visiting a port refreshes what you know of its prices. */
  visit(portId: number, time: number): void {
    this.reports[portId] = { time, quotes: quotesOf(this.markets[portId]!) };
  }

  recover(seconds: number): void { for (const m of this.markets) m.recover(seconds); }

  /**
   * A trader with next to nothing gets a small advance, so the game can always go on.
   * Cargo anywhere or a ship on order counts as having something.
   */
  relieve(): boolean {
    const cargo = [...this.holds.values()].some((lots) => lots.length > 0);
    if (cargo || this.orders.length || this.money >= ADVANCE / 4) return false;
    this.money += ADVANCE;
    return true;
  }
}

const quotesOf = (m: Market): Quote[] => GOODS.map((_, i) => m.quote(i));
/** Saved data is plain JSON, so this is an exact deep copy. */
function structuredCloneOf<T>(value: T): T { return JSON.parse(JSON.stringify(value)) as T; }
