import { goodIndex } from './market';
import { clamp, quatFromHeading, vec, wrapAngle } from './math';
import type { Point } from './navigation';
import type { Ship } from './ship';
import type { ShipSpec } from './shipSpec';
import type { ServiceDuty, Support } from './support';
import { moneyText } from './trade';
import type { World } from './world';

/** Ships and wrecks have numbers from 1 up. Places to work have numbers below zero, a hundred for each kind. */
const HARBOUR = -1;
const GROUND = -100;
const AREA = -200;
const key = (base: number, i: number): number => base - i;
const index = (base: number, id: number): number => (id <= base && id > base - 99 ? base - id : -1);

export interface Ground { name: string; x: number; z: number; /** Share of the fish that are there when nobody has fished for a while. */ fish: number }
export interface Area { name: string; x: number; z: number; /** When it was last charted. */ done: number | null }
export interface JobsState { fish: number[]; charted: (number | null)[] }

const GROUNDS: readonly [string, number, number][] = [
  ['Herring Bank', -4200, -6300], ['West Deeps', -2400, -3000], ['Gannet Ground', 8300, -700], ['Cod Hole', 1500, 4300], ['Southern Shelf', 3900, 9000],
];
const AREAS: readonly [string, number, number][] = [
  ['the Northern Basin', 2400, -8600], ['the Western Trench', -3300, -1400], ['the Outer Ridge', 9000, 900], ['the Middle Channel', 1700, -3600],
  ['the Southern Plain', 500, 9300], ['the Tarn Bank', -5600, 6600], ['the Skerry Shallows', -3800, -8600], ['the Eastern Rise', 9200, -8300],
];

/** Tonnes of fish on a ground that has been left alone. */
const SHOAL = 7000;
/** Seconds for fish to come back. */
const BREED = 1000;
/** Seconds a ship needs to fill its hold where fish are plentiful, by its size. */
const fishing = (capacity: number): number => 150 + capacity / 20;
const CHART_TIME = 90;
const CHART_AGAIN = 2400;
const CHART_FEE = 140_000;
const WRECK_CHANCE = 0.6;
const WRECK_VALUE = [800_000, 2_200_000] as const;
const MOST_WRECKS = 7;
const DREDGE_TIME = 240;
/** What the next step costs: more than the harbour gains in value, so that it pays only through use. */
const STEPS: readonly [to: number, price: number][] = [[200, 700_000], [400, 1_000_000]];
/** Work on a ship alongside: how fast and at what share of the harbour price. */
const YARD_SPEED = 4;
const YARD_PRICE = 0.5;
/** Seconds to take a ship on deck. */
const LIFTING = 60;
/** Where the cargo deck of a half-submersible is, as shares of its length. */
const DECK = [-0.48, 0.34] as const;

const gap = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.z - b.z);
const touch = (a: Ship, b: Ship): number => 0.5 * (a.spec.length + b.spec.length);
const still = (s: Ship): boolean => Math.hypot(s.velocity.x, s.velocity.z) < 1.5;
const smooth = (t: number): number => { const c = clamp(t, 0, 1); return c * c * (3 - 2 * c); };

/** Longest ship this one can carry on deck. */
export const deckLength = (spec: ShipSpec): number => Math.floor(((DECK[1] - DECK[0]) * spec.length) / 5) * 5;
export const dredgePrice = (maxLength: number): number => STEPS.find(([to]) => to > maxLength)?.[1] ?? 0;

/** Work done by fishing vessels, fireboats, and survey, repair, dredging and half-submersible ships. */
export class Jobs {
  grounds: Ground[] = GROUNDS.map(([name, x, z]) => ({ name, x, z, fish: 1 }));
  areas: Area[] = AREAS.map(([name, x, z]) => ({ name, x, z, done: null }));

  constructor(private readonly world: World, private readonly support: Support) {}

  save(): JobsState { return { fish: this.grounds.map((g) => g.fish), charted: this.areas.map((a) => a.done) }; }
  restore(s: JobsState): void {
    s.fish.forEach((f, i) => { if (this.grounds[i]) this.grounds[i]!.fish = f; });
    s.charted.forEach((t, i) => { if (this.areas[i]) this.areas[i]!.done = t; });
  }

  private open(a: Area): boolean { return a.done === null || this.world.time - a.done > CHART_AGAIN; }
  /** Someone may have built an island there since. */
  private deep(p: Point): boolean { return this.world.land!.shoreDistance(p.x, p.z) > 500; }

