import { add, bearingOf, clamp, scale, vec, wrapAngle, type Vec3 } from './math';
import { reachOf } from './air';
import { LAYER, detects, inSight, sense } from './sensors';
import type { Ship } from './ship';
import { STRIKES, halfBreadth, insideShip, type StoreKind, type Strike } from './shipSpec';
import type { Result } from './trade';
import type { World } from './world';

/** What flies by wing or rocket motor towards a ship. */
type Flier = 'missile' | 'supersonic' | 'cruise' | 'drone';
export type MunitionKind = Flier | 'interceptor' | 'torpedo' | 'heavy' | 'hardkill' | 'charge' | 'scout' | 'mine';
/** What each kind is called when it is on its way to somebody. */
export const COMING: Partial<Record<MunitionKind, string>> = {
  missile: 'Missile', supersonic: 'Supersonic missile', cruise: 'Cruise missile', drone: 'Attack drone', torpedo: 'Torpedo', heavy: 'Heavy torpedo', charge: 'Depth charge',
};
export const flies = (kind: MunitionKind): kind is Flier => kind in FLIERS;
export const swims = (kind: MunitionKind): kind is 'torpedo' | 'heavy' => kind === 'torpedo' || kind === 'heavy';
const SHOT: Record<Strike, MunitionKind> = { missiles: 'missile', supersonic: 'supersonic', cruise: 'cruise', drones: 'drone', torpedoes: 'torpedo', heavy: 'heavy', charges: 'charge' };
export interface Munition {
  id: number;
  kind: MunitionKind;
  ownerId: number;
  /** Launched by someone other than the player. */
  foreign: boolean;
  /** A ship, or for an interceptor the missile it is after. */
  targetId: number;
  position: Vec3;
  prevPosition: Vec3;
  velocity: Vec3;
  age: number;
  /** Last place the launching ship reported the target. */
  goal: { x: number; z: number };
  /** Its own seeker has found something. */
  seeking: boolean;
  /** Decoy it is chasing. */
  lured: number | null;
  /** Decoys it has already judged, one way or the other. */
  judged: number[];
  /** The ship it is meant for knows it is coming. */
  noticed: boolean;
  /** Has lost its target to jamming or smoke, and flies on without one. */
  blind?: boolean;
  /** How far a laser has burnt through it, 0..1. */
  heat?: number;
  /** Depth at which a depth charge goes off. */
  fuse?: number;
  /** A scout on its way home. */
  returning?: boolean;
}
export interface Decoy { id: number; kind: 'chaff' | 'noise' | 'smoke'; foreign: boolean; x: number; z: number; until: number }
export interface OrdnanceState { items: Munition[]; decoys: Decoy[]; busy: [string, number][] }

/**
 * `foil`, `dodge`, `shot` and `dwell` say how each fares against the four defences: how well foil fools it, how often an
 * interceptor that reaches it kills it, how easily guns hit it, and how many seconds a laser needs.
 */
interface Flight { speed: number; turn: number; height: number; life: number; min: number; max: number; seeker: number; cone: number; power: number; foil: number; dodge: number; shot: number; dwell: number }
const FLIERS: Record<Flier, Flight> = {
  missile: { speed: 290, turn: 0.35, height: 10, life: 45, min: 1200, max: 9000, seeker: 4000, cone: 0.6, power: 1, foil: 1, dodge: 1, shot: 1, dwell: 4 },
  supersonic: { speed: 850, turn: 0.35, height: 12, life: 12, min: 1500, max: 6500, seeker: 4500, cone: 0.5, power: 1, foil: 1.4, dodge: 0.3, shot: 0.6, dwell: 2.2 },
  cruise: { speed: 170, turn: 0.3, height: 14, life: 125, min: 3000, max: 18_000, seeker: 3500, cone: 0.7, power: 1.25, foil: 1.1, dodge: 1.45, shot: 1.6, dwell: 4 },
  drone: { speed: 60, turn: 0.5, height: 70, life: 280, min: 500, max: 14_000, seeker: 3000, cone: 1.4, power: 0.4, foil: 0, dodge: 1.3, shot: 4, dwell: 2 },
};
const SCOUT = { speed: 60, turn: 0.5, height: 160, circle: 1300, stay: 600, sight: 6500, reach: 14_000 };
const INTERCEPTOR = { speed: 850, turn: 3, life: 12, reach: 6500, kill: 0.45 };
const TORPEDOES = {
  torpedo: { speed: 23, turn: 0.14, life: 240, min: 350, max: 5000, seeker: 1000, cone: 1.05, wire: 5000, sink: 3, power: 1 },
  heavy: { speed: 27, turn: 0.1, life: 330, min: 450, max: 8000, seeker: 1400, cone: 0.95, wire: 8000, sink: 3, power: 1.9 },
} as const;
const CLOSE_IN = { reach: 1500, perSecond: 0.2 };
/** Autocannons firing at what flies, by themselves. */
const FLAK = { reach: 2200, perSecond: 0.07 };
const LASER = { reach: 4000, dull: 0.2 };
/** Small torpedoes against torpedoes. */
const HARDKILL = { speed: 30, life: 60, reach: 1600, kill: 0.55 };
/** Depth charges: thrown in a ring, they hurt a submarine within `blast` metres, more the closer they are. */
const CHARGE = { min: 120, max: 2400, throw: 130, sink: 11, blast: 75 };
const SMOKE = { radius: 260, hides: 0.55 };
/** Chance that a jammer shakes off something that is homing on the ship, tried once. */
const JAM = 0.4;
/** Deepest from which torpedoes can be fired. */
export const FIRING_DEPTH = 40;
export const DECOY_LIFE = { chaff: 35, noise: 90, smoke: 110 } as const;
const DECOY_PULL = { chaff: 0.4, noise: 0.55 } as const;
/** Seconds between launches from one ship. */
const RELOAD: Record<StoreKind, number> = { missiles: 2, interceptors: 3.5, torpedoes: 6, chaff: 5, noisemakers: 10,
  supersonic: 3, cruise: 2, drones: 4, heavy: 7, hardkill: 4, charges: 7, mines: 3, smoke: 15 };
