import { add, bearingOf, clamp, scale, vec, wrapAngle, type Vec3 } from './math';
import { HELICOPTER_REACH } from './air';
import { detects, inSight } from './sensors';
import type { Ship } from './ship';
import { halfBreadth, insideShip, type StoreKind } from './shipSpec';
import type { Result } from './trade';
import type { World } from './world';

export type MunitionKind = 'missile' | 'interceptor' | 'torpedo';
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
}
export interface Decoy { id: number; kind: 'chaff' | 'noise'; foreign: boolean; x: number; z: number; until: number }
export interface OrdnanceState { items: Munition[]; decoys: Decoy[]; busy: [string, number][] }

const MISSILE = { speed: 290, turn: 0.35, cruise: 10, life: 45, min: 1200, max: 9000, seeker: 4000, cone: 0.6 };
const INTERCEPTOR = { speed: 850, turn: 3, life: 12, reach: 6500, kill: 0.45 };
const TORPEDO = { speed: 23, turn: 0.14, life: 240, min: 350, max: 5000, seeker: 1000, cone: 1.05, wire: 5000, sink: 3 };
const CLOSE_IN = { reach: 1500, perSecond: 0.2 };
/** Deepest from which torpedoes can be fired. */
export const FIRING_DEPTH = 40;
export const DECOY_LIFE = { chaff: 35, noise: 90 } as const;
const DECOY_PULL = { chaff: 0.4, noise: 0.55 } as const;
/** Seconds between launches from one ship. */
const RELOAD: Record<StoreKind, number> = { missiles: 2, interceptors: 3.5, torpedoes: 6, chaff: 5, noisemakers: 10 };
export const STORE_PRICE: Record<StoreKind, number> = { missiles: 80_000, interceptors: 15_000, torpedoes: 50_000, chaff: 3000, noisemakers: 4000 };
export const STORE_NAME: Record<StoreKind, string> = {
  missiles: 'Missiles', interceptors: 'Interceptors', torpedoes: 'Torpedoes', chaff: 'Foil decoys', noisemakers: 'Noise decoys',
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

  private ready(ship: Ship, kind: StoreKind): boolean {
    return !ship.lost && (ship.stores?.[kind] ?? 0) > 0 && (this.busy.get(`${ship.id} ${kind}`) ?? 0) <= this.world.time
      && (kind === 'chaff' || kind === 'noisemakers' || ship.damage.output('launchers') > 0);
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

  /** Why a weapon cannot be fired now, or null if it can. */
  problem(ship: Ship, kind: 'missiles' | 'torpedoes', target: Ship | null): string | null {
    const rule = kind === 'missiles' ? MISSILE : TORPEDO;
    const byAir = kind === 'torpedoes' && ship.spec.helicopters !== undefined;
    if (!ship.spec.stores?.[kind]) return 'Not carried';
    if (!ship.stores![kind]) return kind === 'missiles' ? 'No missiles left' : 'No torpedoes left';
    if (ship.damage.output('launchers') === 0) return 'Launchers out of action';
    if (ship.dockedAt !== null) return 'Not in harbour';
    if (ship.depth > FIRING_DEPTH) return 'Too deep to fire';
    if (!target || target.lost) return 'Tap a ship to aim';
    const { land } = this.world;
    if (land?.harbourAt(target.position.x, target.position.z)) return 'Target is in harbour';
    if (kind === 'missiles' && target.submerged) return 'Only torpedoes reach it';
    if (!ship.foreign && this.world.contacts) {
      const contact = this.world.contacts.list.get(target.id);
      if (!contact || this.world.time - contact.seenAt > 15) return 'Contact lost';
      if (contact.error > (byAir ? 3000 : 600)) return 'Position too uncertain';
    }
    const range = flat(ship.position, target.position);
    if (byAir) return range > HELICOPTER_REACH ? 'Out of range' : this.world.air.problem(ship) ?? null;
    if (range > rule.max) return 'Out of range';
    if (range < rule.min) return 'Too close';
    if (land && !inSight(land, ship.position, target.position)) return 'Land is in the way';
    return this.ready(ship, kind) ? null : 'Reloading';
  }

  launch(shipId: number, kind: 'missiles' | 'torpedoes', targetId: number): Result {
    const ship = this.world.ship(shipId);
    const target = this.find(targetId) ?? null;
    const problem = this.problem(ship, kind, target);
    if (problem || !target) return fail(problem ?? 'Tap a ship to aim');
    if (kind === 'torpedoes' && ship.spec.helicopters) {
      ship.stores!.torpedoes--;
      this.world.air.attack(ship, target);
      return ok('A helicopter is on its way.');
    }
    this.use(ship, kind);
    this.fire(kind === 'missiles' ? 'missile' : 'torpedo', ship, target);
    if (!ship.foreign && target.foreign) this.world.piracy?.onLaunch(ship, target);
    return ok(kind === 'missiles' ? 'Missile away.' : 'Torpedo in the water.');
  }

  private fire(kind: 'missile' | 'torpedo', ship: Ship, target: Ship): void {
    const to = bearingOf(target.position.x - ship.position.x, target.position.z - ship.position.z);
    const f = ship.forward;
    const out = vec(Math.sin(to), 0, -Math.cos(to));
    const start = kind === 'missile'
      ? add(ship.position, vec(f.x * 0.2 * ship.spec.length, ship.spec.freeboard + 8, f.z * 0.2 * ship.spec.length))
      : vec(ship.position.x + out.x * 30, -4 - ship.depth, ship.position.z + out.z * 30);
    this.spawn(kind, ship.id, ship.foreign !== null, target, start,
      kind === 'missile' ? vec(out.x * 60, 45, out.z * 60) : scale(out, 15));
  }

  /** A torpedo let go by a helicopter. */
  dropTorpedo(ship: Ship, target: Ship, from: Vec3): void {
    const to = bearingOf(target.position.x - from.x, target.position.z - from.z);
    this.spawn('torpedo', ship.id, ship.foreign !== null, target, vec(from.x, -4, from.z), vec(Math.sin(to) * 15, 0, -Math.cos(to) * 15));
    this.world.report({ type: 'splash', position: vec(from.x, 0, from.z) });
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
      this.spawn('missile', -1, true, ship, place(a, range, MISSILE.cruise), vec(-Math.sin(a) * 200, 0, Math.cos(a) * 200));
    }
    const a = from + 2;
    this.spawn('torpedo', -1, true, ship, place(a, 1800, -6), vec(-Math.sin(a) * 20, 0, Math.cos(a) * 20));
  }

  /** Drop whichever decoys suit what is coming. With nothing coming, one of each. */
  decoy(shipId: number): Result {
    const ship = this.world.ship(shipId);
    if (!ship.stores || ship.lost) return fail('This ship has no decoys.');
    const coming = this.threats(ship);
    const want = (kind: MunitionKind): boolean => coming.length === 0 || coming.some((m) => m.kind === kind);
    let done = false;
    if (want('missile') && !ship.submerged && this.ready(ship, 'chaff')) { this.drop(ship, 'chaff'); done = true; }
    if (want('torpedo') && this.ready(ship, 'noisemakers')) { this.drop(ship, 'noise'); done = true; }
    return done ? ok('Decoys away.') : fail(ship.stores.chaff + ship.stores.noisemakers ? 'Decoys are not ready yet.' : 'No decoys left.');
  }
  private drop(ship: Ship, kind: 'chaff' | 'noise'): void {
    this.use(ship, kind === 'chaff' ? 'chaff' : 'noisemakers');
    // Thrown well clear, to the side away from the bow.
    const side = this.world.rng.next() < 0.5 ? -1 : 1;
    const f = ship.forward;
    const off = kind === 'chaff' ? 150 : 40;
    const back = kind === 'chaff' ? 60 : ship.spec.length * 0.6;
    const x = ship.position.x - f.z * side * off - f.x * back;
    const z = ship.position.z + f.x * side * off - f.z * back;
    this.decoys.push({ id: this.world.takeId(), kind, foreign: ship.foreign !== null, x, z, until: this.world.time + DECOY_LIFE[kind] });
    this.world.report({ type: 'decoy', kind, position: vec(x, kind === 'chaff' ? 25 : 0, z) });
  }

  rearmCost(shipId: number): number {
    const { stores, spec } = this.world.ship(shipId);
    if (!stores || !spec.stores) return 0;
    return (Object.keys(stores) as StoreKind[]).reduce((a, k) => a + (spec.stores![k] - stores[k]) * STORE_PRICE[k], 0);
  }

  /** Weapons known to be coming for a ship, nearest first. */
  threats(ship: Ship): Munition[] {
    return this.items.filter((m) => m.noticed && m.targetId === ship.id && m.kind !== 'interceptor' && m.lured === null)
      .sort((a, b) => flat(a.position, ship.position) - flat(b.position, ship.position));
  }

  // ---- Each tick ---------------------------------------------------------------------

  step(dt: number): void {
    if (!this.items.length && !this.decoys.length) return;
    const { time } = this.world;
    this.decoys = this.decoys.filter((d) => d.until > time);
    if (this.world.tick % 15 === 0) { this.notice(); this.defend(); }
    this.closeIn(dt);
    for (const m of [...this.items]) {
      if (!this.items.includes(m)) continue; // shot down a moment ago
      m.age += dt;
      m.prevPosition = m.position;
      const going = m.kind === 'missile' ? this.stepMissile(m, dt) : m.kind === 'torpedo' ? this.stepTorpedo(m, dt) : this.stepInterceptor(m, dt);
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
      if (m.lured === null && this.world.rng.next() < DECOY_PULL[kind] * resist) m.lured = d.id;
    }
  }

  private stepMissile(m: Munition, dt: number): boolean {
    const { world } = this;
    if (m.age > MISSILE.life) { world.report({ type: 'splash', position: vec(m.position.x, 0, m.position.z) }); return false; }
    const owner = this.find(m.ownerId);
    const intended = this.find(m.targetId);
    // The launching ship keeps it up to date until its own seeker takes over.
    if (!m.seeking && owner && intended && !intended.submerged) m.goal = { x: intended.position.x, z: intended.position.z };
    const prey = this.seek(m, MISSILE, (s) => (s.submerged ? 0 : s.spec.length));
    if (prey) {
      m.seeking = true;
      if (prey.id !== m.targetId) { m.targetId = prey.id; m.noticed = false; }
      this.lure(m, 'chaff', 2500, clamp(130 / prey.spec.length, 0.5, 1.1));
    }
    const cloud = m.lured === null ? null : this.decoys.find((d) => d.id === m.lured);
    if (m.lured !== null && (!cloud || flat(cloud, m.position) < 40)) {
      // Through the cloud and out the other side with nothing in front of it.
      world.report({ type: 'splash', position: vec(m.position.x, 0, m.position.z) });
      return false;
    }
    let aim = cloud ?? m.goal;
    if (!cloud && prey) {
      const t = flat(prey.position, m.position) / MISSILE.speed;
      aim = { x: prey.position.x + prey.velocity.x * t, z: prey.position.z + prey.velocity.z * t };
      m.goal = aim;
    }
    const speed = Math.min(MISSILE.speed, Math.hypot(m.velocity.x, m.velocity.z) + 90 * dt);
    const near = prey && !cloud ? flat(prey.position, m.position) : Infinity;
    const height = near < 1200 ? 4 : MISSILE.cruise;
    const climb = m.age < 1.2 ? 30 : clamp((height - m.position.y) * 1.2, -25, 25);
    const turn = MISSILE.turn * (MISSILE.speed / Math.max(60, speed)); // nimbler while slow
    this.steer(m, bearingOf(aim.x - m.position.x, aim.z - m.position.z), speed, turn, dt, climb);
    const { x, y, z } = m.position;
    if (world.land && y < world.land.height(x, z)) { world.report({ type: 'landfall', position: m.position }); return false; }
    const target = this.struck(m);
    if (!target) return true;
    world.strikeWith(m, target.ship, target.at);
    return false;
  }

  /** Ship whose side a missile has just reached. */
  private struck(m: Munition): { ship: Ship; at: Vec3 } | null {
    for (const ship of this.world.ships) {
      if (!this.hostile(m, ship) || ship.submerged || flat(ship.position, m.position) > ship.spec.length) continue;
      for (let i = 1; i <= 4; i++) {
        const p = add(m.prevPosition, scale(add(m.position, scale(m.prevPosition, -1)), i / 4));
        if (insideShip(ship.spec, ship.toDesign(p))) return { ship, at: p };
      }
    }
    return null;
  }

  private stepTorpedo(m: Munition, dt: number): boolean {
    const { world } = this;
    if (m.age > TORPEDO.life) return false;
    const owner = this.find(m.ownerId);
    const intended = this.find(m.targetId);
    // Steered down a wire until that breaks.
    if (!m.seeking && owner && intended && flat(owner.position, m.position) < TORPEDO.wire && detects(world, owner, intended)) {
      m.goal = { x: intended.position.x, z: intended.position.z };
    }
    const armed = m.age * TORPEDO.speed > TORPEDO.min * 0.7;
    const prey = armed ? this.seek(m, TORPEDO, noise) : null;
    if (prey) {
      m.seeking = true;
      if (prey.id !== m.targetId) { m.targetId = prey.id; m.noticed = false; }
      this.lure(m, 'noise', 800, 1);
    }
    const float = m.lured === null ? null : this.decoys.find((d) => d.id === m.lured);
    if (!float) m.lured = null; // it circles the float until that runs down
    let aim = float ?? m.goal;
    if (!float && prey) {
      const t = Math.min(30, flat(prey.position, m.position) / TORPEDO.speed);
      aim = { x: prey.position.x + prey.velocity.x * t, z: prey.position.z + prey.velocity.z * t };
      m.goal = { x: prey.position.x, z: prey.position.z };
    }
    const depth = prey ? prey.depth + prey.spec.draft + 2 : 6;
    const climb = clamp(-depth - m.position.y, -TORPEDO.sink, TORPEDO.sink);
    // With nothing to chase it runs straight on past the last known spot.
    const lost = !prey && !float && flat(aim, m.position) < 60;
    const heading = lost ? bearingOf(m.velocity.x, m.velocity.z) : bearingOf(aim.x - m.position.x, aim.z - m.position.z);
    const speed = Math.min(TORPEDO.speed, Math.hypot(m.velocity.x, m.velocity.z) + 2 * dt);
    this.steer(m, heading, speed, TORPEDO.turn, dt, climb);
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

  private stepInterceptor(m: Munition, dt: number): boolean {
    const prey = this.items.find((o) => o.id === m.targetId);
    if (!prey || m.age > INTERCEPTOR.life) return false;
    const range = Math.hypot(prey.position.x - m.position.x, prey.position.y - m.position.y, prey.position.z - m.position.z);
    const t = range / INTERCEPTOR.speed;
    const aim = add(prey.position, scale(prey.velocity, t));
    const to = add(aim, scale(m.position, -1));
    const size = Math.hypot(to.x, to.y, to.z) || 1;
    const speed = Math.min(INTERCEPTOR.speed, Math.hypot(m.velocity.x, m.velocity.y, m.velocity.z) + 500 * dt);
    m.velocity = scale(to, speed / size);
    if (range <= Math.max(25, speed * dt * 1.5)) {
      this.world.report({ type: 'burst', position: prey.position });
      if (this.world.rng.next() < (this.find(m.ownerId)?.spec.shield?.kill ?? INTERCEPTOR.kill)) this.items = this.items.filter((o) => o !== prey);
      return false;
    }
    m.position = add(m.position, scale(m.velocity, dt));
    return true;
  }

  // ---- Defence -------------------------------------------------------------------------

  /** Ships find out what is coming for them, by radar or by ear. */
  private notice(): void {
    for (const m of this.items) {
      if (m.noticed || m.kind === 'interceptor') continue;
      const ship = this.find(m.targetId);
      if (!ship) continue;
      const range = flat(ship.position, m.position);
      const reach = m.kind === 'missile' ? 9000 : ship.spec.sonar ? 2600 * Math.min(1.2, ship.spec.sonar + 0.3) : 700;
      if (range > reach || ship.submerged && m.kind === 'missile') continue;
      m.noticed = true;
      this.world.report({ type: 'incoming', kind: m.kind, shipId: ship.id });
    }
  }

  private defend(): void {
    const { world } = this;
    for (const m of this.items.filter((o) => o.kind === 'missile' && o.noticed)) {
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
    // Officers look after decoys themselves, except on the ship the player is steering.
    for (const ship of world.ships) {
      if (!ship.stores || ship.lost || !world.trade || ship.id === world.focusId && !ship.foreign) continue;
      for (const m of this.threats(ship)) {
        const range = flat(ship.position, m.position);
        const kind = m.kind === 'missile' ? 'chaff' : 'noise';
        const due = kind === 'chaff' ? range < 2400 : range < 900;
        const already = this.decoys.some((d) => d.kind === kind && d.foreign === (ship.foreign !== null) && flat(d, ship.position) < 400 && !m.judged.includes(d.id));
        if (due && !already && this.ready(ship, kind === 'chaff' ? 'chaff' : 'noisemakers')) this.drop(ship, kind);
      }
    }
  }

  /** Radar-laid guns that throw up a wall of shot in front of a missile. One target at a time. */
  private closeIn(dt: number): void {
    const { world } = this;
    for (const ship of world.ships) {
      if (!ship.spec.closeIn || ship.lost || ship.damage.output('sensors') === 0) continue;
      const m = this.items.filter((o) => o.kind === 'missile' && o.noticed && this.enemy(o, ship) && flat(o.position, ship.position) < CLOSE_IN.reach)
        .sort((a, b) => flat(a.position, ship.position) - flat(b.position, ship.position))[0];
      if (!m) continue;
      if ((world.tick + ship.id) % 8 === 0) {
        world.report({ type: 'tracer', position: add(ship.position, vec(0, ship.spec.freeboard + 9, 0)), to: m.position });
      }
      if (world.rng.next() < CLOSE_IN.perSecond * dt) {
        world.report({ type: 'burst', position: m.position });
        this.items = this.items.filter((o) => o !== m);
      }
    }
  }
}
