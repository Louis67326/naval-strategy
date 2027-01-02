import { clearance, collideShips } from './collision';
import { Gun, flyShell, solveFiring, type Shell } from './gunnery';
import { KNOT, Rng, add, approach, bearingOf, clamp, quatFromHeading, scale, sub, unrotate, vec, wrapAngle, type Vec3 } from './math';
import { shipClass, SHIP_CLASSES, bulkIn, type ShipClass } from './catalog';
import { Captain } from './captain';
import { Contacts } from './sensors';
import { Piracy, type PiracyState } from './piracy';
import { Traffic, type Foreign, type TrafficState } from './traffic';
import { Air, type AirState } from './air';
import { Support, together, type SupportState } from './support';
import { MAX_UPGRADES, upgradePrice, upgradeText, upgradedClass, type UpgradeId } from './upgrades';
import { Mines, type MinesState } from './mines';
import { Ordnance, type MunitionKind, type OrdnanceState } from './ordnance';
import { Fleet, type Duty, type FleetState } from './fleet';
import { Companies, type CompaniesState } from './companies';
import { Passengers, type PeopleState } from './passengers';
import { Politics, type PoliticsState } from './politics';
import { Estate, type EstateState } from './estate';
import { onBreakwater, toSea } from './harbour';
import { Pilots } from './pilot';
import { freshName } from './names';
import { HARBOUR_RADIUS, Land, type LandState, type Port } from './land';
import { Navy, type NavyState } from './navy';
import { Weather, type WeatherState } from './weather';
import { Navigator, type Point } from './navigation';
import { Ship } from './ship';
import type { Priority, ShellKind, DamageState } from './damage';
import { GOODS } from './market';
import { Trade, moneyText, type Result, type TradeState } from './trade';
import { CARGO_SHIP, WARSHIP, armed, insideShip, load, type ShipSpec, type Stores } from './shipSpec';
import { WaveField } from './waves';

export const TICK = 1 / 60;
/** Ships bound for a port stop for its pilot at no more than this. */
const PILOT_SPEED = 2.2;
const SOLVE_EVERY = 6;
const SEA_FADE_SECONDS = 5;
/** Fastest a ship may be moving when it ties up. */
export const DOCKING_SPEED = 3 * KNOT;
/** Ships further than this from the one being watched use simpler physics. */
const DETAIL_RANGE = 3000;
const MARKET_EVERY = 60;
/** Ships nobody is watching are worked out ten times a second. */
const COARSE = 6;
const ROUTES_EVERY = 30;
const SPOIL_EVERY = 3600;

export const SEA_STATES = [
  { name: 'Calm', wind: 6 },
  { name: 'Moderate', wind: 10 },
  { name: 'Rough', wind: 14 },
] as const;

export type Aim = { kind: 'ship'; shipId: number } | { kind: 'point'; x: number; z: number };

export type SimEvent =
  | { type: 'fired'; shipId: number; position: Vec3; direction: Vec3; calibre: number }
  | { type: 'splash'; position: Vec3; calibre?: number }
  | { type: 'hit'; shipId: number; position: Vec3 }
  | { type: 'landfall'; position: Vec3 }
  | { type: 'launched'; kind: MunitionKind; position: Vec3 }
  | { type: 'decoy'; kind: 'chaff' | 'noise' | 'smoke'; position: Vec3 }
  | { type: 'beam'; position: Vec3; to: Vec3 }
  | { type: 'depthcharge'; position: Vec3 }
  | { type: 'burst'; position: Vec3 }
  | { type: 'tracer'; position: Vec3; to: Vec3 }
  | { type: 'incoming'; kind: MunitionKind; shipId: number }
  | { type: 'explosion'; kind: MunitionKind; shipId: number; position: Vec3 }
  | { type: 'docked'; shipId: number; portId: number }
  | { type: 'aground'; shipId: number }
  | { type: 'delivered'; shipId: number; portId: number }
  | { type: 'sold'; shipId: number; portId: number; profit: number; message: string }
  | { type: 'advance' }
  | { type: 'news'; message: string; urgent: boolean }
  | { type: 'alongside'; shipId: number; targetId: number }
  | { type: 'removed'; shipId: number }
  | { type: 'collision'; shipId: number; otherId: number }
  | { type: 'lost'; shipId: number; name: string; replacementId: number | null }
  | { type: 'sunk'; shipId: number };

export type AimHeight = 'waterline' | 'deck';
export interface Armament {
  guns: Gun[];
  aim: Aim | null;
  trigger: boolean;
  shell: ShellKind;
  height: AimHeight;
  /** Where along the target the gunners are laying, as a share of its length. Moves after each shot. */
  spread: number;
  /** Typical error in laying the guns, radians, and where that puts the aim at the moment. */
  scatter: number;
  error: Point;
}

/** Strength of each warhead against that of an ordinary missile, and of those that go off under water against a torpedo. */
const WARHEAD: Partial<Record<MunitionKind, number>> = { missile: 1, supersonic: 1, cruise: 1.25, drone: 0.4 };
const UNDER_WATER: Partial<Record<MunitionKind, number>> = { heavy: 1.9, charge: 0.7, mine: 1.1 };
/** Slower bumps than this leave no mark. */
const HARMLESS_SPEED = 1.5;
/** Armour-piercing shells carry on this far under water. */
const UNDERWATER_RUN = 16;
/** How long a wreck stays in the world. */
const SINKING_SECONDS = 100;
/** Submarines go no deeper than this, and keep this far off the bottom. */
const MAX_DEPTH = 150;
const BOTTOM_CLEARANCE = 15;

export class World {
  /** Whole ticks since the start; time is derived from it so it never drifts. */
  tick = 0;
  waves: WaveField;
  seaState: number;
  readonly ships: Ship[] = [];
  shells: Shell[] = [];
  private readonly armament = new Map<number, Armament>();
  private events: SimEvent[] = [];
  readonly rng: Rng;
  private nextId = 1;
  /**
   * Ship the player is watching: it and its neighbours get full physics. Null means all do; an id no ship has
   * (such as 0) means none do. */
  focusId: number | null = null;
  readonly land: Land | null;
  /** Present only in the trading game. */
  readonly trade: Trade | null;
  readonly fleet: Fleet | null;
  readonly traffic: Traffic | null;
  readonly piracy: Piracy | null;
  readonly contacts: Contacts | null;
  readonly estate: Estate | null;
  readonly navy: Navy | null;
  readonly companies: Companies | null;
  readonly politics: Politics | null;
  readonly weather: Weather | null;
  readonly captain = new Captain(this);
  readonly pilots = new Pilots(this);
  readonly ordnance = new Ordnance(this);
  readonly mines = new Mines(this);
  readonly air = new Air(this);
  readonly support: Support | null;
  readonly passengers: Passengers | null;
  /** Use simple physics for the watched ship too, for time running very fast. */
  coarse = false;
  private navigator: Navigator | null = null;
  /** Drawn up when first needed, and again when the land has changed. */
  private get charts(): Navigator { return (this.navigator ??= new Navigator(this.land!)); }

  constructor(private readonly seed = 1, seaState = 1, trading = false, saved?: TradeState, built?: LandState) {
    this.land = trading ? new Land(built) : null;
    this.trade = this.land ? new Trade(this.land, saved) : null;
    this.fleet = this.trade ? new Fleet(this, this.trade) : null;
    this.traffic = this.trade ? new Traffic(this) : null;
    this.piracy = this.trade ? new Piracy(this, this.trade) : null;
    this.contacts = this.trade ? new Contacts(this) : null;
    this.estate = this.trade ? new Estate(this) : null;
    this.navy = this.trade ? new Navy(this) : null;
    this.companies = this.trade ? new Companies(this) : null;
    this.politics = this.trade ? new Politics(this) : null;
    this.support = this.trade ? new Support(this) : null;
    this.passengers = this.trade ? new Passengers(this) : null;
    this.weather = this.trade ? new Weather(this, seed) : null;
    this.rng = new Rng(seed);
    this.seaState = seaState;
    this.waves = this.makeSea(seaState);
  }

  get time(): number { return this.tick * TICK; }
  takeId(): number { return this.nextId++; }

  private makeSea(state: number): WaveField {
    return new WaveField(SEA_STATES[state]!.wind, (60 * Math.PI) / 180, this.seed + state);
  }

  /** World-level values needed to carry on exactly where a game stopped. */
  saveCore() {
    return {
      seed: this.seed, tick: this.tick, seaState: this.seaState, focusId: this.focusId, nextId: this.nextId,
      wind: this.waves.windSpeed, gain: this.waves.gain, random: this.rng.state,
    };
  }
  loadCore(core: ReturnType<World['saveCore']>): void {
    this.tick = core.tick;
    this.focusId = core.focusId;
    this.nextId = core.nextId;
    this.rng.state = core.random;
    const state = SEA_STATES.findIndex((s) => s.wind === core.wind);
    this.waves = this.makeSea(state < 0 ? this.seaState : state);
    this.waves.gain = core.gain;
  }

