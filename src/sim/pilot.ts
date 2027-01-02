import { BERTHS, BREAKWATER, PIERS, PIER_END, PIER_HALF, berthSpot, fromSea, toSea, type Spot } from './harbour';
import type { Port } from './land';
import { approach, bearingOf, clamp, quatFromHeading, vec, wrapAngle, type Quat } from './math';
import type { Point } from './navigation';
import type { Ship } from './ship';
import type { World } from './world';

/** Part of a way: how it bends (-1 to port, 0, 1 to starboard, seen along the bow), ahead or astern, and metres. */
type Leg = [bend: number, way: 1 | -1, length: number];
/** A ship in the hands of the harbour pilot, on its way to its berth or out to sea. */
export interface Pilotage {
  port: number;
  out: boolean;
  /** The way, from a place and heading on. Null while the ship waits for it to be clear. */
  legs: Leg[] | null;
  from: { x: number; z: number; h: number };
  /** How far the ship was from the beginning of the way; it closes up as it goes. */
  off: { x: number; z: number; h: number };
  /** Metres covered, and speed along the bow. */
  gone: number;
  speed: number;
  /** Seconds it has waited. */
  waited: number;
  held: boolean;
}

/** Places seen from the quay: out to sea, along the shore, and heading measured from straight out. */
interface Pose { out: number; along: number; turn: number }
/** A ship from above: the line between the centres of its round ends, and half its beam. */
interface Hull { ao: number; aa: number; bo: number; ba: number; r: number }

/** Berths with higher numbers are places to lie at anchor off the harbour when every pier is taken. */
const ANCHORAGE = 100;
const ANCHORS: readonly Spot[] = [900, 1300].flatMap((out) => [-900, 900, -1250, 1250, -1600, 1600].map((along) => ({ out, along })));
const AHEAD = 5;
const ASTERN = 2.8;
/** How quickly tugs get a ship moving and stop it, m/s². */
const PUSH = 0.09;
/** Fastest turn, rad/s. */
const SWING = 0.035;
/** Clear water kept from piers and from other ships while turning. */
const ROOM = 10;
const APART = 16;
const HEADINGS = 24;
/** Above 1 the search finds a way sooner, though not always the shortest. */
const GREED = 1.8;
/** Clear water to others below which a ship under way stops. */
const CLOSE = 12;
/** Nobody waits longer than this, in seconds, whatever lies in the way. */
const PATIENCE = 900;
const MAKE_WAY = 150;

/** With tugs, a ship turns in a circle of about its own length. Without way on, it does not turn at all. */
export const pilotRadius = (length: number): number => Math.max(75, 0.9 * length);

function segmentDistance(p: Hull, q: Hull): number {
  const [d1o, d1a, d2o, d2a] = [p.bo - p.ao, p.ba - p.aa, q.bo - q.ao, q.ba - q.aa];
  const [ro, ra] = [p.ao - q.ao, p.aa - q.aa];
  const a = d1o * d1o + d1a * d1a;
  const e = d2o * d2o + d2a * d2a;
  const f = d2o * ro + d2a * ra;
  const c = d1o * ro + d1a * ra;
  const b = d1o * d2o + d1a * d2a;
  const denom = a * e - b * b;
  let s = denom > 1e-6 ? clamp((b * f - c * e) / denom, 0, 1) : 0;
  let t = e > 1e-6 ? (b * s + f) / e : 0;
  if (t < 0 || t > 1) { t = clamp(t, 0, 1); s = a > 1e-6 ? clamp((b * t - c) / a, 0, 1) : 0; }
  return Math.hypot(ro + d1o * s - d2o * t, ra + d1a * s - d2a * t);
}
const touching = (p: Hull, q: Hull, room: number): boolean => {
  const reach = p.r + q.r + room;
  if (Math.min(p.ao, p.bo) - reach > Math.max(q.ao, q.bo) || Math.min(q.ao, q.bo) - reach > Math.max(p.ao, p.bo)
    || Math.min(p.aa, p.ba) - reach > Math.max(q.aa, q.ba) || Math.min(q.aa, q.ba) - reach > Math.max(p.aa, p.ba)) return false;
  const crossing = (o: number, a: number, p0: number, p1: number, q0: number, q1: number): number => (p0 - o) * (q1 - a) - (p1 - a) * (q0 - o);
  const s1 = crossing(p.ao, p.aa, p.bo, p.ba, q.ao, q.aa) * crossing(p.ao, p.aa, p.bo, p.ba, q.bo, q.ba);
  const s2 = crossing(q.ao, q.aa, q.bo, q.ba, p.ao, p.aa) * crossing(q.ao, q.aa, q.bo, q.ba, p.bo, p.ba);
  return s1 < 0 && s2 < 0 || segmentDistance(p, q) < reach;
};

