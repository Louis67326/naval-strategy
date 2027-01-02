import {
  GRAVITY, SEA_DENSITY, add, approach, bearingOf, clamp, cross, dot, integrateQuat,
  quatFromHeading, rotate, sub, unrotate, vec, type Quat, type Rng, type Vec3,
} from './math';
import type { Helm } from './lookout';
import type { Duty } from './fleet';
import type { Travellers } from './passengers';
import type { Pilotage } from './pilot';
import type { Foreign } from './traffic';
import { Damage, type Surroundings } from './damage';
import { halfBreadth, type ShipSpec, type Stores } from './shipSpec';
import { upgradedSpec, type UpgradeId } from './upgrades';
import type { WaveField } from './waves';

/** Vertical slice of hull. `x`, `z` are relative to the centre of gravity. */
interface Column { x: number; z: number; area: number }

const STATIONS = 14;
const ROWS = 4;
/** Water dragged along vertically, as a fraction of ship mass. */
const HEAVE_ADDED_MASS = 0.8;
const HEAVE_DAMPING_RATIO = 0.35;
const ROLL_DAMPING_RATIO = 0.1;
/** Bilge keels: extra roll damping that grows with roll speed, per rad/s. */
const BILGE_KEEL = 12;
/** Sideways resistance per ship length travelled. */
const SIDE_GRIP = 2.6;
/** Metres a second, up or down. */
const DIVE_RATE = 1.6;

export class Ship {
  /** World position of the centre of gravity. */
  position: Vec3;
  orientation: Quat;
  velocity = vec();
  /** World-space, rad/s. */
  angularVelocity = vec();
  prevPosition: Vec3;
  prevOrientation: Quat;

  /** Orders from the bridge. Throttle is the ordered fraction of top speed. */
  throttleOrder = 0;
  rudderOrder = 0;
  /** What the machinery is doing now. */
  throttle = 0;
  rudder = 0;
  hitsTaken = 0;
  /** When set, the ship steers itself round these points. */
  waypoints: { x: number; z: number }[] | null = null;
  waypointIndex = 0;
  /** Port the waypoints lead to. Null means they form an endless loop. */
  destination: number | null = null;
  /** Port this ship is tied up at. */
  dockedAt: number | null = null;
  /** Place along that port's quay, chosen on docking. */
  berth: number | null = null;
  /** Standing orders: a trade route, or a ship to guard. */
  duty: Duty | null = null;
  /** Set on ships that are not the player's. */
  foreign: Foreign | null = null;
  /** Way round land to a distant point, when not bound for a port. */
  course: { path: { x: number; z: number }[]; planAt: number } | null = null;
  /** Being taken in or out of a harbour. */
  pilot: Pilotage | null = null;
  /** What its officers mean to do, for other ships to know. */
  helm: Helm | null = null;
  /** Course it is being steered for in this step, and metres to where it will stop. */
  wish: number | null = null;
  run = 1e6;
  /** How hard tugs or thrusters help it to turn, -1 to port .. 1 to starboard. */
  tugTurn = 0;
  aground = false;
  /** Seconds the autopilot will still go astern to get off the ground. */
  backing = 0;
  /** Its jammer is on, and where that points: null for nowhere in particular. */
  jamming = false;
  jamBearing: number | null = null;
  /** What is left aboard of missiles, torpedoes and decoys. Null on ships that carry none. */
  stores: Stores | null;
  /** Submarines: metres to dive below surface trim. */
  depthOrder = 0;
  /** Deepest the sea allows here. */
  depthLimit = 300;
  /** Sending out sonar pulses: finds quiet submarines, and tells everyone where this ship is. */
  pinging = false;
  name: string;
  readonly damage: Damage;
  /** Past saving: capsized or foundering. */
  lost = false;
  /** Seconds since she was lost. */
  sinkingFor = 0;
  /** The design it was built to. `spec` is that with the upgrades fitted since. */
  readonly model: ShipSpec;
  spec: ShipSpec;
  upgrades: UpgradeId[] = [];
  /** Hull colour chosen by the owner, as a position in PAINTS. Null is the colour it was built in. */
  paint: number | null = null;
  /** Under tow: by which ship, and how fast that can pull as a share of this ship's own top speed. */
  tow: { by: number; share: number } | null = null;
  /** Supply ship alongside. */
  tendedBy: number | null = null;
  /** On the deck of another ship: which, how far that has got from 0 to 1, where it lay before, and the port it was bound for. */
  carried: { by: number; rise: number; x: number; z: number; turn: number; to: number | null } | null = null;
  /** Metres it floats deeper than usual, with its tanks full to take a ship on deck. */
  ballast = 0;
  /** Passengers aboard. */
  people: Travellers | null = null;
  /** Pattern over the hull colour, as a position in LIVERIES. */
  livery = 0;

