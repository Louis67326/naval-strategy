import { clamp } from './math';

export type GoodId = 'grain' | 'coal' | 'oil' | 'steel' | 'vehicles' | 'machinery' | 'electronics' | 'food' | 'gas' | 'timber' | 'chemicals' | 'fuel' | 'cement' | 'livestock';

export interface Good {
  id: GoodId;
  name: string;
  /** Price per tonne when stock is normal. */
  base: number;
  /** Tonnes a port normally holds: several of the largest shiploads where it is made. */
  normalStock: number;
  /** Room one tonne takes in a hold, in tonnes of capacity. */
  bulk: number;
  /** Share lost in every minute at sea. */
  spoils?: number;
}

/** Order matters: markets are stored as lists in this order. */
export const GOODS: readonly Good[] = [
  { id: 'grain', name: 'Grain', base: 60, normalStock: 240000, bulk: 1 },
  { id: 'coal', name: 'Coal', base: 75, normalStock: 240000, bulk: 1 },
  { id: 'oil', name: 'Crude oil', base: 90, normalStock: 200000, bulk: 1 },
  { id: 'steel', name: 'Steel', base: 140, normalStock: 240000, bulk: 1 },
  { id: 'vehicles', name: 'Vehicles', base: 420, normalStock: 80000, bulk: 3 },
  { id: 'machinery', name: 'Machinery', base: 600, normalStock: 48000, bulk: 5 },
  { id: 'electronics', name: 'Electronics', base: 1500, normalStock: 24000, bulk: 10 },
  { id: 'food', name: 'Fresh food', base: 480, normalStock: 30000, bulk: 1, spoils: 0.01 },
  { id: 'gas', name: 'Liquid gas', base: 260, normalStock: 125000, bulk: 1 },
  { id: 'timber', name: 'Timber', base: 130, normalStock: 200000, bulk: 1.6 },
  { id: 'chemicals', name: 'Chemicals', base: 320, normalStock: 120000, bulk: 1 },
  { id: 'fuel', name: 'Refined fuel', base: 170, normalStock: 220000, bulk: 1 },
  { id: 'cement', name: 'Cement', base: 80, normalStock: 240000, bulk: 1 },
  { id: 'livestock', name: 'Livestock', base: 800, normalStock: 24000, bulk: 4, spoils: 0.003 },
];
export const goodIndex = (id: GoodId): number => GOODS.findIndex((g) => g.id === id);

export interface PortTrade { makes: readonly GoodId[]; needs: readonly GoodId[] }
/** What each port makes and needs at the start, in the order of PORT_DEFINITIONS. */
export const PORT_TRADE: readonly PortTrade[] = [
  { makes: ['machinery', 'vehicles', 'fuel'], needs: ['grain', 'steel', 'oil', 'food', 'timber', 'livestock'] },
  { makes: ['coal', 'steel', 'cement'], needs: ['grain', 'electronics', 'gas', 'chemicals', 'fuel'] },
  { makes: ['grain', 'timber'], needs: ['coal', 'machinery', 'cement', 'fuel'] },
  { makes: ['oil', 'gas', 'timber'], needs: ['vehicles', 'grain', 'machinery', 'cement', 'livestock'] },
  { makes: ['electronics'], needs: ['grain', 'coal', 'food', 'timber', 'fuel'] },
  { makes: ['electronics', 'machinery', 'chemicals'], needs: ['coal', 'steel', 'oil', 'gas', 'timber', 'cement', 'livestock'] },
  { makes: ['grain', 'food', 'livestock'], needs: ['electronics', 'vehicles', 'chemicals', 'fuel'] },
  { makes: ['grain', 'coal', 'chemicals'], needs: ['steel', 'oil', 'machinery', 'gas'] },
];

