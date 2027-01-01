import { bulkIn } from './catalog';
import type { Port } from './land';
import { GOODS } from './market';
import { bearingOf, clamp, wrapAngle } from './math';
import type { Point } from './navigation';
import { STORE_PRICE } from './ordnance';
import type { Ship } from './ship';
import { armed, type StoreKind } from './shipSpec';
import type { Lot, Result } from './trade';
import type { World } from './world';

/** Standing order for a tug, a salvage ship or a supply ship. */
export interface ServiceDuty {
  kind: 'service';
  /** A ship, or for a salvage ship a wreck. */
  targetId: number;
  /** There, and at work. */
  busy: boolean;
  paused: boolean;
}
/** A ship on the sea bed, and what can still be brought up from it. */
export interface Wreck { id: number; name: string; x: number; z: number; cargo: Lot[]; until: number }
export interface SupportState { wrecks: Wreck[]; findAt: number }

/** Share of the cargo that survives a sinking. */
const SURVIVES = 0.6;
const WRECK_LIFE = 5400;
/** Seconds between discoveries of old wrecks, and how many lie there at a time. */
const FIND_EVERY = 900;
const MOST_FINDS = 3;
const FIND_VALUE = [250_000, 700_000] as const;
const OLD_NAMES = ['Ardent', 'Bellweather', 'Corsair Queen', 'Dorothea', 'Eider', 'Golden Hope', 'Harrier', 'Isolde', 'Northwind', 'Sovereign'];
/** Steps of half a second that it takes to empty a wreck. */
const LIFTS = 180;
/** How near a supply ship must be to pass things across. */
const HOSE = 220;
const ROPE = 55;
/** How near a tug must come to throw a rope across. */
const REACH = 200;

const ok = (message: string): Result => ({ ok: true, message });
const fail = (message: string): Result => ({ ok: false, message });
const gap = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.z - b.z);
const touch = (a: Ship, b: Ship): number => 0.5 * (a.spec.length + b.spec.length);

/** Ships at work on one another keep close without giving way. */
export const together = (a: Ship, b: Ship): boolean =>
  (a.duty?.kind === 'service' && a.duty.targetId === b.id) || (b.duty?.kind === 'service' && b.duty.targetId === a.id);

/** Towing, salvage and supply at sea. */
export class Support {
  wrecks: Wreck[] = [];
  private findAt = 0;

  constructor(private readonly world: World) {}

  save(): SupportState { return JSON.parse(JSON.stringify({ wrecks: this.wrecks, findAt: this.findAt })) as SupportState; }
  restore(s: SupportState): void { this.wrecks = s.wrecks; this.findAt = s.findAt; }

  /** One of the player's ships, or someone else's that needs a tug. */
  private find(id: number): Ship | undefined { return this.world.ships.find((s) => s.id === id && !s.lost && (!s.foreign || s.foreign.broken !== undefined || s.tow !== null)); }
  private news(message: string): void { this.world.report({ type: 'news', message, urgent: false }); }

  // ---- Wrecks --------------------------------------------------------------------

  /** A ship has gone down. Some of its cargo can still be had. */
  sank(ship: Ship, cargo: readonly Lot[]): void {
    const left = cargo.map((l) => ({ good: l.good, tonnes: Math.floor(l.tonnes * SURVIVES), paid: 0 })).filter((l) => l.tonnes > 0);
    if (!left.length) return;
    this.wrecks.push({ id: this.world.takeId(), name: ship.name, x: ship.position.x, z: ship.position.z, cargo: left, until: this.world.time + WRECK_LIFE });
  }

