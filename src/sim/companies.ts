import { SHIP_CLASSES, bulkIn, shipClass, type ShipClass } from './catalog';
import { PLANTS, PLANT_KINDS, type PlantKind } from './estate';
import { GOODS } from './market';
import { clamp } from './math';
import { STORE_PRICE } from './ordnance';
import type { Ship } from './ship';
import type { StoreKind } from './shipSpec';
import { YOU } from './politics';
import { MAX_FLEET, moneyText, type Result } from './trade';
import type { World } from './world';

/** Where a company's money comes from and goes to. */
export type Entry = 'cargo' | 'property' | 'dues' | 'crew' | 'fuel' | 'repairs' | 'duty' | 'robbery' | 'dividendsIn'
  | 'ships' | 'building' | 'shares' | 'dividends' | 'politics';
/** Everyday business. The rest is buying, selling and sharing out what the business made. */
const BUSINESS: readonly Entry[] = ['cargo', 'property', 'dues', 'crew', 'fuel', 'repairs', 'duty', 'robbery', 'dividendsIn', 'politics'];
export type Books = Record<Entry, number>;
const emptyBooks = (): Books => ({
  cargo: 0, property: 0, dues: 0, crew: 0, fuel: 0, repairs: 0, duty: 0, robbery: 0, dividendsIn: 0, ships: 0, building: 0, shares: 0, dividends: 0, politics: 0,
});

export type Policy = 'ships' | 'property' | 'payout';
export const POLICIES: readonly Policy[] = ['ships', 'property', 'payout'];

export type Character = 'careful' | 'builder' | 'bold' | 'rival';
interface Manner {
  text: string;
  policy: Policy;
  /** Ships it likes, smallest first. */
  likes: string[];
  /** Most cargo ships, factories and harbours it will own. */
  fleet: number;
  plants: number;
  harbours: number;
  /** Money kept back for each ship before anything is bought. */
  caution: number;
  /** Chance that a valuable ship gets an escort. */
  guards: number;
  /** How much cargo it dares to put in one ship, against the usual. */
  daring: number;
  /** Buys into other companies. */
  invests: boolean;
}
export const MANNERS: Readonly<Record<Character, Manner>> = {
  careful: { text: 'Careful. Keeps money in hand and guards its ships.', policy: 'payout', likes: ['sailer', 'feeder', 'freighter', 'shortsea', 'bulk', 'ferry', 'tanker', 'container', 'cruise'], fleet: 3, plants: 2, harbours: 1, caution: 700_000, guards: 0.9, daring: 0.9, invests: false },
  builder: { text: 'Puts its profit into factories and harbours.', policy: 'property', likes: ['freighter', 'timber', 'bulk', 'heavylift', 'chemical', 'fueltanker', 'ore', 'supertanker'], fleet: 3, plants: 6, harbours: 2, caution: 400_000, guards: 0.4, daring: 1, invests: false },
  bold: { text: 'Takes risks. Large ships, large cargoes and little in reserve.', policy: 'ships', likes: ['freighter', 'chemical', 'gas', 'container', 'giantgas', 'giant', 'nuclear', 'liner'], fleet: 3, plants: 1, harbours: 0, caution: 100_000, guards: 0.3, daring: 1.5, invests: true },
  rival: { text: 'Fights on price. Always sails where prices are best.', policy: 'ships', likes: ['coaster', 'feeder', 'courier', 'shortsea', 'livestock', 'reefer', 'fastferry', 'carcarrier', 'container'], fleet: 4, plants: 2, harbours: 1, caution: 300_000, guards: 0.5, daring: 1, invests: true },
};

/** Every kind of ship a company may be told to order. */
export const TYPES_FOR_COMPANIES: readonly string[] = SHIP_CLASSES.filter((c) => c.capacity > 0 && c.group === 'cargo' || c.cabins).map((c) => c.id);

export const SHARES = 1000;
/** What a holding brings. */
export const DISCOUNT_AT = 100;
export const VOTE_AT = 250;
export const CONTROL_AT = 501;

export interface Company {
  name: string;
  character: Character;
  /** Number of its hull colour. */
  paint: number;
  money: number;
  opening: number;
  /** Everything since it was founded. Opening money plus all of this is what it has. */
  books: Books;
  /** The books an hour ago, and what came of the last full hour. */
  mark: Books;
  lastHour: Books | null;
  /** Profit an hour, averaged, and the figure it is worked out from. */
  rate: number;
  earned: number;
  /** Shares held by the player and by other companies. The public has the rest. */
  mine: number;
  holders: Record<string, number>;
  /** How far buying and selling have pushed the price from what the company is worth. */
  push: number;
  /** Price of a share every few minutes, oldest first. */
  history: number[];
  /** What the player has voted for or ordered. */
  wish: Policy | null;
  policy: Policy;
  orders: { classId: string; portId: number; readyAt: number }[];
  /** Times of the next board meeting and the next dividend. */
  boardAt: number;
  hourAt: number;
}

/** Something a bankrupt company left behind. */
export type AuctionLot = { id: number; price: number; until: number; name: string } & (
  | { what: 'ship'; shipId: number }
  | { what: 'plant'; plantId: number }
  | { what: 'harbour'; portId: number });