export const STORE_PRICE: Record<StoreKind, number> = { missiles: 80_000, interceptors: 15_000, torpedoes: 50_000, chaff: 3000, noisemakers: 4000,
  supersonic: 160_000, cruise: 120_000, drones: 20_000, heavy: 90_000, hardkill: 12_000, charges: 10_000, mines: 15_000, smoke: 2000 };
export const STORE_NAME: Record<StoreKind, string> = {
  missiles: 'Missiles', interceptors: 'Interceptors', torpedoes: 'Torpedoes', chaff: 'Foil decoys', noisemakers: 'Noise decoys',
  supersonic: 'Supersonic missiles', cruise: 'Cruise missiles', drones: 'Drones', heavy: 'Heavy torpedoes', hardkill: 'Torpedo interceptors', charges: 'Depth charges', mines: 'Mines', smoke: 'Smoke floats',
};

const ok = (message: string): Result => ({ ok: true, message });
const fail = (message: string): Result => ({ ok: false, message });
const flat = (a: { x: number; z: number }, b: { x: number; z: number }): number => Math.hypot(a.x - b.x, a.z - b.z);

/** How loud a ship is under water. 1 is a large ship at full speed. */
export function noise(ship: Ship): number {
  const share = Math.min(1, Math.abs(ship.speed) / ship.spec.maxSpeed);
  if (ship.spec.submarine) return (ship.spec.quiet ?? 1) * (0.1 + 0.9 * share ** 2) * (ship.depth > 50 ? 0.7 : 1);
  return (0.35 + 0.65 * share ** 2) * clamp(Math.sqrt(ship.spec.length / 150), 0.7, 1.2);
}

/** Missiles, torpedoes, what shoots them down and what fools them. */
export class Ordnance {
  items: Munition[] = [];
  decoys: Decoy[] = [];
  /** When each ship can next launch each kind of thing. */
  private busy = new Map<string, number>();

  constructor(private readonly world: World) {}

  save(): OrdnanceState { return JSON.parse(JSON.stringify({ items: this.items, decoys: this.decoys, busy: [...this.busy] })) as OrdnanceState; }
  restore(s: OrdnanceState): void { this.items = s.items; this.decoys = s.decoys; this.busy = new Map(s.busy); }

  ready(ship: Ship, kind: StoreKind): boolean {
    return !ship.lost && (ship.stores?.[kind] ?? 0) > 0 && (this.busy.get(`${ship.id} ${kind}`) ?? 0) <= this.world.time
      && (kind === 'chaff' || kind === 'noisemakers' || kind === 'smoke' || ship.damage.output('launchers') > 0);
  }
  private use(ship: Ship, kind: StoreKind): void {
    ship.stores![kind]--;
    this.busy.set(`${ship.id} ${kind}`, this.world.time + (kind === 'interceptors' && ship.spec.shield ? ship.spec.shield.reload : RELOAD[kind]));
  }
  private find(id: number): Ship | undefined { return this.world.ships.find((s) => s.id === id && !s.lost); }
  /**
   * May this weapon or shell hit that ship? In practice everything but the firing ship is fair game. Other people's weapons
   * are only ever a danger to ships of the player's that have broken the law.
   */
  hostile(m: { ownerId: number; foreign?: boolean }, ship: Ship): boolean {
    return !ship.lost && ship.id !== m.ownerId && (!this.world.trade
      || (m.foreign ? !ship.foreign && this.world.piracy!.isOutlaw(ship.id) : ship.foreign !== null));
  }

  /** Is this weapon on the other side? Ships shoot down whatever threatens their friends. */
  private enemy(m: Munition, ship: Ship): boolean {
    return this.world.trade ? !ship.lost && m.foreign !== (ship.foreign !== null) : this.hostile(m, ship);
  }

  // ---- Launching -------------------------------------------------------------------

  /** Helicopters take the torpedoes of their ship to the target, and jets its missiles. */
  byAir(ship: Ship, kind: Strike): boolean { return ship.spec.helicopters !== undefined && kind === (ship.spec.jets ? 'missiles' : 'torpedoes'); }

  /** Why a weapon cannot be fired now, or null if it can. */
  problem(ship: Ship, kind: Strike, target: Ship | null): string | null {
    const shot = SHOT[kind];
    const rule = flies(shot) ? FLIERS[shot] : swims(shot) ? TORPEDOES[shot] : CHARGE;
    const byAir = this.byAir(ship, kind);
    if (!ship.spec.stores?.[kind]) return 'Not carried';
    if (!ship.stores![kind]) return `No ${STORE_NAME[kind].toLowerCase()} left`;
    if (ship.damage.output('launchers') === 0) return 'Launchers out of action';
    if (ship.dockedAt !== null) return 'Not in harbour';
    if (ship.depth > FIRING_DEPTH) return 'Too deep to fire';
    if (!target || target.lost) return 'Tap a ship to aim';
    const { land } = this.world;
    if (land?.harbourAt(target.position.x, target.position.z)) return 'Target is in harbour';
    if (flies(shot) && target.submerged) return 'Only torpedoes reach it';
    if (kind === 'charges' && !target.submerged) return 'Only for submarines';
    if (!ship.foreign && this.world.contacts) {
      const contact = this.world.contacts.list.get(target.id);
      if (!contact || this.world.time - contact.seenAt > 15) return 'Contact lost';
      if (contact.error > (byAir ? 3000 : flies(shot) && rule.max > 9000 ? 1500 : 600)) return 'Position too uncertain';
    }
    const range = flat(ship.position, target.position);
    if (byAir) return range > reachOf(ship) ? 'Out of range' : this.world.air.problem(ship) ?? null;
    if (range > rule.max) return 'Out of range';
    if (range < rule.min) return 'Too close';
    // What flies far finds its own way round the land.
    if (land && rule.max <= 9000 && !inSight(land, ship.position, target.position)) return 'Land is in the way';
    return this.ready(ship, kind) ? null : 'Reloading';
  }

