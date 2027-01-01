import type { ShipClass } from './catalog';
import { GOODS, type Market } from './market';
import { approach, clamp } from './math';
import type { Port } from './land';
import type { Point } from './navigation';
import type { Ship } from './ship';
import type { Result, Trade } from './trade';
import type { World } from './world';

/** What to take on at a stop: a kind of goods, whatever pays best at the next stop, or nothing. */
export type Load = number | 'best' | 'none';

export interface Stop {
  portId: number;
  load: Load;
  /** Dearest price worth paying, as a multiple of the normal one. Null: any that still makes a profit. */
  payUpTo: number | null;
  /** Lowest price to sell at, as a multiple of the normal one. Null: any. */
  sellFrom: number | null;
  /** Share of the hold to fill. */
  fill: number;
  /** Stay until the load is complete and everything for this port is sold. */
  wait: boolean;
  /** Points at sea to pass through on the way to the next stop. */
  via: Point[];
}
export const newStop = (portId: number): Stop =>
  ({ portId, load: 'best', payUpTo: null, sellFrom: null, fill: 1, wait: false, via: [] });

export interface Route {
  id: number;
  name: string;
  stops: Stop[];
  /** Cargoes sold. */
  sales: number;
  shipsLost: number;
  /** When money first moved. */
  since: number | null;
  /** Profit in each recent ten-minute slot. */
  ledger: { slot: number; amount: number }[];
}

export interface RouteDuty {
  kind: 'route';
  routeId: number;
  /** Stop the ship is heading for, or is at. */
  stop: number;
  /** When loading ends; null on arrival. */
  ready: number | null;
  waiting: boolean;
  /** The player has taken over. */
  paused: boolean;
}
export type Protected = { kind: 'ship' | 'route'; id: number };
export interface EscortDuty {
  kind: 'escort';
  target: Protected;
  /** Ship being guarded now. */
  guarding: number | null;
  path: Point[] | null;
  planAt: number;
  paused: boolean;
}
export type Duty = RouteDuty | EscortDuty;

export interface FleetState { routes: Route[]; nextRouteId: number; reserve: number }

const SLOT = 600;
const SLOTS = 6;
const TURNAROUND = 25; // seconds alongside
const RETRY = 5;
const CHUNKS = 40;
/** Escorts this far from their station find their own way round land. */
const FAR = 1500;
const STANDOFF = 850;
const ENTRANCE = 2000;
export const MAX_STOPS = 8;
const MAX_ROUTES = 20;

const ok = (message: string): Result => ({ ok: true, message });
const fail = (message: string): Result => ({ ok: false, message });
const copy = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

/**
 * What to buy for the next port: a little at a time of whatever earns most per tonne, since each
 * tonne raises the price here and lowers it there. `inbound` is cargo already on its way there.
 */
export function planLoad(
  from: Market, to: Market, type: ShipClass, stop: Stop, loaded: number, money: number, inbound: readonly number[],
): { good: number; tonnes: number }[] {
  if (stop.load === 'none') return [];
  let space = Math.floor(type.capacity * stop.fill - loaded);
  let purse = money;
  const options = GOODS.map((g, good) => ({ g, good }))
    .filter(({ g, good }) => !type.refuses.includes(g.id) && (stop.load === 'best' || stop.load === good))
    .map(({ g, good }) => ({
      good, base: g.base, tonnes: 0,
      chunk: Math.ceil(Math.min(space, from.stock[good]!, money / from.quote(good).buy) / CHUNKS),
    }));
  while (space > 0) {
    let best: { option: (typeof options)[number]; n: number; cost: number; gain: number } | null = null;
    for (const o of options) {
      const n = Math.min(o.chunk, space, Math.floor(from.stock[o.good]!) - o.tonnes);
      if (n <= 0) continue;
      const cost = from.costOf(o.good, o.tonnes + n) - from.costOf(o.good, o.tonnes);
      if (cost > purse || (stop.payUpTo !== null && cost / n > stop.payUpTo * o.base)) continue;
      const before = inbound[o.good]! + o.tonnes;
      const gain = (to.valueOf(o.good, before + n) - to.valueOf(o.good, before) - cost) / n;
      if (gain > 0 && (!best || gain > best.gain)) best = { option: o, n, cost, gain };
    }
    if (!best) break;
    best.option.tonnes += best.n;
    space -= best.n;
    purse -= best.cost;
  }
  return options.filter((o) => o.tonnes > 0).map(({ good, tonnes }) => ({ good, tonnes }));
}