  readonly mass: number;
  /** Centre of gravity in design space. */
  readonly centreOfGravity: Vec3;
  private readonly columns: Column[] = [];
  private readonly inertia: Vec3;
  private readonly heaveDampingPerArea: number;
  private readonly rollDamping: number;

  constructor(readonly id: number, spec: ShipSpec, x: number, z: number, heading: number) {
    this.model = spec;
    this.spec = spec;
    this.name = spec.name;
    this.damage = new Damage(spec);
    this.stores = spec.stores ? { ...spec.stores } : null;
    const dx = spec.length / STATIONS;
    let area = 0;
    let moment = 0;
    let secondMoment = 0;
    for (let i = 0; i < STATIONS; i++) {
      const cx = -spec.length / 2 + (i + 0.5) * dx;
      const width = (2 * halfBreadth(spec, cx)) / ROWS;
      for (let j = 0; j < ROWS; j++) {
        const column = { x: cx, z: (j + 0.5 - ROWS / 2) * width, area: dx * width };
        this.columns.push(column);
        area += column.area;
        moment += column.area * cx;
        secondMoment += column.area * column.z ** 2;
      }
    }
    // Put the weight directly above the centre of buoyancy so the ship floats level.
    const cgX = moment / area;
    for (const c of this.columns) c.x -= cgX;
    this.centreOfGravity = vec(cgX, spec.kg - spec.draft, 0);

    this.mass = SEA_DENSITY * area * spec.draft;
    this.inertia = vec(
      this.mass * (0.4 * spec.beam) ** 2,
      this.mass * (0.27 * spec.length) ** 2,
      this.mass * (0.33 * spec.length) ** 2,
    );
    const heaveMass = this.mass * (1 + HEAVE_ADDED_MASS);
    const heaveStiffness = SEA_DENSITY * GRAVITY * area;
    this.heaveDampingPerArea = (2 * HEAVE_DAMPING_RATIO * Math.sqrt(heaveStiffness * heaveMass)) / area;
    const rollStiffness = this.mass * GRAVITY * this.metacentricHeight(secondMoment / (area * spec.draft));
    this.rollDamping = 2 * ROLL_DAMPING_RATIO * Math.sqrt(rollStiffness * this.inertia.x);

    this.position = vec(x, this.centreOfGravity.y, z);
    this.orientation = quatFromHeading(heading);
    this.prevPosition = this.position;
    this.prevOrientation = this.orientation;
  }

  /** Fit these upgrades and no others. */
  refit(upgrades: readonly UpgradeId[]): void {
    this.upgrades = [...upgrades];
    this.spec = upgradedSpec(this.model, upgrades);
    this.damage.refit(this.spec);
  }

  private metacentricHeight(bm: number): number {
    const gm = this.spec.draft / 2 + bm - this.spec.kg;
    if (gm <= 0) throw new Error(`${this.spec.name} is unstable: GM ${gm.toFixed(2)} m`);
    return gm;
  }

  get forward(): Vec3 { return rotate(this.orientation, vec(1, 0, 0)); }
  get heading(): number { const f = this.forward; return bearingOf(f.x, f.z); }
  /** Speed through the water along the bow, m/s. */
  get speed(): number {
    const f = this.forward;
    return (this.velocity.x * f.x + this.velocity.z * f.z) / Math.hypot(f.x, f.z);
  }
  /** Radians, positive when leaning to starboard. */
  get roll(): number { return -Math.asin(clamp(rotate(this.orientation, vec(0, 0, 1)).y, -1, 1)); }
  /** Radians, positive bow up. */
  get pitch(): number { return Math.asin(clamp(this.forward.y, -1, 1)); }

  /** Metres below surface trim. Zero for anything that cannot dive. */
  get depth(): number { return this.spec.submarine ? Math.max(0, this.centreOfGravity.y - this.position.y) : 0; }
  /** Under water, out of reach of eyes, radar, guns and missiles. */
  get submerged(): boolean { return !this.lost && this.depth > 4; }

  toWorld(designPoint: Vec3): Vec3 {
    return add(this.position, rotate(this.orientation, sub(designPoint, this.centreOfGravity)));
  }
  toDesign(worldPoint: Vec3): Vec3 {
    return add(this.centreOfGravity, unrotate(this.orientation, sub(worldPoint, this.position)));
  }
  velocityAt(worldPoint: Vec3): Vec3 {
    return add(this.velocity, cross(this.angularVelocity, sub(worldPoint, this.position)));
  }