  launch(shipId: number, kind: Strike, targetId: number): Result {
    const ship = this.world.ship(shipId);
    const target = this.find(targetId) ?? null;
    const problem = this.problem(ship, kind, target);
    if (problem || !target) return fail(problem ?? 'Tap a ship to aim');
    if (this.byAir(ship, kind)) {
      ship.stores![kind]--;
      this.world.air.attack(ship, target);
      return ok(ship.spec.jets ? 'A jet is on its way.' : 'A helicopter is on its way.');
    }
    this.use(ship, kind);
    const shot = SHOT[kind];
    if (shot === 'charge') this.throwCharges(ship, target); else this.fire(shot as Flier | 'torpedo' | 'heavy', ship, target);
    if (!ship.foreign && target.foreign) this.world.piracy?.onLaunch(ship, target);
    return ok({ charges: 'Depth charges away.', drones: 'Drone away.', torpedoes: 'Torpedo in the water.', heavy: 'Torpedo in the water.' }[kind as string] ?? 'Missile away.');
  }

  private fire(kind: Flier | 'torpedo' | 'heavy', ship: Ship, target: Ship): void {
    const to = bearingOf(target.position.x - ship.position.x, target.position.z - ship.position.z);
    const f = ship.forward;
    const out = vec(Math.sin(to), 0, -Math.cos(to));
    const start = flies(kind)
      ? add(ship.position, vec(f.x * 0.2 * ship.spec.length, ship.spec.freeboard + 8 - ship.depth, f.z * 0.2 * ship.spec.length))
      : vec(ship.position.x + out.x * 30, -4 - ship.depth, ship.position.z + out.z * 30);
    if (flies(kind) && ship.submerged) this.world.report({ type: 'splash', position: vec(start.x, 0, start.z) });
    this.spawn(kind, ship.id, ship.foreign !== null, target, flies(kind) ? vec(start.x, Math.max(2, start.y), start.z) : start,
      kind === 'drone' ? vec(out.x * 30, 12, out.z * 30) : flies(kind) ? vec(out.x * 60, 45, out.z * 60) : scale(out, 15));
  }

  /** A pattern of depth charges, thrown to where the submarine should be when they have sunk. */
  private throwCharges(ship: Ship, target: Ship): void {
    const { rng, contacts } = this.world;
    const range = flat(ship.position, target.position);
    const error = ship.foreign || !contacts ? (sense(this.world, ship, target)?.error ?? 0.1) * range * 0.2 : 0;
    const known = (!ship.foreign && contacts?.list.get(target.id)) || target.position;
    // The set hears which side of the boundary the submarine is on, but not how deep it is beyond that.
    const fuse = target.depth > LAYER ? rng.range(LAYER, 140) : target.depth;
    const time = range / CHARGE.throw + fuse / CHARGE.sink;
    const m = this.spawn('charge', ship.id, ship.foreign !== null, target, add(ship.position, vec(0, ship.spec.freeboard + 4, 0)), vec(0, 0, 0));
    m.fuse = fuse;
    m.goal = { x: known.x + target.velocity.x * time + error * rng.gaussian(), z: known.z + target.velocity.z * time + error * rng.gaussian() };
    const t = range / CHARGE.throw;
    m.velocity = vec((m.goal.x - m.position.x) / t, 4.9 * t - m.position.y / t, (m.goal.z - m.position.z) / t);
  }

  /** An unmanned aircraft goes to have a look and stays for a while. */
  scout(shipId: number, goal: { x: number; z: number } | null): Result {
    const ship = this.world.ship(shipId);
    if (!ship.spec.stores?.drones) return fail('No drones aboard.');
    if (ship.dockedAt !== null) return fail('Not in harbour.');
    if (!this.ready(ship, 'drones')) return fail(ship.stores!.drones ? 'The next drone is not ready yet.' : 'No drones left.');
    if (goal && flat(goal, ship.position) > SCOUT.reach) return fail('Too far for a drone.');
    this.use(ship, 'drones');
    const at = add(ship.position, vec(0, ship.spec.freeboard + 8, 0));
    const { forward: f } = ship;
    this.items.push({
      id: this.world.takeId(), kind: 'scout', ownerId: ship.id, foreign: ship.foreign !== null, targetId: -1, position: at, prevPosition: at, velocity: vec(f.x * 25, 8, f.z * 25),
      age: 0, goal: goal ? { x: goal.x, z: goal.z } : { x: ship.position.x, z: ship.position.z }, seeking: false, lured: null, judged: [], noticed: false,
    });
    this.world.report({ type: 'launched', kind: 'scout', position: at });
    return ok('A drone is on its way to look.');
  }
  /** Seen by one of the player's drones. */
  sees(target: Ship): boolean {
    if (target.submerged) return false;
    const reach = SCOUT.sight * ((this.world.weather?.sight ?? 1) * 0.5 + 0.5);
    return this.items.some((m) => (m.kind === 'scout' || m.kind === 'drone') && !m.foreign && flat(m.position, target.position) < reach);
  }

