import { collideShips } from './collision';
import { Gun, flyShell, solveFiring, type Shell } from './gunnery';
import { KNOT, Rng, add, approach, bearingOf, clamp, scale, sub, vec, wrapAngle, type Vec3 } from './math';
import { shipClass, SHIP_CLASSES, type ShipClass } from './catalog';
import { HARBOUR_RADIUS, Land } from './land';
import { Navigator, type Point } from './navigation';
import { Ship } from './ship';
import { Trade, type Result, type TradeState } from './trade';
import { CARGO_SHIP, WARSHIP, insideShip, type ShipSpec } from './shipSpec';
import { WaveField } from './waves';

export const TICK = 1 / 60;
const SOLVE_EVERY = 6;
const SEA_FADE_SECONDS = 5;
/** Fastest a ship may be moving when it ties up. */
export const DOCKING_SPEED = 3 * KNOT;
/** Ships further than this from the one being watched use simpler physics. */
const DETAIL_RANGE = 3000;
const MARKET_EVERY = 60;

export const SEA_STATES = [
  { name: 'Calm', wind: 6 },
  { name: 'Moderate', wind: 10 },
  { name: 'Rough', wind: 14 },
] as const;

export type Aim = { kind: 'ship'; shipId: number } | { kind: 'point'; x: number; z: number };

export type SimEvent =
  | { type: 'fired'; shipId: number; position: Vec3; direction: Vec3 }
  | { type: 'splash'; position: Vec3 }
  | { type: 'hit'; shipId: number; position: Vec3 }
  | { type: 'landfall'; position: Vec3 }
  | { type: 'docked'; shipId: number; portId: number }
  | { type: 'aground'; shipId: number }
  | { type: 'delivered'; shipId: number; portId: number }
  | { type: 'advance' };

interface Armament { gun: Gun; aim: Aim | null; trigger: boolean }

export class World {
  /** Whole ticks since the start; time is derived from it so it never drifts. */
  tick = 0;
  waves: WaveField;
  seaState: number;
  readonly ships: Ship[] = [];
  shells: Shell[] = [];
  private readonly armament = new Map<number, Armament>();
  private events: SimEvent[] = [];
  private readonly rng: Rng;
  private nextId = 1;
  /**
   * Ship the player is watching: it and its neighbours get full physics. Null means all do; an id no ship has
   * (such as 0) means none do. */
  focusId: number | null = null;
  readonly land: Land | null;
  /** Present only in the trading game. */
  readonly trade: Trade | null;
  private navigator: Navigator | null = null;

  constructor(private readonly seed = 1, seaState = 1, trading = false, saved?: TradeState) {
    this.land = trading ? new Land() : null;
    this.trade = this.land ? new Trade(this.land, saved) : null;
    this.rng = new Rng(seed);
    this.seaState = seaState;
    this.waves = this.makeSea(seaState);
  }

