import { YOU } from './politics';
import { ISLANDS, type Island, type Port, type PortDefinition } from './land';
import { PORT_TRADE, type GoodId } from './market';
import type { Ship } from './ship';
import { moneyText, type Result } from './trade';
import type { World } from './world';

export type PlantKind = 'farm' | 'mine' | 'oilfield' | 'steelworks' | 'carworks' | 'machineworks' | 'electronics' | 'munitions' | 'shipyard' | 'fishery' | 'gasterminal' | 'sawmill' | 'chemworks' | 'refinery' | 'cementworks' | 'ranch';
export interface PlantType {
  name: string;
  price: number;
  /** Money earned in an hour. */
  income: number;
  makes: GoodId | null;
  /** Goods the port is short of once this is working. */
  needs: GoodId[];
  summary: string;
}

export const PLANTS: Readonly<Record<PlantKind, PlantType>> = {
  farm: { name: 'Farm', price: 300_000, income: 60_000, makes: 'grain', needs: [], summary: 'Makes grain.' },
  mine: { name: 'Coal mine', price: 400_000, income: 80_000, makes: 'coal', needs: [], summary: 'Makes coal.' },
  steelworks: { name: 'Steelworks', price: 700_000, income: 140_000, makes: 'steel', needs: ['coal'], summary: 'Makes steel. Needs coal.' },
  carworks: { name: 'Car factory', price: 900_000, income: 180_000, makes: 'vehicles', needs: ['steel'], summary: 'Makes vehicles. Needs steel.' },
  machineworks: { name: 'Machine works', price: 1_000_000, income: 200_000, makes: 'machinery', needs: ['steel'], summary: 'Makes machinery. Needs steel.' },
  sawmill: { name: 'Sawmill', price: 450_000, income: 90_000, makes: 'timber', needs: [], summary: 'Makes timber.' },
  ranch: { name: 'Cattle ranch', price: 650_000, income: 115_000, makes: 'livestock', needs: ['grain'], summary: 'Raises livestock. Needs grain. Only livestock carriers can carry it.' },
  cementworks: { name: 'Cement works', price: 500_000, income: 100_000, makes: 'cement', needs: ['coal'], summary: 'Makes cement. Needs coal.' },
  refinery: { name: 'Refinery', price: 1_400_000, income: 250_000, makes: 'fuel', needs: ['oil'], summary: 'Makes refined fuel for fuel tankers. Needs crude oil.' },
  chemworks: { name: 'Chemical works', price: 1_300_000, income: 235_000, makes: 'chemicals', needs: ['oil'], summary: 'Makes chemicals, which only chemical tankers carry. Needs crude oil.' },
  electronics: { name: 'Electronics plant', price: 1_500_000, income: 300_000, makes: 'electronics', needs: [], summary: 'Makes electronics.' },
  fishery: { name: 'Fishery', price: 600_000, income: 110_000, makes: 'food', needs: [], summary: 'Makes fresh food. Only refrigerated ships can carry it.' },
  gasterminal: { name: 'Gas terminal', price: 1_300_000, income: 220_000, makes: 'gas', needs: [], summary: 'Makes liquid gas. Only gas carriers can carry it.' },
  oilfield: { name: 'Oil field', price: 1_200_000, income: 150_000, makes: 'oil', needs: [], summary: 'Makes crude oil. Fuel is free for all your ships.' },
  munitions: { name: 'Munitions factory', price: 1_500_000, income: 100_000, makes: null, needs: ['steel'], summary: 'Shells, missiles, torpedoes and decoys are free for all your ships.' },
  shipyard: { name: 'Shipyard', price: 2_500_000, income: 250_000, makes: null, needs: ['steel'], summary: 'Ships ordered here cost a fifth less, and repairs here are free.' },
};
export const PLANT_KINDS = Object.keys(PLANTS) as PlantKind[];