  /** A smoke screen that hides the ship and whatever is behind it. */
  smoke(shipId: number): Result {
    const ship = this.world.ship(shipId);
    if (!ship.spec.stores?.smoke) return fail('This ship has no smoke floats.');
    if (ship.submerged || !this.ready(ship, 'smoke')) return fail(ship.stores!.smoke ? 'Not ready yet.' : 'No smoke floats left.');
    this.drop(ship, 'smoke');
    return ok('Making smoke.');
  }
  inSmoke(p: { x: number; z: number }): Decoy | undefined { return this.decoys.find((d) => d.kind === 'smoke' && flat(d, p) < SMOKE.radius); }
  /** Smoke lies between two places. */
  private smokeBetween(a: { x: number; z: number }, b: { x: number; z: number }): boolean {
    const long = flat(a, b) || 1;
    return this.decoys.some((d) => {
      if (d.kind !== 'smoke') return false;
      const t = clamp(((d.x - a.x) * (b.x - a.x) + (d.z - a.z) * (b.z - a.z)) / long ** 2, 0, 1);
      return flat(d, { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t }) < SMOKE.radius;
    });
  }

  /** A torpedo let go by a helicopter. */
  dropTorpedo(ship: Ship, target: Ship, from: Vec3): void {
    const to = bearingOf(target.position.x - from.x, target.position.z - from.z);
    this.spawn('torpedo', ship.id, ship.foreign !== null, target, vec(from.x, -4, from.z), vec(Math.sin(to) * 15, 0, -Math.cos(to) * 15));
    this.world.report({ type: 'splash', position: vec(from.x, 0, from.z) });
    if (!ship.foreign && target.foreign) this.world.piracy?.onLaunch(ship, target);
  }

  /** A missile let go by a jet. */
  dropMissile(ship: Ship, target: Ship, from: Vec3): void {
    const to = bearingOf(target.position.x - from.x, target.position.z - from.z);
    this.spawn('missile', ship.id, ship.foreign !== null, target, from, vec(Math.sin(to) * 180, -5, -Math.cos(to) * 180)).age = 2;
    if (!ship.foreign && target.foreign) this.world.piracy?.onLaunch(ship, target);
  }

  private spawn(kind: MunitionKind, ownerId: number, foreign: boolean, target: Ship, at: Vec3, velocity: Vec3): Munition {
    const m: Munition = {
      id: this.world.takeId(), kind, ownerId, foreign, targetId: target.id, position: at, prevPosition: at, velocity, age: 0,
      goal: { x: target.position.x, z: target.position.z }, seeking: false, lured: null, judged: [], noticed: false,
    };
    this.items.push(m);
    this.world.report({ type: 'launched', kind, position: at });
    return m;
  }

  /** An attack from nowhere on one ship, to practise defence against. */
  drill(shipId: number): void {
    const ship = this.world.ship(shipId);
    const from = this.world.rng.range(0, 2 * Math.PI);
    const place = (angle: number, range: number, y: number): Vec3 =>
      vec(ship.position.x + Math.sin(angle) * range, y, ship.position.z - Math.cos(angle) * range);
    for (const [turn, range] of [[0, 8000], [0.15, 9500]] as const) {
      const a = from + turn;
      this.spawn('missile', -1, true, ship, place(a, range, FLIERS.missile.height), vec(-Math.sin(a) * 200, 0, Math.cos(a) * 200));
    }
    const a = from + 2;
    this.spawn('torpedo', -1, true, ship, place(a, 1800, -6), vec(-Math.sin(a) * 20, 0, Math.cos(a) * 20));
  }

  /** Drop whichever decoys suit what is coming. With nothing coming, one of each. */
  decoy(shipId: number): Result {
    const ship = this.world.ship(shipId);
    if (!ship.stores || ship.lost) return fail('This ship has no decoys.');
    const coming = this.threats(ship);
    const want = (test: (kind: MunitionKind) => boolean): boolean => coming.length === 0 || coming.some((m) => test(m.kind));
    let done = false;
    if (want(flies) && !ship.submerged && this.ready(ship, 'chaff')) { this.drop(ship, 'chaff'); done = true; }
    if (want(swims) && this.ready(ship, 'noisemakers')) { this.drop(ship, 'noise'); done = true; }
    return done ? ok('Decoys away.') : fail(ship.stores.chaff + ship.stores.noisemakers ? 'Decoys are not ready yet.' : 'No decoys left.');
  }
  private drop(ship: Ship, kind: Decoy['kind']): void {
    this.use(ship, kind === 'noise' ? 'noisemakers' : kind);
    // Thrown well clear, to the side away from the bow.
    const side = this.world.rng.next() < 0.5 ? -1 : 1;
    const f = ship.forward;
    const off = kind === 'chaff' ? 150 : kind === 'smoke' ? 0 : 40;
    const back = kind === 'chaff' ? 60 : kind === 'smoke' ? -120 : ship.spec.length * 0.6;
    const x = ship.position.x - f.z * side * off - f.x * back;
    const z = ship.position.z + f.x * side * off - f.z * back;
    this.decoys.push({ id: this.world.takeId(), kind, foreign: ship.foreign !== null, x, z, until: this.world.time + DECOY_LIFE[kind] });
    this.world.report({ type: 'decoy', kind, position: vec(x, kind === 'chaff' ? 25 : kind === 'smoke' ? 3 : 0, z) });
  }

  rearmCost(shipId: number): number {
    const { stores, spec } = this.world.ship(shipId);
    if (!stores || !spec.stores) return 0;
    return (Object.keys(stores) as StoreKind[]).reduce((a, k) => a + (spec.stores![k] - stores[k]) * STORE_PRICE[k], 0);
  }

  /** Weapons known to be coming for a ship, nearest first. */
  threats(ship: Ship): Munition[] {
    return this.items.filter((m) => m.noticed && m.targetId === ship.id && m.kind in COMING && m.lured === null && !m.blind)
      .sort((a, b) => flat(a.position, ship.position) - flat(b.position, ship.position));
  }

  // ---- Each tick ---------------------------------------------------------------------