function hullAt(pose: Pose, length: number, beam: number): Hull {
  const r = beam / 2;
  const [o, a] = [Math.cos(pose.turn) * (length / 2 - r), Math.sin(pose.turn) * (length / 2 - r)];
  return { ao: pose.out - o, aa: pose.along - a, bo: pose.out + o, ba: pose.along + a, r };
}

/** Clear water to keep from each of these: the usual, or from one that is closer already, no less than now. */
const roomTo = (now: Hull, others: readonly Hull[]): number[] => others.map((h) => Math.min(CLOSE, segmentDistance(now, h) - now.r - h.r - 0.5));

/** Distance from a place on the water to the nearest pier, breakwater or quay. */
function obstacle(out: number, along: number): number {
  let d = out - 25;
  for (const p of PIERS) d = Math.min(d, Math.hypot(Math.max(0, out - PIER_END), Math.max(0, Math.abs(along - p) - PIER_HALF)));
  const side = Math.abs(along);
  if (out < 500) for (let i = 1; i < BREAKWATER.length; i++) {
    const [a, b] = [BREAKWATER[i - 1]!, BREAKWATER[i]!];
    const [dx, dz] = [b.out - a.out, b.along - a.along];
    const t = clamp(((out - a.out) * dx + (side - a.along) * dz) / (dx * dx + dz * dz), 0, 1);
    d = Math.min(d, Math.hypot(out - a.out - t * dx, side - a.along - t * dz) - 10);
  }
  return d;
}

/** The pose after going on along one leg. */
function follow(p: Pose, [bend, way, length]: Leg, radius: number): Pose {
  if (!bend) return { out: p.out + way * length * Math.cos(p.turn), along: p.along + way * length * Math.sin(p.turn), turn: p.turn };
  const turn = p.turn + (way * bend * length) / radius;
  const r = radius / bend;
  return { out: p.out + r * (Math.sin(turn) - Math.sin(p.turn)), along: p.along - r * (Math.cos(turn) - Math.cos(p.turn)), turn };
}

/**
 * Harbour pilots and their tugs. They bring every docked ship to its berth, stern first, and every ship under way by
 * itself out to sea, along ways of arcs and straight lines that keep clear of piers and of other ships.
 * A ship sets off only when nobody else's way crosses its own.
 */
export class Pilots {
  private readonly depths = new WeakMap<Port, Map<number, number>>();
  /** Ways worked out for waiting ships, good for as long as nothing round them has moved. */
  private readonly plans = new Map<number, { key: string; legs: Leg[] | null; start: Pose | null }>();

  constructor(private readonly world: World) {}

  chartsChanged(): void { for (const p of this.world.land!.ports) this.depths.delete(p); }

  // ---- Places -----------------------------------------------------------------

  spot(n: number, beam: number): Spot { return n >= ANCHORAGE ? ANCHORS[n - ANCHORAGE]! : berthSpot(n, beam); }

  private depth(port: Port, out: number, along: number): number {
    let chart = this.depths.get(port);
    if (!chart) this.depths.set(port, chart = new Map());
    const [i, j] = [Math.round(out / 80), Math.round(along / 80)];
    const key = (i + 500) * 1000 + j + 500;
    let d = chart.get(key);
    if (d === undefined) {
      const p = toSea(port, { out: i * 80, along: j * 80 });
      chart.set(key, d = this.world.land!.shoreDistance(p.x, p.z));
    }
    return d;
  }

  /** How far out the pilot leaves a ship. */
  private exit(port: Port): number {
    let out = 900;
    while (out < 1250 && this.depth(port, out + 50, 0) > 330) out += 50;
    return out;
  }