export interface Plant { id: number; kind: PlantKind; portId: number; mine: boolean; /** The company it belongs to, if any. */ owner?: string | null }
/** Something being built. */
export type Project = { id: number; readyAt: number; /** The company building it; otherwise it is the player's. */ owner?: string } & (
  | { what: 'plant'; kind: PlantKind; portId: number }
  | { what: 'harbour'; definition: PortDefinition }
  | { what: 'island'; island: Island });
export interface EstateState {
  plants: Plant[];
  harbours: number[];
  islands: number[];
  /** Harbours that belong to companies. */
  held?: [portId: number, company: string][];
  projects: Project[];
  nextId: number;
}

export const HARBOUR_PRICE = 2_500_000;
export const ISLAND_PRICE = 1_500_000;
const HARBOUR_INCOME = 0.14; // an hour, as a share of the price
const LAND_INCOME = 0.12;
/** Other companies pay this per metre of ship to tie up in your harbour. */
const DUES = 100;
/** Small ships tie up for nothing. */
const DUES_FROM = 100;
/** Selling up brings back this share of the price. */
const SELL_BACK = 0.6;
/** Building on your own land. */
const OWN_LAND = 0.75;
const YARD_DISCOUNT = 0.8;
const PLANT_TIME = 300;
const LARGE_TIME = 600;
const MAX_ISLANDS = 12;
export const MAX_PORTS = 16;
/** A new island is this large. */
const RADIUS = 650;
const ISLAND_NAMES = ['Hope Island', 'Pearl Island', 'Dawn Island', 'Fortune Island'];
const PORT_NAMES = ['New Haven', 'Fairwater', 'Stonequay', 'Bright Bay', 'Far Landing', 'Kingsport', 'Amber Cove', 'Lastport'];

const ok = (message: string): Result => ({ ok: true, message });
const fail = (message: string): Result => ({ ok: false, message });
const apart = (a: { x: number; z: number }, b: { x: number; z: number }): number => Math.hypot(a.x - b.x, a.z - b.z);

/** Land, harbours and factories the player owns or is building. */
export class Estate {
  plants: Plant[] = [];
  projects: Project[] = [];
  private harbours = new Set<number>();
  private islands = new Set<number>();
  private held = new Map<number, string>();
  private nextId = 1;
  /** Counts additions to the map, so that whoever draws it knows when to look again. */
  revision = 0;

  constructor(private readonly world: World) {
    for (const port of this.land.ports) {
      for (const good of port.makes) {
        const kind = PLANT_KINDS.find((k) => PLANTS[k].makes === good)!;
        this.plants.push({ id: this.nextId++, kind, portId: port.id, mine: false });
      }
      if (port.shipyard) this.plants.push({ id: this.nextId++, kind: 'shipyard', portId: port.id, mine: false });
    }
  }
  private get land() { return this.world.land!; }
  private get trade() { return this.world.trade!; }

  save(): EstateState {
    return JSON.parse(JSON.stringify({
      plants: this.plants, harbours: [...this.harbours], islands: [...this.islands], held: [...this.held], projects: this.projects, nextId: this.nextId,
    })) as EstateState;
  }
  /** The land itself is rebuilt first, from its own part of the save. */
  restore(s: EstateState): void {
    this.plants = s.plants;
    this.harbours = new Set(s.harbours);
    this.islands = new Set(s.islands);
    this.held = new Map(s.held ?? []);
    this.projects = s.projects;
    this.nextId = s.nextId;
    for (const port of this.land.ports) this.supply(port);
  }
  /** Games from before some of the goods existed get the places that make them. */
  modernise(): void {
    PORT_TRADE.forEach(({ makes }, portId) => {
      for (const kind of ['fishery', 'gasterminal', 'sawmill', 'chemworks', 'refinery', 'cementworks', 'ranch'] as const) {
        if (makes.includes(PLANTS[kind].makes!) && !this.plantsAt(portId).some((p) => p.kind === kind)) this.plants.push({ id: this.nextId++, kind, portId, mine: false });
      }
      const port = this.land.ports[portId]!;
      port.needs = [...new Set([...port.needs, ...PORT_TRADE[portId]!.needs])];
      this.supply(port);
    });
  }

