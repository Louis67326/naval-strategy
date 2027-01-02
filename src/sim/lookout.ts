import { clamp, wrapAngle } from './math';
import type { Ship } from './ship';
import { together } from './support';
import type { World } from './world';

/** What the officers of a ship mean to do, which every other ship is told by radio. */
export interface Helm {
  /** Course to where they want to go, and the speed they would like. */
  course: number;
  speed: number;
  /** Metres until they mean to stop. */
  run: number;
  /** To keep clear of others: how far off that course they steer, and no faster than this. */
  turn: number;
  limit: number | null;
}

/** Looks this far ahead, in seconds, in steps of so many. */
const STEP = 6;
const STEPS = 34;
/** Clear water wanted between two hulls, and what is called a touch. */
const ROOM = 55;
const TOUCH = 12;
const TURNS = [0, 0.3, -0.3, 0.65, -0.65, 1.1, -1.1, 1.7, -1.7, 2.6, -2.6];
/** Shares of the speed it would like. Below zero is going astern, above one as fast as it can. */
const SPEEDS = [1, 0.5, 0, -1, 2];
const ASTERN = 0.35;

/** Where a ship will be at each step: its middle, and the direction of its bow. */
interface Track { x: Float64Array; z: Float64Array; fx: Float64Array; fz: Float64Array; half: number; radius: number; /** Clear water wanted. */ room: number }
const newTrack = (): Track => ({ x: new Float64Array(STEPS + 1), z: new Float64Array(STEPS + 1), fx: new Float64Array(STEPS + 1), fz: new Float64Array(STEPS + 1), half: 0, radius: 0, room: ROOM });

/** Clear water between two ships at one step: each is a bar with round ends. */
function gapAt(p: Track, q: Track, i: number): number {
  const rx = p.x[i]! - q.x[i]!;
  const rz = p.z[i]! - q.z[i]!;
  const both = p.radius + q.radius;
  const middle = Math.sqrt(rx * rx + rz * rz) - p.half - q.half;
  if (middle > 150 + both) return middle - both;
  const [ux, uz, vx, vz] = [p.fx[i]!, p.fz[i]!, q.fx[i]!, q.fz[i]!];
  const b = ux * vx + uz * vz;
  const c = ux * rx + uz * rz;
  const f = vx * rx + vz * rz;
  const d = 1 - b * b;
  let s = d > 1e-6 ? clamp((b * f - c) / d, -p.half, p.half) : 0;
  const t = clamp(b * s + f, -q.half, q.half);
  s = clamp(b * t - c, -p.half, p.half);
  const gx = rx + ux * s - vx * t;
  const gz = rz + uz * s - vz * t;
  return Math.sqrt(gx * gx + gz * gz) - both;
}

/**
 * Keeps ships that steer themselves clear of all others. Once a second the officers work out where everybody near will be
 * in the next minutes, since each ship says what it means to do. If that brings anyone too close, they try a
 * number of courses and speeds and take the one that stays clear with the least loss of way.
 */
export class Lookout {
  private readonly mine = newTrack();
  private readonly tracks: Track[] = [];

  constructor(private readonly world: World) {}

  /** Call after the officers have given their orders, which this may change. */
  watch(ship: Ship, dt: number): void {
    const { world } = this;
    if (!world.land || ship.lost || ship.dockedAt !== null || ship.submerged || ship.tow || !world.onAutopilot(ship)) { ship.helm = null; return; }
    const helm = ship.helm ??= { course: ship.heading, speed: 0, run: 1e6, turn: 0, limit: null };
    helm.course = ship.wish ?? ship.heading;
    helm.run = ship.run;
    helm.speed = ship.throttleOrder * ship.spec.maxSpeed * (ship.throttleOrder < 0 ? 0 : 1);
    if ((world.tick + ship.id) % 60 < Math.round(dt * 60)) this.decide(ship, helm);
    this.steer(ship, helm);
  }

  private steer(ship: Ship, helm: Helm): void {
    if (helm.turn) {
      const error = wrapAngle(helm.course + helm.turn - ship.heading);
      ship.rudderOrder = clamp((ship.spec.length > 300 ? 3 : 1) * (1.5 * error + 30 * ship.angularVelocity.y), -1, 1);
    }
    if (helm.limit === null) return;
    const { maxSpeed } = ship.spec;
    if (helm.limit < 0) { ship.throttleOrder = -ASTERN; if (!helm.turn) ship.rudderOrder = 0; return; }
    if (ship.speed > helm.limit + 0.4) ship.throttleOrder = Math.min(ship.throttleOrder, -clamp(0.4 * (ship.speed - helm.limit), 0.1, 0.7));
    else if (helm.limit === 0) ship.throttleOrder = clamp(-0.4 * ship.speed, -0.3, 0.1);
    else ship.throttleOrder = helm.turn || helm.limit > helm.speed ? helm.limit / maxSpeed : Math.min(ship.throttleOrder, helm.limit / maxSpeed);
  }