export interface CompaniesState { list: Company[]; lots: AuctionLot[]; refoundAt: number[] }

const FOUNDERS: [string, Character, number][] = [['Northern Line', 'careful', 0], ['Calder Shipping', 'builder', 3], ['Sable & Sons', 'bold', 9], ['Blue Anchor', 'rival', 1]];
const NEWCOMERS = ['Gannet Lines', 'Crown & Anchor', 'Farrow Brothers', 'Meridian Freight', 'Tern Shipping', 'Harbour Star', 'Oakhaven Line', 'Silverfin', 'Westering Company', 'Longshore Trading'];
/** Hull colours a new company may choose from. */
const COLOURS = [0, 1, 2, 3, 4, 5, 6, 10];
/** The pattern on the ships of a company with this colour. */
export const liveryOf = (paint: number): number => (paint * 5 + 2) % 6;
const NUMBER = 4;
const CAPITAL = 3_000_000;
/** Wages and upkeep for an hour, as a share of the price. */
const SHIP_UPKEEP = 0.06;
const PLANT_UPKEEP = 0.03;
const HOUR = 3600;
const BOARD_EVERY = 600;
const HISTORY_EVERY = 300;
const HISTORY_LENGTH = 73; // six hours
const AVERAGE_OVER = 2; // hours of business that count towards the average profit
/** A share is worth its part of what the company owns, and of this many hours of profit. */
const HOURS_OF_PROFIT = 2;
const SECOND_HAND = 0.9;
/** Buying every share raises the price by a factor of e to the power of this. */
const DEPTH = 0.5;
/** Half the gap between what a share costs and what it brings. */
const HALF_SPREAD = 0.03;
const SETTLING = 1200; // seconds for a pushed price to come back
const LEAST_PRICE = 500;
const PAYOUT: Record<Policy, number> = { ships: 0.3, property: 0.3, payout: 0.8 };
/** One company owns no more than this of another. */
const MOST_INVESTED = 200;
const PARCEL = 50;
const AUCTION_TIME = 900;
const REFOUND_AFTER = 900;
/** What sails with the most valuable ships. Others make do with a patrol ship. */
const GUARDS: Record<string, string> = { giant: 'frigate', container: 'frigate', supertanker: 'corvette', gas: 'corvette', giantgas: 'frigate', nuclear: 'frigate', cruise: 'frigate', liner: 'frigate', ore: 'corvette' };
const WORTH_GUARDING = 900_000;

const ok = (message: string): Result => ({ ok: true, message });
const fail = (message: string): Result => ({ ok: false, message });
const copy = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const sum = (books: Books, which: readonly Entry[]): number => which.reduce((a, e) => a + books[e], 0);

/**
 * The other shipping companies as real businesses. Nothing they have comes from nowhere: cargo is bought and sold on
 * the same markets as the player's, and ships, fuel, crews, duty and factories are paid for.
 */
export class Companies {
  list: Company[] = [];
  lots: AuctionLot[] = [];
  /** When companies that have gone are replaced. */
  private refoundAt: number[] = [];

  constructor(private readonly world: World) {}

  save(): CompaniesState { return copy({ list: this.list, lots: this.lots, refoundAt: this.refoundAt }); }
  restore(s: CompaniesState): void {
    const c = copy(s);
    // Older games have no politics in their books.
    for (const x of c.list) for (const b of [x.books, x.mark, x.lastHour]) if (b) b.politics ??= 0;
    this.list = c.list;
    this.lots = c.lots;
    this.refoundAt = c.refoundAt;
  }

  find(name: string): Company | undefined { return this.list.find((c) => c.name === name); }
  private news(message: string): void { this.world.politics!.note(message, { tell: true }); }

  // ---- What a company has ------------------------------------------------------------

  ships(c: Company): Ship[] { return this.world.ships.filter((s) => s.foreign?.company === c.name && !s.lost); }
  merchants(c: Company): Ship[] { return this.ships(c).filter((s) => s.foreign!.role === 'merchant'); }
  plants(c: Company) { return this.world.estate!.plants.filter((p) => p.owner === c.name); }
  harbours(c: Company): number[] { return this.world.estate!.harboursOf(c.name); }
  private owns(c: Company, kind: PlantKind, portId?: number): boolean {
    return this.plants(c).some((p) => p.kind === kind && (portId === undefined || p.portId === portId));
  }
  /** What the cargo aboard its ships cost. */
  private afloat(c: Company): number {
    return this.merchants(c).reduce((a, s) => a + s.foreign!.cargo.reduce((b, l) => b + l.paid, 0), 0);
  }

  /** What everything it has would be worth to someone carrying on the business, apart from its shares in others. */
  private assets(c: Company): number {
    const { world } = this;
    let total = c.money + this.afloat(c);
    for (const s of this.ships(c)) {
      total += SECOND_HAND * world.classOf(s).price * Math.max(0.2, 1 - 2 * s.damage.repairShare);
      total += 0.5 * (s.foreign!.hopes ?? 0);
    }
    for (const o of c.orders) total += shipClass(o.classId).price;
    for (const p of this.plants(c)) total += SECOND_HAND * PLANTS[p.kind].price;
    for (const p of world.estate!.projects) if (p.owner === c.name && p.what === 'plant') total += SECOND_HAND * PLANTS[p.kind].price;
    for (const id of this.harbours(c)) total += SECOND_HAND * world.estate!.harbourPrice(world.land!.ports[id]!);
    return total;
  }

