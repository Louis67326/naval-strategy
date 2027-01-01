import { SHIP_CLASSES, shipClass } from './catalog';
import type { DamageState } from './damage';
import type { Point } from './navigation';
import { STORE_PRICE } from './ordnance';
import type { Ship } from './ship';
import type { ShipSpec, StoreKind, Stores } from './shipSpec';
import type { Lot } from './trade';
import { cargoValue } from './traffic';
import type { World } from './world';

/** A navy ship lying in port, with only what has been paid for aboard. */
export interface Hull {
  classId: string;
  name: string;
  portId: number;
  stores: Stores | null;
  shells: number;
  /** What repairs will cost, and the damage until they are paid for. */
  repairs: number;
  damage: DamageState | null;
  readyAt: number;
}
export interface NavyState {
  money: number;
  hulls: Hull[];
  orders: { classId: string; portId: number; readyAt: number }[];
}

/** Share of every cargo landed by other companies. This is all the navy lives on, apart from fines. */
const DUTY = 0.1;
const START_MONEY = 1_500_000;
/** What it does not spend goes back to the companies. */
const MOST_MONEY = 10_000_000;
/** Seconds of steady fire that a full magazine holds. */
const FIRE_TIME = 240;
const TURNAROUND = 180;
/** What the navy would like to have, in the order it buys. */
const ESTABLISHMENT: [classId: string, count: number][] = 
  [['patrol', 2], ['corvette', 1], ['frigate', 3], ['submarine', 1], ['missileboat', 1], ['destroyer', 2], ['cruiser', 1]];
/** What it has bought by the time the game begins, and where it lies. */
const FOUNDED: [classId: string, portId: number][] = [['patrol', 7], ['patrol', 3], ['frigate', 0], ['frigate', 5], ['destroyer', 0], ['submarine', 7]];

export const fullShells = (spec: ShipSpec): number => (spec.guns ?? []).reduce((a, g) => a + g.barrels * Math.round(FIRE_TIME / g.reload), 0);
const shellPrice = (spec: ShipSpec): number => spec.guns?.[0]?.shellCost ?? 0;

/** The navy's money and ships. It sends out nothing that it has not bought, and fires nothing it has not paid for. */
export class Navy {
  money = START_MONEY;
  hulls: Hull[] = [];
  orders: NavyState['orders'] = [];

  constructor(private readonly world: World) {
    for (const [classId, portId] of FOUNDED) this.commission(classId, portId, true);
  }

  save(): NavyState { return JSON.parse(JSON.stringify({ money: this.money, hulls: this.hulls, orders: this.orders })) as NavyState; }
  restore(s: NavyState): void { this.money = s.money; this.hulls = s.hulls; this.orders = s.orders; }
  /** Games from before the navy kept accounts: ships already out are part of its first fleet. */
  adopt(): void {
    for (const ship of this.atSea) {
      ship.foreign!.shells ??= fullShells(ship.spec);
      const at = this.hulls.findIndex((h) => h.classId === this.world.classOf(ship).id);
      if (at >= 0) this.hulls.splice(at, 1);
    }
  }

  get atSea(): Ship[] { return this.world.ships.filter((s) => s.foreign?.role === 'navy' && !s.lost); }
  /** Every ship it owns, by class. */
  count(classId: string): number {
    return this.hulls.filter((h) => h.classId === classId).length + this.atSea.filter((s) => this.world.classOf(s).id === classId).length;
  }
  /** In words, for the player. */
  get strength(): string {
    const parts = SHIP_CLASSES.map((c) => [c.spec.name.toLowerCase(), this.count(c.id)] as const).filter(([, n]) => n > 0)
      .map(([name, n]) => `${n} ${name}${n > 1 ? 's' : ''}`);
    return parts.length ? parts.join(', ') : 'no ships left';
  }

  tax(cargo: readonly Lot[]): void { this.receive(DUTY * cargoValue(cargo)); }
  receive(amount: number): void { this.money = Math.min(MOST_MONEY, this.money + amount); }

  private commission(classId: string, portId: number, armed: boolean): void {
    const { spec } = shipClass(classId);
    const kind = spec.name.toLowerCase();
    let n = 1;
    while (this.hulls.some((h) => h.name === `Navy ${kind} ${n}`) || this.world.ships.some((s) => s.name === `Navy ${kind} ${n}`)) n++;
    const empty = spec.stores && Object.fromEntries(Object.keys(spec.stores).map((k) => [k, 0])) as unknown as Stores;
    this.hulls.push({
      classId, name: `Navy ${kind} ${n}`, portId, stores: spec.stores ? { ...(armed ? spec.stores : empty!) } : null,
      shells: armed ? fullShells(spec) : 0, repairs: 0, damage: null, readyAt: 0,
    });
  }