  /** Ships that matter to this one. */
  private ignores(ship: Ship, other: Ship): boolean {
    if (other === ship || other.lost || other.submerged || other.carried || together(ship, other)) return true;
    if (ship.tow || other.tow?.by === ship.id) return true;
    // A raider means to come close.
    return ship.duty?.kind === 'raid' && ship.duty.targetId === other.id;
  }

  private decide(ship: Ship, helm: Helm): void {
    const near: Track[] = [];
    const reach = STEP * STEPS;
    const pace = Math.max(3, Math.abs(ship.speed), helm.speed);
    for (const other of this.world.ships) {
      if (this.ignores(ship, other)) continue;
      const dx = other.position.x - ship.position.x;
      const dz = other.position.z - ship.position.z;
      const far = ROOM + 0.5 * (ship.spec.length + other.spec.length) + reach * (pace + Math.max(Math.hypot(other.velocity.x, other.velocity.z), other.helm?.speed ?? 0, other.pilot?.legs ? 5 : 0));
      if (dx * dx + dz * dz > far * far) continue;
      const track = this.tracks[near.length] ??= newTrack();
      this.foresee(other, track);
      // Escorts keep clear of the ship they guard, which only acts if they cannot.
      track.room = other.duty?.kind === 'escort' && other.duty.guarding === ship.id ? TOUCH + 4 : ship.duty?.kind === 'escort' ? 35 : ROOM;
      near.push(track);
    }
    const before = helm.turn;
    const slowed = helm.limit;
    helm.turn = 0;
    helm.limit = null;
    if (!near.length) return;
    const wanted = Math.max(helm.speed, 0);
    this.project(ship, helm.course, wanted, helm.run, this.mine);
    const plain = this.danger(near);
    if (!plain) return;
    const { maxSpeed } = ship.spec;
    const steady = Math.max(wanted, Math.min(0.3 * maxSpeed, 3));
    let best = plain + (before || slowed !== null ? 0.15 : 0);
    for (const turn of TURNS) {
      for (const share of SPEEDS) {
        if (share <= 0 && turn || share === 1 && !turn || share > 1 && helm.run < 3000) continue;
        const speed = share < 0 ? -2 : share > 1 ? maxSpeed : share * steady;
        // Turning to starboard is the custom, and a plan once made is kept.
        const same = turn === before && (slowed === null) === (share === 1);
        const price = 0.16 * Math.abs(turn) + (turn < 0 ? 0.07 : 0) + (share > 1 ? 0.25 : 0.3 * (1 - Math.max(0, share))) + (share < 0 ? 0.35 : 0) + (same ? 0 : 0.12);
        if (price >= best) continue;
        this.project(ship, helm.course + turn, speed, turn ? 1e6 : helm.run, this.mine);
        const cost = price + this.danger(near) + this.shallow(ship, turn !== 0 || share < 0);
        if (cost >= best) continue;
        best = cost;
        helm.turn = turn;
        helm.limit = share === 1 && !turn ? null : speed;
      }
    }
  }

  /** 0 if everyone stays clear; more the closer they come and the sooner. */
  private danger(near: readonly Track[]): number {
    let sum = 0;
    for (const track of near) {
      const start = gapAt(this.mine, track, 0);
      // Close together already: no worse than now will do.
      const touch = clamp(start - 1.5, 1, TOUCH);
      const room = Math.min(track.room, Math.max(touch + 4, start + 12));
      let worst = 0;
      let was = start;
      for (let i = 1; i <= STEPS; i++) {
        const gap = gapAt(this.mine, track, i);
        const closing = Math.max(0, was - gap) / STEP;
        was = gap;
        if (gap >= room) continue;
        const soon = 1 - 0.6 * (i / STEPS);
        worst = Math.max(worst, soon * (gap < touch ? 4 + (touch - Math.max(gap, -40)) / 20 + 0.3 * Math.min(closing, 10) : 1.5 * (room - gap) / room));
      }
      sum += worst;
    }
    return sum;
  }

