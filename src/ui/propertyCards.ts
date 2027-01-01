import { HARBOUR_PRICE, ISLAND_PRICE, PLANTS, PLANT_KINDS } from '../sim/estate';
import type { Port } from '../sim/land';
import type { Point } from '../sim/navigation';
import { moneyText, type Result } from '../sim/trade';
import type { Desk, View } from './desk';
import { choose, fact, make, matches } from './dom';

const hourly = (m: number): string => `${moneyText(m)} an hour`;

/** Harbours, factories and islands to buy, build and sell. */
export class PropertyCards implements View {
  readonly sorts = ['Yours first', 'Cheapest first', 'Highest income first', 'By name'];
  constructor(private readonly desk: Desk) {}

  title(): string {
    const { pick, world } = this.desk;
    return pick.siting ? pick.siting === 'island' ? 'New island' : 'New harbour' : pick.port !== null ? world.land!.ports[pick.port]!.name : pick.island !== null ? world.land!.islands[pick.island]!.name : 'Property';
  }
  deep(): boolean { const { pick } = this.desk; return pick.siting !== null || pick.port !== null || pick.island !== null; }
  back(): void { const { pick } = this.desk; if (pick.siting) { pick.siting = null; return; } pick.port = null; pick.island = null; }

  cards(query: string, sort: number): HTMLElement[] {
    const { pick, world } = this.desk;
    if (pick.siting) {
      return [make('p', { text: pick.siting === 'island' ? 'Tap open sea on the map, well away from land and harbours.' : 'Tap the coast where the harbour should be.' }),
        make('button', { text: 'Cancel', on: () => { pick.siting = null; this.desk.say(''); this.desk.redraw(); } })];
    }
    const money = fact('You have', moneyText(world.trade!.money));
    if (pick.port !== null) return [money, ...this.harbour(world.land!.ports[pick.port]!)];
    if (pick.island !== null) return [money, ...this.island(pick.island)];
    return [money, ...this.list(query, sort)];
  }

  private list(query: string, sort: number): HTMLElement[] {
    const { pick, world } = this.desk;
    const estate = world.estate!;
    const { ports, islands } = world.land!;
    const out: HTMLElement[] = [fact('Your property earns', hourly(estate.income))];
    const perks = [estate.freeFuel && 'Fuel is free.', estate.freeMunitions && 'Munitions are free.'].filter(Boolean).join(' ');
    if (perks) out.push(make('p', { class: 'good', text: perks }));
    for (const p of estate.projects) {
      if (p.owner) continue;
      const name = p.what === 'plant' ? `${PLANTS[p.kind].name}, ${world.trade!.port(p.portId).name}` : p.what === 'harbour' ? p.definition.name : p.island.name;
      const left = Math.ceil((p.readyAt - world.time) / 60);
      out.push(make('p', { class: 'building' }, make('b', { text: name }), make('small', { text: left > 0 ? `Ready in ${left} min` : 'Waiting for ships to move away' })));
    }
    interface Entry { name: string; text: string; words: string; mine: number; price: number; income: number; go: () => void }
    const entries: Entry[] = [
      ...ports.map((p): Entry => {
        const plants = estate.plantsAt(p.id);
        const mine = plants.filter((x) => x.mine).length + Number(estate.ownsHarbour(p.id));
        const price = estate.harbourCost(p);
        return { name: p.name, mine, price, income: estate.harbourIncome(p), words: `harbour ${plants.map((x) => PLANTS[x.kind].name).join(' ')}`,
          text: `Harbour${estate.ownsHarbour(p.id) ? ', yours' : ` for ${moneyText(price)}`}  ·  ${plants.length} ${plants.length === 1 ? 'factory' : 'factories'}${plants.some((x) => x.mine) ? `, ${plants.filter((x) => x.mine).length} yours` : ''}`,
          go: () => { pick.port = p.id; pick.island = null; } };
      }),
      ...islands.map((island, i): Entry => ({ name: island.name, mine: Number(estate.ownsIsland(i)), price: estate.islandPrice(i), income: estate.islandIncome(i), words: 'island land',
        text: estate.ownsIsland(i) ? 'Island, yours' : `Island for ${moneyText(estate.islandPrice(i))}`, go: () => { pick.island = i; pick.port = null; } })),
    ];
    const by: ((a: Entry, b: Entry) => number)[] = [(a, b) => b.mine - a.mine, (a, b) => a.price - b.price, (a, b) => b.income - a.income, (a, b) => a.name.localeCompare(b.name)];
    for (const e of entries.filter((x) => matches(query, x.name, x.words, x.mine ? 'yours' : '')).sort(by[sort])) {
      out.push(make('button', { class: 'item', on: () => { e.go(); this.desk.say(''); this.desk.visit('property'); } }, make('b', { text: e.name }), make('small', { class: e.mine ? 'good' : '', text: e.text })));
    }
    out.push(make('button', { text: `Build a new island for ${moneyText(ISLAND_PRICE)}`, icon: 'plus', disabled: world.trade!.money < ISLAND_PRICE, on: () => { pick.siting = 'island'; this.desk.say(''); this.desk.redraw(); } }));
    return out;
  }