  addShip(spec: ShipSpec, x: number, z: number, heading: number, id = this.nextId++): Ship {
    const ship = new Ship(id, spec, x, z, heading);
    this.ships.push(ship);
    if (armed(spec)) {
      this.armament.set(ship.id, {
        guns: (spec.guns ?? []).map((g, i) => new Gun(g, `gun${i}`)), aim: null, trigger: false, shell: 'HE', height: 'waterline', spread: 0,
        scatter: 0, error: { x: 0, z: 0 },
      });
    }
    return ship;
  }

  /** The player's own ships. */
  get mine(): Ship[] { return this.ships.filter((s) => !s.foreign); }

  ship(id: number): Ship {
    const found = this.ships.find((s) => s.id === id);
    if (!found) throw new Error(`No ship ${id}`);
    return found;
  }

  weapons(shipId: number): Readonly<Armament> | null { return this.armament.get(shipId) ?? null; }
  aim(shipId: number): Aim | null { return this.armament.get(shipId)?.aim ?? null; }

  // ---- Commands -------------------------------------------------------------

  /** Throttle -0.4..1 of top speed, rudder -1 (port) .. 1 (starboard). Cancels the autopilot. */
  setHelm(shipId: number, throttle: number, rudder: number): void {
    const ship = this.ship(shipId);
    if (ship.lost || ship.carried) return;
    if (ship.duty) ship.duty.paused = true;
    ship.waypoints = null;
    ship.destination = null;
    if (throttle !== 0) ship.dockedAt = null;
    ship.throttleOrder = clamp(throttle, -0.4, 1);
    ship.rudderOrder = clamp(rudder, -1, 1);
  }

  /** Sail round a closed loop of points. */
  setWaypoints(shipId: number, points: { x: number; z: number }[], throttle: number): void {
    const ship = this.ship(shipId);
    ship.waypoints = points;
    ship.waypointIndex = 0;
    ship.destination = null;
    ship.throttleOrder = throttle;
  }

  /** Sail to a port by the best sea route and tie up there. Interrupts any standing orders. */
  setCourse(shipId: number, portId: number): Result {
    const ship = this.ship(shipId);
    if (!this.land) return { ok: false, message: 'There are no ports here.' };
    if (ship.lost) return { ok: false, message: `${ship.name} is sinking.` };
    if (ship.carried) return { ok: false, message: `${ship.name} is on the deck of another ship.` };
    const port = this.land.ports[portId]!;
    if (ship.dockedAt === portId) return { ok: false, message: `Already at ${port.name}.` };
    if (ship.spec.length > port.maxLength) return { ok: false, message: `${ship.name} is too long for ${port.name}.` };
    if (!this.sendTo(ship, portId)) return { ok: false, message: 'No way through by sea.' };
    if (ship.duty) ship.duty.paused = true;
    return { ok: true, message: `Course set for ${port.name}.` };
  }

  /** Sea route through the given points, or null if there is none. */
  passage(from: Point, to: Point, via: readonly Point[]): Point[] | null {
    const path: Point[] = [];
    let at = from;
    for (const next of [...via, to]) {
      const leg = this.charts.route(at, next);
      if (!leg) return null;
      path.push(...leg);
      at = next;
    }
    return path;
  }

  /** There is land where there was none: every passage has to be worked out again. */
  chartsChanged(): void {
    this.navigator = null;
    this.pilots.chartsChanged();
    for (const ship of this.ships) {
      ship.course = null;
      if (ship.lost || ship.destination === null || !ship.waypoints) continue;
      const path = this.passage(ship.position, this.land!.ports[ship.destination]!.centre, []);
      if (path) { ship.waypoints = path; ship.waypointIndex = 0; }
    }
  }

  /** False while another ship is being taken out of this ship's harbour. */
  fairwayClear(ship: Ship): boolean { return !this.ships.some((s) => s !== ship && s.pilot?.out && s.pilot.port === ship.dockedAt); }

  /** Start a passage to a port. The pilot takes a ship that lies in harbour out to sea first. */
  sendTo(ship: Ship, portId: number, via: readonly Point[] = []): boolean {
    const { ports } = this.land!;
    const inside = ship.dockedAt !== null && ship.dockedAt !== portId ? ports[ship.dockedAt]! : null;
    const path = this.passage(inside ? this.pilots.seaward(inside, ship.berth) : ship.position, ports[portId]!.centre, via);
    if (!path) return false;
    if (ship.dockedAt !== null) this.passengers!.board(ship, ship.dockedAt, portId);
    if (!inside) ship.berth = null;
    ship.waypoints = path;
    ship.waypointIndex = 0;
    ship.destination = portId;
    ship.dockedAt = null;
    if (inside) this.pilots.begin(ship, inside.id, true);
    return true;
  }

  /** Why the ship cannot tie up now, or null if it can. */
  dockingProblem(shipId: number): string | null {
    const ship = this.ship(shipId);
    if (ship.lost) return 'Sinking';
    if (ship.submerged) return 'Surface to dock';
    if (ship.carried) return 'On the deck of another ship';
    const port = this.land?.harbourAt(ship.position.x, ship.position.z);
    if (!port) return 'Not in a harbour';
    if (ship.spec.length > port.maxLength) return `${port.name} is too small for this ship`;
    return Math.hypot(ship.velocity.x, ship.velocity.z) > DOCKING_SPEED ? 'Slow below 3 knots to dock' : null;
  }

  dock(shipId: number): boolean {
    if (!this.trade || this.dockingProblem(shipId)) return false;
    const ship = this.ship(shipId);
    return this.tieUp(ship, this.land!.harbourAt(ship.position.x, ship.position.z)!);
  }

  /** The pilot is aboard: from here on the ship counts as being in port, while tugs bring it to its berth. */
  private tieUp(ship: Ship, port: Port): boolean {
    if (!this.trade) return false;
    if (ship.destination !== port.id || ship.berth === null) ship.berth = this.pilots.freeBerth(port, ship.position, ship);
    ship.depthOrder = 0;
    ship.pinging = false;
    ship.dockedAt = port.id;
    ship.waypoints = null;
    ship.destination = null;
    ship.throttleOrder = 0;
    ship.rudderOrder = 0;
    if (!ship.foreign && ship.stores && this.estate!.freeMunitions) ship.stores = { ...ship.spec.stores! };
    this.trade.visit(port.id, this.time);
    if (!ship.foreign) {
      const paid = this.estate!.dues(ship);
      if (paid) {
        this.fleet!.record(ship, -paid);
        if (!ship.duty || ship.duty.paused) this.report({ type: 'news', message: `Harbour dues at ${port.name}: ${moneyText(paid)}.`, urgent: false });
      }
    }
    if (!ship.foreign) this.politics!.deliver(ship);
    const ashore = ship.foreign ? null : this.passengers!.land(ship);
    if (ashore) {
      this.trade.money += ashore.money;
      this.fleet!.landed(ship, ashore.money);
      this.events.push({ type: 'sold', shipId: ship.id, portId: port.id, profit: ashore.money, message: `${ashore.count.toLocaleString('en-US')} passengers went ashore at ${port.name} and paid ${moneyText(ashore.money)}.` });
    }
    if (this.trade.relieve()) this.events.push({ type: 'advance' });
    this.events.push({ type: 'docked', shipId: ship.id, portId: port.id });
    return true;
  }

  /** What kind of ship it is, with what its upgrades change. */
  classOf(ship: Ship): ShipClass { return upgradedClass(SHIP_CLASSES.find((c) => c.spec === ship.model)!, ship.upgrades); }

  /** Share of a ship's hold that is full, from 0 to 1. Target ships in weapons practice always are. */
  laden(ship: Ship): number {
    if (!this.trade) return 1;
    const type = this.classOf(ship);
    if (!type.capacity) return 0;
    const taken = ship.foreign ? ship.foreign.cargo.reduce((a, l) => a + l.tonnes * bulkIn(type, l.good), 0) : this.trade.filled(ship.id, type);
    return Math.min(1, taken / type.capacity);
  }

  /** Market and shipyard dealings happen at the port where the ship is tied up. */
  private atPort(shipId: number, deal: (trade: Trade, portId: number, ship: Ship) => Result): Result {
    const ship = this.ship(shipId);
    if (!this.trade || ship.dockedAt === null) return { ok: false, message: 'Dock at a port first.' };
    const portId = ship.dockedAt;
    const result = deal(this.trade, portId, ship);
    this.trade.visit(portId, this.time);
    return result;
  }
  buyGoods(shipId: number, good: number, tonnes: number): Result {
    return this.atPort(shipId, (trade, portId, ship) => trade.buy(shipId, this.classOf(ship), portId, good, tonnes));
  }
  sellGoods(shipId: number, good: number, tonnes: number): Result {
    return this.atPort(shipId, (trade, portId) => trade.sell(shipId, portId, good, tonnes));
  }
  /** Harbours that can build this ship and what they ask, the nearest to `from` first. */
  yards(classId: string, from: { x: number; z: number } = this.land!.ports[START_PORT]!.centre): { port: Port; price: number; away: number }[] {
    const type = shipClass(classId);
    return this.land!.ports.filter((p) => p.shipyard && p.maxLength >= type.spec.length)
      .map((port) => ({ port, price: this.estate!.shipPrice(type.price, port.id), away: Math.hypot(port.centre.x - from.x, port.centre.z - from.z) }))
      .sort((a, b) => a.away - b.away);
  }
  /** Why this ship cannot be bought now, from one yard or from any. */
  orderProblem(classId: string, portId?: number): string | null {
    const prices = this.yards(classId).filter((y) => portId === undefined || y.port.id === portId).map((y) => y.price);
    if (!prices.length) return 'No shipyard is large enough for it.';
    const full = this.trade!.fleetFull(this.mine.length);
    if (full) return full;
    const short = Math.min(...prices) - this.trade!.money;
    return short > 0 ? `You need ${moneyText(Math.ceil(short))} more.` : null;
  }
  /** A yard builds a ship for you, wherever your ships are. */
  orderShip(classId: string, portId: number): Result {
    return this.trade!.order(classId, portId, this.time, this.mine.length, this.estate!.shipPrice(shipClass(classId).price, portId));
  }