  /** Fishermen come across old wrecks from time to time. */
  private discover(): void {
    const { world } = this;
    if (!world.traffic!.enabled || world.time < this.findAt) return;
    this.findAt = world.time + FIND_EVERY;
    if (this.wrecks.length >= MOST_FINDS) return;
    const { rng } = world;
    const land = world.land!;
    for (let i = 0; i < 30; i++) {
      const at = { x: rng.range(-9000, 9000), z: rng.range(-9000, 9000) };
      if (land.shoreDistance(at.x, at.z) < 500 || land.ports.some((p) => gap(p.centre, at) < 1800) || this.wrecks.some((w) => gap(w, at) < 1500)) continue;
      const good = Math.floor(rng.next() * GOODS.length);
      if (GOODS[good]!.spoils) continue;
      const names = OLD_NAMES.filter((n) => !this.wrecks.some((w) => w.name === n));
      const name = names[Math.floor(rng.next() * names.length)]!;
      const tonnes = Math.min(Math.floor(rng.range(...FIND_VALUE) / GOODS[good]!.base), Math.floor(6000 / GOODS[good]!.bulk));
      this.wrecks.push({ id: world.takeId(), name, x: Math.round(at.x), z: Math.round(at.z), cargo: [{ good, tonnes, paid: 0 }], until: world.time + 2 * WRECK_LIFE });
      if (world.mine.some((s) => s.spec.work === 'salvage')) this.news(`The wreck of the ${name} has been found. It is marked on the fleet map.`);
      return;
    }
  }

  // ---- Orders ----------------------------------------------------------------------

  /** Everything a support ship could do now, the most useful first. */
  options(ship: Ship): { targetId: number; text: string }[] {
    const km = (p: Point): string => { const d = Math.round(gap(p, ship.position) / 1000); return d ? `${d} km away` : 'close by'; };
    if (ship.spec.work === 'salvage') {
      return [...this.wrecks].sort((a, b) => gap(a, ship.position) - gap(b, ship.position))
        .map((w) => ({ targetId: w.id, text: `${w.name}: ${w.cargo.map((l) => `${l.tonnes.toLocaleString('en-US')} t ${GOODS[l.good]!.name.toLowerCase()}`).join(', ')}, ${km(w)}` }));
    }
    const others = this.world.mine.filter((s) => s !== ship && !s.lost && s.dockedAt === null && !s.submerged);
    if (ship.spec.work === 'supply') {
      const wants = (s: Ship): number => Number(s.damage.damaged) + Number(this.world.ordnance.rearmCost(s.id) > 0);
      return others.filter((s) => armed(s.spec)).sort((a, b) => wants(b) - wants(a) || gap(a.position, ship.position) - gap(b.position, ship.position))
        .map((s) => ({ targetId: s.id, text: `${s.name}, ${s.damage.damaged ? 'damaged' : wants(s) ? 'needs weapons' : 'all well'}, ${km(s.position)}` }));
    }
    others.push(...this.world.ships.filter((s) => s.foreign?.broken !== undefined && !s.lost && !s.foreign.surrendered && s.dockedAt === null));
    const trouble = (s: Ship): number => (s.foreign ? 3 : 0) + (s.aground ? 4 : 0) + (s.damage.output('engine') < 0.9 ? 2 : 0) + (s.damage.active ? 1 : 0);
    return others.filter((s) => s.tow === null && s.spec.work !== 'tow').sort((a, b) => trouble(b) - trouble(a) || gap(a.position, ship.position) - gap(b.position, ship.position))
      .map((s) => ({ targetId: s.id, text: `${s.name}, ${s.foreign ? `${s.foreign.company} pays $${this.world.politics!.rescueFee(s).toLocaleString('en-US')}` : s.aground ? 'aground' : s.damage.output('engine') < 0.9 ? 'engine damaged' : s.damage.active ? 'damaged' : 'all well'}, ${km(s.position)}` }));
  }

  assign(shipId: number, targetId: number): Result {
    const ship = this.world.ship(shipId);
    if (!ship.spec.work || ship.lost || ship.foreign) return fail(`${ship.name} cannot do that.`);
    if (!this.options(ship).some((o) => o.targetId === targetId)) return fail('That is no longer possible.');
    this.world.fleet!.release(ship);
    ship.waypoints = null;
    ship.destination = null;
    ship.course = null;
    ship.duty = { kind: 'service', targetId, busy: false, paused: false };
    const wreck = this.wrecks.find((w) => w.id === targetId);
    const name = wreck ? `the wreck of the ${wreck.name}` : this.world.ship(targetId).name;
    return ok(`${ship.name} is on its way to ${name}.`);
  }

  // ---- Simulation --------------------------------------------------------------------

  /** Once a second. */
  tick(): void {
    this.wrecks = this.wrecks.filter((w) => w.until > this.world.time);
    this.discover();
  }