  /** Cost of the land and the piers that lie in the way. */
  private shallow(ship: Ship, moving: boolean): number {
    if (!moving) return 0;
    const land = this.world.land!;
    const room = land.shoreDistance(ship.position.x, ship.position.z);
    const need = 0.5 * ship.spec.length + 150;
    if (room > 2500) return 0;
    const inside = this.world.atPiers(ship.position);
    for (let i = 4; i <= STEPS; i += 5) {
      const at = { x: this.mine.x[i]!, z: this.mine.z[i]! };
      const d = land.shoreDistance(at.x, at.z);
      if (d < need && d < room - 20) return d < 0.5 * ship.spec.length + 60 ? 8 : 2.5;
      if (!inside && i <= 24 && this.world.atPiers(at)) return 1.2;
    }
    return 0;
  }

  // ---- What will happen ------------------------------------------------------------

  private foresee(other: Ship, track: Track): void {
    if (other.pilot) { this.world.pilots.foresee(other, STEP, STEPS, track); this.size(other, track); return; }
    const { helm } = other;
    if (other.dockedAt === null && helm) {
      const speed = helm.limit ?? helm.speed;
      this.project(other, helm.course + helm.turn, speed, helm.turn ? 1e6 : helm.run, track);
      return;
    }
    // Steered by the player, adrift or moored: it goes on as it does now.
    this.size(other, track);
    const f = other.forward;
    let heading = other.heading;
    let { x, z } = this.middle(other, f);
    const speed = other.dockedAt === null ? other.speed : 0;
    const rate = Math.abs(speed) > 0.3 ? -other.angularVelocity.y : 0;
    for (let i = 0; i <= STEPS; i++) {
      track.x[i] = x; track.z[i] = z;
      track.fx[i] = Math.sin(heading); track.fz[i] = -Math.cos(heading);
      heading += rate * STEP * (i < 10 ? 1 : 0);
      x += track.fx[i]! * speed * STEP;
      z += track.fz[i]! * speed * STEP;
    }
  }
  private size(ship: Ship, track: Track): void {
    track.radius = ship.spec.beam / 2;
    track.half = ship.spec.length / 2 - track.radius;
  }
  private middle(ship: Ship, f: { x: number; z: number }): { x: number; z: number } {
    const aft = ship.centreOfGravity.x;
    return { x: ship.position.x - f.x * aft, z: ship.position.z - f.z * aft };
  }

  /** The way a ship goes if it turns to a course and takes up a speed now, and stops after `run` metres. */
  private project(ship: Ship, course: number, goal: number, run: number, track: Track): void {
    const { spec } = ship;
    this.size(ship, track);
    let heading = ship.heading;
    let { x, z } = this.middle(ship, ship.forward);
    let speed = ship.speed;
    let rate = -ship.angularVelocity.y;
    let left = run;
    const helped = ship.tugTurn !== 0;
    for (let i = 0; i <= STEPS; i++) {
      const sin = Math.sin(heading);
      const cos = Math.cos(heading);
      track.x[i] = x; track.z[i] = z; track.fx[i] = sin; track.fz[i] = -cos;
      if (left <= 0) { speed = 0; rate = 0; continue; }
      const drag = (speed / spec.maxSpeed) ** 2;
      const was = speed;
      if (goal > speed) speed = Math.min(goal, speed + STEP * spec.acceleration * Math.max(0.05, 0.9 * (goal / spec.maxSpeed) ** 2 - drag + 0.06));
      else speed = Math.max(goal, speed - STEP * spec.acceleration * (0.14 + drag));
      const ahead = Math.abs(speed);
      const most = Math.min(spec.turnGain * spec.maxRudder * (ahead + 1), spec.turnGain * spec.maxRudder * 1.5 * ahead) / spec.length + (helped && ahead < 3.5 ? ahead / (1.4 * spec.length) : 0);
      const error = goal < 0 ? 0 : wrapAngle(course - heading);
      const want = clamp(1.5 * error - 30 * rate, -1, 1) * most;
      const lag = (spec.turnLag * spec.length) / (ahead + 1.5);
      const next = rate + (want - rate) * Math.min(1, STEP / Math.max(lag, 1));
      const turned = clamp(0.5 * (rate + next) * STEP, -Math.max(Math.abs(error), 0.02), Math.max(Math.abs(error), 0.02));
      rate = next;
      const way = 0.5 * (was + speed) * STEP;
      const mid = heading + turned / 2;
      x += Math.sin(mid) * way;
      z -= Math.cos(mid) * way;
      heading += turned;
      left -= Math.max(0, way);
    }
  }
}