  setAim(shipId: number, aim: Aim | null): void {
    const arm = this.armament.get(shipId);
    if (!arm || (aim?.kind === 'ship' && aim.shipId === shipId)) return;
    arm.aim = aim;
    this.solve(this.ship(shipId), arm);
  }

  setTrigger(shipId: number, held: boolean): void {
    const arm = this.armament.get(shipId);
    if (arm) arm.trigger = held;
  }

  setShell(shipId: number, shell: ShellKind): void {
    const arm = this.armament.get(shipId);
    if (arm) arm.shell = shell;
  }
  setScatter(shipId: number, scatter: number): void {
    const arm = this.armament.get(shipId);
    if (arm) arm.scatter = scatter;
  }
  setAimHeight(shipId: number, height: AimHeight): void {
    const arm = this.armament.get(shipId);
    if (arm && arm.height !== height) { arm.height = height; this.solve(this.ship(shipId), arm); }
  }

  /** Order a submarine to a depth in metres; 0 is the surface. */
  setDepth(shipId: number, depth: number): void {
    const ship = this.ship(shipId);
    if (ship.spec.submarine && !ship.lost) ship.depthOrder = ship.dockedAt === null ? clamp(depth, 0, MAX_DEPTH) : 0;
  }
  setPinging(shipId: number, on: boolean): void {
    const ship = this.ship(shipId);
    ship.pinging = on && ship.spec.sonar !== undefined && ship.dockedAt === null;
  }

  /** Orders to the damage-control teams. Tapping the same compartment again clears it. */
  setPriority(shipId: number, priority: Priority): void { this.ship(shipId).damage.priority = priority; }
  setFocus(shipId: number, compartment: number | null): void {
    const { damage } = this.ship(shipId);
    damage.focus = damage.focus === compartment ? null : compartment;
  }
  setLevelling(shipId: number, on: boolean): void { this.ship(shipId).damage.levelling = on; }

  /** Several random hits on a ship, to practise damage control. */
  drill(shipId: number): void {
    const { spec, damage } = this.ship(shipId);
    const side = this.rng.next() < 0.5 ? -1 : 1;
    for (let i = 0; i < 5; i++) {
      const x = this.rng.range(-0.4, 0.35) * spec.length;
      const at = vec(x, this.rng.range(-2.5, 1), (side * spec.beam) / 2);
      damage.shellHit(at, vec(0, -0.02, -side), 127, 'HE', this.rng);
    }
  }

  /** What a shipyard would give for a ship, or why it cannot be sold. */
  salePrice(shipId: number): number | string {
    const ship = this.ship(shipId);
    if (!this.trade || ship.dockedAt === null || !this.land!.ports[ship.dockedAt]!.shipyard) return 'Ships are sold at a shipyard.';
    if (this.trade.loaded(shipId) > 0) return 'Sell the cargo first.';
    if (this.mine.filter((s) => !s.lost).length < 2) return 'This is your only ship.';
    const type = this.classOf(ship);
    return this.trade.resale(type, ship.damage.repairShare) + Math.floor(0.25 * ship.upgrades.reduce((a, u) => a + upgradePrice(type, u), 0));
  }
  sellShip(shipId: number): Result {
    const price = this.salePrice(shipId);
    if (typeof price === 'string') return { ok: false, message: price };
    const ship = this.ship(shipId);
    this.trade!.money += price;
    this.fleet!.leave(ship);
    this.trade!.forget(shipId);
    this.removeShip(ship);
    return { ok: true, message: `${ship.name} sold for $${price.toLocaleString('en-US')}.` };
  }

  /** Why this upgrade cannot be fitted here and now, or null if it can. */
  upgradeProblem(shipId: number, id: UpgradeId): string | null {
    const ship = this.ship(shipId);
    if (!this.trade || ship.dockedAt === null || !this.land!.ports[ship.dockedAt]!.shipyard) return 'Only at a shipyard';
    if (!upgradeText(this.classOf(ship), id)) return 'Not for this ship';
    if (ship.upgrades.includes(id)) return 'Fitted';
    if (ship.upgrades.length >= MAX_UPGRADES) return `No room for more than ${MAX_UPGRADES}`;
    if (ship.damage.damaged) return 'Repair it first';
    return this.upgradeCost(shipId, id) > this.trade.money ? 'Too dear for now' : null;
  }
  upgradeCost(shipId: number, id: UpgradeId): number {
    const ship = this.ship(shipId);
    return this.estate!.shipPrice(upgradePrice(this.classOf(ship), id), ship.dockedAt ?? -1);
  }
  upgrade(shipId: number, id: UpgradeId): Result {
    const problem = this.upgradeProblem(shipId, id);
    if (problem) return { ok: false, message: `${problem}.` };
    const ship = this.ship(shipId);
    this.trade!.money -= this.upgradeCost(shipId, id);
    ship.refit([...ship.upgrades, id]);
    return { ok: true, message: `${ship.name}: ${upgradeText(this.classOf(ship), id)!.name.toLowerCase()} fitted.` };
  }
  /** A name no other ship has, afloat or laid up. */
  freshName(warship: boolean, seed: number): string {
    return freshName(warship, new Set([...this.ships.map((s) => s.name), ...(this.navy?.hulls.map((h) => h.name) ?? [])]), seed);
  }
  rename(shipId: number, name: string): Result {
    const clean = name.replace(/\s+/g, ' ').trim().slice(0, 24);
    if (!clean) return { ok: false, message: 'A ship needs a name.' };
    if (this.ships.some((s) => s.id !== shipId && s.name.toLowerCase() === clean.toLowerCase()) || this.navy?.hulls.some((h) => h.name.toLowerCase() === clean.toLowerCase())) return { ok: false, message: 'Another ship has that name.' };
    this.ship(shipId).name = clean;
    return { ok: true, message: `This ship is now called ${clean}.` };
  }
  /** One of the patterns in LIVERIES. */
  decorate(shipId: number, livery: number): void { this.ship(shipId).livery = livery; }
  /** Null goes back to the colour it was built in. */
  paint(shipId: number, colour: number | null): void { this.ship(shipId).paint = colour; }

  repairCost(shipId: number): number {
    const ship = this.ship(shipId);
    if (this.estate?.freeRepairs(ship.dockedAt)) return 0;
    return Math.ceil((this.trade?.repairCost(this.classOf(ship), ship.damage.repairShare) ?? 0) * (ship.dockedAt === null ? 1 : this.companies?.discount(ship.dockedAt) ?? 1));
  }
  repair(shipId: number): Result {
    return this.atPort(shipId, (trade, _port, ship) => {
      const cost = this.repairCost(shipId);
      if (!ship.damage.damaged) return { ok: false, message: 'Nothing needs repair.' };
      if (cost > trade.money) return { ok: false, message: 'You cannot afford the repair yet.' };
      trade.money -= cost;
      ship.damage.repairAll();
      return { ok: true, message: `${ship.name} is as good as new.` };
    });
  }

  /** What a full load of weapons costs: nothing for the owner of a munitions factory. */
  rearmCost(shipId: number): number { return this.estate?.freeMunitions ? 0 : this.ordnance.rearmCost(shipId); }
  /** Fill up with missiles, torpedoes and decoys. */
  rearm(shipId: number): Result {
    return this.atPort(shipId, (trade, _port, ship) => {
      const cost = this.rearmCost(shipId);
      if (this.ordnance.rearmCost(shipId) === 0) return { ok: false, message: 'Nothing to load.' };
      if (cost > trade.money) return { ok: false, message: 'You cannot afford that yet.' };
      trade.money -= cost;
      ship.stores = { ...ship.spec.stores! };
      return { ok: true, message: `${ship.name} is fully armed.` };
    });
  }

  setSeaState(state: number): void { this.seaState = clamp(state, 0, SEA_STATES.length - 1); }

  report(event: SimEvent): void { this.events.push(event); }

  /** Events since the last call. */
  drainEvents(): SimEvent[] {
    const out = this.events;
    this.events = [];
    return out;
  }

  // ---- Simulation -----------------------------------------------------------