  /** A free berth for a ship of this beam, the nearest to a place, or one at anchor if every pier is taken. */
  freeBerth(port: Port, near: Point, ship: Ship | null = null): number {
    const others = this.world.ships.filter((s) => s !== ship && !s.lost);
    const from = fromSea(port, near.x, near.z);
    const free = (n: number): boolean => {
      const at = toSea(port, this.spot(n, 20));
      return !others.some((s) => s.berth === n && (s.dockedAt === port.id || s.destination === port.id || s.pilot?.port === port.id)
        || Math.hypot(s.position.x - at.x, s.position.z - at.z) < (n >= ANCHORAGE ? 200 : 60) || n < ANCHORAGE && Math.hypot(s.position.x - at.x, s.position.z - at.z) < 30);
    };
    const away = (n: number): number => { const b = this.spot(n, 20); return Math.hypot(b.out - from.out, b.along - from.along); };
    const berths = BERTHS.filter(free);
    if (berths.length) return berths.reduce((a, b) => (away(b) < away(a) ? b : a));
    const anchors = ANCHORS.map((_, i) => ANCHORAGE + i).filter((n) => { const s = ANCHORS[n - ANCHORAGE]!; return free(n) && this.depth(port, s.out, s.along) > 350; });
    return anchors.length ? anchors.reduce((a, b) => (away(b) < away(a) ? b : a)) : ANCHORAGE;
  }

  /** Where a ship bound for this berth stops for the pilot. Every berth has a place of its own. */
  gate(port: Port, n: number, length: number): Point {
    if (n >= ANCHORAGE) return toSea(port, ANCHORS[n - ANCHORAGE]!);
    // In the order of the berths along the shore, two rows deep.
    const rank = BERTHS.map((b) => berthSpot(b, 30).along).filter((a) => a < berthSpot(n, 30).along).length - 3;
    const along = 270 * rank;
    let out = 830 + 0.9 * length + (rank % 2 ? 320 : 0);
    while (out > 800 && this.depth(port, out, along) < 320) out -= 50;
    return toSea(port, { out, along });
  }

  /** A place out at sea from which a ship on its way to this harbour can see its gate without the piers between. */
  offing(port: Port, from: Point): Point {
    const along = clamp(fromSea(port, from.x, from.z).along, -900, 900);
    let out = 1500;
    while (out > 950 && this.depth(port, out, along) < 380) out -= 50;
    return toSea(port, { out, along });
  }

  /** Where a passage from this harbour begins. */
  seaward(port: Port, n: number | null): Point { return toSea(port, { out: this.exit(port), along: n !== null && n < ANCHORAGE ? berthSpot(n, 30).along : 0 }); }

  /** Lying between or close in front of the piers, where only the pilot can take a ship out. */
  inside(ship: Ship, port = this.nearest(ship)): boolean {
    if (!port) return false;
    const at = fromSea(port, ship.position.x, ship.position.z);
    return at.out > -100 && at.out < PIER_END + ship.spec.length / 2 + 110 && Math.abs(at.along) < 560;
  }
  private nearest(ship: Ship): Port | null {
    for (const p of this.world.land?.ports ?? []) if (Math.abs(p.centre.x - ship.position.x) < 900 && Math.abs(p.centre.z - ship.position.z) < 900 && this.inside(ship, p)) return p;
    return null;
  }

  moored(ship: Ship): boolean {
    if (ship.dockedAt === null || ship.berth === null || ship.pilot) return false;
    if (ship.berth >= ANCHORAGE) return true;
    const port = this.world.land!.ports[ship.dockedAt]!;
    const spot = berthSpot(ship.berth, ship.spec.beam);
    const at = fromSea(port, ship.position.x, ship.position.z);
    return Math.hypot(at.out - spot.out, at.along - spot.along) < 1 && Math.abs(wrapAngle(bearingOf(port.seaward.x, port.seaward.z) - ship.heading)) < 0.1;
  }

  // ---- Ships ------------------------------------------------------------------

  /** True if the pilot moves this ship and nobody else steers it. */
  has(ship: Ship): boolean {
    if (ship.lost || !this.world.land) { ship.pilot = null; return false; }
    if (ship.dockedAt !== null) {
      if (!this.moored(ship) && (!ship.pilot || ship.pilot.out)) this.begin(ship, ship.dockedAt, false);
      return true;
    }
    if (!this.world.onAutopilot(ship)) { ship.pilot = null; return false; }
    if (ship.pilot?.out) return true;
    ship.pilot = null;
    const port = ship.tow || ship.duty?.kind === 'service' ? null : this.nearest(ship);
    if (!port || ship.destination === port.id) return false;
    // One that only passes close by goes on by itself.
    if (ship.speed > 2 && fromSea(port, ship.position.x, ship.position.z).out > PIER_END + ship.spec.length / 2 + 20) return false;
    this.begin(ship, port.id, true);
    return true;
  }

  begin(ship: Ship, port: number, out: boolean): void {
    const at = { x: 0, z: 0, h: 0 };
    ship.pilot = { port, out, legs: null, from: at, off: at, gone: 0, speed: ship.speed, waited: 0, held: false };
  }