const SURPLUS = 1.6;
/** What a second factory for the same goods adds. */
const EXTRA = 0.5;
const SHORTAGE = 0.6;
/** Price follows (normal / stock) ^ 0.5, held between these multiples of the base price. */
const LOWEST = 0.4;
const HIGHEST = 2.5;
/** Half the gap between buying and selling price. */
const HALF_SPREAD = 0.02;
/** Seconds for a disturbed stock to recover most of the way. */
const RECOVERY = 900;

export interface Quote { buy: number; sell: number }

/** One port's stocks. Prices come only from stock, so buying and selling move them. */
export class Market {
  readonly stock: number[];
  private settled: number[] = [];

  constructor(private readonly portId: number, stock?: number[], trade: PortTrade = PORT_TRADE[portId]!) {
    this.follow(trade);
    // Goods that came into the game later start at their usual level.
    this.stock = this.settled.map((usual, i) => stock?.[i] ?? usual);
  }

  /** Stocks drift towards what this much making and needing leads to. */
  follow(trade: PortTrade): void {
    this.settled = GOODS.map((g, i) => {
      const factories = trade.makes.filter((id) => id === g.id).length;
      const role = factories ? SURPLUS + EXTRA * (factories - 1) : trade.needs.includes(g.id) ? SHORTAGE : 1;
      const local = 1 + 0.08 * Math.sin(this.portId * 2.4 + i * 1.7); // small fixed differences between ports
      return g.normalStock * role * local;
    });
  }

  /** Price per tonne before the buy/sell gap. */
  private level(good: number, stock: number): number {
    const g = GOODS[good]!;
    return g.base * (stock <= 0 ? HIGHEST : clamp(Math.sqrt(g.normalStock / stock), LOWEST, HIGHEST));
  }

  quote(good: number): Quote {
    const p = this.level(good, this.stock[good]!);
    return { buy: p * (1 + HALF_SPREAD), sell: p * (1 - HALF_SPREAD) };
  }

  /** Value of moving stock between two levels, charging each tonne its own price. */
  private area(good: number, from: number, to: number): number {
    const { base, normalStock: n } = GOODS[good]!;
    const scarce = n / HIGHEST ** 2; // below this the price is at its ceiling
    const plenty = n / LOWEST ** 2; // above this it is at its floor
    const total = (s: number): number => base * (
      HIGHEST * Math.min(s, scarce)
      + 2 * Math.sqrt(n) * (Math.sqrt(clamp(s, scarce, plenty)) - Math.sqrt(scarce))
      + LOWEST * Math.max(0, s - plenty));
    return total(to) - total(from);
  }

  /** Cost of any amount. What the port does not have it brings in at its highest price, so it never runs out. */
  costOf(good: number, tonnes: number): number {
    const s = this.stock[good]!;
    return Math.ceil(this.area(good, s - tonnes, s) * (1 + HALF_SPREAD));
  }
  valueOf(good: number, tonnes: number): number {
    const s = this.stock[good]!;
    return Math.floor(this.area(good, s, s + tonnes) * (1 - HALF_SPREAD));
  }

  take(good: number, tonnes: number): void { this.stock[good] = Math.max(0, this.stock[good]! - tonnes); }
  add(good: number, tonnes: number): void { this.stock[good]! += tonnes; }

  /** Local production and consumption pull stock back to its usual level. */
  recover(seconds: number): void {
    const f = 1 - Math.exp(-seconds / RECOVERY);
    for (let i = 0; i < this.stock.length; i++) this.stock[i]! += (this.settled[i]! - this.stock[i]!) * f;
  }
}

/** What a sale is likely to bring where the price for one tonne was last seen to be this. Selling more brings the price down. */
export function expectedValue(good: number, seen: number, tonnes: number): number {
  const g = GOODS[good]!;
  const stock = g.normalStock * (g.base / (seen / (1 - HALF_SPREAD))) ** 2;
  return new Market(0, GOODS.map((_, i) => (i === good ? stock : 1)), { makes: [], needs: [] }).valueOf(good, tonnes);
}