  // ---- What is owned -----------------------------------------------------------------

  ownsHarbour(portId: number): boolean { return this.harbours.has(portId); }
  /** The company a harbour belongs to, if any. */
  harbourOwner(portId: number): string | null { return this.held.get(portId) ?? null; }
  harboursOf(company: string): number[] { return [...this.held].filter(([, c]) => c === company).map(([id]) => id); }
  giveHarbour(portId: number, company: string | null): void { if (company) this.held.set(portId, company); else this.held.delete(portId); }
  takeHarbour(portId: number): void { this.held.delete(portId); this.harbours.add(portId); }
  /** Everything a company owns goes to the player, or back to the market. */
  handOver(company: string, to: 'player' | null): void {
    for (const p of this.plants) if (p.owner === company) { p.owner = null; if (to) p.mine = true; }
    for (const id of this.harboursOf(company)) if (to) this.takeHarbour(id); else this.held.delete(id);
    for (const p of [...this.projects]) if (p.owner === company) { if (to) delete p.owner; else this.projects.splice(this.projects.indexOf(p), 1); }
  }
  /** What the player has to pay. A company wants more than the usual price for something it is using. */
  plantCost(plant: Plant): number { return PLANTS[plant.kind].price * (plant.owner ? this.world.politics!.premium(plant.owner) : 1); }
  harbourCost(port: Port): number { return this.harbourPrice(port) * (this.held.has(port.id) ? this.world.politics!.premium(this.held.get(port.id)!) : 1); }

  ownsIsland(index: number): boolean { return this.islands.has(index); }
  plantsAt(portId: number): Plant[] { return this.plants.filter((p) => p.portId === portId); }
  owns(kind: PlantKind, portId?: number): boolean {
    return this.plants.some((p) => p.mine && p.kind === kind && (portId === undefined || p.portId === portId));
  }
  get freeFuel(): boolean { return this.owns('oilfield'); }
  get freeMunitions(): boolean { return this.owns('munitions'); }

  /** Most factories a port has room for. */
  plots(port: Port): number { return port.maxLength > 250 ? 6 : 4; }
  freePlots(port: Port): number {
    return this.plots(port) - this.plantsAt(port.id).length - this.projects.filter((p) => p.what === 'plant' && p.portId === port.id).length;
  }

  harbourPrice(port: Port): number { return port.maxLength > 250 ? 3_000_000 : port.maxLength > 150 ? 2_000_000 : 1_200_000; }
  private inhabited(index: number): boolean { return this.land.ports.some((p) => p.island === index); }
  islandPrice(index: number): number {
    if (index >= ISLANDS.length) return ISLAND_PRICE; // raised from the sea: worth what it cost
    const { rx, rz } = this.land.islands[index]!;
    return Math.round((400_000 + 0.6 * rx * rz) / 50_000) * 50_000;
  }
  /** What people living there pay in rent. */
  islandIncome(index: number): number { return this.inhabited(index) ? LAND_INCOME * this.islandPrice(index) : 0; }
  harbourIncome(port: Port): number { return HARBOUR_INCOME * this.harbourPrice(port); }

  /** Steady income in an hour. Harbour dues from visiting ships come on top. */
  get income(): number {
    let total = 0;
    for (const p of this.plants) if (p.mine) total += PLANTS[p.kind].income * (this.world.politics?.plantShare(YOU) ?? 1);
    for (const id of this.harbours) total += this.harbourIncome(this.land.ports[id]!);
    for (const i of this.islands) total += this.islandIncome(i);
    return total;
  }

  // ---- Buying and selling ----------------------------------------------------------------

  private pay(price: number): boolean {
    if (price > this.trade.money) return false;
    this.trade.money -= price;
    return true;
  }
  private static readonly short = 'You cannot afford that yet.';