  /** What the whole company is worth, before buyers and sellers push the price about. */
  value(c: Company, deep = 0): number {
    let held = 0;
    // Companies own parts of each other. Each step counts for less, so three are enough.
    if (deep < 3) for (const other of this.list) { const n = other.holders[c.name]; if (n) held += (SECOND_HAND * n * this.value(other, deep + 1)) / SHARES; }
    return Math.max(LEAST_PRICE * SHARES, this.assets(c) + held + HOURS_OF_PROFIT * c.rate);
  }
  /** Price of one share, between what it costs and what it brings. */
  price(c: Company): number { return (this.value(c) / SHARES) * Math.exp(c.push); }

  /** Profit an hour, averaged over the last few. */
  profit(c: Company): number { return c.rate; }

  // ---- Money ---------------------------------------------------------------------------

  /** Positive is money coming in. Every dollar a company gets or spends goes through here. */
  enter(c: Company, what: Entry, amount: number): void { c.money += amount; c.books[what] += amount; }
  /** The same by name, for a company that may be gone. */
  charge(name: string, what: Entry, cost: number): void { const c = this.find(name); if (c) this.enter(c, what, -cost); }

  burn(ship: Ship, cost: number): void {
    const c = this.find(ship.foreign!.company);
    if (c && !this.owns(c, 'oilfield')) this.enter(c, 'fuel', -cost);
  }
  shoot(ship: Ship, cost: number): void {
    const c = this.find(ship.foreign!.company);
    if (c && !this.owns(c, 'munitions')) this.enter(c, 'repairs', -cost);
  }

  /** Mend and load a ship in port, and pay for it. */
  refit(ship: Ship): void {
    const c = this.find(ship.foreign!.company);
    if (!c) return;
    const { world } = this;
    if (ship.damage.damaged) {
      const cost = this.owns(c, 'shipyard', ship.dockedAt!) ? 0 : world.trade!.repairCost(world.classOf(ship), ship.damage.repairShare);
      this.enter(c, 'repairs', -cost);
      ship.damage.repairAll();
    }
    if (!ship.stores) return;
    for (const kind of Object.keys(ship.spec.stores!) as StoreKind[]) {
      while (ship.stores[kind] < ship.spec.stores![kind] && (c.money > STORE_PRICE[kind] || this.owns(c, 'munitions'))) {
        ship.stores[kind]++;
        this.shoot(ship, STORE_PRICE[kind]);
      }
    }
  }

  // ---- Shares ------------------------------------------------------------------------------

  /** Shares the public has. */
  loose(c: Company): number { return SHARES - c.mine - Object.values(c.holders).reduce((a, n) => a + n, 0); }
  controls(c: Company): boolean { return c.mine >= CONTROL_AT; }

  /** Each share bought costs a little more than the one before. */
  costOf(c: Company, n: number): number {
    return Math.ceil((1 + HALF_SPREAD) * (this.value(c) / DEPTH) * (Math.exp(c.push + (DEPTH * n) / SHARES) - Math.exp(c.push)));
  }
  worthOf(c: Company, n: number): number {
    return Math.floor((1 - HALF_SPREAD) * (this.value(c) / DEPTH) * (Math.exp(c.push) - Math.exp(c.push - (DEPTH * n) / SHARES)));
  }

  buyShares(name: string, n: number): Result {
    const c = this.find(name);
    const { trade } = this.world;
    if (!c) return fail('That company is gone.');
    if (!Number.isInteger(n) || n <= 0) return fail('Choose how many to buy.');
    if (n > SHARES - c.mine) return fail('There are not that many left.');
    const cost = this.costOf(c, n);
    if (cost > trade!.money) return fail('You cannot afford that many.');
    trade!.money -= cost;
    // The public sells first, then other companies, which get the money.
    let wanted = n - Math.min(n, this.loose(c));
    for (const other of this.list) {
      const from = Math.min(wanted, c.holders[other.name] ?? 0);
      if (from <= 0) continue;
      wanted -= from;
      c.holders[other.name]! -= from;
      if (c.holders[other.name] === 0) delete c.holders[other.name];
      this.enter(other, 'shares', (cost * from) / n);
    }
    const before = c.mine;
    c.mine += n;
    c.push += (DEPTH * n) / SHARES;
    this.world.politics!.bought(c, before);
    const gained = before < CONTROL_AT && c.mine >= CONTROL_AT ? ` You control ${c.name} now.`
      : before < VOTE_AT && c.mine >= VOTE_AT ? ' You have a vote on what it does.' : '';
    return ok(`Bought ${n} shares for ${moneyText(cost)}.${gained}`);
  }