/** How much of a lot can be sold before the price drops below the floor. */
export function planSale(market: Market, good: number, tonnes: number, sellFrom: number | null): number {
  if (sellFrom === null) return tonnes;
  const floor = sellFrom * GOODS[good]!.base;
  const chunk = Math.ceil(tonnes / CHUNKS);
  let n = 0;
  while (n < tonnes) {
    const next = Math.min(tonnes, n + chunk);
    if ((market.valueOf(good, next) - market.valueOf(good, n)) / (next - n) < floor) break;
    n = next;
  }
  return n;
}

/** Trade routes and escorts: the part of the fleet that runs itself. */
export class Fleet {
  routes: Route[] = [];
  /** Ships on routes never spend the last of this on cargo or repairs. */
  reserve = 0;
  private nextRouteId = 1;

  constructor(private readonly world: World, private readonly trade: Trade) {}

  save(): FleetState { return copy({ routes: this.routes, nextRouteId: this.nextRouteId, reserve: this.reserve }); }
  restore(s: FleetState): void {
    if (!Array.isArray(s.routes)) throw new Error('This save is damaged');
    const { routes, nextRouteId, reserve } = copy(s);
    this.routes = routes;
    this.nextRouteId = nextRouteId;
    this.reserve = reserve;
  }

  route(id: number): Route | undefined { return this.routes.find((r) => r.id === id); }
  shipsOn(routeId: number): Ship[] {
    return this.world.ships.filter((s) => s.duty?.kind === 'route' && s.duty.routeId === routeId);
  }
  escortsOf(target: Protected): Ship[] {
    return this.world.ships.filter((s) => s.duty?.kind === 'escort' && s.duty.target.kind === target.kind && s.duty.target.id === target.id);
  }

  // ---- Orders -------------------------------------------------------------------

  private problemWith(stops: readonly Stop[]): string | null {
    if (stops.length < 2) return 'A route needs at least two stops.';
    if (stops.length > MAX_STOPS) return `A route can have at most ${MAX_STOPS} stops.`;
    if (stops.some((s, i) => s.portId === stops[(i + 1) % stops.length]!.portId)) return 'The same port comes twice running.';
    if (stops.some((s, i) => !this.world.passage(this.trade.port(s.portId).centre, this.trade.port(stops[(i + 1) % stops.length]!.portId).centre, s.via))) {
      return 'There is no way through by sea.';
    }
    return null;
  }
  private tooBig(ship: Ship, stops: readonly Stop[]): string | null {
    const port = stops.map((s) => this.trade.port(s.portId)).find((p) => p.maxLength < ship.spec.length);
    return port ? `${ship.name} is too long for ${port.name}.` : null;
  }
  private nameFor(stops: readonly Stop[]): string {
    const names = [...new Set(stops.map((s) => this.trade.port(s.portId).name))];
    return names.length > 3 ? `${names.slice(0, 2).join(', ')} and ${names.length - 2} more` : names.join(' – ');
  }

  /** Make a route, or change an existing one. Ships already on it carry on with the new orders. */
  saveRoute(stops: Stop[], id: number | null = null): Result & { routeId?: number } {
    const old = id === null ? undefined : this.route(id);
    if (!old && this.routes.length >= MAX_ROUTES) return fail(`You can have at most ${MAX_ROUTES} routes.`);
    const problem = this.problemWith(stops)
      ?? (old ? this.shipsOn(old.id).map((s) => this.tooBig(s, stops)).find((p) => p) : null);
    if (problem) return fail(problem);
    const name = this.nameFor(stops);
    if (old) {
      for (const ship of this.shipsOn(old.id)) {
        const duty = ship.duty as RouteDuty;
        const port = old.stops[duty.stop]!.portId;
        duty.stop = Math.max(0, stops.findIndex((s) => s.portId === port));
        duty.ready = null;
      }
      old.stops = copy(stops);
      old.name = name;
      return { ...ok('Route changed.'), routeId: old.id };
    }
    const route: Route = { id: this.nextRouteId++, name, stops: copy(stops), sales: 0, shipsLost: 0, since: null, ledger: [] };
    this.routes.push(route);
    return { ...ok('Route ready. Now give it a ship.'), routeId: route.id };
  }

  deleteRoute(id: number): void {
    for (const s of [...this.shipsOn(id), ...this.escortsOf({ kind: 'route', id })]) this.release(s);
    this.routes = this.routes.filter((r) => r.id !== id);
  }

  /** Free a ship from its duty. A ship bound for a port still goes there. */
  release(ship: Ship): void {
    if (ship.duty?.kind === 'escort' && !ship.duty.paused) { ship.throttleOrder = 0; ship.rudderOrder = 0; }
    ship.duty = null;
  }

