import { GRAVITY, clamp, vec, type Rng, type Vec3 } from './math';
import { halfBreadth, type ShipSpec } from './shipSpec';

export type ShellKind = 'HE' | 'AP';
export type Priority = 'auto' | 'fire' | 'flooding' | 'systems';
export type Side = 0 | 1; // port, starboard

/** An opening in the hull, in design space. */
export interface Hole { x: number; y: number; z: number; area: number }

export interface ShipSystem {
  id: string;
  name: string;
  compartment: number;
  /** 1 is perfect, 0 is wrecked. Crews can only bring it back to FIELD_REPAIR at sea. */
  health: number;
}

export interface DamageState {
  water: number[];
  fire: number[];
  wreck: number[];
  holes: Hole[];
  systems: number[];
  priority: Priority;
  focus: number | null;
  levelling: boolean;
}

/** What damage control needs to know about the ship's position in the water. */
export interface Surroundings {
  /** World height of a design-space point. */
  heightOf(p: Vec3): number;
  /** Height of the sea surface above a design-space point. */
  seaAbove(p: Vec3): number;
  /** Radians, positive to starboard. */
  list: number;
  inPort: boolean;
  /** Foundering: hatches have given way. */
  lost: boolean;
  /** Submarines keep their hatches shut. */
  sealed?: boolean;
  /** Another ship's crew lends a hand. */
  helped?: boolean;
}

/** Share of a compartment that water can fill; the rest is machinery, cargo and structure. */
const PERMEABILITY = 0.7;
const BULKHEAD_TOP = 0.8;
const DISCHARGE = 0.6;
const MAX_HOLES = 30;
const PATCH_RATE = 0.022; // m^2 per second per team
const FIREFIGHTING = 0.022;
const SYSTEM_REPAIR = 0.002;
export const FIELD_REPAIR = 0.7;
const HATCH_AREA = 0.8;
/** A system below this does not work at all. */
const WORKING = 0.25;
const FLOODED_OUT = 0.55;

/** Flooding, fire and repair aboard one ship. Water is in cubic metres, per half-compartment. */
export class Damage {
  readonly count: number;
  readonly length: number;
  /** Most water each half-compartment can hold. */
  readonly capacity: number[] = [];
  readonly halfWidth: number[] = [];
  readonly systems: ShipSystem[];
  water: number[];
  fire: number[];
  /** Structural damage 0..1. Only a port can mend it. */
  wreck: number[];
  holes: Hole[] = [];
  priority: Priority = 'auto';
  /** Compartment the player wants dealt with first. */
  focus: number | null = null;
  /** Flood the high side to bring the ship upright. */
  levelling = false;
  /** Where each repair team is working, for display. Null is idle. */
  teams: (number | null)[];
  /** Fraction of the cargo burnt since last collected. */
  cargoBurnt = 0;
  /** Water coming in through holes, m^3/s. */
  inflow = 0;
  private readonly depth: number;
  private pumps: number;

  constructor(public spec: ShipSpec) {
    this.count = spec.compartments;
    this.length = spec.length / this.count;
    this.depth = spec.draft + spec.freeboard;
    for (let i = 0; i < this.count; i++) {
      const w = halfBreadth(spec, this.centreX(i));
      this.halfWidth.push(w);
      this.capacity.push(w * this.length * this.depth * PERMEABILITY);
    }
    this.water = new Array<number>(this.count * 2).fill(0);
    this.fire = new Array<number>(this.count).fill(0);
    this.wreck = new Array<number>(this.count).fill(0);
    this.teams = new Array<number | null>(spec.repairTeams).fill(null);
    this.pumps = spec.pumps;
    const system = (id: string, name: string, x: number): ShipSystem =>
      ({ id, name, compartment: this.compartmentAt(x), health: 1 });
    this.systems = [
      system('engine', 'Engine', spec.engineRoom),
      system('steering', 'Steering', -0.46 * spec.length),
      system('pumps', 'Pumps', spec.engineRoom + this.length),
      ...(spec.guns ?? []).map((g, i) => system(`gun${i}`, g.name, g.pivot.x)),
      ...(spec.stores ? [system('sensors', 'Radar and sonar', 0.08 * spec.length), system('launchers', 'Launchers', spec.submarine ? 0.4 * spec.length : 0.22 * spec.length)] : []),
    ];
  }