  sellShares(name: string, n: number): Result {
    const c = this.find(name);
    if (!c) return fail('That company is gone.');
    if (!Number.isInteger(n) || n <= 0) return fail('Choose how many to sell.');
    if (n > c.mine) return fail('You do not have that many.');
    const worth = this.worthOf(c, n);
    this.world.trade!.money += worth;
    c.mine -= n;
    c.push -= (DEPTH * n) / SHARES;
    if (c.mine < VOTE_AT) c.wish = null;
    return ok(`Sold ${n} shares for ${moneyText(worth)}.`);
  }

  /** Cheaper ships and repairs in harbours of a company you own a good part of. */
  discount(portId: number): number {
    const c = this.find(this.world.estate!.harbourOwner(portId) ?? '');
    return c && c.mine >= DISCOUNT_AT ? 0.9 : 1;
  }
  /** The part of the normal harbour dues the player pays there. */
  duesShare(portId: number): number {
    const c = this.find(this.world.estate!.harbourOwner(portId) ?? '');
    return !c || this.controls(c) ? 0 : (c.mine >= DISCOUNT_AT ? 0.9 : 1) * this.world.politics!.dues(YOU, c.name);
  }

  // ---- Having a say -------------------------------------------------------------------------

  vote(name: string, policy: Policy | null): Result {
    const c = this.find(name);
    if (!c || c.mine < VOTE_AT) return fail('You need a quarter of the shares to vote.');
    c.wish = policy;
    if (this.controls(c)) { c.policy = policy ?? MANNERS[c.character].policy; return ok(`${c.name} does as you say.`); }
    return ok('Your vote counts at the next board meeting.');
  }
  private mayRun(c: Company | undefined): string | null { return !c ? 'That company is gone.' : this.controls(c) ? null : 'You need more than half of the shares.'; }

  /** Ships it could order with the money it has, biggest yard first. */
  orderFor(name: string, classId: string): Result {
    const c = this.find(name);
    const problem = this.mayRun(c);
    if (problem) return fail(problem);
    const type = shipClass(classId);
    if (this.merchants(c!).length + c!.orders.length >= MANNERS[c!.character].fleet) return fail(`${name} has as many ships as it can manage.`);
    if (type.price > c!.money) return fail(`${name} cannot afford that.`);
    this.order(c!, type);
    return ok(`${name} has ordered a ${type.spec.name.toLowerCase()}.`);
  }
  sellFor(name: string, shipId: number): Result {
    const c = this.find(name);
    const problem = this.mayRun(c);
    if (problem) return fail(problem);
    const ship = this.ships(c!).find((s) => s.id === shipId);
    if (!ship) return fail('That ship is gone.');
    ship.foreign!.leaving = !ship.foreign!.leaving;
    return ok(ship.foreign!.leaving ? `${ship.name} will be sold when it reaches port.` : `${ship.name} will be kept.`);
  }
  buildFor(name: string, portId: number, kind: PlantKind): Result {
    const c = this.find(name);
    const problem = this.mayRun(c);
    if (problem) return fail(problem);
    if (PLANTS[kind].price > c!.money) return fail(`${name} cannot afford that.`);
    return this.build(c!, portId, kind);
  }
  /** Put one of its ships on one of the player's routes, or null to let it choose. */
  routeFor(name: string, shipId: number, routeId: number | null): Result {
    const c = this.find(name);
    const problem = this.mayRun(c);
    if (problem) return fail(problem);
    const ship = this.merchants(c!).find((s) => s.id === shipId);
    const route = routeId === null ? null : this.world.fleet!.route(routeId);
    if (!ship) return fail('That ship is gone.');
    if (route === undefined) return fail('That route is gone.');
    const narrow = route?.stops.find((s) => this.world.land!.ports[s.portId]!.maxLength < ship.spec.length);
    if (narrow) return fail(`${ship.name} is too long for ${this.world.land!.ports[narrow.portId]!.name}.`);
    ship.foreign!.route = route ? { id: route.id, stop: 0 } : null;
    return ok(route ? `${ship.name} will sail ${route.name} after this voyage.` : `${ship.name} finds its own work.`);
  }

  /** With every share in hand: its ships, property and money become the player's. */
  merge(name: string): Result {
    const c = this.find(name);
    if (!c) return fail('That company is gone.');
    if (c.mine < SHARES) return fail('You need every share for that.');
    const { world } = this;
    const trade = world.trade!;
    if (trade.money + c.money < 0) return fail(`${name} owes ${moneyText(-c.money)}, and you do not have that much.`);
    let sold = 0;
    for (const ship of this.ships(c).sort((a, b) => world.classOf(b).price - world.classOf(a).price)) {
      if (world.mine.length + trade.orders.length >= MAX_FLEET) {
        sold++;
        trade.money += trade.resale(world.classOf(ship), ship.damage.repairShare) + ship.foreign!.cargo.reduce((a, l) => a + l.paid, 0);
        world.removeShip(ship);
        continue;
      }
      const lots = ship.foreign!.cargo;
      ship.foreign = null;
      if (ship.duty?.kind !== 'escort') ship.duty = null;
      if (world.classOf(ship).capacity) trade.stow(ship.id, lots);
    }
    // An escort whose charge was sold has nobody to look after.
    for (const s of world.mine) if (s.duty?.kind === 'escort' && s.duty.target.kind === 'ship' && !world.ships.some((t) => t.id === (s.duty as { target: { id: number } }).target.id)) s.duty = null;
    trade.money += c.money + c.orders.reduce((a, o) => a + shipClass(o.classId).price, 0);
    world.estate!.handOver(c.name, 'player');
    for (const other of this.list) { other.mine += other.holders[c.name] ?? 0; delete other.holders[c.name]; }
    this.remove(c);
    return ok(`${name} is part of your own business now.${sold ? ` ${sold === 1 ? 'One ship was' : `${sold} ships were`} sold, because your fleet is full.` : ''}`);
  }