  step(): void {
    this.stepSea();
    for (const ship of [...this.ships]) { // a loss can add a replacement
      const detail = this.inDetail(ship);
      if (!detail && (this.tick + ship.id) % COARSE) {
        ship.prevPosition = ship.position;
        ship.prevOrientation = ship.orientation;
        continue;
      }
      if (ship.carried) continue; // moved below, after the ship it stands on
      const dt = detail ? TICK : TICK * COARSE;
      const piloted = this.pilots.has(ship);
      if (!piloted) this.assist(ship, dt);
      if (!(piloted && ship.dockedAt === null) && !this.backOff(ship, dt)) {
        this.steerToWaypoint(ship);
        if (!this.piracy?.steer(ship, dt) && !this.support?.steer(ship, dt)) this.fleet?.stepEscort(ship, dt);
        this.keepClear(ship);
      }
      if (ship.spec.submarine) this.limitDepth(ship);
      ship.step(dt, detail ? this.waves : null, this.time);
      if (piloted && (ship.pilot || ship.dockedAt !== null)) this.pilots.move(ship, dt);
      else this.keepOffLand(ship, dt);
      this.burnFuel(ship, dt);
      this.stepDamage(ship, dt);
    }
    for (const ship of this.ships) if (ship.carried) this.support?.jobs.ride(ship, TICK);
    for (let i = 0; i < this.ships.length; i++) {
      for (let j = i + 1; j < this.ships.length; j++) this.collide(this.ships[i]!, this.ships[j]!);
    }
    for (const ship of this.ships) this.stepGun(ship);
    this.shells = this.shells.filter((shell) => this.stepShell(shell));
    this.ordnance.step(TICK);
    if (this.tick % COARSE === 0) this.mines.step(TICK * COARSE);
    this.air.step(TICK);
    this.stepTrade();
    this.clearWrecks();
    this.tick++;
  }

  private limitDepth(ship: Ship): void {
    const { x, z } = ship.position;
    ship.depthLimit = this.land ? clamp(-this.land.height(x, z) - ship.spec.draft - BOTTOM_CLEARANCE, 0, MAX_DEPTH) : MAX_DEPTH;
  }

  private stepDamage(ship: Ship, dt: number): void {
    if (!ship.stepDamage(dt, this.waves, this.time, this.rng)) {
      if (ship.damage.cargoBurnt > 0.01) {
        this.trade?.loseCargo(ship.id, ship.damage.cargoBurnt);
        ship.damage.cargoBurnt = 0;
      }
      return;
    }
    ship.waypoints = null;
    ship.destination = null;
    ship.dockedAt = null;
    ship.throttleOrder = 0;
    this.piracy?.onSunk(ship);
    this.support?.sank(ship, ship.foreign?.cargo ?? this.trade!.hold(ship.id));
    this.fleet?.shipLost(ship);
    this.trade?.forget(ship.id);
    // A player left with no ship at all is given a coaster, so the game can always go on.
    let replacementId: number | null = null;
    if (this.trade && !ship.foreign && this.mine.every((s) => s.lost)) {
      this.deliver('coaster', START_PORT);
      replacementId = this.ships.at(-1)!.id;
    }
    this.events.push({ type: 'lost', shipId: ship.id, name: ship.name, replacementId });
  }

  /** Take a ship out of the world, and out of everyone's sights. */
  removeShip(ship: Ship): void {
    this.ships.splice(this.ships.indexOf(ship), 1);
    this.armament.delete(ship.id);
    for (const arm of this.armament.values()) {
      if (arm.aim?.kind === 'ship' && arm.aim.shipId === ship.id) { arm.aim = null; for (const g of arm.guns) g.solution = null; }
    }
    this.events.push({ type: 'removed', shipId: ship.id });
  }

  /** Removes ships that have gone down. */
  private clearWrecks(): void {
    for (const ship of this.ships.filter((s) => s.lost && s.sinkingFor > SINKING_SECONDS)) {
      this.removeShip(ship);
      this.events.push({ type: 'sunk', shipId: ship.id });
    }
  }

  private collide(a: Ship, b: Ship): void {
    if (a.lost && b.lost || Math.abs(a.depth - b.depth) > 10) return;
    // Nothing rides over a wreck until its decks are well under.
    for (const s of [a, b]) if (s.lost && s.position.y < s.centreOfGravity.y - s.spec.freeboard - 0.8 * s.spec.draft) return;
    const reach = 0.6 * (a.spec.length + b.spec.length);
    if ((a.position.x - b.position.x) ** 2 + (a.position.z - b.position.z) ** 2 > reach * reach) return;
    if (a.tow?.by === b.id || b.tow?.by === a.id || a.carried || b.carried) return;
    // Ships at their moorings, and those a pilot is moving, stay on their way.
    const held = (s: Ship): boolean => s.lost || (s.pilot ? s.pilot.legs !== null : s.dockedAt !== null);
    if (held(a) && held(b)) return;
    // The player should never lose a ship to two autopilots: between them a touch is only a nudge.
    const automatic = this.onAutopilot(a) && this.onAutopilot(b);
    const contact = collideShips(a, b, held(a) ? a : held(b) ? b : null);
    if (!contact || automatic || contact.closing < HARMLESS_SPEED) return;
    for (const [ship, other] of [[a, b], [b, a]] as const) {
      const at = ship.toDesign(contact.point);
      ship.damage.breach(vec(at.x, -1, at.z), (contact.closing - 1) * 1.2);
      this.events.push({ type: 'collision', shipId: ship.id, otherId: other.id });
    }
  }

  /** Steered by its own officers, not by the player. */
  onAutopilot(ship: Ship): boolean {
    return ship.foreign !== null || ship.dockedAt !== null || ship.destination !== null || (ship.duty !== null && !ship.duty.paused);
  }

  private inDetail(ship: Ship): boolean {
    if (ship.lost || ship.damage.leaking) return true;
    if (this.coarse) return false;
    if (this.focusId === null || ship.id === this.focusId) return true;
    const watched = this.ships.find((s) => s.id === this.focusId)?.position;
    return !!watched && Math.hypot(ship.position.x - watched.x, ship.position.z - watched.z) < DETAIL_RANGE;
  }

  /** Tugs and thrusters help slow ships to turn: more sharply than with the rudder alone, but only with way on. */
  private assist(ship: Ship, dt: number): void {
    const thrusters = ship.duty?.kind === 'service' && !ship.duty.paused;
    const slow = Math.abs(ship.speed) < 3.5;
    const helped = slow && (ship.tow !== null || thrusters || this.land?.ports.some((p) =>
      Math.hypot(ship.position.x - p.centre.x, ship.position.z - p.centre.z) < HARBOUR_RADIUS * 2.5));
    ship.tugTurn = approach(ship.tugTurn, helped ? ship.rudderOrder : 0, 0.3 * dt);
  }

  /** Shallow ground stops a ship and slowly slides it back towards deep water. */
  private keepOffLand(ship: Ship, dt: number): void {
    const land = this.land;
    if (!land || (ship.dockedAt !== null && !ship.aground)) return;
    const { x, z } = ship.position;
    if (land.shoreDistance(x, z) > ship.spec.length + 200) { ship.aground = false; return; }
    // Captains on passage know where the breakwaters are. Only the player can steer into one.
    const steered = !this.onAutopilot(ship);
    let touching = false;
    const struck = Math.abs(ship.speed);
    for (const part of [0.46, 0, -0.46]) {
      const p = ship.toWorld(vec(part * ship.spec.length, 0, 0));
      const ground = steered && land.ports.some((port) => onBreakwater(port, p.x, p.z)) ? 2 : land.height(p.x, p.z);
      if (ship.lost) {
        // A wreck settles on the bottom.
        const keel = ship.toWorld(vec(part * ship.spec.length, -ship.spec.draft, 0)).y;
        if (keel < ground) ship.velocity = vec(ship.velocity.x * 0.95, Math.max(0, ship.velocity.y), ship.velocity.z * 0.95);
        continue;
      }
      if (ground < -ship.depth - ship.spec.draft - 0.3) continue;
      touching = true;
      const out = land.downhill(p.x, p.z);
      const inward = -(ship.velocity.x * out.x + ship.velocity.z * out.z);
      const pulled = ship.tow ? 4 : 1; // a tug does in a minute what takes a ship several
      const push = Math.max(0, inward) + 0.4 * pulled * dt;
      ship.velocity = add(ship.velocity, scale(out, push));
      ship.position = add(ship.position, scale(out, 0.3 * pulled * dt));
    }
    if (touching && !ship.aground) {
      this.events.push({ type: 'aground', shipId: ship.id });
      if (struck > 2) {
        const end = ship.speed < 0 ? -1 : 1;
        ship.damage.breach(vec(end * 0.4 * ship.spec.length, -ship.spec.draft, this.rng.range(-3, 3)), 0.5 * (struck - 2));
      }
    }
    ship.aground = touching;
  }