  assignRoute(shipId: number, routeId: number): Result {
    const ship = this.world.ship(shipId);
    const route = this.route(routeId);
    if (!route || ship.lost) return fail('That is no longer possible.');
    if (this.world.classOf(ship).capacity === 0) return fail(`${ship.name} carries no cargo.`);
    const problem = this.tooBig(ship, route.stops);
    if (problem) return fail(problem);
    const away = (i: number): number => {
      const c = this.trade.port(route.stops[i]!.portId).centre;
      return Math.hypot(c.x - ship.position.x, c.z - ship.position.z);
    };
    const stop = route.stops.reduce((best, _, i) => (away(i) < away(best) ? i : best), 0);
    ship.duty = { kind: 'route', routeId, stop, ready: null, waiting: false, paused: false };
    return ok(`${ship.name} will work ${route.name}.`);
  }

  assignEscort(shipId: number, target: Protected): Result {
    const ship = this.world.ship(shipId);
    if (!ship.spec.guns) return fail(`${ship.name} is not a warship.`);
    if (ship.lost) return fail(`${ship.name} is sinking.`);
    let name: string;
    if (target.kind === 'ship') {
      const other = this.world.ships.find((s) => s.id === target.id && !s.lost);
      if (!other || other === ship) return fail('That is no longer possible.');
      if (other.duty?.kind === 'escort') return fail(`${other.name} is an escort itself.`);
      if (this.escortsOf({ kind: 'ship', id: shipId }).length) return fail(`${ship.name} has escorts of its own.`);
      name = other.name;
    } else {
      const route = this.route(target.id);
      if (!route) return fail('That is no longer possible.');
      name = route.name;
    }
    ship.waypoints = null;
    ship.destination = null;
    ship.duty = { kind: 'escort', target: { ...target }, guarding: null, path: null, planAt: 0, paused: false };
    return ok(`${ship.name} will escort ${name}.`);
  }

  /** Hand a ship back to its duty after steering it by hand. */
  resume(shipId: number): void {
    const ship = this.world.ship(shipId);
    const { duty } = ship;
    if (!duty?.paused) return;
    duty.paused = false;
    ship.waypoints = null;
    ship.destination = null;
    if (duty.kind === 'route') duty.ready = null; else duty.planAt = 0;
  }

  // ---- Accounts -----------------------------------------------------------------

  /** Money made (or spent, if negative) by a ship, counted towards the route it serves. */
  record(ship: Ship, amount: number): void {
    const { duty } = ship;
    if (!duty || duty.paused) return;
    const id = duty.kind === 'route' ? duty.routeId : duty.target.kind === 'route' ? duty.target.id : -1;
    const route = this.route(id);
    if (!route) return;
    route.since ??= this.world.time;
    const slot = Math.floor(this.world.time / SLOT);
    const last = route.ledger.at(-1);
    if (last?.slot === slot) last.amount += amount;
    else {
      route.ledger.push({ slot, amount });
      route.ledger = route.ledger.filter((e) => e.slot > slot - SLOTS);
    }
  }

  /** Profit per hour over about the last hour, or null until the first cargo is sold. */
  profitPerHour(route: Route): number | null {
    if (route.since === null || route.sales === 0) return null;
    const slot = Math.floor(this.world.time / SLOT);
    const counted = route.ledger.filter((e) => e.slot > slot - SLOTS).reduce((a, e) => a + e.amount, 0);
    const start = Math.max(route.since, (slot - SLOTS + 1) * SLOT);
    return (counted * 3600) / Math.max(SLOT / 2, this.world.time - start);
  }
  losingMoney(route: Route): boolean { return route.sales >= 3 && (this.profitPerHour(route) ?? 0) < 0; }

  // ---- Simulation -----------------------------------------------------------------

  shipLost(ship: Ship): void {
    if (ship.duty?.kind === 'route') { const r = this.route(ship.duty.routeId); if (r) r.shipsLost++; }
    ship.duty = null;
    for (const s of this.escortsOf({ kind: 'ship', id: ship.id })) this.release(s);
  }