  /** Twice a second. */
  step(dt: number): void {
    const { world } = this;
    for (const s of world.ships) {
      if (s.foreign && !s.tow) continue;
      const helper = (id: number): Ship | undefined => world.mine.find((h) => h.id === id && !h.lost && h.duty?.kind === 'service' && !h.duty.paused && h.duty.targetId === s.id);
      if (s.tow && !helper(s.tow.by)) s.tow = null;
      if (s.tendedBy !== null && (!helper(s.tendedBy) || s.dockedAt !== null)) s.tendedBy = null;
    }
    for (const ship of world.mine) {
      if (ship.duty?.kind !== 'service' || ship.duty.paused || ship.lost) continue;
      if (ship.spec.work === 'salvage') this.lift(ship, ship.duty);
      else if (ship.spec.work === 'supply') this.tend(ship, ship.duty, dt);
      else this.pull(ship, ship.duty);
    }
  }

  private done(ship: Ship, message: string): void {
    ship.duty = null;
    ship.throttleOrder = 0;
    ship.rudderOrder = 0;
    ship.course = null;
    this.news(message);
  }

  private harbourFor(ship: Ship): Port | null {
    const fit = this.world.land!.ports.filter((p) => p.maxLength >= ship.spec.length);
    return fit.sort((a, b) => gap(a.centre, ship.position) - gap(b.centre, ship.position))[0] ?? null;
  }

  /** How fast a tug can move a ship, as a share of that ship's own top speed. */
  private towing(tug: Ship, load: Ship): number {
    return Math.min(1, (tug.spec.maxSpeed * clamp(1.05 - load.spec.length / 450, 0.3, 0.8)) / load.spec.maxSpeed);
  }

  private pull(tug: Ship, duty: ServiceDuty): void {
    const load = this.find(duty.targetId);
    if (!load) { this.done(tug, `${tug.name} came too late.`); return; }
    if (load.dockedAt !== null) {
      const { name } = this.world.land!.ports[load.dockedAt]!;
      const towed = duty.busy;
      load.tow = null;
      if (towed && load.foreign) this.world.politics!.rescued(load);
      this.done(tug, towed ? `${tug.name} has brought ${load.name} safely into ${name}.` : `${load.name} no longer needs ${tug.name}.`);
      this.world.sendTo(tug, this.harbourFor(tug)!.id);
      return;
    }
    if (duty.busy) {
      if (load.destination === null) this.done(tug, `${tug.name} has let go of ${load.name}.`);
      return;
    }
    if (gap(tug.position, load.position) > touch(tug, load) + REACH || load.submerged) return;
    // A ship on a route is taken to its next stop, any other to the nearest harbour.
    if (load.duty && load.duty.kind !== 'route') load.duty.paused = true;
    if (load.destination === null && !this.world.sendTo(load, this.harbourFor(load)!.id)) { this.done(tug, `${tug.name} finds no way through.`); return; }
    duty.busy = true;
    load.tow = { by: tug.id, share: this.towing(tug, load) };
    this.news(`${tug.name} has a rope aboard ${load.name}${load.aground ? ' and is pulling it free' : ''}. They are bound for ${this.world.land!.ports[load.destination!]!.name}.`);
  }

  private lift(ship: Ship, duty: ServiceDuty): void {
    const trade = this.world.trade!;
    const wreck = this.wrecks.find((w) => w.id === duty.targetId);
    if (!wreck) { this.done(ship, `There is nothing left for ${ship.name} to bring up.`); return; }
    duty.busy = gap(ship.position, wreck) < 200 && Math.abs(ship.speed) < 1.5;
    if (!duty.busy) return;
    const type = this.world.classOf(ship);
    const lot = wreck.cargo[0]!;
    const room = Math.floor((type.capacity - trade.filled(ship.id, type)) / bulkIn(type, lot.good));
    const n = Math.min(lot.tonnes, room, Math.ceil(type.capacity / bulkIn(type, lot.good) / LIFTS));
    if (n <= 0) { this.done(ship, `${ship.name} is full. Take it to a port and sell what it found.`); return; }
    lot.tonnes -= n;
    trade.find(ship.id, lot.good, n);
    wreck.cargo = wreck.cargo.filter((l) => l.tonnes > 0);
    if (wreck.cargo.length) return;
    this.wrecks = this.wrecks.filter((w) => w !== wreck);
    this.done(ship, `${ship.name} has emptied the wreck of the ${wreck.name}. Take the cargo to a port and sell it.`);
  }