  /** Drifting is free; only driving the ship burns fuel. */
  private burnFuel(ship: Ship, dt: number): void {
    if (!this.trade || ship.dockedAt !== null || ship.throttle === 0) return;
    if (ship.tow) return;
    // A supply ship alongside fills its tanks at half the price.
    const fed = ship.tendedBy !== null && this.ships.some((s) => s.id === ship.tendedBy && s.spec.work === 'supply');
    const cost = ((fed ? 0.5 : 1) * this.classOf(ship).fuel * Math.hypot(ship.velocity.x, ship.velocity.z) * dt) / 1000;
    if (ship.foreign) { if (ship.foreign.role === 'navy') this.navy!.burn(cost); else this.companies!.burn(ship, cost); return; }
    if (this.estate!.freeFuel) return;
    this.trade.payRunning(cost);
    this.fleet!.record(ship, -cost);
  }

  private stepTrade(): void {
    const trade = this.trade;
    if (!trade) return;
    if (this.tick % ROUTES_EVERY === 0) {
      for (const ship of this.ships) this.fleet!.stepRoute(ship);
      this.traffic!.step();
      this.piracy!.step(ROUTES_EVERY * TICK);
      this.support!.step(ROUTES_EVERY * TICK);
    }
    if (this.tick % MARKET_EVERY === 0) {
      trade.recover(MARKET_EVERY * TICK);
      this.passengers!.recover(MARKET_EVERY * TICK);
      for (const ship of this.mine) if (ship.dockedAt !== null) trade.visit(ship.dockedAt, this.time);
      this.contacts!.update();
      this.estate!.step(MARKET_EVERY * TICK);
      this.navy!.step();
      this.companies!.step(MARKET_EVERY * TICK);
      this.politics!.step(MARKET_EVERY * TICK);
      this.support!.tick();
      this.weather!.step();
    }
    if (this.tick && this.tick % SPOIL_EVERY === 0) for (const ship of this.ships) {
      if (ship.dockedAt !== null || this.classOf(ship).freezes) continue;
      if (!ship.foreign) trade.spoil(ship.id);
      else for (const lot of ship.foreign.cargo) lot.tonnes -= Math.ceil(lot.tonnes * (GOODS[lot.good]!.spoils ?? 0));
    }
    for (const order of trade.takeDeliveries(this.time)) this.deliver(order.classId, order.portId);
  }

  /** A new ship, tied up in port. */
  berthNew(spec: ShipSpec, portId: number): Ship {
    const port = this.land!.ports[portId]!;
    const n = this.pilots.freeBerth(port, port.centre);
    const berth = toSea(port, this.pilots.spot(n, spec.beam));
    const ship = this.addShip(spec, berth.x, berth.z, bearingOf(port.seaward.x, port.seaward.z));
    ship.dockedAt = portId;
    ship.berth = n;
    return ship;
  }

  /** A ship is set down in harbour by the one that carried it. */
  setDown(ship: Ship, portId: number): void {
    const port = this.land!.ports[portId]!;
    ship.berth = null;
    ship.position = ship.prevPosition = vec(port.centre.x, ship.centreOfGravity.y, port.centre.z);
    this.tieUp(ship, port);
    this.alongside(ship);
  }

  /** Puts a ship in harbour straight to a free berth. */
  alongside(ship: Ship): void {
    if (ship.dockedAt === null) return;
    const port = this.land!.ports[ship.dockedAt]!;
    ship.berth ??= this.pilots.freeBerth(port, port.centre, ship);
    const berth = toSea(port, this.pilots.spot(ship.berth, ship.spec.beam));
    ship.position = ship.prevPosition = vec(berth.x, ship.position.y, berth.z);
    ship.orientation = ship.prevOrientation = quatFromHeading(bearingOf(port.seaward.x, port.seaward.z));
  }

  /** Move a ship, pointing it at somewhere. */
  place(ship: Ship, x: number, z: number, towards: Point): void {
    ship.position = vec(x, ship.position.y, z);
    ship.orientation = quatFromHeading(bearingOf(towards.x - x, towards.z - z));
    ship.prevPosition = ship.position;
    ship.prevOrientation = ship.orientation;
    ship.dockedAt = null;
    ship.pilot = null;
  }

  private deliver(classId: string, portId: number): void {
    const spec = shipClass(classId).spec;
    const ship = this.berthNew(spec, portId);
    ship.name = this.freshName(armed(spec), ship.id);
    this.events.push({ type: 'delivered', shipId: ship.id, portId });
  }

  /** Lets the old sea die down, then builds the new one, so ships are never jolted. */
  private stepSea(): void {
    const wanted = SEA_STATES[this.seaState]!.wind;
    const rate = TICK / SEA_FADE_SECONDS;
    if (this.waves.windSpeed === wanted) {
      this.waves.gain = Math.min(1, this.waves.gain + rate);
    } else {
      this.waves.gain = Math.max(0, this.waves.gain - rate);
      if (this.waves.gain === 0) {
        this.waves = this.makeSea(this.seaState);
        this.waves.gain = 0;
      }
    }
  }

  /** A ship under autopilot that has run aground goes astern, then plans a new way. */
  private backOff(ship: Ship, dt: number): boolean {
    if (!this.land || ship.lost) return false;
    const auto = ship.destination !== null || ship.foreign !== null || (ship.duty !== null && !ship.duty.paused);
    if (!auto || ship.dockedAt !== null) { ship.backing = 0; return false; }
    if ((ship.aground || this.headedAshore(ship)) && ship.backing <= 0) ship.backing = 120;
    if (ship.backing <= 0) return false;
    const room = this.land.shoreDistance(ship.position.x, ship.position.z);
    ship.backing = room > 320 ? 0 : ship.backing - dt;
    ship.throttleOrder = -0.4;
    ship.rudderOrder = 0;
    if (ship.backing <= 0) {
      ship.course = null;
      if (ship.destination !== null) this.goRound(ship);
    }
    return true;
  }

  /** About to run on to the land: there is less than a minute left to stop. */
  private headedAshore(ship: Ship): boolean {
    if (ship.speed < 1.5 || ship.duty?.kind === 'service' || (this.tick + ship.id) % 30 >= COARSE) return false;
    const { x, z } = ship.position;
    const reach = 0.5 * ship.spec.length + 40 * ship.speed;
    if (this.land!.shoreDistance(x, z) > reach + 200) return false;
    if (ship.destination !== null && Math.hypot(this.land!.ports[ship.destination]!.centre.x - x, this.land!.ports[ship.destination]!.centre.z - z) < HARBOUR_RADIUS) return false;
    return this.land!.shoreDistance(x + ship.forward.x * reach, z + ship.forward.z * reach) < 100;
  }

  /** A turn or another ship has brought this one close to land, and it points that way: where to steer for open water. */
  private seaRoom(ship: Ship): Point | null {
    const land = this.land!;
    const { x, z } = ship.position;
    const room = land.shoreDistance(x, z);
    const reach = 0.5 * ship.spec.length + (45 + 0.25 * Math.max(0, ship.spec.length - 200)) * Math.max(0, ship.speed);
    if (room > reach + 250 || land.harbourAt(x, z)) return null;
    if (ship.destination !== null && Math.hypot(land.ports[ship.destination]!.centre.x - x, land.ports[ship.destination]!.centre.z - z) < 3 * HARBOUR_RADIUS) return null;
    const { forward: f } = ship;
    const ahead = land.shoreDistance(x + f.x * reach, z + f.z * reach);
    if (ahead > 230 || ahead > room) return null;
    const dx = land.shoreDistance(x + 60, z) - land.shoreDistance(x - 60, z);
    const dz = land.shoreDistance(x, z + 60) - land.shoreDistance(x, z - 60);
    const slope = Math.hypot(dx, dz);
    return slope < 1 ? null : { x: x + (1500 * dx) / slope, z: z + (1500 * dz) / slope };
  }

  /** Steers clear of land if the ship has come too close to it. A turn that has begun is finished, not reversed. */
  standOff(ship: Ship): boolean {
    const sea = this.seaRoom(ship);
    if (!sea) return false;
    const off = Math.abs(this.steerTowards(ship, sea));
    const turning = ship.angularVelocity.y;
    if (off > 0.5 && Math.abs(turning) > 0.002) ship.rudderOrder = -Math.sign(turning);
    ship.throttleOrder = off < 0.5 ? 0.6 : ship.speed > 4 ? -0.4 : 0.3;
    return true;
  }

  atPiers(p: Point): boolean { return this.charts.pierWater(p) !== null; }
  /** False if the piers of a harbour lie between a ship and a place. */
  openWater(ship: Ship, goal: Point): boolean { return !this.charts.crossesHarbour(ship.position, goal); }

  /** True if the coast lies across the next kilometre of a ship's track. */
  landAhead(ship: Ship, goal: Point): boolean {
    const { x, z } = ship.position;
    const far = Math.hypot(goal.x - x, goal.z - z);
    for (let d = 100; d < Math.min(far, 1100); d += 100) {
      const p = { x: x + ((goal.x - x) * d) / far, z: z + ((goal.z - z) * d) / far };
      if (this.land!.ports.some((q) => Math.hypot(q.centre.x - p.x, q.centre.z - p.z) < 700)) continue;
      if (this.land!.shoreDistance(p.x, p.z) < 150) return true;
    }
    return false;
  }