  step(dt: number): void {
    const { time } = this.world;
    if (this.world.tick % 60 === 0) this.aimJammers();
    if (!this.items.length && !this.decoys.length) return;
    this.decoys = this.decoys.filter((d) => d.until > time);
    if (this.world.tick % 15 === 0) { this.notice(); this.defend(); }
    this.closeIn(dt);
    this.burnDown(dt);
    for (const m of [...this.items]) {
      if (!this.items.includes(m)) continue; // shot down a moment ago
      m.age += dt;
      m.prevPosition = m.position;
      const going = flies(m.kind) ? this.stepMissile(m, FLIERS[m.kind], dt) : swims(m.kind) ? this.stepTorpedo(m, TORPEDOES[m.kind], dt)
        : m.kind === 'charge' ? this.stepCharge(m, dt) : m.kind === 'scout' ? this.stepScout(m, dt) : this.stepInterceptor(m, dt);
      if (!going) this.items = this.items.filter((o) => o !== m);
    }
  }

  /** Turn a velocity towards a direction no faster than the airframe allows. */
  private steer(m: Munition, heading: number, speed: number, turn: number, dt: number, climb: number): void {
    const now = bearingOf(m.velocity.x, m.velocity.z);
    const h = now + clamp(wrapAngle(heading - now), -turn * dt, turn * dt);
    m.velocity = vec(Math.sin(h) * speed, climb, -Math.cos(h) * speed);
    m.position = add(m.position, scale(m.velocity, dt));
  }

  /** What a seeker sees: the loudest or largest thing in its cone, with a bias to what it was sent for. */
  private seek(m: Munition, rule: { seeker: number; cone: number }, size: (s: Ship) => number): Ship | null {
    const nose = bearingOf(m.velocity.x, m.velocity.z);
    let best: Ship | null = null;
    let strongest = 0;
    for (const s of this.world.ships) {
      if (!this.hostile(m, s) || s.dockedAt !== null) continue;
      const range = flat(s.position, m.position);
      if (range > rule.seeker || Math.abs(wrapAngle(bearingOf(s.position.x - m.position.x, s.position.z - m.position.z) - nose)) > rule.cone) continue;
      const strength = (size(s) * (s.id === m.targetId ? 4 : 1)) / (range + 100) ** 2;
      if (strength > strongest) { strongest = strength; best = s; }
    }
    return best;
  }

  /** Each decoy gets one chance to fool each weapon. */
  private lure(m: Munition, kind: Decoy['kind'], reach: number, resist: number): void {
    for (const d of this.decoys) {
      if (d.kind !== kind || (this.world.trade && d.foreign === m.foreign) || m.judged.includes(d.id) || flat(d, m.position) > reach) continue;
      m.judged.push(d.id);
      if (m.lured === null && this.world.rng.next() < (kind === 'smoke' ? 0 : DECOY_PULL[kind]) * resist) m.lured = d.id;
    }
  }

  private stepMissile(m: Munition, rule: Flight, dt: number): boolean {
    const { world } = this;
    if (m.age > rule.life) { world.report({ type: 'splash', position: vec(m.position.x, 0, m.position.z) }); return false; }
    const owner = this.find(m.ownerId);
    const intended = this.find(m.targetId);
    // The launching ship keeps it up to date until its own seeker takes over.
    if (!m.seeking && !m.blind && owner && intended && !intended.submerged) m.goal = { x: intended.position.x, z: intended.position.z };
    let prey = m.blind ? null : this.seek(m, rule, (s) => (s.submerged ? 0 : s.spec.length * (s.spec.stealth ?? 1)));
    if (prey) {
      m.seeking = true;
      if (prey.id !== m.targetId) { m.targetId = prey.id; m.noticed = false; }
      if (rule.foil) this.lure(m, 'chaff', 2500, rule.foil * clamp(130 / prey.spec.length, 0.5, 1.1));
      if (this.blinded(m, prey)) {
        // It carries on for where it last thought the ship was, and that is never quite right.
        const astray = (world.rng.next() < 0.5 ? -1 : 1) * world.rng.range(0.12, 0.3);
        const h = bearingOf(m.velocity.x, m.velocity.z) + astray;
        m.blind = true;
        m.goal = { x: m.position.x + Math.sin(h) * 3000, z: m.position.z - Math.cos(h) * 3000 };
        prey = null;
      }
    }
    const cloud = m.lured === null ? null : this.decoys.find((d) => d.id === m.lured);
    if (m.lured !== null && (!cloud || flat(cloud, m.position) < 40)) {
      // Through the cloud and out the other side with nothing in front of it.
      world.report({ type: 'splash', position: vec(m.position.x, 0, m.position.z) });
      return false;
    }
    let aim = cloud ?? m.goal;
    if (!cloud && prey) {
      const t = flat(prey.position, m.position) / rule.speed;
      aim = { x: prey.position.x + prey.velocity.x * t, z: prey.position.z + prey.velocity.z * t };
      m.goal = aim;
    }
    // With nothing in front of it, straight on into the sea.
    if (m.blind && flat(aim, m.position) < 150) aim = { x: m.position.x + m.velocity.x * 10, z: m.position.z + m.velocity.z * 10 };
    const speed = Math.min(rule.speed, Math.hypot(m.velocity.x, m.velocity.z) + (rule.speed > 400 ? 260 : 90) * dt);
    const near = prey && !cloud ? flat(prey.position, m.position) : Infinity;
    // Those that fly far climb over the land on their way.
    const ground = rule.max > 9000 && world.land ? Math.max(0, ...[0, 3, 6].map((t) => world.land!.height(m.position.x + m.velocity.x * t, m.position.z + m.velocity.z * t))) : 0;
    const slow = rule.speed < 100;
    const height = near < (slow ? 400 : rule.speed * 4.1) ? 4 : rule.height + (ground > 0 ? ground + 25 : 0);
    const steep = slow ? 18 : 25 + (ground > 0 ? 60 : 0);
    const climb = m.age < 1.2 ? (slow ? 12 : 30) : clamp((height - m.position.y) * 1.2, -steep, steep);
    const turn = rule.turn * (rule.speed / Math.max(Math.min(60, rule.speed), speed)); // nimbler while slow
    this.steer(m, bearingOf(aim.x - m.position.x, aim.z - m.position.z), speed, turn, dt, climb);
    const { x, y, z } = m.position;
    if (world.land && y < world.land.height(x, z)) { world.report({ type: 'landfall', position: m.position }); return false; }
    const target = this.struck(m);
    if (!target) return true;
    world.strikeWith(m, target.ship, target.at);
    return false;
  }