  buyPlant(id: number): Result {
    const plant = this.plants.find((p) => p.id === id);
    if (!plant || plant.mine) return fail('That is not for sale.');
    const type = PLANTS[plant.kind];
    const cost = this.plantCost(plant);
    if (!this.pay(cost)) return fail(Estate.short);
    if (plant.owner) this.world.companies!.charge(plant.owner, 'building', -cost);
    plant.owner = null;
    plant.mine = true;
    return ok(`The ${type.name.toLowerCase()} at ${this.trade.port(plant.portId).name} is yours.`);
  }
  sellPlant(id: number): Result {
    const plant = this.plants.find((p) => p.id === id);
    if (!plant?.mine) return fail('That is not yours.');
    plant.mine = false;
    return this.sold(PLANTS[plant.kind].name, PLANTS[plant.kind].price);
  }
  buyHarbour(portId: number): Result {
    const port = this.land.ports[portId]!;
    if (this.harbours.has(portId)) return fail('That is yours already.');
    const cost = this.harbourCost(port);
    if (!this.pay(cost)) return fail(Estate.short);
    const owner = this.held.get(portId);
    if (owner) this.world.companies!.charge(owner, 'building', -cost);
    this.takeHarbour(portId);
    return ok(`The harbour at ${port.name} is yours.`);
  }
  sellHarbour(portId: number): Result {
    if (!this.harbours.delete(portId)) return fail('That is not yours.');
    return this.sold(`${this.land.ports[portId]!.name} harbour`, this.harbourPrice(this.land.ports[portId]!));
  }
  buyIsland(index: number): Result {
    const island = this.land.islands[index];
    if (!island || this.islands.has(index)) return fail('That is not for sale.');
    if (!this.pay(this.islandPrice(index))) return fail(Estate.short);
    this.islands.add(index);
    return ok(`${island.name} is yours.`);
  }
  sellIsland(index: number): Result {
    if (!this.islands.delete(index)) return fail('That is not yours.');
    return this.sold(this.land.islands[index]!.name, this.islandPrice(index));
  }
  sellingPrice(price: number): number { return Math.floor(price * SELL_BACK); }
  private sold(name: string, price: number): Result {
    const back = this.sellingPrice(price);
    this.trade.money += back;
    return ok(`${name} sold for ${moneyText(back)}.`);
  }

  // ---- Building ----------------------------------------------------------------------------

  /** Everything costs less to build on your own island. */
  buildPrice(price: number, island: number | null): number { return island !== null && this.islands.has(island) ? price * OWN_LAND : price; }

  private plotProblem(portId: number, kind: PlantKind): string | null {
    const port = this.land.ports[portId]!;
    if (kind === 'shipyard' && (port.shipyard || this.projects.some((p) => p.what === 'plant' && p.portId === portId && p.kind === kind))) return 'There is a shipyard here already.';
    return this.freePlots(port) <= 0 ? `There is no room left at ${port.name}.` : null;
  }
  buildPlant(portId: number, kind: PlantKind): Result {
    const port = this.land.ports[portId]!;
    const type = PLANTS[kind];
    const problem = this.plotProblem(portId, kind);
    if (problem) return fail(problem);
    if (!this.pay(this.buildPrice(type.price, port.island))) return fail(Estate.short);
    this.projects.push({ id: this.nextId++, what: 'plant', kind, portId, readyAt: this.world.time + PLANT_TIME });
    return ok(`Building a ${type.name.toLowerCase()} at ${port.name}. Ready in ${PLANT_TIME / 60} min.`);
  }

  /** A company builds, and pays for it itself. */
  buildFor(company: string, portId: number, kind: PlantKind): Result {
    const problem = this.plotProblem(portId, kind);
    if (problem) return fail(problem);
    this.projects.push({ id: this.nextId++, what: 'plant', kind, portId, readyAt: this.world.time + PLANT_TIME, owner: company });
    return ok(`${company} is building a ${PLANTS[kind].name.toLowerCase()} at ${this.land.ports[portId]!.name}.`);
  }