  /** The pilot has left. Small ships may have been taken a good way along the coast, from where the way on is another. */
  pilotLeft(ship: Ship): void {
    if (ship.destination === null || !ship.waypoints) return;
    const next = ship.waypoints[ship.waypointIndex];
    if (next && !this.charts.clear(ship.position, next)) this.goRound(ship);
  }

  /** Find a new way to the next waypoint, keeping the rest of the passage. */
  private goRound(ship: Ship): void {
    const rest = ship.waypoints!.slice(ship.waypointIndex);
    const path = this.charts.route(ship.position, rest[0]!);
    if (path) { ship.waypoints = [...path, ...rest]; ship.waypointIndex = 0; }
  }

  private steerToWaypoint(ship: Ship): void {
    const points = ship.waypoints;
    if (!points || points.length === 0) return;
    if (ship.destination !== null) { this.followCourse(ship, points); return; }
    const goal = points[ship.waypointIndex % points.length]!;
    const dx = goal.x - ship.position.x;
    const dz = goal.z - ship.position.z;
    if (Math.hypot(dx, dz) < ship.spec.length * 2) ship.waypointIndex = (ship.waypointIndex + 1) % points.length;
    this.steerTowards(ship, goal);
  }

  /** Puts the rudder over for a point and returns the remaining heading error. */
  steerTowards(ship: Ship, goal: Point, offset = 0): number {
    const error = wrapAngle(bearingOf(goal.x - ship.position.x, goal.z - ship.position.z) + offset - ship.heading);
    // The rate term takes rudder off early; heavy ships overshoot without it. The very largest need more of both.
    const firm = ship.spec.length > 300 ? 3 : 1;
    ship.rudderOrder = clamp(firm * (1.5 * error + 30 * ship.angularVelocity.y), -1, 1);
    return error;
  }

  /**
   * Course change, in radians, that keeps clear of other ships: to starboard by custom,
   * to port only if land is in the way. The ship with the other ahead or to starboard gives
   * way; the other holds its course unless things get close.
   */
  avoidance(ship: Ship): number {
    let soonest = 240;
    const inHarbour = this.land!.harbourAt(ship.position.x, ship.position.z) !== null;
    for (const other of this.ships) {
      if (other === ship || other.lost || other.carried) continue;
      // Ships at the piers of a harbour are the pilots' business.
      if (other.dockedAt !== null && ship.duty?.kind !== 'escort' && (inHarbour || other.dockedAt === ship.destination) && this.pilots.inside(other)) continue;
      // Escorts keep clear of the ship they guard.
      if (other.duty?.kind === 'escort' && other.duty.guarding === ship.id) continue;
      if (together(ship, other)) continue;
      // A raider means to come close.
      if (ship.duty?.kind === 'raid' && ship.duty.targetId === other.id) continue;
      const rx = other.position.x - ship.position.x;
      const rz = other.position.z - ship.position.z;
      if (Math.hypot(rx, rz) > 3500) continue;
      const vx = other.velocity.x - ship.velocity.x;
      const vz = other.velocity.z - ship.velocity.z;
      const closing = vx * vx + vz * vz;
      if (closing < 0.05) continue;
      const when = -(rx * vx + rz * vz) / closing;
      if (when < 0 || when > soonest) continue;
      const miss = Math.hypot(rx + vx * when, rz + vz * when);
      if (miss > 0.6 * (ship.spec.length + other.spec.length) + 60) continue;
      const seenAt = wrapAngle(bearingOf(rx, rz) - ship.heading);
      if (Math.abs(seenAt) > 1.96 || (seenAt < -0.2 && when > 50)) continue;
      soonest = when;
    }
    if (soonest === 240) return 0;
    for (const turn of [0.7, -0.7]) {
      const h = ship.heading + turn;
      const clear = (reach: number): boolean =>
        this.land!.shoreDistance(ship.position.x + Math.sin(h) * reach, ship.position.z - Math.cos(h) * reach) > 250;
      if (clear(Math.max(600, 3 * ship.spec.length))) return turn;
    }
    return 0;
  }

  /** The last moment to keep two hulls apart, whatever else the officers have in mind: one of the two slows down and turns away. */
  private keepClear(ship: Ship): void {
    if (!this.land || ship.lost || ship.dockedAt !== null || ship.submerged || !this.onAutopilot(ship)) return;
    for (const other of this.ships) {
      if (other === ship || other.lost || other.submerged || other.carried || other.tow?.by === ship.id || ship.tow?.by === other.id || together(ship, other)) continue;
      if (ship.duty?.kind === 'raid' && ship.duty.targetId === other.id) continue;
      const far = Math.hypot(other.position.x - ship.position.x, other.position.z - ship.position.z);
      const closing = Math.hypot(other.velocity.x - ship.velocity.x, other.velocity.z - ship.velocity.z);
      if (far > 0.5 * (ship.spec.length + other.spec.length) + 25 + 60 * closing) continue;
      let when = -1;
      for (let t = 0; t <= 60 && when < 0; t += 6) if (clearance(ship, other, t).gap < 25) when = t;
      if (when < 0 || !this.givesWay(ship, other)) continue;
      const { gap, towards } = clearance(ship, other);
      const side = wrapAngle(bearingOf(towards.x, towards.z) - ship.heading);
      const safe = Math.max(0, gap - 20) / 30;
      const ahead = Math.abs(side) < 1.4;
      if (ahead) ship.throttleOrder = ship.speed > safe + 0.3 ? -0.5 : Math.min(ship.throttleOrder, 0.12);
      else if (gap < 200) ship.throttleOrder = Math.max(ship.throttleOrder, 0.7);
      if (gap < 200) ship.rudderOrder = (side > 0 ? -1 : 1) * (ahead ? 1 : 0.5) * (ship.speed < 0 ? -1 : 1);
      return;
    }
  }
  /** Which of two ships has to act. Exactly one of them, unless the other cannot. */
  private givesWay(ship: Ship, other: Ship): boolean {
    if (other.dockedAt !== null || other.pilot || !this.onAutopilot(other)) return true;
    const guard = (s: Ship): number => (s.duty?.kind === 'escort' ? 1 : 0);
    // The one that has the other in front of it can do most about it.
    const front = (s: Ship, o: Ship): number => {
      const f = s.forward;
      return ((o.position.x - s.position.x) * f.x + (o.position.z - s.position.z) * f.z) / s.spec.length;
    };
    const mine = front(ship, other);
    const theirs = front(other, ship);
    if (guard(ship) !== guard(other)) return guard(ship) > 0 || mine > theirs && clearance(ship, other).gap < 80;
    return mine === theirs ? ship.id > other.id : mine > theirs;
  }

  /** One-way passage ending where the pilot comes aboard. */
  private followCourse(ship: Ship, points: Point[]): void {
    const distance = (p: Point): number => Math.hypot(p.x - ship.position.x, p.z - ship.position.z);
    const port = this.land!.ports[ship.destination!]!;
    const left = distance(port.centre);
    if (left < 1800) ship.depthOrder = 0;
    if (left < 3500) ship.berth ??= this.pilots.freeBerth(port, port.centre, ship);
    const gate = left < 3500 ? this.pilots.gate(port, ship.berth!, ship.spec.length) : port.centre;
    const last = left < 3500 && this.charts.crossesHarbour(ship.position, gate) ? this.pilots.offing(port, ship.position) : gate;
    const goal = (): Point => (ship.waypointIndex >= points.length - 1 ? last : points[ship.waypointIndex]!);
    if (ship.waypointIndex < points.length - 1 && distance(points[ship.waypointIndex]!) < ship.spec.length * 1.5) {
      ship.waypointIndex++;
    }
    // Giving way to others can leave a ship where the straight line on is no longer safe.
    if ((this.tick + ship.id) % 600 === 0 && this.landAhead(ship, goal())) {
      this.goRound(ship);
      points = ship.waypoints!;
    }
    const there = distance(gate);
    // A big ship that has sailed past its place cannot turn back to it in less than several lengths: near enough will do.
    const passed = there < 2.6 * ship.spec.length
      && Math.abs(wrapAngle(bearingOf(gate.x - ship.position.x, gate.z - ship.position.z) - ship.heading)) > 1.1;
    const arrived = left < 3500 && (there < Math.max(130, 0.6 * ship.spec.length) || passed || this.pilots.inside(ship, port)
      || ship.speed < 0.3 && there < 900 && this.shipAhead(ship, port) !== null);
    if (arrived) {
      if (Math.hypot(ship.velocity.x, ship.velocity.z) < PILOT_SPEED && !ship.submerged && this.tieUp(ship, port)) return;
      ship.throttleOrder = clamp(-0.3 * ship.speed, -0.4, 0);
      ship.rudderOrder = 0;
      return;
    }
    if (this.standOff(ship)) return;
    const close = left < 3500 && there < 1500;
    const error = this.steerTowards(ship, goal(), close && there < 600 ? 0 : this.avoidance(ship));
    // Pushed wide of a turning point while avoiding someone: go straight to the next if there is water.
    if (Math.abs(error) > 1 && ship.waypointIndex < points.length - 1 && this.tick % 60 < COARSE
      && distance(points[ship.waypointIndex]!) < 4 * ship.spec.length
      && this.charts.clear(ship.position, points[ship.waypointIndex + 1]!)) ship.waypointIndex++;
    // Ease off for the approach.
    const coast = (2.2 * ship.spec.maxSpeed ** 2) / ship.spec.acceleration;
    let throttle = clamp((there - 60) / coast, 0.14, 1);
    if (Math.abs(error) > 0.5) {
      // A tight turn near a harbour is made slowly, with help.
      const tugs = Math.abs(error) > 0.7 && this.land!.ports.some((p) => distance(p.centre) < 2.5 * HARBOUR_RADIUS);
      throttle = Math.min(throttle, tugs ? (ship.speed > 3 ? -0.3 : 0.25) : 0.5);
    }
    // Ships wait for the one in front.
    if (close) {
      const room = this.shipAhead(ship, port);
      if (room !== null) throttle = Math.min(throttle, room < 60 + ship.speed ** 2 / (1.2 * ship.spec.acceleration) ? clamp(-0.4 * ship.speed, -0.4, 0) : 0.3);
    }
    ship.throttleOrder = throttle;
  }