  private remove(c: Company): void {
    this.list.splice(this.list.indexOf(c), 1);
    this.world.politics!.forget(c.name);
    this.refoundAt.push(this.world.time + REFOUND_AFTER);
  }

  // ---- Coming and going -------------------------------------------------------------------------

  private create(name: string, character: Character, paint: number, money = CAPITAL): Company {
    const c: Company = {
      name, character, paint, money, opening: money, books: emptyBooks(), mark: emptyBooks(), lastHour: null, rate: 1_000_000, earned: 0, mine: 0, holders: {}, push: 0,
      history: [], wish: null, policy: MANNERS[character].policy, orders: [],
      boardAt: this.world.time + BOARD_EVERY * (0.3 + 0.7 * this.world.rng.next()), hourAt: this.world.time + HOUR,
    };
    this.list.push(c);
    return c;
  }

  /** The four the game begins with, and what they own. Their ships come from the traffic, or sail already in an older game. */
  found(): void {
    for (const [name, character, paint] of FOUNDERS) this.create(name, character, paint);
    const { estate, land } = this.world;
    const plant = (kind: PlantKind, c: Company): void => { const p = estate!.plants.find((q) => q.kind === kind && !q.mine && !q.owner); if (p) p.owner = c.name; };
    plant('farm', this.list[0]!);
    plant('steelworks', this.list[1]!);
    plant('mine', this.list[1]!);
    plant('machineworks', this.list[1]!);
    plant('fishery', this.list[3]!);
    const harbour = (portId: number, c: Company): void => { if (land!.ports[portId] && !estate!.ownsHarbour(portId)) estate!.giveHarbour(portId, c.name); };
    harbour(5, this.list[0]!);
    harbour(1, this.list[1]!);
  }
  /** Ships of an older game, or a new company's first ones, sail under its colours. */
  adopt(): void {
    for (const c of this.list) {
      for (const s of this.merchants(c)) {
        s.paint = c.paint;
        s.livery = liveryOf(c.paint);
        for (const l of s.foreign!.cargo) if (!l.paid) l.paid = Math.round(0.8 * l.tonnes * GOODS[l.good]!.base);
      }
      c.earned = this.afloat(c);
    }
  }
  /** Two ships each to begin with, and perhaps an escort. */
  firstFleet(c: Company): string[] {
    const { likes } = MANNERS[c.character];
    const first = Math.floor(this.world.rng.next() * likes.length);
    return [likes[first]!, likes[(first + 1 + Math.floor(this.world.rng.next() * (likes.length - 1))) % likes.length]!];
  }
  guardFor(type: ShipClass): string { return GUARDS[type.id] ?? 'patrol'; }
  wantsGuard(c: Company, type: ShipClass): boolean { return type.price >= WORTH_GUARDING && this.world.rng.next() < MANNERS[c.character].guards; }

  private refound(): void {
    const { rng } = this.world;
    const names = NEWCOMERS.filter((n) => !this.find(n) && !this.world.ships.some((s) => s.foreign?.company === n));
    const name = names[Math.floor(rng.next() * names.length)];
    if (!name) return;
    const gone = (Object.keys(MANNERS) as Character[]).filter((k) => !this.list.some((c) => c.character === k));
    const colours = COLOURS.filter((n) => !this.list.some((c) => c.paint === n));
    const c = this.create(name, gone[Math.floor(rng.next() * gone.length)] ?? 'careful', colours[Math.floor(rng.next() * colours.length)]!);
    for (const classId of this.firstFleet(c)) this.world.traffic!.launch(c, classId);
    c.earned = this.afloat(c);
    this.news(`A new company has been founded: ${name}.`);
  }

  /** Nothing left to pay with: everything is sold off. */
  private fold(c: Company): void {
    const { world } = this;
    const until = world.time + AUCTION_TIME;
    const lot = (price: number, name: string) => ({ id: world.takeId(), price: Math.round(price / 1000) * 1000, until, name });
    for (const s of this.ships(c)) {
      const type = world.classOf(s);
      s.foreign!.company = 'For sale';
      if (s.foreign!.role === 'escort') { s.foreign!.retiring = true; s.duty = null; continue; }
      this.lots.push({ ...lot(0.5 * type.price, `${s.name}, a ${type.spec.name.toLowerCase()}`), what: 'ship', shipId: s.id });
    }
    for (const p of this.plants(c)) this.lots.push({ ...lot(0.7 * PLANTS[p.kind].price, `${PLANTS[p.kind].name}, ${world.land!.ports[p.portId]!.name}`), what: 'plant', plantId: p.id });
    for (const id of this.harbours(c)) this.lots.push({ ...lot(0.7 * world.estate!.harbourPrice(world.land!.ports[id]!), `${world.land!.ports[id]!.name} harbour`), what: 'harbour', portId: id });
    world.estate!.handOver(c.name, null);
    for (const other of this.list) delete other.holders[c.name];
    this.remove(c);
    this.news(`${c.name} is bankrupt.${c.mine ? ` Your ${c.mine} shares are worth nothing.` : ''} What it owned is for sale under Companies on the fleet map.`);
  }