  /** Call after the ship's own physics: it rides the waves, and the pilot decides where. */
  move(ship: Ship, dt: number): void {
    const { world } = this;
    const pilot = ship.pilot;
    if (!pilot) { this.pose(ship, ship.prevPosition.x, ship.prevPosition.z, ship.heading, 0, 0); return; }
    const port = world.land!.ports[pilot.port]!;
    const look = (world.tick + ship.id) % 60 < Math.round(dt * 60);
    if (!pilot.legs) {
      pilot.waited += dt;
      pilot.speed = approach(pilot.speed, 0, PUSH * dt);
      const h = ship.heading;
      this.pose(ship, ship.prevPosition.x + Math.sin(h) * pilot.speed * dt, ship.prevPosition.z - Math.cos(h) * pilot.speed * dt, h, pilot.speed, 0);
      if (look && Math.abs(pilot.speed) < 0.05) this.ask(ship, pilot, port);
      return;
    }
    if (look) {
      pilot.held = this.blocked(ship, pilot, port);
      pilot.waited = pilot.held ? pilot.waited + 1 : 0;
      // Somebody has stopped in the way: find another.
      if (pilot.waited > 25 && Math.abs(pilot.speed) < 0.05) { pilot.legs = null; return; }
    }
    // The leg it is on, and how far it goes on in the same direction.
    let before = 0;
    let i = 0;
    while (i < pilot.legs.length - 1 && before + pilot.legs[i]![2] <= pilot.gone) before += pilot.legs[i++]![2];
    const way = pilot.legs[i]![1];
    let left = before - pilot.gone;
    for (let k = i; k < pilot.legs.length && pilot.legs[k]![1] === way; k++) left += pilot.legs[k]![2];
    const last = pilot.out && pilot.legs.slice(i).every((l) => l[1] === way);
    const radius = pilotRadius(ship.spec.length);
    const bends = pilot.legs[i]![0] !== 0;
    const fastest = Math.min(way > 0 ? Math.min(pilot.out ? 6.5 : AHEAD, ship.spec.maxSpeed * 0.7) : ASTERN, bends ? SWING * radius : Infinity);
    const brake = Math.sqrt(2 * PUSH * 0.8 * Math.max(0, left)) + 0.03;
    const goal = pilot.held ? 0 : last ? fastest : Math.min(fastest, brake);
    const speed = approach(Math.max(0, pilot.speed * way), goal, (goal < Math.abs(pilot.speed) ? 1.6 : 1) * PUSH * dt);
    pilot.gone += Math.min(speed * dt, Math.max(left, 0.001));
    const total = pilot.legs.reduce((a, l) => a + l[2], 0);
    const { x, z, h } = this.at(ship, pilot, port, pilot.gone);
    const stopping = left < 0.05 && !last;
    pilot.speed = stopping ? 0 : speed * way;
    this.pose(ship, x, z, h, pilot.speed, wrapAngle(h - ship.heading) / dt);
    if (pilot.out) ship.throttleOrder = 0.35 * way;
    if (pilot.gone < total - 0.02) return;
    this.release(ship, pilot);
  }
  private release(ship: Ship, pilot: Pilotage): void {
    ship.pilot = null;
    if (pilot.out) { ship.berth = null; ship.course = null; this.world.pilotLeft(ship); }
  }

  private pose(ship: Ship, x: number, z: number, heading: number, speed: number, turning: number): void {
    const swing = wrapAngle(heading - ship.heading);
    if (Math.abs(swing) > 1e-9) {
      const [s, c] = [Math.sin(-swing / 2), Math.cos(-swing / 2)];
      const q: Quat = ship.orientation;
      ship.orientation = ship.spec.submarine && ship.depth > 2 ? quatFromHeading(heading)
        : { x: c * q.x + s * q.z, y: c * q.y + s * q.w, z: c * q.z - s * q.x, w: c * q.w - s * q.y };
    }
    ship.position = vec(x, ship.position.y, z);
    ship.velocity = vec(Math.sin(heading) * speed, ship.velocity.y, -Math.cos(heading) * speed);
    ship.angularVelocity = vec(ship.angularVelocity.x, -clamp(turning, -0.1, 0.1), ship.angularVelocity.z);
  }