  /** Whose harbour or factory this is, and what that means for the price. */
  private ownedBy(owner: string | null | undefined): string { return owner ? ` Belongs to ${owner}, which asks a quarter more than the usual price.` : ''; }

  /** One thing that can be owned, with a button to buy or sell it. */
  private lot(name: string, facts: string, price: number, mine: boolean, buy: () => Result, sell: () => Result): HTMLElement {
    const { world } = this.desk;
    const back = world.estate!.sellingPrice(price);
    return make('div', { class: 'card' }, make('b', { text: mine ? `${name} (yours)` : name }), make('p', { text: facts }),
      mine ? make('button', { text: `Sell for ${moneyText(back)}`, on: () => { if (confirm(`Sell ${name} for ${moneyText(back)}?`)) this.desk.act(sell()); } })
        : make('button', { class: 'primary', text: `Buy for ${moneyText(price)}`, disabled: price > world.trade!.money, on: () => { this.desk.act(buy()); } }));
  }

  private harbour(port: Port): HTMLElement[] {
    const { pick, world } = this.desk;
    const estate = world.estate!;
    const free = estate.freePlots(port);
    const out = [
      this.lot('Harbour', `${hourly(estate.harbourIncome(port))}, and dues from every visiting ship.${this.ownedBy(estate.harbourOwner(port.id))}`, estate.harbourCost(port), estate.ownsHarbour(port.id),
        () => estate.buyHarbour(port.id), () => estate.sellHarbour(port.id)),
      ...estate.plantsAt(port.id).map((p) => {
        const type = PLANTS[p.kind];
        return this.lot(type.name, `${hourly(type.income)}. ${type.summary}${this.ownedBy(p.owner)}`, estate.plantCost(p), p.mine, () => estate.buyPlant(p.id), () => estate.sellPlant(p.id));
      })];
    const island = world.land!.islands[port.island]!;
    const kinds = PLANT_KINDS.filter((k) => k !== 'shipyard' || !port.shipyard);
    if (free > 0) {
      out.push(choose('Build something new', ['Choose', ...kinds.map((k) => `${PLANTS[k].name}, ${moneyText(estate.buildPrice(PLANTS[k].price, port.island))}`)], 0, (i) => {
        const kind = kinds[i - 1];
        if (!kind) return;
        const type = PLANTS[kind];
        const price = estate.buildPrice(type.price, port.island);
        if (price > world.trade!.money) this.desk.say(`A ${type.name.toLowerCase()} costs ${moneyText(price)}.`);
        else if (confirm(`Build a ${type.name.toLowerCase()} at ${port.name} for ${moneyText(price)}? It will earn ${hourly(type.income)}. ${type.summary}`)) { this.desk.act(estate.buildPlant(port.id, kind)); return; }
        this.desk.redraw();
      }), make('p', {}, make('small', { text: `Room for ${free} more. ${estate.ownsIsland(port.island) ? 'You own the land, so building costs a quarter less.' : `Building costs a quarter less if you own ${island.name}.`}` })));
    } else out.push(make('p', { text: 'There is no room to build more here.' }));
    out.push(make('button', { text: `See ${island.name}`, on: () => { pick.island = port.island; pick.port = null; this.desk.say(''); this.desk.visit('property'); } }));
    return out;
  }

  private island(index: number): HTMLElement[] {
    const { pick, world } = this.desk;
    const estate = world.estate!;
    const island = world.land!.islands[index]!;
    const income = estate.islandIncome(index);
    const price = estate.buildPrice(HARBOUR_PRICE, index);
    return [
      this.lot(island.name, `${income ? `${hourly(income)} in rent.` : 'Nobody lives here yet.'} Building here costs the owner a quarter less, and only the owner can add harbours.`,
        estate.islandPrice(index), estate.ownsIsland(index), () => estate.buyIsland(index), () => estate.sellIsland(index)),
      ...(estate.ownsIsland(index) ? [make('button', { class: 'primary', text: `Build a harbour for ${moneyText(price)}`, disabled: price > world.trade!.money,
        on: () => { pick.siting = 'harbour'; this.desk.say(''); this.desk.redraw(); } })] : []),
      ...world.land!.ports.filter((p) => p.island === index).map((p) => make('button', { text: `See ${p.name}`, on: () => { pick.port = p.id; pick.island = null; this.desk.say(''); this.desk.visit('property'); } })),
    ];
  }

  /** The map was tapped while choosing a site. */
  site(at: Point): void {
    const { pick, world } = this.desk;
    const estate = world.estate!;
    const plan = pick.siting === 'harbour' ? estate.planHarbour(at.x, at.z) : null;
    const problem = pick.siting === 'island' ? estate.islandProblem(at.x, at.z) : typeof plan === 'string' ? plan : null;
    if (problem) { this.desk.say(problem); return; }
    const harbour = plan !== null && typeof plan !== 'string' ? plan : null;
    const price = harbour ? estate.buildPrice(HARBOUR_PRICE, harbour.island) : ISLAND_PRICE;
    if (!confirm(`Build ${harbour ? `a harbour called ${harbour.name}` : 'an island'} here for ${moneyText(price)}?`)) return;
    const result = harbour ? estate.buildHarbour(at.x, at.z) : estate.buildIsland(at.x, at.z);
    if (result.ok) pick.siting = null;
    this.desk.act(result);
  }
}