  /** A lot is off the list once somebody has bought it elsewhere or it has sunk. */
  private stands(l: AuctionLot): boolean {
    const { estate, ships } = this.world;
    if (l.what === 'ship') return ships.some((s) => s.id === l.shipId && s.foreign?.company === 'For sale' && !s.lost);
    if (l.what === 'plant') return estate!.plants.some((p) => p.id === l.plantId && !p.mine && !p.owner);
    return !estate!.ownsHarbour(l.portId) && !estate!.harbourOwner(l.portId);
  }
  bid(lotId: number): Result {
    const l = this.lots.find((x) => x.id === lotId);
    const { trade, estate } = this.world;
    if (!l || !this.stands(l)) return fail('That has been sold already.');
    if (l.price > trade!.money) return fail('You cannot afford that.');
    if (l.what === 'ship') {
      if (this.world.mine.length + trade!.orders.length >= MAX_FLEET) return fail(`Your fleet is limited to ${MAX_FLEET} ships.`);
      const ship = this.world.ship(l.shipId);
      trade!.stow(ship.id, ship.foreign!.cargo.map((c) => ({ ...c, paid: 0 })));
      ship.foreign = null;
    } else if (l.what === 'plant') estate!.plants.find((p) => p.id === l.plantId)!.mine = true;
    else estate!.takeHarbour(l.portId);
    trade!.money -= l.price;
    this.lots.splice(this.lots.indexOf(l), 1);
    return ok(`${l.name} is yours for ${moneyText(l.price)}.`);
  }
  private closeAuction(l: AuctionLot): void {
    const buyers = this.list.filter((c) => c.money - l.price > this.reserve(c)
      && (l.what === 'ship' ? this.merchants(c).length + c.orders.length < MANNERS[c.character].fleet : l.what === 'plant' ? this.plants(c).length < MANNERS[c.character].plants : this.harbours(c).length < MANNERS[c.character].harbours));
    const buyer = buyers.sort((a, b) => b.money - a.money)[0];
    if (!buyer) { if (l.what === 'ship') this.world.ship(l.shipId).foreign!.leaving = true; return; }
    this.enter(buyer, l.what === 'ship' ? 'ships' : 'building', -l.price);
    if (l.what === 'ship') { const s = this.world.ship(l.shipId); s.foreign!.company = buyer.name; s.paint = buyer.paint; s.livery = liveryOf(buyer.paint); }
    else if (l.what === 'plant') this.world.estate!.plants.find((p) => p.id === l.plantId)!.owner = buyer.name;
    else this.world.estate!.giveHarbour(l.portId, buyer.name);
  }

  // ---- Running the business ------------------------------------------------------------------------

  private reserve(c: Company): number { return MANNERS[c.character].caution * Math.max(1, this.merchants(c).length); }

  private order(c: Company, type: ShipClass): void {
    const { land, rng, time } = this.world;
    const yards = land!.ports.filter((p) => p.shipyard && p.maxLength >= type.spec.length);
    const yard = yards[Math.floor(rng.next() * yards.length)]!;
    this.enter(c, 'ships', -type.price);
    c.orders.push({ classId: type.id, portId: yard.id, readyAt: time + type.buildTime });
  }
  private build(c: Company, portId: number, kind: PlantKind): Result {
    const result = this.world.estate!.buildFor(c.name, portId, kind);
    if (result.ok) this.enter(c, 'building', -PLANTS[kind].price);
    return result;
  }