  /** Where the ship is after so many metres: it began a little off the way, and closes up with it. */
  private at(ship: Ship, pilot: Pilotage, port: Port, metres: number): { x: number; z: number; h: number } {
    const total = pilot.legs!.reduce((a, l) => a + l[2], 0);
    const p = this.along(pilot, port, pilotRadius(ship.spec.length), Math.min(metres, total));
    const t = clamp(metres / Math.min(1.8 * ship.spec.length + 60, total * 0.85), 0, 1);
    const rest = 1 - t * t * (3 - 2 * t);
    return { x: p.x + rest * pilot.off.x, z: p.z + rest * pilot.off.z, h: p.h + rest * pilot.off.h };
  }
  /** Place and heading after so many metres of the way. */
  private along(pilot: Pilotage, port: Port, radius: number, metres: number): { x: number; z: number; h: number } {
    const seaward = bearingOf(port.seaward.x, port.seaward.z);
    const at = fromSea(port, pilot.from.x, pilot.from.z);
    let p: Pose = { ...at, turn: wrapAngle(pilot.from.h - seaward) };
    let left = metres;
    for (const leg of pilot.legs!) {
      p = follow(p, [leg[0], leg[1], Math.min(left, leg[2])], radius);
      left -= leg[2];
      if (left <= 0) break;
    }
    return { ...toSea(port, p), h: p.turn + seaward };
  }

  private local(port: Port, x: number, z: number, h: number): Pose { return { ...fromSea(port, x, z), turn: wrapAngle(h - bearingOf(port.seaward.x, port.seaward.z)) }; }
  private hullOf(port: Port, ship: Ship): Hull { return hullAt(this.local(port, ship.position.x, ship.position.z, ship.heading), ship.spec.length, ship.spec.beam); }

  /** Where the pilot will have taken a ship at each of the next steps of so many seconds. */
  foresee(ship: Ship, step: number, steps: number, track: { x: Float64Array; z: Float64Array; fx: Float64Array; fz: Float64Array }): void {
    const pilot = ship.pilot!;
    const port = this.world.land!.ports[pilot.port]!;
    const total = pilot.legs?.reduce((a, l) => a + l[2], 0) ?? 0;
    let gone = pilot.gone;
    let speed = Math.abs(pilot.speed);
    let p = { x: ship.position.x, z: ship.position.z, h: ship.heading };
    for (let i = 0; i <= steps; i++) {
      if (pilot.legs && !pilot.held && i) {
        speed = Math.min(4, speed + PUSH * step);
        gone += speed * step;
        p = this.at(ship, pilot, port, Math.min(gone, total));
        // Let go, it sails on.
        if (pilot.out && gone > total) { p.x += Math.sin(p.h) * (gone - total); p.z -= Math.cos(p.h) * (gone - total); }
      }
      track.x[i] = p.x; track.z[i] = p.z; track.fx[i] = Math.sin(p.h); track.fz[i] = -Math.cos(p.h);
    }
  }

  /** What a ship will sweep over on the rest of its way. */
  private sweep(ship: Ship, pilot: Pilotage, port: Port): Hull[] {
    const total = pilot.legs!.reduce((a, l) => a + l[2], 0);
    const step = Math.min(60, ship.spec.length / 3);
    const hulls = [this.hullOf(port, ship)];
    for (let s = pilot.gone; s < total + step; s += step) {
      const p = this.at(ship, pilot, port, Math.min(s, total));
      hulls.push(hullAt(this.local(port, p.x, p.z, p.h), ship.spec.length, ship.spec.beam));
    }
    return hulls;
  }

  /** Ships near this harbour that the pilot has not set in motion: where they are and, if under way, will be soon. */
  private lying(ship: Ship, port: Port, seconds: number): Hull[] {
    const hulls: Hull[] = [];
    for (const s of this.world.ships) {
      if (s === ship || s.lost && s.position.y < -s.spec.draft - s.spec.freeboard || s.pilot?.legs) continue;
      if (Math.abs(s.position.x - port.centre.x) > 2400 || Math.abs(s.position.z - port.centre.z) > 2400) continue;
      if (s.submerged) continue;
      const hull = this.hullOf(port, s);
      hulls.push(hull);
      const speed = Math.hypot(s.velocity.x, s.velocity.z);
      if (s.dockedAt !== null || speed < 0.5 || !seconds) continue;
      const end = fromSea(port, s.position.x + s.velocity.x * seconds, s.position.z + s.velocity.z * seconds);
      const start = fromSea(port, s.position.x, s.position.z);
      hulls.push({ ao: start.out, aa: start.along, bo: end.out, ba: end.along, r: s.spec.beam });
      // It will stop at its own place in front of the harbour.
      if (s.destination === port.id && s.berth !== null && Math.hypot(start.out - 1000, start.along) < 1600) {
        const g = this.gate(port, s.berth, s.spec.length);
        const q = fromSea(port, g.x, g.z);
        hulls.push({ ao: q.out, aa: q.along, bo: q.out, ba: q.along, r: 0.5 * s.spec.length });
      }
    }
    return hulls;
  }

