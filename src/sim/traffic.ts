import { bulkIn, shipClass } from './catalog';
import { GOODS, goodIndex } from './market';
import type { Ship } from './ship';
import { armed } from './shipSpec';
import type { Lot } from './trade';
import type { World } from './world';

/** Who someone else's ship belongs to, and what it is up to. The player's ships have none. */
export interface Foreign {
  company: string;
  role: 'merchant' | 'escort' | 'navy';
  cargo: Lot[];
  /** Port it is bound for, remembered while stopped. */
  bound: number | null;
  /** When it leaves port, or gets under way again after being stopped. */
  nextAt: number;
  /** A merchant gives in when fear reaches courage. */
  courage: number;
  fear: number;
  /** Fear caused by threats alone; words only go so far. */
  threats: number;
  surrendered: boolean;
  /** Has already paid up on this voyage. */
  robbed: boolean;
  /** Player's ship it is fighting. */
  prey: number | null;
  /** Leaving for good at the next port. */
  retiring: boolean;
  /** Shells left in the magazines. Only the navy counts them. */
  shells?: number;
}

export interface TrafficState { enabled: boolean; nextAt: number }

export const COMPANIES = ['Northern Line', 'Calder Shipping', 'Sable & Sons', 'Blue Anchor'];
const NAMES = [
  'Albatross', 'Bering Star', 'Cormorant', 'Dunlin', 'Evening Tide', 'Fulmar', 'Grey Heron', 'Halcyon', 'Isbrook',
  'Juniper', 'Kestrel Bay', 'Lapwing', 'Meridian', 'Nordic Rose', 'Osprey', 'Petrel', 'Quillon', 'Redshank',
  'Solway', 'Turnstone', 'Ursa', 'Velden', 'Whimbrel', 'Yarrow',
];
const MERCHANTS = 8;
const CLASSES = ['coaster', 'coaster', 'feeder', 'feeder', 'freighter', 'freighter', 'bulk', 'reefer', 'tanker', 'carcarrier', 'gas', 'container', 'supertanker', 'giant'];
/** What sails with the most valuable ships. Others make do with a patrol ship. */
const GUARDS: Record<string, string> = { giant: 'frigate', container: 'frigate', supertanker: 'corvette', gas: 'corvette' };
const SPAWN_EVERY = 90;

export const cargoValue = (cargo: readonly Lot[]): number =>
  cargo.reduce((a, l) => a + l.tonnes * GOODS[l.good]!.base, 0);

/** About what one kind of goods aboard a merchant is worth. */
const LOT_VALUE = 1_200_000;

/** Other companies' ships, going about their business between the same ports. */
export class Traffic {
  enabled = false;
  private nextAt = 0;

  constructor(private readonly world: World) {}

  save(): TrafficState { return { enabled: this.enabled, nextAt: this.nextAt }; }
  restore(s: TrafficState): void { this.enabled = s.enabled; this.nextAt = s.nextAt; }

  merchants(): Ship[] { return this.world.ships.filter((s) => s.foreign?.role === 'merchant' && !s.lost); }

  /** Fill the sea lanes at once, as if ships had been sailing all along. */
  populate(): void {
    this.enabled = true;
    while (this.merchants().length < MERCHANTS) {
      const ship = this.launch();
      this.load(ship);
      this.depart(ship);
      if (!ship.waypoints) continue;
      // Put it part of the way along its passage.
      const { rng } = this.world;
      const path = [{ x: ship.position.x, z: ship.position.z }, ...ship.waypoints];
      const leg = Math.floor(rng.range(0.5, 0.99) * (path.length - 1));
      const [a, b] = [path[leg]!, path[leg + 1]!];
      const f = rng.range(0.1, 0.7);
      this.world.place(ship, a.x + (b.x - a.x) * f, a.z + (b.z - a.z) * f, b);
      ship.waypointIndex = leg;
      for (const e of this.escortsOf(ship)) this.world.place(e, ship.position.x + 300, ship.position.z + 300, b);
    }
  }

  private escortsOf(ship: Ship): Ship[] {
    return this.world.ships.filter((s) => s.foreign?.role === 'escort' && s.duty?.kind === 'escort' && s.duty.target.id === ship.id);
  }

  private pick<T>(from: readonly T[]): T { return from[Math.floor(this.world.rng.next() * from.length)]!; }