  // ---- Orders ------------------------------------------------------------------

  /** What a ship could do now, the most useful first. */
  options(ship: Ship): { targetId: number; text: string }[] {
    const { world } = this;
    const km = (p: Point): string => { const d = Math.round(gap(p, ship.position) / 1000); return d ? `${d} km away` : 'close by'; };
    const near = (a: Point, b: Point): number => gap(a, ship.position) - gap(b, ship.position);
    const atSea = world.ships.filter((s) => s !== ship && !s.lost && !s.submerged && s.dockedAt === null && s.carried === null);
    const mine = atSea.filter((s) => !s.foreign);
    const adrift = atSea.filter((s) => s.foreign?.broken !== undefined && !s.foreign.surrendered);
    const fee = (s: Ship): string => `${s.foreign!.company} pays ${moneyText(world.politics!.rescueFee(s))}`;
    const trouble = (s: Ship): string => (s.damage.fire.some((f) => f > 0) ? 'on fire' : s.damage.active ? 'taking on water' : s.aground ? 'aground' : s.damage.output('engine') < 0.9 ? 'engine damaged' : s.damage.damaged ? 'damaged' : 'all well');
    const list = (ships: Ship[]): { targetId: number; text: string }[] => {
      const rank = (s: Ship): number => (s.foreign ? 1 : ['on fire', 'taking on water', 'aground', 'engine damaged', 'damaged', 'all well'].indexOf(trouble(s)));
      return ships.sort((a, b) => rank(a) - rank(b) || near(a.position, b.position)).map((s) => ({ targetId: s.id, text: `${s.name}, ${s.foreign ? fee(s) : trouble(s)}, ${km(s.position)}` }));
    };
    switch (ship.spec.work) {
      case 'fish': return this.grounds.map((g, i) => ({ g, i })).filter(({ g }) => this.deep(g)).sort((a, b) => near(a.g, b.g))
        .map(({ g, i }) => ({ targetId: key(GROUND, i), text: `${g.name}, ${g.fish > 0.75 ? 'plenty of fish' : g.fish > 0.4 ? 'some fish' : 'few fish left'}, ${km(g)}` }));
      case 'survey': return this.areas.map((a, i) => ({ a, i })).filter(({ a }) => this.open(a) && this.deep(a)).sort((x, y) => near(x.a, y.a))
        .map(({ a, i }) => ({ targetId: key(AREA, i), text: `${a.name[0]!.toUpperCase()}${a.name.slice(1)}, ${moneyText(CHART_FEE)}, ${km(a)}` }));
      case 'dredge': return world.land!.ports.filter((p) => world.estate!.ownsHarbour(p.id) && p.maxLength < 400).sort((a, b) => near(a.centre, b.centre))
        .map((p) => ({ targetId: key(HARBOUR, p.id), text: `${p.name}: ${p.maxLength < 200 ? 'ships up to 200 m' : 'ships of any size'} for ${moneyText(dredgePrice(p.maxLength))}, ${km(p.centre)}` }));
      case 'fight': return list(mine);
      case 'mend': return list([...mine, ...adrift]);
      case 'carry': return list([...mine, ...adrift].filter((s) => s.spec.length <= deckLength(ship.spec) && !s.spec.work?.includes('carry')));
      default: return [];
    }
  }

  /** What a job is about, for messages. */
  nameOf(id: number): string | null {
    return this.grounds[index(GROUND, id)]?.name ?? this.areas[index(AREA, id)]?.name ?? this.world.land!.ports[index(HARBOUR, id)]?.name ?? null;
  }

  // ---- Simulation -----------------------------------------------------------------

  /** Once a second. */
  tick(): void { for (const g of this.grounds) g.fish = Math.min(1, g.fish + (1 - g.fish) / BREED + 0.00005); }

  /** Twice a second for each ship at work. */
  step(ship: Ship, duty: ServiceDuty, dt: number): void {
    switch (ship.spec.work) {
      case 'fish': this.fish(ship, duty, dt); break;
      case 'survey': this.chart(ship, duty, dt); break;
      case 'dredge': this.dredge(ship, duty, dt); break;
      case 'fight': this.fight(ship, duty, dt); break;
      case 'mend': this.mend(ship, duty, dt); break;
      case 'carry': this.carry(ship, duty, dt); break;
    }
  }