  /** Something has come into the next stretch of the way. */
  private blocked(ship: Ship, pilot: Pilotage, port: Port): boolean {
    const total = pilot.legs!.reduce((a, l) => a + l[2], 0);
    const reach = pilot.speed ** 2 / (2 * PUSH) + 45;
    const now = this.hullOf(port, ship);
    const others = this.lying(ship, port, 20);
    // Two that a pilot moves have ways that do not meet, unless one of them has waited too long to care.
    for (const s of this.world.ships) if (s !== ship && s.pilot?.legs && !s.lost && s.pilot.port === port.id) others.push(this.hullOf(port, s));
    if (!others.length) return false;
    const room = roomTo(now, others);
    for (let s = 5; s <= reach; s += 10) {
      const p = this.at(ship, pilot, port, Math.min(total, pilot.gone + s));
      const hull = hullAt(this.local(port, p.x, p.z, p.h), ship.spec.length, ship.spec.beam);
      if (others.some((h, i) => touching(hull, h, room[i]!))) return true;
    }
    return false;
  }

  /** Look for a way, and take it if nobody else's crosses it. */
  private ask(ship: Ship, pilot: Pilotage, port: Port): void {
    // At first every second, then now and then: looking for a way is hard work.
    if (pilot.waited > 4 && Math.floor(pilot.waited) % 5) return;
    const { length, beam } = ship.spec;
    if (!pilot.out && (ship.berth === null || ship.berth >= ANCHORAGE)) {
      const had = ship.berth;
      ship.berth = this.freeBerth(port, ship.position, ship);
      // Every pier is taken: lie here until one is free.
      if (ship.berth >= ANCHORAGE) { ship.berth = had; return; }
    }
    const now = this.hullOf(port, ship);
    const late = pilot.waited > PATIENCE;
    const all = this.lying(ship, port, 60);
    const others = late ? [] : all.filter((h) => !touching(now, h, 1));
    // So close that it only has to get away from them. Any that lie across it are left out, or it would never move.
    const tight = late ? [] : all.filter((h) => touching(now, h, 1) && !touching(now, h, -3));
    const here = this.local(port, ship.position.x, ship.position.z, ship.heading);
    const key = JSON.stringify([pilot.out, pilot.waited > MAKE_WAY, ship.berth, ship.position.x, ship.position.z, [...others, ...tight].map((h) => [Math.round(h.ao), Math.round(h.aa), Math.round(h.bo), Math.round(h.ba)])]);
    let plan = this.plans.get(ship.id);
    if (plan?.key !== key) {
      // A ship that has waited long in front of the piers, where others want to pass, goes out again and comes back.
      const makeWay = !pilot.out && pilot.waited > MAKE_WAY && here.out > 400 && here.out < this.exit(port);
      const way = pilot.out || makeWay ? this.wayOut(port, here, length, beam, others, tight, this.bound(ship, port)) : this.wayIn(port, here, ship.berth!, length, beam, others);
      plan = { key, legs: way?.legs ?? null, start: way?.start ?? null };
      this.plans.set(ship.id, plan);
    }
    if (!plan.legs || !plan.start) return;
    if (!plan.legs.length) { this.release(ship, pilot); return; }
    const from = { ...toSea(port, plan.start), h: plan.start.turn + bearingOf(port.seaward.x, port.seaward.z) };
    const offer: Pilotage = {
      ...pilot, legs: plan.legs, from, gone: 0, held: false,
      off: { x: ship.position.x - from.x, z: ship.position.z - from.z, h: wrapAngle(ship.heading - from.h) },
    };
    if (!late) {
      const mine = this.sweep(ship, offer, port);
      // A ship swings its stern out as it sets off.
      if (mine.some((a, i) => i > 0 && i < 8 && others.some((b) => touching(a, b, 3)))) return;
      for (const s of this.world.ships) {
        if (s === ship || !s.pilot?.legs || s.pilot.port !== port.id) continue;
        const theirs = this.sweep(s, s.pilot, port);
        // Two on their way out are let go side by side, so they need more room out there.
        const wide = pilot.out && s.pilot.out;
        if (mine.some((a) => theirs.some((b) => touching(a, b, wide && Math.min(a.ao, a.bo) > 700 ? 90 : APART - 4)))) return;
      }
    }
    this.plans.delete(ship.id);
    ship.pilot = { ...offer, waited: 0, speed: 0 };
  }