  /** Clear water, in metres, up to a ship lying or creeping in front of this one off a harbour; null if there is none. */
  private shipAhead(ship: Ship, port: Port): number | null {
    const f = ship.forward;
    let room: number | null = null;
    for (const s of this.ships) {
      if (s === ship || s.lost || s.submerged) continue;
      const [dx, dz] = [s.position.x - ship.position.x, s.position.z - ship.position.z];
      const ahead = dx * f.x + dz * f.z;
      if (ahead < 0 || ahead > 900) continue;
      const g = s.forward;
      const lengthwise = Math.abs(f.x * g.x + f.z * g.z);
      const across = Math.sqrt(1 - Math.min(1, lengthwise ** 2));
      if (Math.abs(dx * -f.z + dz * f.x) > 0.5 * (ship.spec.beam + s.spec.beam + across * s.spec.length) + 25) continue;
      // Of two that are both under way, the one nearer the harbour goes first.
      const nearer = (q: Ship): number => Math.hypot(q.position.x - port.centre.x, q.position.z - port.centre.z);
      if (s.dockedAt === null && s.speed > 1 && nearer(s) > nearer(ship)) continue;
      const gap = ahead - 0.5 * (ship.spec.length + lengthwise * s.spec.length + across * s.spec.beam);
      if (room === null || gap < room) room = gap;
    }
    return room;
  }

  private solve(ship: Ship, arm: Armament): void {
    const { aim } = arm;
    if (!aim) { for (const gun of arm.guns) gun.solution = null; return; }
    let target: Vec3;
    let velocity = vec();
    if (aim.kind === 'ship') {
      const other = this.ship(aim.shipId);
      if (other.submerged) { for (const gun of arm.guns) gun.solution = null; return; }
      const up = arm.height === 'waterline' ? 0.4 : other.spec.freeboard + 3;
      target = other.toWorld(vec(arm.spread * other.spec.length, up, 0));
      velocity = vec(other.velocity.x, 0, other.velocity.z);
    } else {
      target = vec(aim.x, 0, aim.z);
    }
    target = add(target, vec(arm.error.x, 0, arm.error.z));
    const range = Math.hypot(target.x - ship.position.x, target.z - ship.position.z);
    for (const gun of arm.guns) gun.solution = range > (gun.spec.reach ?? Infinity) ? null : solveFiring(gun.spec, gun.muzzle(ship), ship.velocity, target, velocity);
  }

  private stepGun(ship: Ship): void {
    const arm = this.armament.get(ship.id);
    if (!arm) return;
    const every = this.trade && ship.id !== this.focusId ? 3 * SOLVE_EVERY : SOLVE_EVERY;
    if ((this.tick + ship.id) % every === 0 || arm.aim && arm.guns.every((g) => !g.solution) && this.tick % SOLVE_EVERY === 0) this.solve(ship, arm);
    for (const gun of arm.guns) {
      gun.step(TICK, ship, arm.aim !== null);
      if (!arm.trigger || ship.foreign?.shells === 0) continue;
      const shells = gun.salvo(ship, () => this.nextId++, this.rng, arm.shell);
      const shell = shells[0];
      if (!shell) continue;
      arm.spread = this.rng.range(-0.38, 0.38);
      const at = arm.scatter && arm.aim?.kind === 'ship' ? this.ship(arm.aim.shipId).position : null;
      const miss = at ? arm.scatter * Math.hypot(at.x - ship.position.x, at.z - ship.position.z) : 0;
      arm.error = miss ? { x: miss * this.rng.gaussian(), z: miss * this.rng.gaussian() } : { x: 0, z: 0 };
      this.shells.push(...shells);
      if (ship.foreign?.shells) ship.foreign.shells = Math.max(0, ship.foreign.shells - shells.length);
      if (ship.foreign?.role === 'escort') this.companies!.shoot(ship, gun.spec.shellCost * shells.length);
      if (!ship.foreign && !this.estate?.freeMunitions) this.trade?.payRunning(gun.spec.shellCost * shells.length);
      const v = shell.velocity;
      this.events.push({
        type: 'fired', shipId: ship.id, position: shell.position, calibre: shell.calibre,
        direction: scale(v, 1 / Math.hypot(v.x, v.y, v.z)),
      });
    }
  }

  private strike(shell: Shell, ship: Ship, at: Vec3): void {
    const speed = Math.hypot(shell.velocity.x, shell.velocity.y, shell.velocity.z);
    const direction = unrotate(ship.orientation, scale(shell.velocity, 1 / speed));
    ship.hitsTaken++;
    ship.damage.shellHit(ship.toDesign(at), direction, shell.calibre, shell.kind, this.rng);
    this.events.push({ type: 'hit', shipId: ship.id, position: at });
    const shooter = this.ships.find((s) => s.id === shell.ownerId);
    if (shooter && !shooter.foreign && ship.foreign) this.piracy?.onHit(shooter, ship);
  }

  /** A missile or torpedo has reached a ship. */
  strikeWith(m: { kind: MunitionKind; ownerId: number }, ship: Ship, at: Vec3, share = 1): void {
    ship.hitsTaken++;
    const point = ship.toDesign(at);
    if (WARHEAD[m.kind] === undefined) ship.damage.torpedoHit(point.x, this.rng, (UNDER_WATER[m.kind] ?? 1) * share);
    else ship.damage.missileHit(point, this.rng, WARHEAD[m.kind]);
    this.events.push({ type: 'explosion', kind: m.kind, shipId: ship.id, position: at });
    if (m.kind === 'mine') { if (ship.foreign) this.piracy?.onMine(m.ownerId, ship); return; }
    const shooter = this.ships.find((s) => s.id === m.ownerId);
    if (shooter && !shooter.foreign && ship.foreign) this.piracy?.onHit(shooter, ship, m.kind === 'drone' ? 2 : 4);
  }

  /** Returns false once the shell has landed. */
  private stepShell(shell: Shell): boolean {
    const from = shell.position;
    const next = flyShell(from, shell.velocity, shell.drag, TICK);
    shell.prevPosition = from;
    shell.position = next.position;
    shell.velocity = next.velocity;
    shell.age += TICK;
    if (shell.age > 120) return false;
    if (Math.min(from.y, next.position.y) > (this.land ? 700 : 60)) return true;

    // A shell covers about 13 m per tick, so look along the path rather than at its end.
    const path = sub(next.position, from);
    if (this.land && next.position.y < Math.max(0, this.land.height(next.position.x, next.position.z))
      && this.land.shoreDistance(next.position.x, next.position.z) < 0) {
      this.events.push({ type: 'landfall', position: next.position });
      return false;
    }
    const near = this.ships.filter((s) => s.id !== shell.ownerId && !s.submerged && (!this.trade || this.ordnance.hostile(shell, s))
      && Math.hypot(s.position.x - from.x, s.position.z - from.z) < s.spec.length);
    const crest = this.waves.crest;
    if (!near.length && next.position.y > crest) return true;
    // The sea hardly bends in so short a distance: sample both ends and draw a line between.
    const sea0 = this.waves.sample(from.x, from.z, this.time).height;
    const sea1 = this.waves.sample(next.position.x, next.position.z, this.time).height;
    if (!near.length && from.y > sea0 && next.position.y > sea1) return true;
    const samples = 12;
    for (let i = 1; i <= samples; i++) {
      const p = add(from, scale(path, i / samples));
      for (const ship of near) {
        if (!insideShip(ship.spec, ship.toDesign(p), this.laden(ship))) continue;
        this.strike(shell, ship, p);
        return false;
      }
      if (p.y <= crest) {
        const water = sea0 + ((sea1 - sea0) * i) / samples;
        if (p.y <= water) {
          if (shell.kind === 'AP') {
            const ahead = scale(path, 1 / Math.hypot(path.x, path.y, path.z));
            for (let d = 1; d <= UNDERWATER_RUN; d++) {
              const q = add(p, scale(ahead, d));
              const ship = near.find((t) => insideShip(t.spec, t.toDesign(q), this.laden(t)));
              if (ship) { this.strike(shell, ship, q); return false; }
            }
          }
          this.events.push({ type: 'splash', position: vec(p.x, water, p.z), calibre: shell.calibre });
          const shooter = this.ships.find((s) => s.id === shell.ownerId);
          if (shooter && !shooter.foreign) this.piracy?.onSplash(shooter, p.x, p.z);
          return false;
        }
      }
    }
    return true;
  }
}