  /**
   * Advance one tick. Without `waves` the ship glides level, skipping the costly buoyancy
   * sums; used for ships too far away to be seen. Course and speed are worked out the same way.
   */
  step(dt: number, waves: WaveField | null, time: number): void {
    this.prevPosition = this.position;
    this.prevOrientation = this.orientation;
    const { spec, mass } = this;
    // Under water there are no waves to ride. Too much water aboard brings a submarine up.
    if (spec.submarine && !this.lost) {
      if (this.depthOrder > 0 && this.damage.reserve < 0.5) this.depthOrder = 0;
      if (this.depthOrder > 0 || this.depth > 2) waves = null;
    }

    this.throttle = approach(
      this.throttle, clamp(this.throttleOrder, -0.4, 1) * this.enginePower, dt / spec.engineLag);
    this.rudder = approach(
      this.rudder, clamp(this.rudderOrder, -1, 1) * spec.maxRudder, spec.rudderRate * (this.tow ? 1 : this.damage.output('steering')) * dt);

    // Buoyancy: every column pushes up with the weight of the water it displaces.
    let lift = 0;
    let torque = vec();
    const depth = spec.draft + spec.freeboard;
    for (const c of waves ? this.columns : []) {
      const bottom = rotate(this.orientation, vec(c.x, -spec.kg, c.z));
      const water = waves!.sample(this.position.x + bottom.x, this.position.z + bottom.z, time);
      const wet = clamp(water.height - this.ballast - (this.position.y + bottom.y), 0, depth);
      if (wet === 0) continue;
      const buoyancy = SEA_DENSITY * GRAVITY * c.area * wet;
      const centre = rotate(this.orientation, vec(c.x, -spec.kg + wet / 2, c.z));
      torque = add(torque, cross(centre, vec(0, buoyancy, 0)));

      // Heave and pitch damping act on the centreline; roll has its own, much weaker term.
      const spine = rotate(this.orientation, vec(c.x, 0, 0));
      const rise = this.velocity.y + cross(this.angularVelocity, spine).y;
      // A wreck goes down broadside to the flow, and slowly.
      const damping = (this.lost ? 5 : 1) * this.heaveDampingPerArea * c.area * (water.verticalVelocity - rise);
      torque = add(torque, cross(spine, vec(0, damping, 0)));
      lift += buoyancy + damping;
    }

    // Water aboard is dead weight wherever it lies.
    let waterMass = 0;
    if (waves) {
      const { damage, centreOfGravity: cg } = this;
      for (let k = 0; k < damage.water.length; k++) {
        const volume = damage.water[k]!;
        if (volume <= 0) continue;
        const i = k >> 1;
        const weight = SEA_DENSITY * volume;
        const level = (depth * volume) / damage.capacity[i]!;
        const at = rotate(this.orientation, vec(
          damage.centreX(i) - cg.x, -spec.kg + level / 2, (k & 1 ? 0.5 : -0.5) * damage.halfWidth[i]! - cg.z));
        torque = add(torque, cross(at, vec(0, -weight * GRAVITY, 0)));
        lift -= weight * GRAVITY;
        waterMass += weight;
      }
    }
    const loading = mass / (mass + waterMass);

    // Horizontal motion in the ship's own axes.
    const f = this.forward;
    const n = 1 / Math.max(0.05, Math.hypot(f.x, f.z));
    const ahead = vec(f.x * n, 0, f.z * n);
    const abeam = vec(-ahead.z, 0, ahead.x);
    const u = dot(this.velocity, ahead);
    const v = dot(this.velocity, abeam);
    const mooring = this.dockedAt === null ? 0 : 0.5; // lines hold the ship still
    const surge = -mooring * u + spec.acceleration * loading
      * (this.throttle * Math.abs(this.throttle) - (u * Math.abs(u)) / spec.maxSpeed ** 2);
    const sway = -mooring * v + (-v * SIDE_GRIP * (Math.abs(u) + 2 * Math.abs(v) + 0.5)) / spec.length;
    // Side force acts on the underwater hull, below the centre of gravity: heels the ship.
    const sideArm = vec(0, spec.draft / 2 - spec.kg, 0);
    torque = add(torque, cross(sideArm, vec(abeam.x * sway * mass, 0, abeam.z * sway * mass)));

    // Steering (first-order Nomoto). Propeller wash helps at low speed, but a ship only ever turns along a curve:
    // without way on, it keeps its heading.
    const flow = u + 1.5 * Math.max(0, this.throttle);
    const turnRate = -this.angularVelocity.y; // clockwise positive
    const moving = Math.abs(u);
    const wash = Math.min(Math.abs(spec.turnGain * this.rudder * flow) / spec.length, (spec.turnGain * 1.5 * Math.abs(this.rudder) * moving) / spec.length);
    const wanted = Math.sign(this.rudder * flow) * wash + (this.tugTurn * moving) / (1.4 * spec.length);
    // The water soon stops a swing that is too quick for the way the ship still has on.
    const swinging = Math.abs(turnRate) > (moving + 0.1) / (0.6 * spec.length);
    const lag = swinging ? 2 : (spec.turnLag * spec.length) / (Math.abs(flow) + 1.5);

    if (!waves) {
      this.velocity = vec(
        this.velocity.x + (ahead.x * surge + abeam.x * sway) * dt, 0,
        this.velocity.z + (ahead.z * surge + abeam.z * sway) * dt);
      const rate = turnRate + ((wanted - turnRate) / lag) * dt;
      this.angularVelocity = vec(0, -rate, 0);
      const trim = this.centreOfGravity.y;
      const y = spec.submarine ? approach(this.position.y, trim - clamp(this.depthOrder, 0, Math.max(0, this.depthLimit)), DIVE_RATE * dt) : trim - this.ballast;
      this.position = vec(
        this.position.x + this.velocity.x * dt, y, this.position.z + this.velocity.z * dt);
      this.orientation = quatFromHeading(this.heading + rate * dt);
      return;
    }

    const local = unrotate(this.orientation, torque);
    const spin = unrotate(this.orientation, this.angularVelocity);
    const angularAcceleration = rotate(this.orientation, vec(
      (local.x - this.rollDamping * (1 + BILGE_KEEL * Math.abs(spin.x)) * spin.x) / this.inertia.x,
      local.y / this.inertia.y - (wanted - turnRate) / lag,
      local.z / this.inertia.z,
    ));

    this.velocity = vec(
      this.velocity.x + (ahead.x * surge + abeam.x * sway) * dt,
      this.velocity.y + ((lift - mass * GRAVITY) / (mass * (1 + HEAVE_ADDED_MASS) + waterMass)) * dt,
      this.velocity.z + (ahead.z * surge + abeam.z * sway) * dt,
    );
    this.angularVelocity = add(this.angularVelocity, vec(
      angularAcceleration.x * dt, angularAcceleration.y * dt, angularAcceleration.z * dt));
    this.position = vec(
      this.position.x + this.velocity.x * dt,
      this.position.y + this.velocity.y * dt,
      this.position.z + this.velocity.z * dt,
    );
    this.orientation = integrateQuat(this.orientation, this.angularVelocity, dt);
  }