  /** Out to the ground, home to where the catch fetches most, and out again. */
  private fish(ship: Ship, duty: ServiceDuty, dt: number): void {
    const { world } = this;
    const trade = world.trade!;
    const good = goodIndex('food');
    const type = world.classOf(ship);
    if (ship.destination !== null) return;
    if (ship.dockedAt !== null) {
      duty.busy = false;
      if (duty.since === undefined) {
        const n = trade.carrying(ship.id, good);
        duty.since = 0;
        if (ship.damage.damaged) world.repair(ship.id);
        if (n > 0) {
          const result = world.sellGoods(ship.id, good, n);
          if (result.ok) world.report({ type: 'sold', shipId: ship.id, portId: ship.dockedAt, profit: result.profit ?? 0, message: result.message });
        }
      }
      if (duty.since < type.turnaround) duty.since += dt;
      else if (!ship.damage.active && world.fairwayClear(ship)) this.cast(ship, duty);
      return;
    }
    const ground = this.grounds[index(GROUND, duty.targetId)];
    if (!ground) { this.support.done(ship, `${ship.name} waits for orders.`); return; }
    delete duty.since;
    const caught = trade.carrying(ship.id, good);
    const room = Math.floor(type.capacity - trade.filled(ship.id, type));
    if (room <= 0) { this.goHome(ship, good, caught); return; }
    duty.busy = gap(ship.position, ground) < 750;
    if (!duty.busy) return;
    // Whole tonnes: the rest of one is carried over to the next haul.
    duty.haul = (duty.haul ?? 0) + (type.capacity / fishing(type.capacity)) * Math.max(0.15, ground.fish) * dt;
    const n = Math.min(room, Math.floor(duty.haul));
    if (n <= 0) return;
    duty.haul -= n;
    ground.fish = Math.max(0, ground.fish - n / SHOAL);
    trade.find(ship.id, good, n);
  }
  private goHome(ship: Ship, good: number, tonnes: number): void {
    const { world } = this;
    const markets = world.trade!.markets;
    const worth = (p: { id: number; centre: Point }): number => markets[p.id]!.valueOf(good, tonnes) / (gap(p.centre, ship.position) + 3000);
    const fit = world.land!.ports.filter((p) => p.maxLength >= ship.spec.length).sort((a, b) => worth(b) - worth(a));
    if (!fit.some((p) => world.sendTo(ship, p.id))) this.support.done(ship, `${ship.name} finds no way home.`);
  }
  private cast(ship: Ship, duty: ServiceDuty): void {
    this.world.pilots.begin(ship, ship.dockedAt!, true);
    ship.dockedAt = null;
    ship.course = null;
    duty.busy = false;
  }

  private chart(ship: Ship, duty: ServiceDuty, dt: number): void {
    const { world } = this;
    const area = this.areas[index(AREA, duty.targetId)];
    if (!area || !this.open(area)) { this.support.done(ship, `${ship.name} has nothing left to chart there.`); return; }
    duty.busy = gap(ship.position, area) < 320;
    if (!duty.busy) return;
    duty.since = (duty.since ?? 0) + dt;
    if (duty.since < CHART_TIME) return;
    area.done = world.time;
    world.trade!.money += CHART_FEE;
    const wreck = this.support.wrecks.length < MOST_WRECKS && world.rng.next() < WRECK_CHANCE ? this.support.discoverAt(area, WRECK_VALUE) : null;
    this.support.news(`${ship.name} has charted ${area.name} for ${moneyText(CHART_FEE)}${wreck ? `, and found the wreck of the ${wreck}. A salvage ship can empty it` : ''}.`);
    const next = this.options(ship)[0];
    if (next) Object.assign(duty, { targetId: next.targetId, busy: false, since: 0 });
    else this.support.done(ship, `${ship.name} has charted everything for now. The sea floor shifts: there will be more to do later.`);
  }

