import { collideShips } from './collision';
import { Gun, flyShell, solveFiring, type Shell } from './gunnery';
import { Rng, add, bearingOf, clamp, scale, sub, vec, wrapAngle, type Vec3 } from './math';
import { Ship } from './ship';
import { CARGO_SHIP, WARSHIP, insideShip, type ShipSpec } from './shipSpec';
import { WaveField } from './waves';

export const TICK = 1 / 60;
const SOLVE_EVERY = 6;
const SEA_FADE_SECONDS = 5;

export const SEA_STATES = [
  { name: 'Calm', wind: 6 },
  { name: 'Moderate', wind: 10 },
  { name: 'Rough', wind: 14 },
] as const;

export type Aim = { kind: 'ship'; shipId: number } | { kind: 'point'; x: number; z: number };

export type SimEvent =
  | { type: 'fired'; shipId: number; position: Vec3; direction: Vec3 }
  | { type: 'splash'; position: Vec3 }
  | { type: 'hit'; shipId: number; position: Vec3 };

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

  constructor(private readonly seed = 1, seaState = 1) {
    this.rng = new Rng(seed);
    this.seaState = seaState;
    this.waves = this.makeSea(seaState);
  }

  get time(): number { return this.tick * TICK; }

  private makeSea(state: number): WaveField {
    return new WaveField(SEA_STATES[state]!.wind, (60 * Math.PI) / 180, this.seed + state);
  }

  addShip(spec: ShipSpec, x: number, z: number, heading: number): Ship {
    const ship = new Ship(this.nextId++, spec, x, z, heading);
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
    ship.throttleOrder = clamp(throttle, -0.4, 1);
    ship.rudderOrder = clamp(rudder, -1, 1);
  }

  /** Sail round a closed loop of points. */
  setWaypoints(shipId: number, points: { x: number; z: number }[], throttle: number): void {
    const ship = this.ship(shipId);
    ship.waypoints = points;
    ship.waypointIndex = 0;
    ship.throttleOrder = throttle;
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
      this.steerToWaypoint(ship);
      ship.step(TICK, this.waves, this.time);
    }
    for (let i = 0; i < this.ships.length; i++) {
      for (let j = i + 1; j < this.ships.length; j++) collideShips(this.ships[i]!, this.ships[j]!);
    }
    for (const ship of this.ships) this.stepGun(ship);
    this.shells = this.shells.filter((shell) => this.stepShell(shell));
    this.tick++;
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
    const goal = points[ship.waypointIndex % points.length]!;
    const dx = goal.x - ship.position.x;
    const dz = goal.z - ship.position.z;
    if (Math.hypot(dx, dz) < ship.spec.length * 2) ship.waypointIndex = (ship.waypointIndex + 1) % points.length;
    const error = wrapAngle(bearingOf(dx, dz) - ship.heading);
    // The rate term takes rudder off early; heavy ships overshoot without it.
    ship.rudderOrder = clamp(1.5 * error + 30 * ship.angularVelocity.y, -1, 1);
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
    if (Math.min(from.y, next.position.y) > 60) return true;

    // A shell covers about 13 m per tick, so look along the path rather than at its end.
    const path = sub(next.position, from);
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