  refit(spec: ShipSpec): void {
    this.spec = spec;
    this.pumps = spec.pumps;
    this.teams = new Array<number | null>(spec.repairTeams).fill(null);
  }
  /** Share of a hit that gets through the armour. Heavy shells are made to. */
  private through(calibre: number): number { return 1 - (this.spec.armour ?? 0) * (calibre > 200 ? 0.6 : 1); }

  centreX(i: number): number { return -this.spec.length / 2 + (i + 0.5) * this.length; }
  compartmentAt(x: number): number {
    return clamp(Math.floor((x + this.spec.length / 2) / this.length), 0, this.count - 1);
  }

  get totalWater(): number { return this.water.reduce((a, b) => a + b, 0); }
  /** True while the ship needs any attention, so that undamaged ships cost nothing. */
  get active(): boolean { return this.holes.length > 0 || this.water.some((w) => w > 0) || this.fire.some((f) => f > 0) || this.systems.some((s) => s.health < FIELD_REPAIR); }
  /** Water aboard or a way in for it, which changes how the ship floats. */
  get leaking(): boolean { return this.holes.length > 0 || this.water.some((w) => w > 0); }
  get damaged(): boolean { return this.active || this.wreck.some((w) => w > 0) || this.systems.some((s) => s.health < 1); }
  /** How full a compartment is, 0..1. */
  filled(i: number): number { return (this.water[i * 2]! + this.water[i * 2 + 1]!) / (2 * this.capacity[i]!); }
  /** Share of the buoyancy in hand that is left; the ship founders at 0. */
  get reserve(): number {
    const spare = this.capacity.reduce((a, c) => a + 2 * c, 0) * (this.spec.freeboard / this.depth) / PERMEABILITY;
    return clamp(1 - this.totalWater / spare, 0, 1);
  }

  /** How well a system works, 0..1: nothing at all when badly hit or under water. */
  output(id: string): number {
    const s = this.systems.find((q) => q.id === id);
    if (!s) return 1;
    return s.health < WORKING || this.filled(s.compartment) > FLOODED_OUT ? 0 : Math.min(1, s.health / FIELD_REPAIR);
  }

  // ---- Taking damage ----------------------------------------------------------

  openHole(at: Vec3, area: number): void {
    const near = this.holes.find((h) => Math.hypot(h.x - at.x, h.y - at.y, h.z - at.z) < 2.5)
      ?? (this.holes.length >= MAX_HOLES ? this.holes.find((h) => this.compartmentAt(h.x) === this.compartmentAt(at.x)) ?? this.holes[0] : undefined);
    if (near) near.area = Math.min(12, near.area + area);
    else this.holes.push({ x: at.x, y: at.y, z: at.z, area });
  }

  /** Smash a hole from outside: rocks or another ship's bow. */
  breach(at: Vec3, area: number): void {
    const i = this.compartmentAt(at.x);
    const z = (at.z < 0 ? -1 : 1) * Math.min(Math.abs(at.z), this.halfWidth[i]!);
    this.openHole(vec(at.x, clamp(at.y, -this.spec.draft, this.spec.freeboard), z), area);
    this.wreck[i] = Math.min(1, this.wreck[i]! + 0.08 * area);
  }

  /** A shell arriving at a design-space point, travelling along `direction`. */
  shellHit(at: Vec3, direction: Vec3, calibre: number, kind: ShellKind, rng: Rng): void {
    const power = Math.min(5, (calibre / 127) ** 2) * this.through(calibre);
    const i = this.compartmentAt(at.x);
    const inHull = at.y <= this.spec.freeboard;
    if (kind === 'HE') {
      // Bursts on the outside: a large hole, splinters and fire.
      if (inHull) this.openHole(at, 1.5 * power);
      this.wreck[i] = Math.min(1, this.wreck[i]! + 0.16 * power);
      if (rng.next() < 0.4 * Math.sqrt(power)) this.ignite(i, 0.3);
      this.harmSystems(i, 0.3 * power, 0.45, rng);
    } else {
      // Goes right through: two smaller holes, the second lower down.
      if (inHull) this.openHole(at, 0.8 * power);
      const across = direction.z || 0.01;
      const far = (across > 0 ? 1 : -1) * this.halfWidth[i]!;
      const travel = Math.abs((far - at.z) / across);
      const exit = vec(at.x + direction.x * travel, at.y + direction.y * travel - 1.2, far);
      if (Math.abs(exit.x) < this.spec.length / 2 && exit.y < this.spec.freeboard) {
        this.openHole(vec(exit.x, Math.max(exit.y, -this.spec.draft), exit.z), 0.9 * power);
      }
      this.wreck[i] = Math.min(1, this.wreck[i]! + 0.09 * power);
      if (rng.next() < 0.1) this.ignite(i, 0.2);
      this.harmSystems(i, 0.55 * power, 0.6, rng);
    }
  }