  private dredge(ship: Ship, duty: ServiceDuty, dt: number): void {
    const { world } = this;
    const port = world.land!.ports[index(HARBOUR, duty.targetId)];
    if (!port || !world.estate!.ownsHarbour(port.id) || port.maxLength >= 400) { this.support.done(ship, `${ship.name} has nothing left to dig there.`); return; }
    const here = gap(ship.position, this.offing(port)) < 320 && still(ship);
    if (here && duty.since === undefined) {
      const price = dredgePrice(port.maxLength);
      if (price > world.trade!.money) { this.support.done(ship, `Deepening ${port.name} costs ${moneyText(price)}. You cannot afford that yet.`); return; }
      world.trade!.money -= price;
      duty.since = 0;
      this.support.news(`${ship.name} has started to deepen ${port.name}.`);
    }
    duty.busy = here;
    if (!here) return;
    duty.since! += dt;
    if (duty.since! < DREDGE_TIME) return;
    world.estate!.deepen(port.id, STEPS.find(([to]) => to > port.maxLength)![0]);
    this.support.done(ship, `${port.name} is deeper. ${port.maxLength >= 400 ? 'Ships of any size' : `Ships of up to ${port.maxLength} m`} can use it now.`);
  }
  /** Beside the entrance, out of everyone's way. */
  private offing(port: { centre: Point; seaward: Point }): Point {
    const { centre: c, seaward: s } = port;
    return { x: c.x + 700 * s.x - 650 * s.z, z: c.z + 700 * s.z + 650 * s.x };
  }

  /** Alongside another ship, ready to help. */
  private alongside(ship: Ship, duty: ServiceDuty, reach: number): Ship | null {
    const other = this.support.find(duty.targetId);
    if (!other) { this.support.done(ship, `${ship.name} has lost the ship it was with.`); return null; }
    duty.busy = other.dockedAt === null && !other.submerged && ship.dockedAt === null && gap(ship.position, other.position) < touch(ship, other) + reach;
    if (duty.busy) { other.tendedBy = ship.id; return other; }
    if (other.tendedBy === ship.id) other.tendedBy = null;
    return null;
  }

  /** Water on the flames, and pumps for what has come in. It stays with the ship until it is told to do something else. */
  private fight(ship: Ship, duty: ServiceDuty, dt: number): void { this.alongside(ship, duty, 260)?.damage.douse(dt); }

  private mend(ship: Ship, duty: ServiceDuty, dt: number): void {
    const { world } = this;
    const other = this.alongside(ship, duty, 220);
    if (!other) return;
    if (other.foreign) {
      // Somebody else's engine: a minute's work.
      duty.since = (duty.since ?? 0) + dt;
      if (duty.since < 60) return;
      world.politics!.rescued(other);
      delete other.foreign.broken;
      other.damage.systems.find((s) => s.id === 'engine')!.health = 0.9;
      other.tendedBy = null;
      this.support.done(ship, `${ship.name} has mended the engine of ${other.name}.`);
      return;
    }
    const { damage } = other;
    const trade = world.trade!;
    if (!damage.damaged || trade.money <= 0) return;
    const before = damage.repairShare;
    damage.douse(0.4 * dt);
    damage.mend(YARD_SPEED * dt);
    trade.payRunning(YARD_PRICE * world.classOf(other).price * Math.max(0, before - damage.repairShare));
  }

  // ---- A ship on deck -----------------------------------------------------------------

  private carry(ship: Ship, duty: ServiceDuty, dt: number): void {
    const { world } = this;
    const load = this.support.find(duty.targetId);
    if (!load) { this.support.done(ship, `${ship.name} came too late.`); return; }
    if (!load.carried) {
      if (load.dockedAt !== null) { this.support.done(ship, `${load.name} no longer needs ${ship.name}.`); return; }
      if (gap(ship.position, load.position) > touch(ship, load) + 130 || !still(ship) || load.submerged) {
        if (load.duty && load.duty.kind !== 'route' && gap(ship.position, load.position) < 1500) load.duty.paused = true;
        return;
      }
      const at = ship.toDesign(load.position);
      load.carried = { by: ship.id, rise: 0, x: at.x, z: at.z, turn: wrapAngle(load.heading - ship.heading), to: load.destination ?? load.foreign?.bound ?? null };
      load.waypoints = null;
      load.destination = null;
      load.course = null;
      load.tow = null;
      duty.busy = true;
      this.support.news(`${ship.name} sinks its deck to take ${load.name} aboard.`);
      return;
    }
    if (load.carried.by !== ship.id) { this.support.done(ship, `Another ship has ${load.name} aboard.`); return; }
    load.damage.douse(dt);
    load.damage.mend(0.25 * dt);
    if (load.carried.rise < 1 || ship.destination !== null) return;
    if (ship.dockedAt !== null) {
      const port = world.land!.ports[ship.dockedAt]!;
      load.carried = null;
      world.setDown(load, port.id);
      if (load.foreign) world.politics!.rescued(load);
      this.support.done(ship, `${ship.name} has set ${load.name} down in ${port.name}.`);
      return;
    }
    const fits = world.land!.ports.filter((p) => p.maxLength >= Math.max(ship.spec.length, load.spec.length))
      .sort((a, b) => Number(b.id === load.carried!.to) - Number(a.id === load.carried!.to) || gap(a.centre, ship.position) - gap(b.centre, ship.position));
    if (!fits.some((p) => world.sendTo(ship, p.id))) this.support.done(ship, `${ship.name} finds no way home.`);
  }