  /** The harbour that could be built on this stretch of coast, or why not. */
  planHarbour(x: number, z: number): PortDefinition | string {
    const { land } = this;
    if (land.ports.length + this.projects.filter((p) => p.what === 'harbour').length >= MAX_PORTS) return 'There are enough harbours already.';
    const on = (i: Island): number => Math.hypot((x - i.x) / i.rx, (z - i.z) / i.rz);
    const index = land.islands.reduce((a, i, n) => (on(i) < on(land.islands[a]!) ? n : a), 0);
    const island = land.islands[index]!;
    if (on(island) > 1.8) return 'Tap the coast of one of your islands.';
    if (!this.islands.has(index)) return `Buy ${island.name} first.`;
    const taken = [...land.ports.map((p) => p.name), ...this.projects.flatMap((p) => (p.what === 'harbour' ? [p.definition.name] : []))];
    const definition: PortDefinition = {
      name: PORT_NAMES.find((n) => !taken.includes(n))!, island: index, angle: Math.atan2(z - island.z, x - island.x),
      shipyard: false, maxLength: 400, makes: [], needs: ['grain', 'machinery'],
    };
    const port = land.survey(definition);
    const others = [...land.ports, ...this.projects.flatMap((p) => (p.what === 'harbour' ? [land.survey(p.definition)] : []))];
    if (others.some((p) => apart(p.centre, port.centre) < 1400)) return 'Too close to another harbour.';
    if (land.shoreDistance(port.centre.x, port.centre.z) < 260 || land.height(port.centre.x, port.centre.z) > -20
      || Math.max(Math.abs(port.centre.x), Math.abs(port.centre.z)) > 11_000
      || this.projects.some((p) => p.what === 'island' && apart(p.island, port.centre) < 2200)) return 'The water here is too narrow for a harbour.';
    if (!this.world.passage(port.centre, land.ports[0]!.centre, [])) return 'No ship could reach this spot.';
    return definition;
  }
  buildHarbour(x: number, z: number): Result {
    const plan = this.planHarbour(x, z);
    if (typeof plan === 'string') return fail(plan);
    if (!this.pay(this.buildPrice(HARBOUR_PRICE, plan.island))) return fail(Estate.short);
    this.projects.push({ id: this.nextId++, what: 'harbour', definition: plan, readyAt: this.world.time + LARGE_TIME });
    return ok(`Building ${plan.name}. Ready in ${LARGE_TIME / 60} min.`);
  }

  islandProblem(x: number, z: number): string | null {
    const { land } = this;
    const planned = this.projects.flatMap((p) => (p.what === 'island' ? [p.island] : []));
    if (land.islands.length + planned.length >= MAX_ISLANDS) return 'There is no room for more islands.';
    if (Math.max(Math.abs(x), Math.abs(z)) > 9500) return 'Too close to the edge of the map.';
    const harbours = [...land.ports, ...this.projects.flatMap((p) => (p.what === 'harbour' ? [land.survey(p.definition)] : []))];
    if (land.shoreDistance(x, z) < RADIUS + 1000 || planned.some((i) => apart(i, { x, z }) < 2 * RADIUS + 1000)) return 'Too close to other land.';
    if (harbours.some((p) => apart(p.centre, { x, z }) < 2600)) return 'Too close to a harbour.';
    if (this.world.fleet!.routes.some((r) => r.stops.some((s) => s.via.some((v) => apart(v, { x, z }) < RADIUS + 500)))) return 'One of your routes passes through here.';
    return null;
  }
  buildIsland(x: number, z: number): Result {
    const problem = this.islandProblem(x, z);
    if (problem) return fail(problem);
    if (!this.pay(ISLAND_PRICE)) return fail(Estate.short);
    const taken = [...this.land.islands.map((i) => i.name), ...this.projects.flatMap((p) => (p.what === 'island' ? [p.island.name] : []))];
    const name = ISLAND_NAMES.find((n) => !taken.includes(n))!;
    this.projects.push({
      id: this.nextId++, what: 'island', readyAt: this.world.time + LARGE_TIME,
      island: { name, x: Math.round(x), z: Math.round(z), rx: RADIUS, rz: RADIUS, peak: 45, twist: this.nextId * 1.7 },
    });
    return ok(`Building ${name}. Ready in ${LARGE_TIME / 60} min.`);
  }