  /** A missile's warhead going off inside the side: fire, wreckage and a hole that reaches the waterline. */
  missileHit(at: Vec3, rng: Rng, power = 1): void {
    const i = this.compartmentAt(at.x);
    const k = this.through(0) * power;
    this.openHole(vec(at.x, clamp(at.y - 4, -1, this.spec.freeboard), at.z), 7 * k);
    this.wreck[i] = Math.min(1, this.wreck[i]! + 0.7 * k);
    this.ignite(i, 0.7 * k);
    this.harmSystems(i, k, 0.9, rng);
    for (const j of [i - 1, i + 1]) {
      if (j < 0 || j >= this.count) continue;
      this.openHole(vec(this.centreX(j), -0.3, at.z), 1.5 * k);
      this.wreck[j] = Math.min(1, this.wreck[j]! + 0.25 * k);
      if (rng.next() < 0.5) this.ignite(j, 0.3 * k);
      this.harmSystems(j, 0.4 * k, 0.5, rng);
    }
  }

  /** A torpedo going off under the keel: three compartments open to the sea, and a shock through the ship. */
  torpedoHit(x: number, rng: Rng, power = 1): void {
    const i = this.compartmentAt(x);
    const after = x < this.centreX(i) ? -1 : 1;
    for (const [c, area] of [[i, 9], [i + after, 6], [i - after, 1.5]] as const) {
      if (c < 0 || c >= this.count) continue;
      for (const side of [-1, 1]) this.openHole(vec(this.centreX(c), -this.spec.draft * 0.9, side * this.halfWidth[c]! * 0.5), (area * power) / 2);
      this.wreck[c] = Math.min(1, this.wreck[c]! + 0.08 * area * power);
      this.harmSystems(c, (area * power) / 9, 0.9, rng);
    }
    for (const s of this.systems) if (rng.next() < 0.3 * power) s.health = Math.max(0, s.health - 0.25);
  }

  private ignite(i: number, strength: number): void {
    if (this.filled(i) < 0.5) this.fire[i] = Math.min(1, this.fire[i]! + strength);
  }
  private harmSystems(i: number, amount: number, chance: number, rng: Rng): void {
    for (const s of this.systems) {
      if (s.compartment === i && rng.next() < chance) s.health = Math.max(0, s.health - amount * rng.range(0.6, 1.4));
    }
  }

  // ---- Each tick ----------------------------------------------------------------

  step(dt: number, around: Surroundings, rng: Rng): void {
    this.flood(dt, around);
    this.burn(dt, around, rng);
    if (!around.lost) this.work(dt, around);
  }

  /** Height of the water surface inside a half-compartment, design space. */
  private level(i: number, side: Side): number {
    return -this.spec.draft + this.depth * (this.water[i * 2 + side]! / this.capacity[i]!);
  }
  private add(i: number, side: Side, volume: number): void {
    const k = i * 2 + side;
    this.water[k] = clamp(this.water[k]! + volume, 0, this.capacity[i]!);
  }
  private pour(i: number, from: Side, j: number, to: Side, volume: number): void {
    const room = this.capacity[j]! - this.water[j * 2 + to]!;
    const v = clamp(volume, 0, Math.min(this.water[i * 2 + from]!, room));
    this.add(i, from, -v);
    this.add(j, to, v);
  }