  /** Instant change of momentum at a world point, horizontal only (used by collisions). */
  applyImpulse(impulse: Vec3, at: Vec3): void {
    this.velocity = vec(
      this.velocity.x + impulse.x / this.mass, this.velocity.y, this.velocity.z + impulse.z / this.mass);
    const spin = cross(sub(at, this.position), impulse).y / this.inertia.y;
    this.angularVelocity = add(this.angularVelocity, vec(0, spin, 0));
  }

  get yawInertia(): number { return this.inertia.y; }

  /** Share of engine power available, 0..1. */
  get enginePower(): number { return this.lost ? 0 : this.tow ? this.tow.share : this.damage.output('engine'); }

  /** 1 upright, 0 on her side, negative upside down. */
  get uprightness(): number { return rotate(this.orientation, vec(0, 1, 0)).y; }

  /** Flooding, fire and repairs. Returns true on the tick the ship is lost. */
  stepDamage(dt: number, waves: WaveField, time: number, rng: Rng): boolean {
    if (this.lost) this.sinkingFor += dt;
    if (!this.damage.active && !this.lost) return false;
    const around: Surroundings = {
      heightOf: (p) => this.toWorld(p).y,
      seaAbove: (p) => { const w = this.toWorld(p); return waves.sample(w.x, w.z, time).height - w.y; },
      list: this.roll, inPort: this.dockedAt !== null, lost: this.lost,
      sealed: this.spec.submarine || this.ballast > 0, helped: this.tow !== null || this.tendedBy !== null,
    };
    this.damage.step(dt, around, rng);
    if (this.lost) return false;
    const deck = this.toWorld(vec(0, this.spec.freeboard, 0)).y;
    this.lost = (this.spec.submarine ? this.damage.reserve < 0.02 : deck < -1) || this.uprightness < 0.35;
    return this.lost;
  }
}