  get time(): number { return this.tick * TICK; }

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
    if (spec.gun) this.armament.set(ship.id, { gun: new Gun(spec.gun), aim: null, trigger: false });
    return ship;
  }

  ship(id: number): Ship {
    const found = this.ships.find((s) => s.id === id);
    if (!found) throw new Error(`No ship ${id}`);
    return found;
  }

  gun(shipId: number): Gun | null { return this.armament.get(shipId)?.gun ?? null; }
  aim(shipId: number): Aim | null { return this.armament.get(shipId)?.aim ?? null; }

  // ---- Commands -------------------------------------------------------------

  /** Throttle -0.4..1 of top speed, rudder -1 (port) .. 1 (starboard). Cancels the autopilot. */
  setHelm(shipId: number, throttle: number, rudder: number): void {
    const ship = this.ship(shipId);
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

  /** Sail to a port by the best sea route and tie up there. */
  setCourse(shipId: number, portId: number): Result {
    const ship = this.ship(shipId);
    if (!this.land) return { ok: false, message: 'There are no ports here.' };
    const port = this.land.ports[portId]!;
    if (ship.dockedAt === portId) return { ok: false, message: `Already at ${port.name}.` };
    if (ship.spec.length > port.maxLength) return { ok: false, message: `${ship.name} is too long for ${port.name}.` };
    this.navigator ??= new Navigator(this.land);
    const path = this.navigator.route(ship.position, port.centre);
    if (!path) return { ok: false, message: 'No way through by sea.' };
    ship.waypoints = path;
    ship.waypointIndex = 0;
    ship.destination = portId;
    ship.dockedAt = null;
    return { ok: true, message: `Course set for ${port.name}.` };
  }

  /** Why the ship cannot tie up now, or null if it can. */
  dockingProblem(shipId: number): string | null {
    const ship = this.ship(shipId);
    const port = this.land?.harbourAt(ship.position.x, ship.position.z);
    if (!port) return 'Not in a harbour';
    if (ship.spec.length > port.maxLength) return `${port.name} is too small for this ship`;
    return Math.hypot(ship.velocity.x, ship.velocity.z) > DOCKING_SPEED ? 'Slow below 3 knots to dock' : null;
  }

  dock(shipId: number): boolean {
    if (!this.trade || this.dockingProblem(shipId)) return false;
    const ship = this.ship(shipId);
    const port = this.land!.harbourAt(ship.position.x, ship.position.z)!;
    ship.dockedAt = port.id;
    ship.waypoints = null;
    ship.destination = null;
    ship.throttleOrder = 0;
    ship.rudderOrder = 0;
    this.trade.visit(port.id, this.time);
    if (this.trade.relieve()) this.events.push({ type: 'advance' });
    this.events.push({ type: 'docked', shipId, portId: port.id });
    return true;
  }

  classOf(ship: Ship): ShipClass { return SHIP_CLASSES.find((c) => c.spec === ship.spec)!; }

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
  orderShip(shipId: number, classId: string): Result {
    return this.atPort(shipId, (trade, portId) => trade.order(classId, portId, this.time, this.ships.length));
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

  setSeaState(state: number): void { this.seaState = clamp(state, 0, SEA_STATES.length - 1); }

  /** Events since the last call. */
  drainEvents(): SimEvent[] {
    const out = this.events;
    this.events = [];
    return out;
  }

  // ---- Simulation -----------------------------------------------------------

  step(): void {
    this.stepSea();
    for (const ship of this.ships) {
      this.assistInHarbour(ship);
      this.steerToWaypoint(ship);
      ship.step(TICK, this.inDetail(ship) ? this.waves : null, this.time);
      this.keepOffLand(ship);
    }
    for (let i = 0; i < this.ships.length; i++) {
      for (let j = i + 1; j < this.ships.length; j++) collideShips(this.ships[i]!, this.ships[j]!);
    }
    for (const ship of this.ships) this.stepGun(ship);
    this.shells = this.shells.filter((shell) => this.stepShell(shell));
    this.stepTrade();
    this.tick++;
  }

  private inDetail(ship: Ship): boolean {
    if (this.focusId === null || ship.id === this.focusId) return true;
    const watched = this.ships.find((s) => s.id === this.focusId)?.position;
    return !!watched && Math.hypot(ship.position.x - watched.x, ship.position.z - watched.z) < DETAIL_RANGE;
  }

  /** Tugs swing slow ships round in harbour, where a rudder does almost nothing. */
  private assistInHarbour(ship: Ship): void {
    const slow = Math.abs(ship.speed) < 3 && ship.dockedAt === null;
    const helped = slow && this.land?.harbourAt(ship.position.x, ship.position.z);
    ship.tugTurn = approach(ship.tugTurn, helped ? 0.02 * ship.rudderOrder : 0, 0.005 * TICK);
  }

  /** Shallow ground stops a ship and slowly slides it back towards deep water. */
  private keepOffLand(ship: Ship): void {
    const land = this.land;
    if (!land) return;
    const { x, z } = ship.position;
    if (land.shoreDistance(x, z) > ship.spec.length + 200) { ship.aground = false; return; }
    let touching = false;
    for (const part of [0.46, 0, -0.46]) {
      const p = ship.toWorld(vec(part * ship.spec.length, 0, 0));
      if (land.height(p.x, p.z) < -ship.spec.draft - 0.3) continue;
      touching = true;
      const out = land.downhill(p.x, p.z);
      const inward = -(ship.velocity.x * out.x + ship.velocity.z * out.z);
      const push = Math.max(0, inward) + 0.4 * TICK;
      ship.velocity = add(ship.velocity, scale(out, push));
      ship.position = add(ship.position, scale(out, 0.3 * TICK));
    }
    if (touching && !ship.aground) this.events.push({ type: 'aground', shipId: ship.id });
    ship.aground = touching;
  }

  private stepTrade(): void {
    const trade = this.trade;
    if (!trade) return;
    for (const ship of this.ships) {
      if (ship.dockedAt !== null) continue;
      const metres = Math.hypot(ship.velocity.x, ship.velocity.z) * TICK;
      // Drifting is free; only driving the ship burns fuel.
      if (ship.throttle !== 0) trade.payFuel((this.classOf(ship).fuel * metres) / 1000);
    }
    if (this.tick % MARKET_EVERY === 0) {
      trade.recover(MARKET_EVERY * TICK);
      for (const ship of this.ships) if (ship.dockedAt !== null) trade.visit(ship.dockedAt, this.time);
    }
    for (const order of trade.takeDeliveries(this.time)) this.deliver(order.classId, order.portId);
  }

  private deliver(classId: string, portId: number): void {
    const port = this.land!.ports[portId]!;
    const spec = shipClass(classId).spec;
    // Berths lie along the shore; take the one with most room.
    const berths = [0, 1, -1, 2, -2].map((n) => ({
      x: port.centre.x - port.seaward.z * n * 130, z: port.centre.z + port.seaward.x * n * 130,
    }));
    const room = (b: Point): number =>
      Math.min(Infinity, ...this.ships.map((s) => Math.hypot(s.position.x - b.x, s.position.z - b.z)));
    const berth = berths.reduce((a, b) => (room(b) > room(a) ? b : a));
    const ship = this.addShip(spec, berth.x, berth.z, bearingOf(port.seaward.x, port.seaward.z));
    ship.name = `${spec.name} ${1 + this.ships.filter((s) => s !== ship && s.spec === spec).length}`;
    ship.dockedAt = portId;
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
  private steerTowards(ship: Ship, goal: Point): number {
    const error = wrapAngle(bearingOf(goal.x - ship.position.x, goal.z - ship.position.z) - ship.heading);
    // The rate term takes rudder off early; heavy ships overshoot without it.
    ship.rudderOrder = clamp(1.5 * error + 30 * ship.angularVelocity.y, -1, 1);
    return error;
  }

  /** One-way passage ending at a berth. */
  private followCourse(ship: Ship, points: Point[]): void {
    const distance = (p: Point): number => Math.hypot(p.x - ship.position.x, p.z - ship.position.z);
    if (ship.waypointIndex < points.length - 1 && distance(points[ship.waypointIndex]!) < ship.spec.length * 1.5) {
      ship.waypointIndex++;
    }
    const error = this.steerTowards(ship, points[ship.waypointIndex]!);
    const port = this.land!.ports[ship.destination!]!;
    const left = distance(port.centre);
    if (left < HARBOUR_RADIUS * 0.9) {
      if (this.dock(ship.id)) return;
      ship.throttleOrder = clamp(-0.3 * ship.speed, -0.4, 0);
      return;
    }
    // Ease off for the approach, and let tugs turn the ship before it leaves a harbour.
    const coast = (2.2 * ship.spec.maxSpeed ** 2) / ship.spec.acceleration;
    let throttle = clamp((left - HARBOUR_RADIUS * 0.6) / coast, 0.12, 1);
    if (Math.abs(error) > 0.5) {
      const inHarbour = this.land!.harbourAt(ship.position.x, ship.position.z);
      throttle = Math.min(throttle, inHarbour ? 0 : 0.5);
    }
    ship.throttleOrder = throttle;
  }

  private solve(ship: Ship, arm: Armament): void {
    const { aim, gun } = arm;
    if (!aim) { gun.solution = null; return; }
    let target: Vec3;
    let velocity = vec();
    if (aim.kind === 'ship') {
      const other = this.ship(aim.shipId);
      target = other.toWorld(vec(0, other.spec.freeboard * 0.6, 0));
      velocity = vec(other.velocity.x, 0, other.velocity.z);
    } else {
      target = vec(aim.x, 0, aim.z);
    }
    gun.solution = solveFiring(gun.spec, gun.muzzle(ship), ship.velocity, target, velocity);
  }

  private stepGun(ship: Ship): void {
    const arm = this.armament.get(ship.id);
    if (!arm) return;
    if (this.tick % SOLVE_EVERY === 0) this.solve(ship, arm);
    arm.gun.step(TICK, ship, arm.aim !== null);
    if (!arm.trigger) return;
    const shell = arm.gun.fire(ship, this.nextId, this.rng);
    if (!shell) return;
    this.nextId++;
    this.shells.push(shell);
    const v = shell.velocity;
    this.events.push({
      type: 'fired', shipId: ship.id, position: shell.position,
      direction: scale(v, 1 / Math.hypot(v.x, v.y, v.z)),
    });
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
    const samples = 12;
    const near = this.ships.filter((s) => s.id !== shell.ownerId
      && Math.hypot(s.position.x - from.x, s.position.z - from.z) < s.spec.length);
    for (let i = 1; i <= samples; i++) {
      const p = add(from, scale(path, i / samples));
      for (const ship of near) {
        if (!insideShip(ship.spec, ship.toDesign(p))) continue;
        ship.hitsTaken++;
        this.events.push({ type: 'hit', shipId: ship.id, position: p });
        return false;
      }
      if (p.y < 15) {
        const water = this.waves.sample(p.x, p.z, this.time).height;
        if (p.y <= water) {
          this.events.push({ type: 'splash', position: vec(p.x, water, p.z) });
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

/** The main game: one coaster, a little money, eight ports. */
export function createTradingGame(seed = 1): World {
  const world = new World(seed, 0, true);
  const port = world.land!.ports[START_PORT]!;
  const ship = world.addShip(shipClass('coaster').spec, port.centre.x, port.centre.z,
    bearingOf(port.seaward.x, port.seaward.z));
  ship.name = 'Coaster 1';
  ship.dockedAt = port.id;
  return world;
}

// ---- Saving -----------------------------------------------------------------

const SAVE_VERSION = 1;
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
    trade: world.trade.save(),
    ships: world.ships.map((ship) => ({
      id: ship.id, classId: world.classOf(ship).id,
      ...Object.fromEntries(SHIP_FIELDS.map((f) => [f, ship[f]])),
    })),
  });
}

/** Rebuilds a saved game. Throws if the text is not a save this version understands. */
export function loadGame(text: string): World {
  const data = JSON.parse(text) as ReturnType<World['saveCore']> & {
    version: number; trade: TradeState; ships: ({ id: number; classId: string } & Record<string, unknown>)[];
  };
  if (data?.version !== SAVE_VERSION) throw new Error('This save is from a different version of the game');
  if (!Array.isArray(data.ships) || data.ships.length === 0 || !Number.isFinite(data.trade?.money)) {
    throw new Error('This save is damaged');
  }
  const world = new World(data.seed, data.seaState, true, data.trade);
  for (const saved of data.ships) {
    const ship = world.addShip(shipClass(saved.classId).spec, 0, 0, 0, saved.id);
    for (const field of SHIP_FIELDS) {
      if (saved[field] === undefined) throw new Error('This save is damaged');
      Object.assign(ship, { [field]: saved[field] });
    }
    ship.prevPosition = ship.position;
    ship.prevOrientation = ship.orientation;
  }
  world.loadCore(data);
  return world;
}