  /** Jamming and smoke each get one chance to hide the ship it is homing on. */
  private blinded(m: Munition, prey: Ship): boolean {
    const range = flat(prey.position, m.position);
    const { rng } = this.world;
    if (prey.jamming && range < 3500 && !m.judged.includes(-prey.id)) {
      m.judged.push(-prey.id);
      if (rng.next() < JAM * (m.kind === 'drone' ? 1.8 : 1)) return true;
    }
    const cloud = range < 1800 ? this.inSmoke(prey.position) : undefined;
    if (!cloud || m.judged.includes(cloud.id)) return false;
    m.judged.push(cloud.id);
    return rng.next() < SMOKE.hides;
  }

  /** Ship whose side a missile has just reached. */
  private struck(m: Munition): { ship: Ship; at: Vec3 } | null {
    for (const ship of this.world.ships) {
      if (!this.hostile(m, ship) || ship.submerged || flat(ship.position, m.position) > ship.spec.length) continue;
      for (let i = 1; i <= 4; i++) {
        const p = add(m.prevPosition, scale(add(m.position, scale(m.prevPosition, -1)), i / 4));
        if (insideShip(ship.spec, ship.toDesign(p), this.world.laden(ship))) return { ship, at: p };
      }
    }
    return null;
  }

  private stepTorpedo(m: Munition, rule: (typeof TORPEDOES)[keyof typeof TORPEDOES], dt: number): boolean {
    const { world } = this;
    if (m.age > rule.life) return false;
    const owner = this.find(m.ownerId);
    const intended = this.find(m.targetId);
    // Steered down a wire until that breaks.
    if (!m.seeking && owner && intended && flat(owner.position, m.position) < rule.wire && detects(world, owner, intended)) {
      m.goal = { x: intended.position.x, z: intended.position.z };
    }
    const armed = m.age * rule.speed > rule.min * 0.7;
    const prey = armed ? this.seek(m, rule, noise) : null;
    if (prey) {
      m.seeking = true;
      if (prey.id !== m.targetId) { m.targetId = prey.id; m.noticed = false; }
      this.lure(m, 'noise', 800, 1);
    }
    const float = m.lured === null ? null : this.decoys.find((d) => d.id === m.lured);
    if (!float) m.lured = null; // it circles the float until that runs down
    let aim = float ?? m.goal;
    if (!float && prey) {
      const t = Math.min(30, flat(prey.position, m.position) / rule.speed);
      aim = { x: prey.position.x + prey.velocity.x * t, z: prey.position.z + prey.velocity.z * t };
      m.goal = { x: prey.position.x, z: prey.position.z };
    }
    const depth = prey ? prey.depth + prey.spec.draft + 2 : 6;
    const climb = clamp(-depth - m.position.y, -rule.sink, rule.sink);
    // With nothing to chase it runs straight on past the last known spot.
    const lost = !prey && !float && flat(aim, m.position) < 60;
    const heading = lost ? bearingOf(m.velocity.x, m.velocity.z) : bearingOf(aim.x - m.position.x, aim.z - m.position.z);
    const speed = Math.min(rule.speed, Math.hypot(m.velocity.x, m.velocity.z) + 2 * dt);
    this.steer(m, heading, speed, rule.turn, dt, climb);
    if (world.land && world.land.height(m.position.x, m.position.z) > m.position.y) return false;
    if (!armed || float) return true;
    for (const ship of world.ships) {
      if (!this.hostile(m, ship) || flat(ship.position, m.position) > ship.spec.length) continue;
      const p = ship.toDesign(m.position);
      if (Math.abs(p.x) > ship.spec.length / 2 || Math.abs(p.z) > halfBreadth(ship.spec, p.x) + 1 || Math.abs(p.y + ship.spec.draft) > 9) continue;
      world.strikeWith(m, ship, vec(m.position.x, ship.position.y - ship.centreOfGravity.y - ship.spec.draft, m.position.z));
      return false;
    }
    return true;
  }

  private stepCharge(m: Munition, dt: number): boolean {
    const { world } = this;
    if (m.position.y > 0 || m.velocity.y > 0) {
      m.velocity = add(m.velocity, vec(0, -9.8 * dt, 0));
      m.position = add(m.position, scale(m.velocity, dt));
      if (m.position.y <= 0) { world.report({ type: 'splash', position: vec(m.position.x, 0, m.position.z) }); m.velocity = vec(0, -CHARGE.sink, 0); }
      return true;
    }
    m.position = add(m.position, scale(m.velocity, dt));
    if (-m.position.y < m.fuse! && !(world.land && world.land.height(m.position.x, m.position.z) > m.position.y)) return true;
    world.report({ type: 'depthcharge', position: m.position });
    for (const ship of world.ships) {
      if (!this.hostile(m, ship) || !ship.spec.submarine || flat(ship.position, m.position) > 300) continue;
      const p = ship.toDesign(m.position);
      const along = clamp(p.x, -ship.spec.length / 2, ship.spec.length / 2);
      const away = Math.hypot(p.x - along, p.z, 2.5 * p.y);
      if (away < CHARGE.blast) world.strikeWith(m, ship, ship.toWorld(vec(along, -ship.spec.draft, 0)), 1 - away / CHARGE.blast);
    }
    return false;
  }