  private flood(dt: number, around: Surroundings): void {
    const torricelli = (area: number, head: number): number =>
      Math.sign(head) * DISCHARGE * area * Math.sqrt(2 * GRAVITY * Math.abs(head));
    this.inflow = 0;
    for (const h of this.holes) {
      const i = this.compartmentAt(h.x);
      const side: Side = h.z < 0 ? 0 : 1;
      const holeHeight = around.heightOf(h);
      const inside = around.heightOf(vec(h.x, this.level(i, side), (side ? 0.5 : -0.5) * this.halfWidth[i]!));
      const outside = holeHeight + around.seaAbove(h);
      // Water only pushes through from whichever side stands above the hole.
      const head = Math.max(0, outside - holeHeight) - Math.max(0, inside - holeHeight);
      const q = torricelli(h.area, head);
      this.inflow += Math.max(0, q);
      this.add(i, side, q * dt);
    }

    const afloat = this.totalWater > 0;
    if (!afloat) return;
    for (let i = 0; i < this.count; i++) {
      const z = this.halfWidth[i]!;
      // Water runs to the low side. This is the free surface that makes flooded ships tender.
      const port = around.heightOf(vec(this.centreX(i), this.level(i, 0), -z / 2));
      const starboard = around.heightOf(vec(this.centreX(i), this.level(i, 1), z / 2));
      const swap = ((port - starboard) / this.depth) * this.capacity[i]! * (dt / this.spec.crossFlood);
      if (swap > 0) this.pour(i, 0, i, 1, swap); else this.pour(i, 1, i, 0, -swap);

      // Over the top of bulkheads, or through them where the structure has failed.
      for (const j of [i - 1, i + 1]) {
        if (j < 0 || j >= this.count) continue;
        for (const side of [0, 1] as const) {
          const mine = this.water[i * 2 + side]! / this.capacity[i]!;
          const theirs = this.water[j * 2 + side]! / this.capacity[j]!;
          if (mine <= theirs) continue;
          const over = Math.max(0, mine - Math.max(BULKHEAD_TOP, theirs)) * 0.02;
          const torn = Math.max(0, Math.max(this.wreck[i]!, this.wreck[j]!) - 0.4) * (mine - theirs) * 0.006;
          this.pour(i, side, j, side, (over + torn) * this.capacity[i]! * dt);
        }
      }

      // Once the deck edge goes under, hatches and vents let the sea in.
      for (const side of [0, 1] as const) {
        const edge = around.heightOf(vec(this.centreX(i), this.spec.freeboard, side ? z : -z));
        if (edge < 0 && (around.lost || !around.sealed)) this.add(i, side, torricelli(HATCH_AREA * (around.lost ? 25 : 1), -edge) * dt);
      }
    }

    if (around.lost) return;
    const wet = this.water.filter((w) => w > 0).length;
    const rate = (this.pumps * this.output('pumps') + 0.1) * (around.inPort ? 12 : 1) + (around.helped ? 4 : 0);
    for (let k = 0; k < this.water.length; k++) {
      if (this.water[k]! > 0) this.water[k] = Math.max(0, this.water[k]! - (rate * dt) / wet);
    }

    if (this.levelling && Math.abs(around.list) > 0.035 && this.reserve > 0.35) {
      // Let water into the high side, in the widest compartment with room.
      const side: Side = around.list > 0 ? 0 : 1;
      let best = -1;
      for (let i = 0; i < this.count; i++) {
        const room = this.capacity[i]! * 0.6 - this.water[i * 2 + side]!;
        const machinery = this.systems.some((s) => s.compartment === i);
        if (room > 0 && !machinery && (best < 0 || room > this.capacity[best]! * 0.6 - this.water[best * 2 + side]!)) best = i;
      }
      if (best >= 0) this.add(best, side, this.spec.pumps * 1.5 * dt);
    }
  }

  private burn(dt: number, around: Surroundings, rng: Rng): void {
    for (let i = 0; i < this.count; i++) {
      const f = this.fire[i]!;
      if (f <= 0) continue;
      const fuel = 1 - this.wreck[i]!; // what has burnt out cannot burn again
      let change = 0.004 * this.spec.flammability * fuel - 0.003 * (1 - fuel);
      if (this.filled(i) > 0.5) change -= 0.05;
      if (around.inPort) change -= 0.05;
      if (around.helped) change -= 0.02;
      this.fire[i] = clamp(f + change * dt, 0, 1);
      this.wreck[i] = Math.min(1, this.wreck[i]! + 0.0012 * f * dt);
      this.cargoBurnt += (0.0012 * f * dt) / this.count;
      for (const s of this.systems) if (s.compartment === i) s.health = Math.max(0, s.health - 0.005 * f * dt);
      if (f > 0.6 && rng.next() < 0.004 * this.spec.flammability * dt) {
        const j = i + (rng.next() < 0.5 ? -1 : 1);
        if (j >= 0 && j < this.count) this.ignite(j, 0.15);
      }
    }
  }