  private tend(ship: Ship, duty: ServiceDuty, dt: number): void {
    const { world } = this;
    const other = this.find(duty.targetId);
    if (!other) { this.done(ship, `${ship.name} has lost the ship it was with.`); return; }
    duty.busy = other.dockedAt === null && !other.submerged && ship.dockedAt === null && gap(ship.position, other.position) < touch(ship, other) + HOSE;
    if (!duty.busy) { if (other.tendedBy === ship.id) other.tendedBy = null; return; }
    other.tendedBy = ship.id;
    const trade = world.trade!;
    const { stores, damage } = other;
    if (stores && world.tick % 240 < 30) {
      const kind = (Object.keys(stores) as StoreKind[]).find((k) => stores[k] < other.spec.stores![k]);
      const price = kind && !world.estate!.freeMunitions ? STORE_PRICE[kind] : 0;
      if (kind && price <= trade.money) { stores[kind]++; trade.payRunning(price); }
    }
    if (!damage.damaged || trade.money <= 0) return;
    const before = damage.repairShare;
    damage.mend(dt);
    trade.payRunning(world.classOf(other).price * Math.max(0, before - damage.repairShare));
  }

  /** Steering for ships at work. Returns true if it took the helm. */
  steer(ship: Ship, dt: number): boolean {
    const { duty } = ship;
    if (duty?.kind !== 'service' || duty.paused || ship.lost) return false;
    const { captain, land } = this.world;
    ship.dockedAt = null;
    if (ship.spec.work === 'salvage') {
      const wreck = this.wrecks.find((w) => w.id === duty.targetId);
      if (!wreck) return false;
      captain.keepStation(ship, wreck, null, dt);
      this.turnFirst(ship, wreck);
      return true;
    }
    const other = this.find(duty.targetId);
    if (!other) return false;
    const { x, z } = other.position;
    const f = other.forward;
    if (ship.spec.work === 'supply') {
      const moving = Math.hypot(other.velocity.x, other.velocity.z) > 1;
      const side = (ship.position.x - x) * -f.z + (ship.position.z - z) * f.x > 0 ? 1 : -1;
      const out = side * (0.5 * (ship.spec.beam + other.spec.beam) + (moving ? 90 : 190));
      captain.keepStation(ship, { x: x - f.z * out, z: z + f.x * out }, moving ? other.velocity : null, dt);
      if (!moving) this.turnFirst(ship, other.position);
      return true;
    }
    const reach = touch(ship, other) + ROPE;
    if (!duty.busy) {
      // Straight up to it, whichever way it points.
      const away = gap(ship.position, other.position) || 1;
      captain.keepStation(ship, { x: x + ((ship.position.x - x) / away) * (reach - 30), z: z + ((ship.position.z - z) / away) * (reach - 30) },
        Math.hypot(other.velocity.x, other.velocity.z) > 2 ? other.velocity : null, dt);
      if (Math.hypot(other.velocity.x, other.velocity.z) < 1) this.turnFirst(ship, other.position);
      return true;
    }
    // Ahead of a ship under way, and on the deep side of one that is stuck or backing off.
    const ahead = { x: x + f.x * reach, z: z + f.z * reach };
    const out = land!.downhill(x, z);
    captain.keepStation(ship, other.aground || other.throttleOrder < 0 || land!.shoreDistance(ahead.x, ahead.z) < 200
      ? { x: x + out.x * reach, z: z + out.z * reach } : ahead, other.velocity, dt);
    return true;
  }

  /** Close to its work a ship slows down and turns on its thrusters, or it would only circle. */
  private turnFirst(ship: Ship, to: Point): void {
    const range = gap(ship.position, to);
    if (range > 2500) return;
    const error = Math.abs(wrapAngle(bearingOf(to.x - ship.position.x, to.z - ship.position.z) - ship.heading));
    if (error > 0.9 && range > 300) ship.throttleOrder = Math.min(ship.throttleOrder, 0.12);
  }
}