/** The freighter's round trip when nobody is steering it. */
export const FREIGHTER_LOOP = [
  { x: 1400, z: -1400 }, { x: 1400, z: 1400 }, { x: -1400, z: 1400 }, { x: -1400, z: -1400 },
];

/** Milestone 1: one warship and one cargo ship. */
export function createMilestoneOne(seed = 1): { world: World; warship: Ship; cargo: Ship } {
  const world = new World(seed);
  const warship = world.addShip(WARSHIP, 0, 0, 0);
  const cargo = world.addShip(CARGO_SHIP, 260, -520, (80 * Math.PI) / 180);
  cargo.velocity = scale(cargo.forward, 0.6 * cargo.spec.maxSpeed);
  cargo.throttle = 0.6;
  world.setWaypoints(cargo.id, FREIGHTER_LOOP, 0.6);
  return { world, warship, cargo };
}

export const START_PORT = 7;

/** The main game: one coaster, a little money, eight ports and, if wanted, other people's ships. */
export function createTradingGame(seed = 1, traffic = false): World {
  const world = new World(seed, 0, true);
  world.berthNew(shipClass('coaster').spec, START_PORT).name = 'Morning Star';
  if (traffic) { world.traffic!.populate(); world.weather!.changing = true; }
  return world;
}

// ---- Saving -----------------------------------------------------------------

const SAVE_VERSION = 14;
const SHIP_FIELDS = [
  'position', 'orientation', 'velocity', 'angularVelocity', 'throttleOrder', 'rudderOrder', 'throttle', 'rudder',
  'hitsTaken', 'waypoints', 'waypointIndex', 'destination', 'dockedAt', 'tugTurn', 'aground', 'name',
] as const;

/** Whole game as text. Shells in flight and gun targets are not kept. */
export function saveGame(world: World): string {
  if (!world.trade) throw new Error('Only the trading game can be saved');
  return JSON.stringify({
    version: SAVE_VERSION,
    ...world.saveCore(),
    land: world.land!.save(),
    trade: world.trade.save(),
    estate: world.estate!.save(),
    navy: world.navy!.save(),
    companies: world.companies!.save(),
    politics: world.politics!.save(),
    weather: world.weather!.save(),
    fleet: world.fleet!.save(),
    traffic: world.traffic!.save(),
    piracy: world.piracy!.save(),
    ordnance: world.ordnance.save(),
    mines: world.mines.save(),
    air: world.air.save(),
    support: world.support!.save(),
    people: world.passengers!.save(),
    ships: world.ships.filter((ship) => !ship.lost).map((ship) => ({
      id: ship.id, classId: world.classOf(ship).id, damage: ship.damage.save(), duty: ship.duty, berth: ship.berth, pilot: ship.pilot,
      foreign: ship.foreign, course: ship.course, upgrades: ship.upgrades, paint: ship.paint, tow: ship.tow, tendedBy: ship.tendedBy, carried: ship.carried, people: ship.people, livery: ship.livery,
      backing: ship.backing, stores: ship.stores, depthOrder: ship.depthOrder, pinging: ship.pinging, ...(ship.spec.jammer ? { jamming: ship.jamming, jamBearing: ship.jamBearing } : {}),
      ...Object.fromEntries(SHIP_FIELDS.map((f) => [f, ship[f]])),
    })),
  });
}

/** Rebuilds a saved game. Throws if the text is not a save this version understands. */
export function loadGame(text: string): World {
  const data = JSON.parse(text) as ReturnType<World['saveCore']> & {
    version: number; trade: TradeState; land?: LandState; estate?: EstateState; navy?: NavyState; companies?: CompaniesState; politics?: PoliticsState; weather?: WeatherState; fleet?: FleetState; traffic?: TrafficState; piracy?: PiracyState; ordnance?: OrdnanceState; mines?: MinesState;
    air?: AirState; support?: SupportState; people?: PeopleState;
    ships: ({ id: number; classId: string; damage?: DamageState; duty?: Duty | null; berth?: number | null; pilot?: Ship['pilot'];
      foreign?: Foreign | null; course?: Ship['course'];
      upgrades?: UpgradeId[]; paint?: number | null; tow?: Ship['tow']; tendedBy?: number | null; carried?: Ship['carried']; people?: Ship['people']; livery?: number;
      backing?: number; stores?: Stores | null; depthOrder?: number; pinging?: boolean; jamming?: boolean; jamBearing?: number | null } & Record<string, unknown>)[];
  };
  // Version 1 had no damage, version 2 no routes or escorts, and version 3 no other
  // people's ships, version 4 no missiles or submarines, and version 5 no property, navy accounts
  // or weather; otherwise they are the same.
  // Until version 8 the other companies were only names, and until version 9 there were no politics.
  // Version 13 brought new weapons and mines, and version 14 passengers, fishing, five more goods and the works that make them.
  // Until version 11 ships in harbour lay in open water, not at piers.
  // Version 7 had eight kinds of ship and seven goods, and harbours that held less: until then stocks start afresh.
  if (![1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, SAVE_VERSION].includes(data?.version)) throw new Error('This save is from a different version of the game');
  if (!Array.isArray(data.ships) || data.ships.length === 0 || !Number.isFinite(data.trade?.money)) {
    throw new Error('This save is damaged');
  }
  if (data.version < 8) data.trade.stocks = [];
  const world = new World(data.seed, data.seaState, true, data.trade, data.land);
  for (const saved of data.ships) {
    const ship = world.addShip(shipClass(saved.classId).spec, 0, 0, 0, saved.id);
    for (const field of SHIP_FIELDS) {
      if (saved[field] === undefined) throw new Error('This save is damaged');
      Object.assign(ship, { [field]: saved[field] });
    }
    if (saved.upgrades) ship.refit(saved.upgrades);
    ship.paint = saved.paint ?? null;
    ship.tow = saved.tow ?? null;
    ship.tendedBy = saved.tendedBy ?? null;
    ship.carried = saved.carried ?? null;
    ship.people = saved.people ?? null;
    ship.livery = saved.livery ?? 0;
    ship.duty = saved.duty ?? null;
    ship.berth = saved.berth ?? null;
    ship.pilot = saved.pilot ?? null;
    ship.backing = saved.backing ?? 0;
    if (saved.stores) ship.stores = load(saved.stores);
    ship.depthOrder = saved.depthOrder ?? 0;
    ship.pinging = saved.pinging ?? false;
    ship.jamming = saved.jamming ?? false;
    ship.jamBearing = saved.jamBearing ?? null;
    ship.foreign = saved.foreign ?? null;
    ship.course = saved.course ?? null;
    if (saved.damage) ship.damage.restore(saved.damage);
    ship.prevPosition = ship.position;
    ship.prevOrientation = ship.orientation;
  }
  if (data.estate) world.estate!.restore(data.estate);
  if (data.version < 14) world.estate!.modernise();
  if (data.version < 11) for (const ship of world.ships) if (ship.dockedAt !== null) ship.berth = null;
  if (data.version < 11) for (const ship of world.ships) world.alongside(ship);
  if (data.air) world.air.restore(data.air);
  if (data.support) world.support!.restore(data.support);
  if (data.people) world.passengers!.restore(data.people);
  if (data.navy) world.navy!.restore(data.navy); else world.navy!.adopt();
  // Until version 12 escorts and navy ships had numbers and descriptions in place of names.
  if (data.version < 12) for (const s of [...world.ships.filter((x) => x.foreign), ...world.navy!.hulls]) {
    if (/^Navy .* \d+$|'s escort$/.test(s.name)) s.name = world.freshName(true, 'id' in s ? s.id : s.name.length);
  }
  if (data.piracy) world.piracy!.restore(data.piracy);
  if (data.fleet) world.fleet!.restore(data.fleet);
  for (const { duty } of world.ships) {
    if (duty?.kind === 'route' && !world.fleet!.route(duty.routeId)?.stops[duty.stop]) throw new Error('This save is damaged');
  }
  if (data.ordnance) world.ordnance.restore(data.ordnance);
  if (data.mines) world.mines.restore(data.mines);
  world.loadCore(data);
  if (data.politics) world.politics!.restore(data.politics); else world.politics!.begin();
  if (data.companies) world.companies!.restore(data.companies);
  if (!data.traffic) world.traffic!.populate();
  else {
    world.traffic!.restore(data.traffic);
    if (!data.companies && data.traffic.enabled) { world.companies!.found(); world.companies!.adopt(); }
  }
  if (data.weather) world.weather!.restore(data.weather); else world.weather!.changing = world.traffic!.enabled;
  return world;
}