  /** Route business, twice a second. Steering towards a port is the autopilot's job. */
  stepRoute(ship: Ship): void {
    const duty = ship.duty;
    if (duty?.kind !== 'route' || duty.paused || ship.lost) return;
    const { stops } = this.route(duty.routeId)!;
    const stop = stops[duty.stop]!;
    if (ship.dockedAt !== stop.portId) {
      if (ship.dockedAt !== null && !this.world.fairwayClear(ship)) return;
      if (ship.destination !== stop.portId) {
        const last = stops[(duty.stop + stops.length - 1) % stops.length]!;
        this.world.sendTo(ship, stop.portId, ship.dockedAt === last.portId ? last.via : []);
      }
      return;
    }
    const { time } = this.world;
    if (duty.ready === null) {
      this.repair(ship);
      this.sell(ship, stop);
      duty.ready = time + TURNAROUND;
      return;
    }
    // Nobody puts to sea on fire or taking water.
    if (time < duty.ready || ship.damage.active) return;
    if (!this.world.fairwayClear(ship)) { duty.ready = time + RETRY; return; } // one at a time through the entrance
    const unsold = this.sell(ship, stop);
    const next = stops[(duty.stop + 1) % stops.length]!;
    const full = this.buy(ship, stop, next.portId);
    if (stop.wait && (unsold > 0 || !full)) {
      duty.waiting = true;
      duty.ready = time + RETRY;
      return;
    }
    duty.stop = (duty.stop + 1) % stops.length;
    duty.ready = null;
    duty.waiting = false;
    this.world.sendTo(ship, next.portId, stop.via);
  }

  private get budget(): number { return Math.max(0, this.trade.money - this.reserve); }

  private repair(ship: Ship): void {
    const cost = this.world.repairCost(ship.id);
    if (cost > 0 && cost <= this.budget && this.world.repair(ship.id).ok) this.record(ship, -cost);
  }

  /** Sells what is meant for this port. Returns tonnes held back for a better price. */
  private sell(ship: Ship, stop: Stop): number {
    let kept = 0;
    for (const lot of [...this.trade.hold(ship.id)]) {
      if (lot.good === stop.load) continue; // topping this up, not selling it
      const { good, tonnes } = lot;
      const n = planSale(this.trade.markets[stop.portId]!, good, tonnes, stop.sellFrom);
      kept += tonnes - n;
      if (n === 0) continue;
      const result = this.world.sellGoods(ship.id, good, n);
      if (!result.ok) continue;
      const profit = result.profit ?? 0;
      this.record(ship, profit);
      if (ship.duty?.kind === 'route') this.route(ship.duty.routeId)!.sales++;
      this.world.report({ type: 'sold', shipId: ship.id, portId: stop.portId, profit, message: result.message });
    }
    return kept;
  }

  /** Returns true once the hold is as full as ordered. */
  private buy(ship: Ship, stop: Stop, nextPort: number): boolean {
    const type = this.world.classOf(ship);
    const loaded = this.trade.loaded(ship.id);
    const plan = planLoad(this.trade.markets[stop.portId]!, this.trade.markets[nextPort]!, type, stop, loaded, this.budget,
      this.inbound(nextPort, ship));
    for (const { good, tonnes } of plan) this.world.buyGoods(ship.id, good, tonnes);
    return stop.load === 'none' || this.trade.loaded(ship.id) >= Math.floor(type.capacity * stop.fill) - 1;
  }

  /** Cargo other ships on routes are already carrying to a port. */
  private inbound(portId: number, except: Ship): number[] {
    const total = GOODS.map(() => 0);
    for (const s of this.world.ships) {
      if (s === except || s.destination !== portId || s.duty?.kind !== 'route') continue;
      for (const lot of this.trade.hold(s.id)) total[lot.good]! += lot.tonnes;
    }
    return total;
  }

  // ---- Escorts ----------------------------------------------------------------------

  /** The ship an escort should be with. */
  private charge(ship: Ship, duty: EscortDuty): Ship | null {
    if (duty.target.kind === 'ship') return this.world.ships.find((s) => s.id === duty.target.id && !s.lost) ?? null;
    const route = this.shipsOn(duty.target.id).filter((s) => !s.lost);
    const now = route.find((s) => s.id === duty.guarding);
    if (now && now.dockedAt === null) return now;
    const guards = (s: Ship): number => this.world.ships.filter((e) => e !== ship && e.duty?.kind === 'escort' && e.duty.guarding === s.id).length;
    const away = (s: Ship): number => Math.hypot(s.position.x - ship.position.x, s.position.z - ship.position.z);
    const sailing = route.filter((s) => s.dockedAt === null).sort((a, b) => guards(a) - guards(b) || away(a) - away(b));
    return sailing[0] ?? now ?? route[0] ?? null;
  }

  /** Place among the escorts of the same ship: 0, 1, 2... */
  private place(ship: Ship, guarding: number): number {
    return this.world.ships.filter((s) => s.duty?.kind === 'escort' && s.duty.guarding === guarding && !s.duty.paused).indexOf(ship);
  }