  /** Every ten minutes: put right what is wrong, then spend what can be spared on one thing. */
  private board(c: Company): void {
    const manner = MANNERS[c.character];
    const { world } = this;
    const { rng } = world;
    const fleet = this.merchants(c);
    if (c.money < 0) { this.raise(c); return; }
    // At a quarter of the shares the player's vote carries half the time, and with a majority always.
    c.policy = c.wish && (this.controls(c) || rng.next() < (2 * c.mine) / SHARES) ? c.wish : manner.policy;
    const spare = c.money - this.reserve(c);
    const choices = manner.likes.map(shipClass);
    const pick = (limit: number): ShipClass | undefined => {
      const able = choices.filter((t) => t.price <= limit).sort((a, b) => b.price - a.price);
      return able[rng.next() < 0.6 ? 0 : Math.min(1, able.length - 1)];
    };
    const count = fleet.length + c.orders.length;
    // No ship, no business: then even the last money goes into one.
    if (count === 0) {
      const type = pick(c.money * 0.8) ?? (shipClass('coaster').price * 1.3 < c.money ? shipClass('coaster') : undefined);
      if (type) this.order(c, type); else this.fold(c);
      return;
    }
    if (count < manner.fleet && (c.policy !== 'payout' || count < 2)) {
      const type = pick(spare);
      if (type) { this.order(c, type); return; }
    }
    if (c.policy === 'ships' && !c.orders.length) {
      // A bigger ship in place of the smallest.
      const least = fleet.reduce((a, b) => (world.classOf(b).price < world.classOf(a).price ? b : a));
      const type = pick(spare);
      if (type && type.price > 1.5 * world.classOf(least).price && !least.foreign!.leaving) { least.foreign!.leaving = true; this.order(c, type); return; }
    }
    const open = fleet.find((s) => s.dockedAt !== null && !world.traffic!.guarded(s) && !s.foreign!.leaving && world.classOf(s).price >= WORTH_GUARDING);
    if (open && rng.next() < manner.guards) {
      const type = shipClass(this.guardFor(world.classOf(open)));
      if (type.price * 1.5 < spare) { this.enter(c, 'ships', -type.price); world.traffic!.guard(open, type.id); return; }
    }
    if (c.policy !== 'payout' && this.invest(c, spare)) return;
    if (manner.invests && spare > 1_500_000) this.buyInto(c, spare);
  }

  /** Buys or builds one piece of property. */
  private invest(c: Company, spare: number): boolean {
    const manner = MANNERS[c.character];
    const { estate, land, rng } = this.world;
    const more = c.policy === 'property' ? 1 : 0;
    const building = estate!.projects.filter((p) => p.owner === c.name).length;
    if (this.plants(c).length + building < manner.plants + more) {
      const sale = estate!.plants.filter((p) => !p.mine && !p.owner && p.kind !== 'munitions' && PLANTS[p.kind].price <= spare && !this.lots.some((l) => l.what === 'plant' && l.plantId === p.id));
      if (sale.length) {
        const plant = sale[Math.floor(rng.next() * sale.length)]!;
        plant.owner = c.name;
        this.enter(c, 'building', -PLANTS[plant.kind].price);
        return true;
      }
      // Room is left for the player everywhere.
      const ports = land!.ports.filter((p) => estate!.freePlots(p) >= 2);
      const kinds = PLANT_KINDS.filter((k) => PLANTS[k].makes && PLANTS[k].price <= spare);
      if (ports.length && kinds.length) return this.build(c, ports[Math.floor(rng.next() * ports.length)]!.id, kinds[Math.floor(rng.next() * kinds.length)]!).ok;
    }
    if (this.harbours(c).length < manner.harbours) {
      const port = land!.ports.find((p) => !estate!.ownsHarbour(p.id) && !estate!.harbourOwner(p.id) && estate!.harbourPrice(p) <= spare && !this.lots.some((l) => l.what === 'harbour' && l.portId === p.id));
      if (port) { this.enter(c, 'building', -estate!.harbourPrice(port)); estate!.giveHarbour(port.id, c.name); return true; }
    }
    return false;
  }

  private buyInto(c: Company, spare: number): void {
    const best = this.list.filter((o) => o !== c && this.loose(o) >= PARCEL && (o.holders[c.name] ?? 0) < MOST_INVESTED && o.rate > 0 && this.costOf(o, PARCEL) < 0.6 * spare)
      .sort((a, b) => b.rate / this.price(b) - a.rate / this.price(a))[0];
    if (!best) return;
    this.enter(c, 'shares', -this.costOf(best, PARCEL));
    best.holders[c.name] = (best.holders[c.name] ?? 0) + PARCEL;
    best.push += (DEPTH * PARCEL) / SHARES;
  }

  /** In debt: sell shares in others first, then property, then a ship. */
  private raise(c: Company): void {
    // What is at sea will soon bring money.
    if (c.money + 0.8 * this.afloat(c) > 0) return;
    const others = this.list.reduce((a, o) => a + (o.holders[c.name] ? this.worthOf(o, o.holders[c.name]!) : 0), 0);
    const sold = (price: number): number => this.world.estate!.sellingPrice(price);
    const property = this.plants(c).reduce((a, p) => a + sold(PLANTS[p.kind].price), 0)
      + this.harbours(c).reduce((a, id) => a + sold(this.world.estate!.harbourPrice(this.world.land!.ports[id]!)), 0);
    const hulls = this.merchants(c).reduce((a, s) => a + this.world.trade!.resale(this.world.classOf(s), s.damage.repairShare), 0);
    // Even selling everything would not pay what it owes.
    if (c.money + this.afloat(c) + others + property + hulls < 0) { this.fold(c); return; }
    for (const other of this.list) {
      const n = other.holders[c.name];
      if (!n) continue;
      this.enter(c, 'shares', this.worthOf(other, n));
      other.push -= (DEPTH * n) / SHARES;
      delete other.holders[c.name];
      if (c.money >= 0) return;
    }
    const { estate, land } = this.world;
    for (const p of this.plants(c)) {
      p.owner = null;
      this.enter(c, 'building', estate!.sellingPrice(PLANTS[p.kind].price));
      if (c.money >= 0) return;
    }
    for (const id of this.harbours(c)) {
      estate!.giveHarbour(id, null);
      this.enter(c, 'building', estate!.sellingPrice(estate!.harbourPrice(land!.ports[id]!)));
      if (c.money >= 0) return;
    }
    const ships = this.merchants(c);
    if (ships.length > 1 && !ships.some((s) => s.foreign!.leaving)) ships.reduce((a, b) => (this.world.classOf(b).price < this.world.classOf(a).price ? b : a)).foreign!.leaving = true;
    if (!ships.length) this.fold(c);
  }