  /** Out to the place, round it in circles, and home again. */
  private stepScout(m: Munition, dt: number): boolean {
    const home = this.find(m.ownerId);
    if (!home) return false;
    if (m.age > SCOUT.stay || home.dockedAt !== null) m.returning = true;
    let aim: { x: number; z: number } = home.position;
    if (!m.returning) {
      const a = Math.atan2(m.position.z - m.goal.z, m.position.x - m.goal.x) + 0.5;
      aim = { x: m.goal.x + SCOUT.circle * Math.cos(a), z: m.goal.z + SCOUT.circle * Math.sin(a) };
    } else if (flat(home.position, m.position) < 80) {
      if (home.stores) home.stores.drones = Math.min(home.spec.stores!.drones, home.stores.drones + 1);
      return false;
    }
    const height = SCOUT.height + Math.max(0, this.world.land?.height(m.position.x, m.position.z) ?? 0);
    const speed = Math.min(SCOUT.speed, Math.hypot(m.velocity.x, m.velocity.z) + 8 * dt);
    this.steer(m, bearingOf(aim.x - m.position.x, aim.z - m.position.z), speed, SCOUT.turn, dt, clamp((height - m.position.y) * 0.5, -10, 10));
    return true;
  }

  private stepInterceptor(m: Munition, dt: number): boolean {
    const prey = this.items.find((o) => o.id === m.targetId);
    const swim = m.kind === 'hardkill';
    if (!prey || m.age > (swim ? HARDKILL : INTERCEPTOR).life) return false;
    const range = Math.hypot(prey.position.x - m.position.x, prey.position.y - m.position.y, prey.position.z - m.position.z);
    const t = range / (swim ? HARDKILL : INTERCEPTOR).speed;
    const aim = add(prey.position, scale(prey.velocity, t));
    const to = add(aim, scale(m.position, -1));
    const size = Math.hypot(to.x, to.y, to.z) || 1;
    const speed = Math.min((swim ? HARDKILL : INTERCEPTOR).speed, Math.hypot(m.velocity.x, m.velocity.y, m.velocity.z) + (swim ? 15 : 500) * dt);
    m.velocity = scale(to, speed / size);
    if (range <= Math.max(25, speed * dt * 1.5)) {
      this.world.report(swim ? { type: 'splash', position: vec(prey.position.x, 0, prey.position.z) } : { type: 'burst', position: prey.position });
      const kill = swim ? HARDKILL.kill : (this.find(m.ownerId)?.spec.shield?.kill ?? INTERCEPTOR.kill) * (flies(prey.kind) ? FLIERS[prey.kind].dodge : 1);
      if (this.world.rng.next() < kill) this.items = this.items.filter((o) => o !== prey);
      return false;
    }
    m.position = add(m.position, scale(m.velocity, dt));
    return true;
  }

  // ---- Defence -------------------------------------------------------------------------

  /** Ships find out what is coming for them, by radar or by ear. */
  private notice(): void {
    for (const m of this.items) {
      if (m.noticed || !(m.kind in COMING)) continue;
      const ship = this.find(m.targetId);
      if (!ship) continue;
      const range = flat(ship.position, m.position);
      const reach = flies(m.kind) ? 9000 : ship.spec.sonar ? 2600 * Math.min(1.2, ship.spec.sonar + 0.3) : 700;
      if (range > reach || ship.submerged && flies(m.kind)) continue;
      m.noticed = true;
      this.world.report({ type: 'incoming', kind: m.kind, shipId: ship.id });
    }
  }

  private defend(): void {
    const { world } = this;
    for (const m of this.items.filter((o) => flies(o.kind) && o.noticed && !o.blind)) {
      for (const ship of world.ships) {
        const shield = ship.spec.shield ?? { reach: INTERCEPTOR.reach, salvo: 1 };
        if (!this.enemy(m, ship) || ship.submerged || !this.ready(ship, 'interceptors') || ship.damage.output('sensors') === 0) continue;
        const range = flat(ship.position, m.position);
        const shots = this.items.filter((o) => o.kind === 'interceptor' && o.targetId === m.id).length;
        if (range > shield.reach || range < 400 || shots >= (range < 2800 ? 2 : 1) * shield.salvo) continue;
        if (world.land && !inSight(world.land, ship.position, m.position)) continue;
        this.use(ship, 'interceptors');
        const up = add(ship.position, vec(0, ship.spec.freeboard + 8, 0));
        this.items.push({
          id: world.takeId(), kind: 'interceptor', ownerId: ship.id, foreign: ship.foreign !== null, targetId: m.id, position: up, prevPosition: up,
          velocity: vec(0, 150, 0), age: 0, goal: { x: 0, z: 0 }, seeking: true, lured: null, judged: [], noticed: true,
        });
        world.report({ type: 'launched', kind: 'interceptor', position: up });
      }
    }
    for (const m of this.items.filter((o) => swims(o.kind) && o.noticed && o.lured === null)) {
      for (const ship of world.ships) {
        if (!ship.stores?.hardkill || !this.enemy(m, ship) || !this.ready(ship, 'hardkill') || ship.depth > FIRING_DEPTH) continue;
        if (flat(ship.position, m.position) > HARDKILL.reach || this.items.some((o) => o.kind === 'hardkill' && o.targetId === m.id)) continue;
        this.use(ship, 'hardkill');
        const at = vec(ship.position.x, -4, ship.position.z);
        this.items.push({
          id: world.takeId(), kind: 'hardkill', ownerId: ship.id, foreign: ship.foreign !== null, targetId: m.id, position: at, prevPosition: at,
          velocity: vec(0, 0, 0), age: 0, goal: { x: 0, z: 0 }, seeking: true, lured: null, judged: [], noticed: true,
        });
        world.report({ type: 'launched', kind: 'hardkill', position: at });
      }
    }
    // Officers look after decoys themselves, except on the ship the player is steering.
    for (const ship of world.ships) {
      if (!ship.stores || ship.lost || !world.trade || ship.id === world.focusId && !ship.foreign) continue;
      const threats = this.threats(ship);
      if (ship.spec.jammer) ship.jamming = threats.some((m) => flies(m.kind)) || ship.foreign === null && this.world.piracy!.isOutlaw(ship.id);
      for (const m of threats) {
        if (m.kind === 'charge') continue;
        const range = flat(ship.position, m.position);
        const kind = flies(m.kind) ? 'chaff' : 'noise';
        const due = kind === 'chaff' ? range < (m.kind === 'supersonic' ? 5000 : 2400) : range < 900;
        if (kind === 'chaff' && range < 2500 && ship.stores.smoke && !this.inSmoke(ship.position) && this.ready(ship, 'smoke')) this.drop(ship, 'smoke');
        const already = this.decoys.some((d) => d.kind === kind && d.foreign === (ship.foreign !== null) && flat(d, ship.position) < 400 && !m.judged.includes(d.id));
        if (due && !already && this.ready(ship, kind === 'chaff' ? 'chaff' : 'noisemakers')) this.drop(ship, kind);
      }
    }
  }