  /** Where an escort belongs: out on the bow, or off the harbour while its charge is inside. */
  station(ship: Ship, charge: Ship): { point: Point; moving: boolean } {
    const land = this.world.land!;
    const n = Math.max(0, this.place(ship, charge.id));
    const side = n % 2 ? -1 : 1;
    const rank = n >> 1;
    const { x, z } = charge.position;
    const harbourFor = (s: Ship): Port | null => {
      const bound = s.destination === null ? null : this.trade.port(s.destination);
      if (bound && Math.hypot(bound.centre.x - s.position.x, bound.centre.z - s.position.z) < ENTRANCE) return bound;
      return land.harbourAt(s.position.x, s.position.z);
    };
    // Peel off before the entrance, and wait outside until the charge is clear of it.
    const port = harbourFor(charge);
    if (port) {
      const out = port.seaward;
      // Escorts waiting off the same harbour share out the places.
      const waiting = this.world.ships.filter((s) => s.duty?.kind === 'escort' && !s.duty.paused
        && this.world.ships.some((c) => c.id === (s.duty as EscortDuty).guarding && harbourFor(c) === port));
      const k = Math.max(0, waiting.indexOf(ship));
      const across = (k % 2 ? -1 : 1) * (420 + 260 * (k >> 1));
      return { point: { x: port.centre.x + out.x * STANDOFF - out.z * across, z: port.centre.z + out.z * STANDOFF + out.x * across }, moving: false };
    }
    const f = charge.forward;
    const abeam = side * (260 + 0.5 * (charge.spec.length + ship.spec.length));
    const ahead = 250 - 450 * rank;
    const point = { x: x + f.x * ahead - f.z * abeam, z: z + f.z * ahead + f.x * abeam };
    // Near a coast, follow in the wake, where the water is known to be deep.
    if (land.shoreDistance(point.x, point.z) < 300) {
      const astern = 0.5 * (charge.spec.length + ship.spec.length) + 250 + 300 * n;
      return { point: { x: x - f.x * astern, z: z - f.z * astern }, moving: true };
    }
    return { point, moving: true };
  }

  stepEscort(ship: Ship, dt: number): void {
    const duty = ship.duty;
    if (duty?.kind !== 'escort' || duty.paused || ship.lost) return;
    const charge = this.charge(ship, duty);
    duty.guarding = charge?.id ?? null;
    if (!charge) { ship.throttleOrder = 0; ship.rudderOrder = 0; return; }
    const away = (p: Point): number => Math.hypot(p.x - ship.position.x, p.z - ship.position.z);
    // Both tied up in the same harbour: stay until the other leaves.
    if (ship.dockedAt !== null) {
      if (charge.dockedAt === ship.dockedAt) return;
      ship.dockedAt = null;
      duty.planAt = 0;
    }
    const { point, moving } = this.station(ship, charge);
    const distance = away(point);
    if (distance > FAR) {
      if (this.world.time >= duty.planAt) {
        duty.path = this.world.passage(ship.position, point, []);
        duty.planAt = this.world.time + 45;
      }
      const path = duty.path;
      if (path && path.length > 1 && away(path[0]!) < ship.spec.length * 1.5) path.shift();
      const error = this.world.steerTowards(ship, path && path.length > 1 ? path[0]! : point, this.world.avoidance(ship));
      ship.throttleOrder = Math.abs(error) > 0.6 ? 0.4 : 1;
      return;
    }
    duty.path = null;
    duty.planAt = 0;
    const v = moving ? charge.velocity : { x: 0, z: 0 };
    if (!moving && distance < 150) {
      ship.rudderOrder = 0;
      ship.throttleOrder = approach(ship.throttleOrder, clamp(-0.3 * ship.speed, -0.4, 0), dt);
      return;
    }
    // Aim at where the station will be, so the ship settles on a parallel course.
    const lead = moving ? 45 : 0;
    const error = this.world.steerTowards(ship, { x: point.x + v.x * lead, z: point.z + v.z * lead }, this.world.avoidance(ship));
    const f = ship.forward;
    const behind = (point.x - ship.position.x) * f.x + (point.z - ship.position.z) * f.z;
    const wanted = moving ? Math.hypot(v.x, v.z) + 0.015 * behind : 0.012 * distance;
    ship.throttleOrder = clamp(wanted / ship.spec.maxSpeed, Math.abs(error) > 1 ? 0.25 : 0.1, 1);
  }
}