  // ---- Finding a way ------------------------------------------------------------

  /** Which way a ship is bound, measured from straight out. */
  private bound(ship: Ship, port: Port): number {
    const to = ship.waypoints?.[ship.waypointIndex];
    if (!to) return 0;
    const at = fromSea(port, to.x, to.z);
    return Math.atan2(at.along, at.out - this.exit(port));
  }

  private wayOut(port: Port, here: Pose, length: number, beam: number, others: Hull[], tight: Hull[], bound: number): { legs: Leg[]; start: Pose } | null {
    const exit = this.exit(port);
    const before: Leg[] = [];
    let start = here;
    const mouth = PIER_END + length / 2 + ROOM;
    // Straight out from a berth, for as long as the piers are on both sides.
    if (here.out < mouth && Math.abs(here.turn) < 0.12 && [-length / 2, length / 2].every((d) => obstacle(Math.min(here.out + d, PIER_END), here.along + d * Math.sin(here.turn)) > beam / 2)) {
      before.push([0, 1, mouth - here.out]);
      start = { ...here, out: mouth, turn: 0 };
      if (others.some((h) => touching({ ...hullAt(here, length, beam), bo: mouth + length / 2 }, h, 2))) return null;
    }
    // Let go only in open water: a ship on its own needs room ahead to get under way.
    const open = (p: Pose): boolean => { const hull = hullAt({ ...p, out: p.out + 60 * Math.cos(p.turn), along: p.along + 60 * Math.sin(p.turn) }, length + 120, beam); return ![...others, ...tight].some((h) => touching(hull, h, 45)); };
    const legs = this.search(port, start, length, beam, others, tight, (p) => p.out >= exit && Math.abs(wrapAngle(p.turn - bound)) < 0.6 && open(p),
      (p) => Math.max(0, exit - p.out) + 0.6 * pilotRadius(length) * Math.max(0, Math.abs(wrapAngle(p.turn - bound)) - 0.6));
    return legs && { legs: [...before, ...legs], start: { ...here, turn: before.length ? 0 : here.turn } };
  }

  /** Worked out backwards, from the berth to the ship. */
  private wayIn(port: Port, here: Pose, n: number, length: number, beam: number, others: Hull[]): { legs: Leg[]; start: Pose } | null {
    const berth = berthSpot(n, beam);
    const mouth: Pose = { out: PIER_END + length / 2 + ROOM, along: berth.along, turn: 0 };
    const radius = pilotRadius(length);
    const near = Math.max(20, 0.16 * radius);
    const lane: Leg = [0, 1, mouth.out - berth.out];
    const lined = Math.abs(here.along - berth.along) < 4 && Math.abs(here.turn) < 0.12 && here.out > berth.out - 1 && here.out < mouth.out + 300;
    const room = [hullAt({ ...mouth, out: berth.out }, length, beam), hullAt(mouth, length, beam)];
    if (room.some((r) => others.some((h) => touching(r, h, 2)))) return null;
    const legs = lined ? [] : this.search(port, mouth, length, beam, others, [],
      (p) => Math.hypot(p.out - here.out, p.along - here.along) < near && Math.abs(wrapAngle(p.turn - here.turn)) < 0.2,
      (p) => Math.hypot(p.out - here.out, p.along - here.along) + 0.25 * radius * Math.abs(wrapAngle(p.turn - here.turn)));
    if (!legs) return null;
    const back: Leg[] = lined ? [[0, 1, here.out - berth.out]] : [lane, ...legs];
    let start: Pose = { out: berth.out, along: berth.along, turn: 0 };
    for (const l of back) start = follow(start, l, radius);
    return { start, legs: back.reverse().map(([bend, way, metres]) => [bend, way === 1 ? -1 : 1, metres]) };
  }