  /** In place of its own movement: a ship on another's deck goes where that goes. Returns false once it is afloat again. */
  ride(load: Ship, dt: number): boolean {
    const held = load.carried;
    if (!held) return false;
    const by = this.world.ships.find((s) => s.id === held.by && !s.lost && s.duty?.kind === 'service' && s.duty.targetId === load.id);
    if (!by || load.lost) {
      const lost = this.world.ships.find((s) => s.id === held.by);
      if (lost) { lost.ballast = 0; const at = lost.toWorld(vec(0, 0, 0.5 * lost.spec.beam + load.spec.beam)); load.position = vec(at.x, load.centreOfGravity.y, at.z); load.orientation = quatFromHeading(lost.heading); }
      load.carried = null;
      return false;
    }
    held.rise = Math.min(1, held.rise + dt / LIFTING);
    // Down until the deck is deep enough, across, and up again.
    const deep = by.spec.freeboard + load.spec.draft + 1.5;
    by.ballast = deep * (held.rise < 0.5 ? smooth(held.rise / 0.35) : 1 - smooth((held.rise - 0.65) / 0.35));
    const over = smooth((held.rise - 0.3) / 0.35);
    const middle = 0.5 * (DECK[0] + DECK[1]) * by.spec.length;
    // While the deck is under water the ship floats over it, and after that it stands on it.
    const aside = (1 - over) * held.z;
    const deckAt = by.toWorld(vec(middle, by.spec.freeboard, 0)).y;
    const y = Math.max(0, deckAt + load.spec.draft);
    const at = by.toWorld(vec(held.x + (middle - held.x) * over, 0, aside));
    load.prevPosition = load.position;
    load.prevOrientation = load.orientation;
    load.orientation = over >= 1 ? by.orientation : quatFromHeading(by.heading + (1 - over) * held.turn);
    const shift = load.toWorld(vec(0, 0, 0));
    load.position = vec(at.x + load.position.x - shift.x, y + load.position.y - shift.y, at.z + load.position.z - shift.z);
    load.velocity = vec();
    load.angularVelocity = vec();
    load.throttle = 0;
    load.throttleOrder = 0;
    load.aground = false;
    return true;
  }

  // ---- Steering ------------------------------------------------------------------------

  /** Returns true if it took the helm. */
  steer(ship: Ship, duty: ServiceDuty, dt: number): boolean {
    const { captain } = this.world;
    const { work } = ship.spec;
    if (ship.destination !== null) return false;
    if (work === 'fish') {
      if (ship.dockedAt !== null) return true;
      const ground = this.grounds[index(GROUND, duty.targetId)];
      if (!ground) return false;
      if (gap(ship.position, ground) > 1300) { captain.keepStation(ship, ground, null, dt); return true; }
      // Slowly round the ground with the net out.
      const a = Math.atan2(ship.position.z - ground.z, ship.position.x - ground.x) + 0.6;
      const goal = { x: ground.x + 450 * Math.cos(a), z: ground.z + 450 * Math.sin(a) };
      ship.course = null;
      if (this.world.standOff(ship)) return true;
      this.world.steerTowards(ship, goal, this.world.avoidance(ship));
      ship.throttleOrder = 2.6 / ship.spec.maxSpeed;
      return true;
    }
    if (ship.dockedAt !== null) { if (work !== 'carry' || !duty.busy) this.cast(ship, duty); return true; }
    if (work === 'survey' || work === 'dredge') {
      const port = this.world.land!.ports[index(HARBOUR, duty.targetId)];
      const goal = work === 'survey' ? this.areas[index(AREA, duty.targetId)] : port && this.offing(port);
      if (!goal) return false;
      captain.keepStation(ship, goal, null, dt);
      this.support.turnFirst(ship, goal);
      return true;
    }
    const other = this.support.find(duty.targetId);
    if (!other) return false;
    if (other.carried) { ship.throttleOrder = clamp(-0.3 * ship.speed, -0.4, 0); ship.rudderOrder = 0; return true; }
    this.support.alongside(ship, other, dt, work === 'carry' ? 60 : 90);
    return true;
  }
}