  /** Anything in the air that this ship would shoot at. Scouts are harmless, so they are left alone unless their ship has broken the law. */
  private inReach(ship: Ship, reach: number): Munition[] {
    return this.items.filter((o) => (flies(o.kind) ? o.noticed : o.kind === 'scout' && (!this.world.piracy || this.world.piracy.isOutlaw(o.ownerId)))
      && this.enemy(o, ship) && flat(o.position, ship.position) < reach)
      .sort((a, b) => flat(a.position, ship.position) - flat(b.position, ship.position));
  }
  private ease(m: Munition): number { return flies(m.kind) ? FLIERS[m.kind].shot : 4; }

  /** Radar-laid guns that throw up a wall of shot in front of a missile, and autocannons that do so less well but further out. One target at a time. */
  private closeIn(dt: number): void {
    const { world } = this;
    for (const ship of world.ships) {
      const flak = ship.spec.guns?.some((g, i) => g.flak && ship.damage.output(`gun${i}`) > 0) ?? false;
      if (!ship.spec.closeIn && !flak || ship.lost || ship.damage.output('sensors') === 0) continue;
      const m = this.inReach(ship, flak ? FLAK.reach : CLOSE_IN.reach)[0];
      if (!m) continue;
      if ((world.tick + ship.id) % 8 === 0) {
        world.report({ type: 'tracer', position: add(ship.position, vec(0, ship.spec.freeboard + 9, 0)), to: m.position });
      }
      const near = ship.spec.closeIn && flat(m.position, ship.position) < CLOSE_IN.reach;
      if (world.rng.next() < ((near ? CLOSE_IN.perSecond : 0) + (flak ? FLAK.perSecond : 0)) * this.ease(m) * dt) {
        world.report({ type: 'burst', position: m.position });
        this.items = this.items.filter((o) => o !== m);
      }
    }
  }

  /** How well a laser burns in this weather, 0..1. */
  get clearness(): number { return ['rain', 'fog', 'storm'].includes(this.world.weather?.kind ?? 'fine') ? LASER.dull : 1; }

  /** Lasers hold on to one target until it falls, then take the next. */
  private burnDown(dt: number): void {
    const { world } = this;
    for (const ship of world.ships) {
      if (!ship.spec.laser || ship.lost || ship.damage.output('sensors') === 0 || ship.damage.output('engine') < 0.3) continue;
      const m = this.inReach(ship, LASER.reach).filter((o) => !this.smokeBetween(ship.position, o.position)).sort((a, b) => (b.heat ?? 0) - (a.heat ?? 0))[0];
      if (!m) continue;
      m.heat = (m.heat ?? 0) + (this.clearness * dt) / (flies(m.kind) ? FLIERS[m.kind].dwell : 1.5);
      if ((world.tick + ship.id) % 3 === 0) world.report({ type: 'beam', position: ship.toWorld(vec(-0.17 * ship.spec.length, ship.spec.freeboard + 9.9, 0)), to: m.position });
      if (m.heat < 1) continue;
      world.report({ type: 'burst', position: m.position });
      this.items = this.items.filter((o) => o !== m);
    }
  }

  setJamming(shipId: number, on: boolean): void {
    const ship = this.world.ship(shipId);
    ship.jamming = on && !!ship.spec.jammer && !ship.lost;
    this.aimJammers();
  }
  /** A jammer points at the nearest radar that could see the ship. Those well to the side of it are not troubled. */
  private aimJammers(): void {
    for (const ship of this.world.ships) {
      if (!ship.jamming) continue;
      if (ship.dockedAt !== null || ship.lost) { ship.jamming = false; continue; }
      const near = this.world.ships.filter((s) => s !== ship && !s.lost && (s.foreign !== null) !== (ship.foreign !== null) && s.spec.stores && flat(s.position, ship.position) < 12_000)
        .sort((a, b) => flat(a.position, ship.position) - flat(b.position, ship.position))[0];
      ship.jamBearing = near ? bearingOf(near.position.x - ship.position.x, near.position.z - ship.position.z) : null;
    }
  }

  /** Has anything left to attack with, apart from guns. */
  armed(ship: Ship): boolean { return STRIKES.some((k) => (ship.stores?.[k] ?? 0) > 0); }
}