  /** The best way through open water in arcs and straight lines, ahead and astern, or null if there is none. */
  private search(port: Port, start: Pose, length: number, beam: number, others: Hull[], tight: Hull[], done: (p: Pose) => boolean, left: (p: Pose) => number): Leg[] | null {
    const radius = pilotRadius(length);
    const step = (radius * 2 * Math.PI) / HEADINGS;
    const cell = 0.72 * step;
    const reach = length / 2 - beam / 2;
    const circles = Math.max(2, Math.ceil(length / (1.3 * beam)));
    const wide = others.filter((h) => Math.min(h.ao, h.bo) < 2000);
    const crowd = [...wide, ...tight];
    const rooms = roomTo(hullAt(start, length, beam), crowd);
    /** Between two places it may swing closer to somebody than at either. */
    const brushes = (from: Pose, [bend, way, metres]: Leg): boolean => {
      for (let m = 6; m < metres; m += 10) {
        const hull = hullAt(follow(from, [bend, way, m], radius), length, beam);
        if (crowd.some((h, i) => touching(hull, h, rooms[i]!))) return true;
      }
      return false;
    };
    const blocked = (p: Pose): number => {
      if (wide.length) { const hull = hullAt(p, length, beam); if (wide.some((h) => touching(hull, h, APART))) return Infinity; }
      let bad = 0;
      const [c, s] = [Math.cos(p.turn), Math.sin(p.turn)];
      if (p.out - length / 2 < PIER_END + ROOM + beam) for (let i = 0; i <= circles; i++) {
        const d = reach * ((2 * i) / circles - 1);
        bad = Math.max(bad, beam / 2 + ROOM - 1 - obstacle(p.out + d * c, p.along + d * s));
      }
      if (this.depth(port, p.out, p.along) < length / 2 + 50) bad = Math.max(bad, 20);
      return bad;
    };
    interface Node { p: Pose; cost: number; leg: Leg | null; from: number; closed: boolean }
    const nodes: Node[] = [{ p: start, cost: 0, leg: null, from: -1, closed: false }];
    const seen = new Map<number, number>();
    const keyOf = (p: Pose): number => ((Math.round(p.out / cell) + 400) * 1000 + Math.round(p.along / cell) + 400) * HEADINGS
      + ((Math.round((p.turn * HEADINGS) / (2 * Math.PI)) % HEADINGS) + HEADINGS) % HEADINGS;
    const heap: [number, number][] = [];
    const push = (score: number, n: number): void => {
      let i = heap.push([score, n]) - 1;
      while (i > 0) { const up = (i - 1) >> 1; if (heap[up]![0] <= heap[i]![0]) break; [heap[up], heap[i]] = [heap[i]!, heap[up]!]; i = up; }
    };
    const pop = (): number => {
      const top = heap[0]![1];
      const last = heap.pop()!;
      if (heap.length) {
        heap[0] = last;
        for (let i = 0; ;) {
          let small = i;
          for (const c of [2 * i + 1, 2 * i + 2]) if (c < heap.length && heap[c]![0] < heap[small]![0]) small = c;
          if (small === i) break;
          [heap[small], heap[i]] = [heap[i]!, heap[small]!];
          i = small;
        }
      }
      return top;
    };
    seen.set(keyOf(start), 0);
    push(GREED * left(start), 0);
    for (let tries = 0; heap.length && tries < 9000; tries++) {
      const at = pop();
      const node = nodes[at]!;
      if (node.closed) continue;
      node.closed = true;
      if (done(node.p)) {
        const legs: Leg[] = [];
        for (let n: Node | undefined = node; n?.leg; n = nodes[n.from]) {
          const next = legs[0];
          if (next && next[0] === n.leg[0] && next[1] === n.leg[1]) next[2] += n.leg[2]; else legs.unshift([...n.leg]);
        }
        return legs;
      }
      for (const way of [1, -1] as const) for (const bend of [0, 1, -1]) {
        const leg: Leg = [bend, way, step];
        const p = follow(node.p, leg, radius);
        if (p.out > 1900 || p.out < 0 || Math.abs(p.along) > 1900) continue;
        const key = keyOf(p);
        const before = seen.get(key);
        if (before !== undefined && nodes[before]!.closed) continue;
        const bad = blocked(p);
        if (bad === Infinity || crowd.length && brushes(node.p, leg)) continue;
        // Brushing a pier is a last resort, for ships that were stopped there by hand.
        const cost = node.cost + step * (1 + (way < 0 ? 0.25 : 0) + (bend ? 0.08 : 0) + (bad > 0 ? 8 + bad : 0)) + (node.leg && node.leg[1] !== way ? 90 : 0);
        if (before !== undefined && nodes[before]!.cost <= cost) continue;
        const n = nodes.push({ p, cost, leg, from: at, closed: false }) - 1;
        seen.set(key, n);
        push(cost + GREED * left(p), n);
      }
    }
    return null;
  }
}