  /** A ship of this class, or failing that a smaller one, that is ready for sea. The one nearest to the trouble goes. */
  dispatch(classId: string, trouble: Point): Ship | null {
    const { world } = this;
    const price = shipClass(classId).price;
    const away = (h: Hull): number => {
      const { centre } = world.land!.ports[h.portId]!;
      return Math.hypot(centre.x - trouble.x, centre.z - trouble.z);
    };
    const value = (h: Hull): number => shipClass(h.classId).price;
    const fit = this.hulls.filter((h) => h.readyAt <= world.time && h.repairs === 0 && value(h) <= price && away(h) > 1200
      && (h.shells > 0 || (h.stores?.torpedoes ?? 0) > 0));
    const hull = fit.sort((a, b) => value(b) - value(a) || away(a) - away(b))[0];
    if (!hull) return null;
    this.hulls.splice(this.hulls.indexOf(hull), 1);
    const ship = world.berthNew(shipClass(hull.classId).spec, hull.portId);
    ship.name = hull.name;
    ship.stores = hull.stores;
    ship.foreign = {
      company: 'Navy', role: 'navy', cargo: [], bound: null, nextAt: 0, courage: 9, fear: 0, threats: 0,
      surrendered: false, robbed: false, prey: null, retiring: false, shells: hull.shells,
    };
    return ship;
  }

  /** Back in port. It has to be repaired and loaded again before it can go out. */
  takeIn(ship: Ship): void {
    const { damage, foreign } = ship;
    const repairs = this.world.trade!.repairCost(this.world.classOf(ship), damage.repairShare);
    this.hulls.push({
      classId: this.world.classOf(ship).id, name: ship.name, portId: ship.dockedAt!, stores: ship.stores,
      shells: foreign!.shells ?? 0, repairs, damage: repairs ? damage.save() : null, readyAt: this.world.time + TURNAROUND,
    });
  }

  /** Nothing left to fight with. */
  spent(ship: Ship): boolean {
    return ship.foreign!.shells === 0 && !ship.stores?.missiles && !ship.stores?.torpedoes;
  }
  /** Fuel is paid for as it is burnt. */
  burn(cost: number): void { this.money = Math.max(0, this.money - cost); }

  /** Buys one thing if there is money for it. */
  private pay(cost: number): boolean {
    if (cost > this.money) return false;
    this.money -= cost;
    return true;
  }

  /** Once a second: mend and load what there is, then buy what is missing. */
  step(): void {
    const { time } = this.world;
    for (const o of this.orders.filter((q) => q.readyAt <= time)) {
      this.orders.splice(this.orders.indexOf(o), 1);
      this.commission(o.classId, o.portId, false);
    }
    for (const h of this.hulls) if (!this.fitOut(h)) return; // first things first
    // Losses are made good one ship at a time.
    if (this.orders.length) return;
    const next = ESTABLISHMENT.find(([id, n]) => this.count(id) < n);
    if (!next) return;
    const type = shipClass(next[0]);
    if (!this.pay(type.price)) return;
    const yards = this.world.land!.ports.filter((p) => p.shipyard && p.maxLength >= type.spec.length);
    const yard = yards[Math.floor(time / 60) % yards.length]!;
    this.orders.push({ classId: type.id, portId: yard.id, readyAt: time + type.buildTime });
  }

  /** Returns false when something is needed that the navy cannot pay for yet. */
  private fitOut(h: Hull): boolean {
    const { spec } = shipClass(h.classId);
    if (h.repairs > 0) {
      if (!this.pay(h.repairs)) return false;
      h.repairs = 0;
      h.damage = null;
    }
    const price = shellPrice(spec);
    const missing = fullShells(spec) - h.shells;
    const shells = Math.min(missing, price ? Math.floor(this.money / price) : 0);
    if (shells > 0 && this.pay(shells * price)) h.shells += shells;
    if (shells < missing) return false;
    for (const kind of Object.keys(spec.stores ?? {}) as StoreKind[]) {
      while (h.stores![kind] < spec.stores![kind]) {
        if (!this.pay(STORE_PRICE[kind])) return false;
        h.stores![kind]++;
      }
    }
    return true;
  }
}