  // ---- Ships and ports -----------------------------------------------------------------------

  shipPrice(price: number, portId: number): number { return (this.owns('shipyard', portId) ? price * YARD_DISCOUNT : price) * (this.world.companies?.discount(portId) ?? 1); }
  freeRepairs(portId: number | null): boolean { return portId !== null && this.owns('shipyard', portId); }

  /** What a ship of this length owes for tying up in a harbour that belongs to someone. */
  duesFor(length: number): number { return length < DUES_FROM ? 0 : Math.round(DUES * length); }
  /** A ship has tied up: whoever owns the harbour is paid by whoever owns the ship. Returns what the player paid. */
  dues(ship: Ship): number {
    const portId = ship.dockedAt;
    if (portId === null) return 0;
    const owner = this.held.get(portId);
    const due = this.duesFor(ship.spec.length);
    const companies = this.world.companies!;
    if (ship.foreign) {
      if (ship.foreign.role !== 'merchant' || !owner && !this.harbours.has(portId) || owner === ship.foreign.company) return 0;
      const asked = Math.round(due * this.world.politics!.dues(ship.foreign.company, owner ?? YOU));
      companies.charge(ship.foreign.company, 'dues', asked);
      if (owner) companies.charge(owner, 'dues', -asked); else this.trade.money += asked;
      return 0;
    }
    if (!owner) return 0;
    // Nobody is turned away for want of money.
    const paid = Math.min(this.trade.money, Math.round(due * companies.duesShare(portId)));
    this.trade.money -= paid;
    companies.charge(owner, 'dues', -paid);
    if (paid) this.world.politics!.change(YOU, owner, 0.5, 'Your ships pay dues in its harbours');
    return paid;
  }

  /** The player's own harbour has been dredged. */
  deepen(portId: number, maxLength: number): void {
    this.land.ports[portId]!.maxLength = maxLength;
    this.revision++;
  }

  // ---- Simulation ------------------------------------------------------------------------------

  /** Once a second. */
  step(dt: number): void {
    this.trade.money += (this.income * dt) / 3600;
    for (const p of this.projects.filter((q) => q.readyAt <= this.world.time)) {
      // Nobody is run aground by a new island: it waits until the water is clear.
      if (p.what === 'island' && this.world.ships.some((s) => apart(s.position, p.island) < RADIUS + 400)) continue;
      this.projects.splice(this.projects.indexOf(p), 1);
      this.finish(p);
      this.revision++;
    }
  }

  private finish(p: Project): void {
    const news = (message: string): void => this.world.report({ type: 'news', message, urgent: false });
    if (p.what === 'plant') {
      const port = this.land.ports[p.portId]!;
      this.plants.push({ id: this.nextId++, kind: p.kind, portId: p.portId, mine: !p.owner, owner: p.owner ?? null });
      this.supply(port);
      news(`${p.owner ? `${p.owner}'s` : 'Your'} ${PLANTS[p.kind].name.toLowerCase()} at ${port.name} is working.`);
    } else if (p.what === 'harbour') {
      const port = this.land.addPort(p.definition);
      this.harbours.add(port.id);
      this.trade.openPort(port, this.world.time);
      news(`${port.name} is open.`);
    } else {
      this.islands.add(this.land.addIsland(p.island));
      this.world.chartsChanged();
      news(`${p.island.name} is finished. You can build a harbour on it.`);
    }
  }

  /** What a port makes and needs follows from what stands there. */
  private supply(port: Port): void {
    const types = this.plantsAt(port.id).map((p) => PLANTS[p.kind]);
    port.makes = types.flatMap((t) => (t.makes ? [t.makes] : []));
    port.needs = [...new Set([...port.needs, ...types.flatMap((t) => t.needs)])].filter((g) => !port.makes.includes(g));
    port.shipyard = this.plantsAt(port.id).some((p) => p.kind === 'shipyard');
    this.trade.markets[port.id]!.follow(port);
  }
}