  /** Each team goes to the most urgent job not already covered. */
  private work(dt: number, around: Surroundings): void {
    interface Job { urgency: number; compartment: number; act: () => void }
    const jobs: Job[] = [];
    const weight = (kind: Priority, i: number): number =>
      (this.priority === kind ? 6 : 1) * (this.focus === i ? 8 : 1);
    this.fire.forEach((f, i) => {
      if (f > 0) jobs.push({ compartment: i, urgency: (1.5 + 3 * f) * weight('fire', i),
        act: () => { this.fire[i] = Math.max(0, this.fire[i]! - FIREFIGHTING * dt); } });
    });
    for (const h of this.holes) {
      const i = this.compartmentAt(h.x);
      const sunkBy = -around.heightOf(h);
      // Holes well above the water can wait.
      jobs.push({ compartment: i, urgency: (sunkBy > -1.5 ? 2 + 2 * h.area : 0.3) * weight('flooding', i),
        act: () => { h.area -= PATCH_RATE * (around.inPort ? 8 : around.helped ? 3 : 1) * dt; } });
    }
    for (const s of this.systems) {
      if (s.health >= FIELD_REPAIR || this.filled(s.compartment) > FLOODED_OUT) continue;
      jobs.push({ compartment: s.compartment, urgency: 1.2 * weight('systems', s.compartment),
        act: () => { s.health = Math.min(FIELD_REPAIR, s.health + SYSTEM_REPAIR * dt); } });
    }
    for (let t = 0; t < this.teams.length; t++) {
      let best: Job | null = null;
      for (const j of jobs) if (!best || j.urgency > best.urgency) best = j;
      if (!best) { this.teams[t] = null; continue; }
      best.act();
      best.urgency *= 0.3; // a second team helps, but usually has better things to do
      this.teams[t] = best.compartment;
    }
    this.holes = this.holes.filter((h) => h.area > 0);
  }

  // ---- Port and saving -------------------------------------------------------------

  /** Cost of full repair as a share of the ship's price. */
  get repairShare(): number {
    if (!this.damaged) return 0;
    const wreck = this.wreck.reduce((a, b) => a + b, 0) / this.count;
    const systems = this.systems.reduce((a, s) => a + 1 - s.health, 0);
    return 0.002 + 0.3 * wreck + 0.02 * systems;
  }
  /** Full repairs at sea from a supply ship, a little at a time. */
  mend(dt: number): void {
    for (const s of this.systems) s.health = Math.min(1, s.health + 0.01 * dt);
    this.wreck = this.wreck.map((w) => Math.max(0, w - 0.004 * dt));
  }
  /** Hoses and pumps of another ship: fires die down, the water goes out, and holes are closed. */
  douse(dt: number): void {
    this.fire = this.fire.map((f) => Math.max(0, f - 0.03 * dt));
    const wet = this.water.filter((w) => w > 0).length;
    if (wet) for (let k = 0; k < this.water.length; k++) this.water[k] = Math.max(0, this.water[k]! - (15 * dt) / wet);
    for (const h of this.holes) h.area -= 0.01 * dt;
    this.holes = this.holes.filter((h) => h.area > 0);
  }
  repairAll(): void {
    this.water.fill(0);
    this.fire.fill(0);
    this.wreck.fill(0);
    this.holes = [];
    this.levelling = false;
    this.focus = null;
    for (const s of this.systems) s.health = 1;
  }

  save(): DamageState {
    return JSON.parse(JSON.stringify({
      water: this.water, fire: this.fire, wreck: this.wreck, holes: this.holes,
      systems: this.systems.map((s) => s.health), priority: this.priority, focus: this.focus, levelling: this.levelling,
    })) as DamageState;
  }
  restore(s: DamageState): void {
    if (s.water.length !== this.water.length || s.systems.length > this.systems.length) throw new Error('This save is damaged');
    const { systems, ...rest } = JSON.parse(JSON.stringify(s)) as DamageState;
    Object.assign(this, rest);
    systems.forEach((h, i) => { this.systems[i]!.health = h; });
  }
}