  /** A ship of its own, tied up in port, sold to the yards. */
  sell(ship: Ship): void {
    const { world } = this;
    const c = this.find(ship.foreign!.company);
    if (c) this.enter(c, 'ships', world.trade!.resale(world.classOf(ship), ship.damage.repairShare));
    world.removeShip(ship);
  }

  /** Part of the hour's profit goes to whoever owns the shares. */
  private closeHour(c: Company): void {
    const since = Object.fromEntries(Object.entries(c.books).map(([k, v]) => [k, v - c.mark[k as Entry]])) as Books;
    c.lastHour = since;
    const spare = c.money - 0.6 * this.reserve(c);
    // More money than it can use goes to its owners as well.
    const idle = Math.max(0, spare - 4_000_000 - 1_500_000 * this.merchants(c).length);
    const total = Math.floor(Math.min(spare, PAYOUT[c.policy] * Math.max(0, sum(since, BUSINESS)) + 0.5 * idle));
    if (total > 0) {
      this.enter(c, 'dividends', -total);
      for (const other of this.list) { const n = other !== c && c.holders[other.name]; if (n) this.enter(other, 'dividendsIn', (total * n) / SHARES); }
      const mine = Math.round((total * c.mine) / SHARES);
      if (mine > 0) { this.world.trade!.money += mine; this.news(`${c.name} has paid you a dividend of ${moneyText(mine)}.`); }
    }
    c.mark = { ...c.books };
  }

  /** Once a second. */
  step(dt: number): void {
    if (!this.world.traffic!.enabled) return;
    const { world } = this;
    const { time } = world;
    for (const c of [...this.list]) {
      for (const o of c.orders.filter((q) => q.readyAt <= time)) {
        c.orders.splice(c.orders.indexOf(o), 1);
        world.traffic!.launch(c, o.classId, o.portId);
      }
      let income = 0;
      let upkeep = 0;
      const boycott = world.politics!.plantShare(c.name);
      for (const p of this.plants(c)) { income += PLANTS[p.kind].income * boycott; upkeep += PLANT_UPKEEP * PLANTS[p.kind].price; }
      for (const id of this.harbours(c)) income += world.estate!.harbourIncome(world.land!.ports[id]!);
      for (const s of this.ships(c)) upkeep += SHIP_UPKEEP * world.classOf(s).price;
      if (income) this.enter(c, 'property', (income * dt) / HOUR);
      this.enter(c, 'crew', (-upkeep * dt) / HOUR);

      const earned = sum(c.books, BUSINESS) + this.afloat(c);
      c.rate += (earned - c.earned) / AVERAGE_OVER - (c.rate * dt) / (AVERAGE_OVER * HOUR);
      c.earned = earned;
      c.push *= 1 - dt / SETTLING;
      if (time % HISTORY_EVERY < dt || !c.history.length) { c.history.push(Math.round(this.price(c))); if (c.history.length > HISTORY_LENGTH) c.history.shift(); }
      if (time >= c.hourAt) { c.hourAt += HOUR; this.closeHour(c); }
      if (time >= c.boardAt) { c.boardAt += BOARD_EVERY; this.board(c); }
    }
    for (const l of this.lots.filter((x) => !this.stands(x) || x.until <= time)) {
      this.lots.splice(this.lots.indexOf(l), 1);
      if (this.stands(l)) this.closeAuction(l);
    }
    if (this.list.length < NUMBER && this.refoundAt.length && this.refoundAt[0]! <= time) { this.refoundAt.shift(); this.refound(); }
  }

  /** Seconds from one port to another, more or less. */
  passage(type: ShipClass, from: number, to: number): number {
    const { ports } = this.world.land!;
    const [a, b] = [ports[from]!.centre, ports[to]!.centre];
    return (1.2 * Math.hypot(a.x - b.x, a.z - b.z)) / (0.9 * type.spec.maxSpeed) + 40;
  }

  /** Roughly what a shipload from one port earns at another, for each tonne of room. */
  prospect(type: ShipClass, from: number, to: number): number {
    if (type.cabins) return this.world.passengers!.expected(type, from, to, this.passage(type, from, to)) / type.cabins;
    const { markets } = this.world.trade!;
    let best = 0;
    GOODS.forEach((g, i) => {
      if (type.refuses.includes(g.id)) return;
      const room = bulkIn(type, i);
      const gain = (markets[to]!.quote(i).sell - markets[from]!.quote(i).buy) / room;
      best = Math.max(best, clamp(gain, 0, 1e6));
    });
    return best;
  }
}