  private launch(): Ship {
    const { world } = this;
    const type = shipClass(this.pick(CLASSES));
    const ports = world.land!.ports.filter((p) => p.maxLength >= type.spec.length
      && p.makes.some((g) => !type.refuses.includes(g)));
    const port = this.pick(ports);
    const ship = world.berthNew(type.spec, port.id);
    const taken = world.ships.map((s) => s.name);
    ship.name = this.pick(NAMES.filter((n) => !taken.includes(n)));
    ship.foreign = {
      company: this.pick(COMPANIES), role: 'merchant', cargo: [], bound: null, nextAt: world.time + world.rng.range(10, 120),
      courage: world.rng.range(0.4, 1.5), fear: 0, threats: 0, surrendered: false, robbed: false, prey: null, retiring: false,
    };
    // Valuable ships often have company.
    const chance = { giant: 0.8, container: 0.6, supertanker: 0.6, gas: 0.5, tanker: 0.35, carcarrier: 0.35, freighter: 0.15 }[type.id] ?? 0;
    if (world.rng.next() < chance) {
      const guard = world.berthNew(shipClass(GUARDS[type.id] ?? 'patrol').spec, port.id);
      guard.name = `${ship.name}'s escort`;
      guard.foreign = { ...ship.foreign, role: 'escort', cargo: [], courage: 9 };
      guard.duty = { kind: 'escort', target: { kind: 'ship', id: ship.id }, guarding: ship.id, paused: false };
    }
    return ship;
  }

  /** Goods this port makes, and the best port to take them to. */
  private load(ship: Ship): void {
    const { world } = this;
    const type = world.classOf(ship);
    const from = ship.dockedAt!;
    const options = world.land!.ports.filter((p) => p.id !== from && p.maxLength >= ship.spec.length);
    const makes = world.land!.ports[from]!.makes.filter((g) => !type.refuses.includes(g));
    const wanted = options.filter((p) => p.needs.some((g) => makes.includes(g)));
    // With nothing to load here, go to where there is.
    const source = options.filter((p) => p.makes.some((g) => !type.refuses.includes(g)));
    const to = this.pick(wanted.length ? wanted : makes.length || !source.length ? options : source);
    const needs = to.needs;
    let space = type.capacity;
    const f = ship.foreign!;
    f.cargo = [];
    f.robbed = false;
    for (const id of [...makes].sort((a, b) => Number(needs.includes(b)) - Number(needs.includes(a)))) {
      const good = goodIndex(id);
      const { base } = GOODS[good]!;
      const bulk = bulkIn(type, good);
      const tonnes = Math.floor(Math.min(space / bulk, (LOT_VALUE * world.rng.range(0.6, 1.4)) / base));
      if (tonnes > 0) { f.cargo.push({ good, tonnes, paid: 0 }); space -= tonnes * bulk; }
    }
    f.bound = to.id;
  }

  private depart(ship: Ship): void { this.world.sendTo(ship, ship.foreign!.bound!); }

  /** Twice a second. */
  step(): void {
    if (!this.enabled) return;
    const { world } = this;
    const { time } = world;
    if (time >= this.nextAt) {
      this.nextAt = time + SPAWN_EVERY;
      if (this.merchants().length < MERCHANTS) this.launch();
    }
    for (const ship of world.ships.filter((s) => s.foreign && !s.lost)) {
      const f = ship.foreign!;
      if (f.retiring) { this.retire(ship); continue; }
      if (f.role === 'escort' && f.prey === null && !world.ships.some((s) => s.id === (ship.duty?.kind === 'escort' ? ship.duty.target.id : -1) && s.foreign && !s.lost)) {
        f.retiring = true;
        ship.duty = null;
      }
      if (f.role === 'merchant') this.trade(ship);
    }
  }

  private trade(ship: Ship): void {
    const f = ship.foreign!;
    const { time } = this.world;
    if (f.surrendered) {
      ship.throttleOrder = Math.max(-0.4, Math.min(0, -0.3 * ship.speed));
      ship.rudderOrder = 0;
      if (this.world.mine.some((s) => armed(s.spec) && !s.submerged && !s.lost
        && Math.hypot(s.position.x - ship.position.x, s.position.z - ship.position.z) < 4000)) f.nextAt = time + 90;
      if (time < f.nextAt) return;
      f.surrendered = false;
      f.fear = 0;
      f.threats = 0;
      this.depart(ship);
      return;
    }
    if (ship.dockedAt === null) {
      if (ship.destination === null && f.bound !== null) this.depart(ship);
      return;
    }
    if (f.bound === ship.dockedAt) { // just arrived
      this.world.navy!.tax(f.cargo);
      this.world.estate!.dues(ship);
      f.cargo = [];
      f.bound = null;
      f.fear = 0;
      f.threats = 0;
      f.nextAt = time + this.world.rng.range(60, 200);
    }
    if (time < f.nextAt || !this.world.fairwayClear(ship)) return;
    ship.damage.repairAll();
    for (const e of this.escortsOf(ship)) e.damage.repairAll();
    this.load(ship);
    this.depart(ship);
  }

  /** Sail to the nearest port and leave the game there. */
  private retire(ship: Ship): void {
    if (ship.dockedAt !== null) {
      if (ship.foreign!.role === 'navy') this.world.navy!.takeIn(ship);
      this.world.removeShip(ship);
      return;
    }
    if (ship.destination !== null) return;
    const ports = this.world.land!.ports.filter((p) => p.maxLength >= ship.spec.length);
    const away = (p: { centre: { x: number; z: number } }): number => Math.hypot(p.centre.x - ship.position.x, p.centre.z - ship.position.z);
    this.world.sendTo(ship, ports.reduce((a, b) => (away(b) < away(a) ? b : a)).id);
  }
}
