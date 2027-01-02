import { shipClass, type ShipClass } from './catalog';
import { MANNERS, liveryOf, type Company } from './companies';
import { newStop, planLoad, type Stop } from './fleet';
import { GOODS } from './market';
import type { Ship } from './ship';
import { armed } from './shipSpec';
import type { Lot } from './trade';
import type { World } from './world';

/** Who someone else's ship belongs to, and what it is up to. The player's ships have none. */
export interface Foreign {
  company: string;
  role: 'merchant' | 'escort' | 'navy';
  cargo: Lot[];
  /** Port it is bound for, remembered while stopped. */
  bound: number | null;
  /** When it leaves port, or gets under way again after being stopped. */
  nextAt: number;
  /** A merchant gives in when fear reaches courage. */
  courage: number;
  fear: number;
  /** Fear caused by threats alone; words only go so far. */
  threats: number;
  surrendered: boolean;
  /** Has already paid up on this voyage. */
  robbed: boolean;
  /** Player's ship it is fighting. */
  prey: number | null;
  /** Leaving for good at the next port. */
  retiring: boolean;
  /** Shells left in the magazines. Only the navy counts them. */
  shells?: number;
  /** Profit expected from the cargo or passengers aboard. */
  hopes?: number;
  /** Its engine has failed, until then unless someone helps. */
  broken?: number;
  /** To be sold at the next port. */
  leaving?: boolean;
  /** One of the player's routes, given by an owner with more than half the shares. */
  route?: { id: number; stop: number } | null;
}

export interface TrafficState { enabled: boolean; nextAt: number }

export const cargoValue = (cargo: readonly Lot[]): number =>
  cargo.reduce((a, l) => a + l.tonnes * GOODS[l.good]!.base, 0);

/** About what one kind of goods aboard a merchant is worth. */
const LOT_VALUE = 1_200_000;

/** Other companies' ships, going about their business between the same ports. */
export class Traffic {
  enabled = false;
  private nextAt = 0;

  constructor(private readonly world: World) {}

  save(): TrafficState { return { enabled: this.enabled, nextAt: this.nextAt }; }
  restore(s: TrafficState): void { this.enabled = s.enabled; this.nextAt = s.nextAt; }

  merchants(): Ship[] { return this.world.ships.filter((s) => s.foreign?.role === 'merchant' && !s.lost); }

  /** Fill the sea lanes at once, as if ships had been sailing all along. */
  populate(): void {
    this.enabled = true;
    const companies = this.world.companies!;
    if (!companies.list.length) companies.found();
    for (const ship of companies.list.flatMap((c) => companies.firstFleet(c).map((id) => this.launch(c, id)))) {
      this.load(ship);
      this.depart(ship);
      if (!ship.waypoints) continue;
      // Put it part of the way along its passage.
      const { rng } = this.world;
      const path = [{ x: ship.position.x, z: ship.position.z }, ...ship.waypoints];
      const legs = path.slice(1).map((p, k) => Math.hypot(p.x - path[k]!.x, p.z - path[k]!.z));
      const whole = legs.reduce((sum, l) => sum + l, 0);
      let b = path[1]!;
      for (let i = 0; i < 20; i++) {
        let gone = rng.range(0.2, 0.85) * whole;
        let leg = 0;
        while (leg < legs.length - 1 && gone > legs[leg]!) gone -= legs[leg++]!;
        const a = path[leg]!;
        b = path[leg + 1]!;
        const f = Math.min(0.95, gone / Math.max(1, legs[leg]!));
        this.world.place(ship, a.x + (b.x - a.x) * f, a.z + (b.z - a.z) * f, b);
        ship.waypointIndex = leg;
        // Out at sea, and nobody else close by.
        if (i < 15 && this.world.land!.ports.some((p) => Math.hypot(p.centre.x - ship.position.x, p.centre.z - ship.position.z) < 1500)) continue;
        if (!this.world.ships.some((s) => s !== ship && s.dockedAt === null && Math.hypot(s.position.x - ship.position.x, s.position.z - ship.position.z) < 700)) break;
      }
      for (const e of this.escortsOf(ship)) this.world.place(e, ship.position.x + 300, ship.position.z + 300, b);
    }
    companies.adopt();
  }

  guarded(ship: Ship): boolean { return this.escortsOf(ship).length > 0; }
  private escortsOf(ship: Ship): Ship[] {
    return this.world.ships.filter((s) => s.foreign?.role === 'escort' && s.duty?.kind === 'escort' && s.duty.target.id === ship.id);
  }

  private pick<T>(from: readonly T[]): T { return from[Math.floor(this.world.rng.next() * from.length)]!; }

  /** A company's new ship, tied up where it can find something to load or where it was built. */
  launch(company: Company, classId: string, portId?: number): Ship {
    const { world } = this;
    const type = shipClass(classId);
    const ports = world.land!.ports.filter((p) => p.maxLength >= type.spec.length && (type.cabins || p.makes.some((g) => !type.refuses.includes(g))));
    const port = portId ?? this.pick(ports).id;
    const ship = world.berthNew(type.spec, port);
    ship.name = world.freshName(false, Math.floor(world.rng.next() * 997));
    ship.paint = company.paint;
    ship.livery = liveryOf(company.paint);
    ship.foreign = {
      company: company.name, role: 'merchant', cargo: [], bound: null, nextAt: world.time + world.rng.range(10, 120),
      courage: world.rng.range(0.4, 1.5), fear: 0, threats: 0, surrendered: false, robbed: false, prey: null, retiring: false,
    };
    if (portId === undefined && world.companies!.wantsGuard(company, type)) this.guard(ship, world.companies!.guardFor(type));
    return ship;
  }
  /** Valuable ships often have company. */
  guard(ship: Ship, classId: string): void {
    const guard = this.world.berthNew(shipClass(classId).spec, ship.dockedAt!);
    guard.name = this.world.freshName(true, guard.id);
    guard.foreign = { ...ship.foreign!, role: 'escort', cargo: [], courage: 9, hopes: 0, route: null };
    guard.duty = { kind: 'escort', target: { kind: 'ship', id: ship.id }, guarding: ship.id, paused: false };
  }

  /** Where to go next: a stop on the route it was given, or wherever there is money to be made. */
  private nextPort(ship: Ship, type: ShipClass, company: Company): { to: number; stop: Stop } {
    const { world } = this;
    const f = ship.foreign!;
    const from = ship.dockedAt!;
    const route = f.route && world.fleet!.route(f.route.id);
    if (f.route && route && world.companies!.controls(company) && route.stops.every((s) => world.land!.ports[s.portId]!.maxLength >= ship.spec.length)) {
      const here = route.stops[f.route.stop % route.stops.length]!;
      const at = here.portId === from ? here : null;
      if (at) f.route.stop = (f.route.stop + 1) % route.stops.length;
      const to = route.stops[f.route.stop % route.stops.length]!.portId;
      if (to !== from) return { to, stop: at ?? { ...newStop(from), load: 'none' } };
    }
    f.route = null;
    const fit = world.land!.ports.filter((p) => p.id !== from && p.maxLength >= ship.spec.length);
    const open = fit.filter((p) => !world.politics!.closedTo(company.name, p.id));
    const ports = open.length > 1 ? open : fit;
    const away = (a: number, b: number): number => 2500 + Math.hypot(world.land!.ports[a]!.centre.x - world.land!.ports[b]!.centre.x, world.land!.ports[a]!.centre.z - world.land!.ports[b]!.centre.z);
    const rate = (a: number, b: number): number => world.companies!.prospect(type, a, b) / away(a, b);
    const best = ports.map((p) => ({ id: p.id, rate: rate(from, p.id) })).filter((p) => p.rate > 0).sort((a, b) => b.rate - a.rate);
    // Nothing worth carrying from here: go empty to where there is.
    if (!best.length) return { to: ports.map((p) => ({ id: p.id, rate: Math.max(...ports.filter((q) => q !== p).map((q) => rate(p.id, q.id))) / away(from, p.id) })).sort((a, b) => b.rate - a.rate)[0]!.id, stop: newStop(from) };
    const choice = company.character === 'rival' ? 0 : Math.floor(world.rng.next() ** 1.5 * Math.min(4, best.length));
    return { to: best[choice]!.id, stop: newStop(from) };
  }

  /** Buys a cargo for the next port with the company's own money. */
  private load(ship: Ship): void {
    const { world } = this;
    const f = ship.foreign!;
    const company = world.companies!.find(f.company);
    if (!company) return;
    const type = world.classOf(ship);
    const from = ship.dockedAt!;
    const { to, stop } = this.nextPort(ship, type, company);
    const { markets } = world.trade!;
    // Cargo already on its way there will have lowered the price.
    const inbound = GOODS.map((_, good) => this.merchants().filter((s) => s.foreign!.bound === to)
      .reduce((a, s) => a + s.foreign!.cargo.reduce((b, l) => b + (l.good === good ? l.tonnes : 0), 0), 0));
    f.cargo = [];
    f.robbed = false;
    f.hopes = 0;
    f.bound = to;
    if (type.cabins) { f.hopes = world.passengers!.expected(type, from, to, world.companies!.passage(type, from, to)); return; }
    const most = LOT_VALUE * MANNERS[company.character].daring * world.rng.range(0.6, 1.4);
    for (const { good, tonnes } of planLoad(markets[from]!, markets[to]!, type, stop, 0, Math.max(0, 0.95 * company.money), inbound)) {
      const n = Math.min(tonnes, Math.floor(most / GOODS[good]!.base));
      if (n <= 0) continue;
      const paid = markets[from]!.costOf(good, n);
      markets[from]!.take(good, n);
      world.companies!.enter(company, 'cargo', -paid);
      f.cargo.push({ good, tonnes: n, paid });
      f.hopes += markets[to]!.valueOf(good, inbound[good]! + n) - markets[to]!.valueOf(good, inbound[good]!) - paid - world.politics!.laws.duty * n * GOODS[good]!.base;
    }
    f.hopes = Math.max(0, Math.round(f.hopes));
  }

  private depart(ship: Ship): void { this.world.sendTo(ship, ship.foreign!.bound!); }

  /** Twice a second. */
  step(): void {
    if (!this.enabled) return;
    const { world } = this;
    for (const ship of world.ships.filter((s) => s.foreign && !s.lost)) {
      const f = ship.foreign!;
      if (f.retiring) { this.retire(ship); continue; }
      if (f.role === 'escort' && f.prey === null && !world.ships.some((s) => s.id === (ship.duty?.kind === 'escort' ? ship.duty.target.id : -1) && s.foreign && !s.lost)) {
        // Its charge is gone. Look after another of the company's ships, or go home.
        const ward = world.ships.find((s) => s.foreign?.role === 'merchant' && s.foreign.company === f.company && !s.lost && !s.foreign.leaving && !this.guarded(s));
        ship.duty = ward && world.companies!.find(f.company) ? { kind: 'escort', target: { kind: 'ship', id: ward.id }, guarding: ward.id, paused: false } : null;
        if (!ship.duty) f.retiring = true;
      }
      if (f.role === 'merchant') this.trade(ship);
    }
  }

  private trade(ship: Ship): void {
    const f = ship.foreign!;
    const { time } = this.world;
    if (f.broken) {
      const mended = time >= f.broken || ship.dockedAt !== null;
      ship.damage.systems.find((s) => s.id === 'engine')!.health = mended ? 0.9 : 0;
      if (mended) delete f.broken;
    }
    if (f.surrendered) {
      ship.throttleOrder = Math.max(-0.4, Math.min(0, -0.3 * ship.speed));
      ship.rudderOrder = 0;
      if (this.world.mine.some((s) => armed(s.spec) && !s.submerged && !s.lost
        && Math.hypot(s.position.x - ship.position.x, s.position.z - ship.position.z) < 4000)) f.nextAt = time + 90;
      if (time < f.nextAt) return;
      f.surrendered = false;
      f.fear = 0;
      f.threats = 0;
      this.depart(ship);
      return;
    }
    if (ship.dockedAt === null) {
      if (ship.destination === null && f.bound !== null) this.depart(ship);
      return;
    }
    if (f.bound === ship.dockedAt) { // just arrived
      this.unload(ship);
      this.world.estate!.dues(ship);
      f.bound = null;
      f.fear = 0;
      f.threats = 0;
      f.nextAt = time + this.world.rng.range(60, 200);
    }
    const companies = this.world.companies!;
    if (f.leaving) { companies.sell(ship); return; }
    if (time < f.nextAt || !companies.find(f.company) || !this.world.fairwayClear(ship)) return;
    companies.refit(ship);
    for (const e of this.escortsOf(ship)) companies.refit(e);
    this.load(ship);
    this.depart(ship);
  }

  /** Everything aboard is sold here, and duty paid on it. */
  private unload(ship: Ship): void {
    const { world } = this;
    const f = ship.foreign!;
    const company = world.companies!.find(f.company);
    const market = world.trade!.markets[ship.dockedAt!]!;
    const duty = world.politics!.laws.duty * cargoValue(f.cargo);
    world.navy!.receive(duty);
    if (company) world.companies!.enter(company, 'duty', -duty);
    for (const l of f.cargo) {
      if (company) {
        const value = market.valueOf(l.good, l.tonnes);
        world.companies!.enter(company, 'cargo', value + world.politics!.extra(company.name, ship.dockedAt!, l.good, value));
        world.politics!.sold(company.name, ship.dockedAt!, l.good, l.tonnes, value);
      }
      market.add(l.good, l.tonnes);
    }
    f.cargo = [];
    f.hopes = 0;
    const ashore = world.passengers!.land(ship);
    if (ashore && company) world.companies!.enter(company, 'cargo', ashore.money);
  }

  /** Sail to the nearest port and leave the game there. */
  private retire(ship: Ship): void {
    if (ship.dockedAt !== null) {
      if (ship.foreign!.role === 'navy') this.world.navy!.takeIn(ship);
      if (ship.foreign!.role === 'navy') this.world.removeShip(ship); else this.world.companies!.sell(ship);
      return;
    }
    if (ship.destination !== null) return;
    const ports = this.world.land!.ports.filter((p) => p.maxLength >= ship.spec.length);
    const away = (p: { centre: { x: number; z: number } }): number => Math.hypot(p.centre.x - ship.position.x, p.centre.z - ship.position.z);
    this.world.sendTo(ship, ports.reduce((a, b) => (away(b) < away(a) ? b : a)).id);
  }
}
