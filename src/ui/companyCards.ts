import { TYPES_FOR_COMPANIES, CONTROL_AT, DISCOUNT_AT, MANNERS, POLICIES, SHARES, VOTE_AT, type Books, type Company, type Entry, type Policy } from '../sim/companies';
import { PLANTS, PLANT_KINDS } from '../sim/estate';
import { shipClass } from '../sim/catalog';
import { moneyText, type Result } from '../sim/trade';
import type { World } from '../sim/world';
import { make } from './dom';
import { PoliticsCards } from './politicsCards';

export interface Desk {
  /** Carry out an order, say how it went and show the result. */
  act(result: Result): void;
  /** Show the cards again after a choice that changes nothing in the world. */
  redraw(): void;
  choose(label: string, options: string[], selected: number, on: (index: number) => void): HTMLElement;
}

const ENTRIES: readonly [Entry, string][] = [
  ['cargo', 'Cargo, sold less bought'], ['property', 'Factories and harbours'], ['dues', 'Harbour dues'], ['dividendsIn', 'Dividends received'],
  ['crew', 'Crews and upkeep'], ['fuel', 'Fuel'], ['repairs', 'Repairs and munitions'], ['duty', 'Duty to the navy'], ['robbery', 'Robbed'], ['politics', 'Deals with you and others'],
  ['ships', 'Ships bought and sold'], ['building', 'Property bought and sold'], ['shares', 'Shares bought and sold'], ['dividends', 'Dividends paid'],
];
const POLICY: Record<Policy, string> = { ships: 'More and larger ships', property: 'Factories and harbours', payout: 'High dividends' };
const PARCELS = [10, 50, 250];
const signed = (n: number): string => `${n < 0 ? '−' : '+'}${moneyText(Math.abs(n))}`;
const owes = (n: number): string => (n < 0 ? `−${moneyText(-n)}` : moneyText(n));
export const fact = (label: string, value: string, tone = ''): HTMLElement =>
  make('p', { class: 'fact' }, make('small', { text: label }), make('b', { class: `live${tone ? ` ${tone}` : ''}`, text: value }));

/** The price of a share over the last six hours. Press it to read a price. */
function priceChart(history: readonly number[]): HTMLElement {
  const W = 320, H = 84;
  const reading = make('small', { text: '' });
  const box = make('div', { class: 'price-chart' });
  const low = Math.min(...history), high = Math.max(...history);
  const range = Math.max(high - low, high * 0.02);
  const x = (i: number): number => (history.length < 2 ? W : (i / (history.length - 1)) * W);
  const y = (v: number): number => H - 5 - ((v - low) / range) * (H - 10);
  const draw = (tag: string, attributes: Record<string, string | number>): SVGElement => {
    const e = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [k, v] of Object.entries(attributes)) e.setAttribute(k, String(v));
    return e;
  };
  const svg = draw('svg', { viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'none', role: 'img', 'aria-label': `Price of a share, from ${moneyText(history[0]!)} to ${moneyText(history.at(-1)!)}` });
  for (const v of [low, high]) svg.append(draw('line', { x1: 0, x2: W, y1: y(v), y2: y(v), class: 'grid' }));
  svg.append(draw('polyline', { points: history.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' '), class: 'price' }));
  const cross = draw('line', { y1: 0, y2: H, x1: -9, x2: -9, class: 'cross' });
  svg.append(cross);
  const hours = ((history.length - 1) * 5) / 60;
  const idle = `High ${moneyText(high)}, low ${moneyText(low)}, over ${hours < 1 ? `${Math.round(hours * 60)} minutes` : `${hours.toFixed(1).replace('.0', '')} hours`}`;
  reading.textContent = idle;
  const read = (e: PointerEvent): void => {
    const r = box.getBoundingClientRect();
    const i = Math.round(Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) * (history.length - 1));
    cross.setAttribute('x1', String(x(i)));
    cross.setAttribute('x2', String(x(i)));
    const ago = (history.length - 1 - i) * 5;
    reading.textContent = `${moneyText(history[i]!)}, ${ago ? `${ago} minutes ago` : 'latest'}`;
  };
  const leave = (): void => { cross.setAttribute('x1', '-9'); cross.setAttribute('x2', '-9'); reading.textContent = idle; };
  box.addEventListener('pointerdown', read);
  box.addEventListener('pointermove', read);
  for (const end of ['pointerup', 'pointercancel', 'pointerleave'] as const) box.addEventListener(end, leave);
  box.append(svg, reading);
  return box;
}

type Page = 'companies' | 'council' | 'contracts' | 'news';
const PAGES: readonly [Page, string][] = [['companies', 'Shares'], ['council', 'Council'], ['contracts', 'Contracts'], ['news', 'News']];

/** The Companies tab of the fleet map. */
export class CompanyCards {
  /** The company being looked at, or null for the list. */
  private open: string | null = null;
  private accounts = false;
  private page: Page = 'companies';
  private readonly politics: PoliticsCards;

  constructor(private readonly world: World, private readonly desk: Desk) { this.politics = new PoliticsCards(world, desk); }

  cards(): HTMLElement[] {
    const companies = this.world.companies!;
    const c = this.open === null ? undefined : companies.find(this.open);
    if (!c) this.open = null;
    if (c) return this.company(c);
    const pages = make('div', { class: 'tabs' }, ...PAGES.map(([id, text]) => make('button', { class: this.page === id ? 'on' : '', text, on: () => { this.page = id; this.desk.redraw(); } })));
    return [pages, ...(this.page === 'companies' ? this.list() : this.politics[this.page]())];
  }

  private go(name: string | null): void { this.open = name; this.accounts = false; this.desk.redraw(); }

  private list(): HTMLElement[] {
    const companies = this.world.companies!;
    const { money } = this.world.trade!;
    const held = companies.list.reduce((a, c) => a + (c.mine ? companies.worthOf(c, c.mine) : 0), 0);
    const out: HTMLElement[] = [fact('You have', moneyText(money))];
    if (held) out.push(fact('Your shares would bring', moneyText(held)));
    if (companies.lots.length) {
      out.push(make('h3', { text: 'For sale' }));
      for (const l of companies.lots) {
        out.push(make('div', { class: 'stop' }, make('b', { text: l.name }), make('small', { text: `For another ${Math.max(1, Math.ceil((l.until - this.world.time) / 60))} min` }),
          make('button', { class: 'primary', text: `Buy for ${moneyText(l.price)}`, disabled: l.price > money, on: () => this.desk.act(companies.bid(l.id)) })));
      }
      out.push(make('h3', { text: 'Companies' }));
    }
    for (const c of companies.list) {
      const then = c.history.at(-13) ?? c.history[0] ?? companies.price(c);
      const change = (companies.price(c) / then - 1) * 100;
      const moved = Math.abs(change) < 0.5 ? 'steady' : `${change > 0 ? 'up' : 'down'} ${Math.abs(change).toFixed(0)}% in an hour`;
      out.push(make('button', { class: 'item', on: () => this.go(c.name) }, make('b', { text: c.name }),
        make('small', { class: change > 0.5 ? 'good' : change < -0.5 ? 'bad' : '', text: `${moneyText(companies.price(c))} a share, ${moved}` }),
        make('small', { text: `${c.mine ? `You own ${+((c.mine / SHARES) * 100).toFixed(1)}%. ` : ''}${this.politics.relationText(c)}` })));
    }
    if (!companies.list.length) out.push(make('p', { text: 'There are no other companies at the moment.' }));
    out.push(make('p', { text: 'A share pays dividends every hour. A tenth of a company makes its harbours cheaper, a quarter gives you a vote, and more than half puts you in charge.' }));
    return out;
  }

  private company(c: Company): HTMLElement[] {
    const { world, desk } = this;
    const companies = world.companies!;
    const { money } = world.trade!;
    const name = c.name;
    const part = (n: number): string => `${+((n / SHARES) * 100).toFixed(1)}%`;
    const out: HTMLElement[] = [
      make('button', { text: 'All companies', on: () => this.go(null) }),
      make('h3', { text: name }), make('p', { text: MANNERS[c.character].text }),
      fact('Price of a share', moneyText(companies.price(c))),
    ];
    if (c.history.length > 1) out.push(priceChart(c.history));
    out.push(fact('Profit', `${signed(c.rate)} an hour`, c.rate < 0 ? 'bad' : ''), fact('You own', part(c.mine)));

    // Small print in the buttons changes with the price without rebuilding them under a finger.
    const left = SHARES - c.mine;
    const buys = [...PARCELS.filter((n) => n < left), ...(left && left <= 250 ? [left] : [])].slice(-3);
    if (buys.length) {
      out.push(make('div', { class: 'pair' }, ...buys.map((n) => make('button', { class: 'deal-button', disabled: companies.costOf(c, n) > money,
        on: () => desk.act(companies.buyShares(name, n)) }, make('b', { text: n === left ? `Buy last ${n}` : `Buy ${n}` }), make('small', { text: moneyText(companies.costOf(c, n)) })))));
    }
    if (c.mine) {
      const sells = [...new Set([...PARCELS.filter((n) => n < c.mine), c.mine])].slice(-3);
      out.push(make('div', { class: 'pair' }, ...sells.map((n) => make('button', { class: 'deal-button', on: () => desk.act(companies.sellShares(name, n)) },
        make('b', { text: n === c.mine ? `Sell all ${n}` : `Sell ${n}` }), make('small', { text: moneyText(companies.worthOf(c, n)) })))));
    }
    const next = c.mine < DISCOUNT_AT ? '10% of the shares: a tenth off in its harbours.' : c.mine < VOTE_AT ? '25% of the shares: a vote on what it does.'
      : c.mine < CONTROL_AT ? 'More than 50% of the shares: you are in charge.' : c.mine < SHARES ? '100% of the shares: its ships can join your own fleet.' : '';
    if (next) out.push(make('p', {}, make('small', { text: 'Next' }), make('b', { text: next })));
    else {
      out.push(make('button', { class: 'primary', text: 'Merge it into your own business', on: () => {
        if (confirm(`Merge ${name} into your business? Its ships, property and money become yours, and the company is gone.`)) desk.act(companies.merge(name));
      } }));
    }
    if (c.mine >= VOTE_AT) {
      out.push(desk.choose(companies.controls(c) ? 'Spend its profit on' : 'Your vote: spend its profit on',
        ['No preference', ...POLICIES.map((p) => POLICY[p])], c.wish ? POLICIES.indexOf(c.wish) + 1 : 0, (i) => desk.act(companies.vote(name, POLICIES[i - 1] ?? null))));
    }
    if (companies.controls(c)) out.push(...this.orders(c));
    out.push(...this.politics.relations(c));

    const owners = [c.mine && `You ${part(c.mine)}`, ...Object.entries(c.holders).map(([who, n]) => `${who} ${part(n)}`), companies.loose(c) && `The public ${part(companies.loose(c))}`];
    out.push(make('h3', { text: 'What it has' }), fact('Money', owes(c.money), c.money < 0 ? 'bad' : ''),
      make('p', {}, make('small', { text: 'Owners' }), make('b', { text: owners.filter(Boolean).join(', ') })));
    const ships = companies.ships(c).filter((s) => s.foreign!.role === 'merchant');
    const escorts = companies.ships(c).length - ships.length;
    const fleet = [...ships.map((s) => `${s.name} (${s.spec.name.toLowerCase()})`), escorts ? `${escorts} escort${escorts > 1 ? 's' : ''}` : '',
      ...c.orders.map((o) => `${shipClass(o.classId).spec.name.toLowerCase()} on order`)];
    out.push(make('p', {}, make('small', { text: 'Ships' }), make('b', { text: fleet.filter(Boolean).join(', ') || 'None' })));
    const { ports } = world.land!;
    const property = [...companies.harbours(c).map((id) => `${ports[id]!.name} harbour`), ...companies.plants(c).map((p) => `${PLANTS[p.kind].name.toLowerCase()} at ${ports[p.portId]!.name}`)];
    out.push(make('p', {}, make('small', { text: 'Property' }), make('b', { text: property.join(', ') || 'None' })));
    if (!c.mine) out.push(make('p', { text: 'Own a share to see its accounts.' }));
    else {
      out.push(make('button', { text: this.accounts ? 'Hide its accounts' : 'See its accounts', on: () => { this.accounts = !this.accounts; desk.redraw(); } }));
      if (this.accounts) out.push(...this.books(c));
    }
    return out;
  }

  private books(c: Company): HTMLElement[] {
    const table = (title: string, b: Books): HTMLElement[] => {
      const rows = ENTRIES.filter(([k]) => Math.abs(b[k]) >= 1);
      return [make('h3', { text: title }), ...(rows.length ? rows.map(([k, label]) => fact(label, signed(b[k]), b[k] < 0 ? 'bad' : '')) : [make('p', { text: 'Nothing yet.' })])];
    };
    return [...(c.lastHour ? table('The last full hour', c.lastHour) : []), ...table('Since it was founded', c.books)];
  }

  /** What the owner of more than half the shares may order. The company pays. */
  private orders(c: Company): HTMLElement[] {
    const { world, desk } = this;
    const companies = world.companies!;
    const { estate, land, fleet } = world;
    const out: HTMLElement[] = [make('h3', { text: 'Your orders' })];
    const { routes } = fleet!;
    if (!routes.length) out.push(make('p', { text: 'Its ships find their own work. Make a route under Routes, and you can put them on it.' }));
    for (const s of companies.merchants(c)) {
      const now = routes.findIndex((r) => r.id === s.foreign!.route?.id) + 1;
      const box = make('div', { class: 'stop' }, make('b', { text: s.name }));
      if (routes.length) box.append(desk.choose('Route', ['Finds its own work', ...routes.map((r) => r.name)], now, (i) => desk.act(companies.routeFor(c.name, s.id, routes[i - 1]?.id ?? null))));
      box.append(make('button', { text: s.foreign!.leaving ? 'Keep it after all' : 'Sell it at the next port', on: () => desk.act(companies.sellFor(c.name, s.id)) }));
      out.push(box);
    }
    const types = TYPES_FOR_COMPANIES.map(shipClass);
    out.push(desk.choose('Order a ship with its money', ['Choose', ...types.map((t) => `${t.spec.name}, ${moneyText(t.price)}`)], 0, (i) => {
      if (i) desk.act(companies.orderFor(c.name, types[i - 1]!.id));
    }));
    const ports = land!.ports.filter((p) => estate!.freePlots(p) > 0);
    const sites = ports.flatMap((p) => PLANT_KINDS.filter((k) => k !== 'shipyard' || !p.shipyard).map((kind) => ({ p, kind })));
    out.push(desk.choose('Build with its money', ['Choose', ...sites.map(({ p, kind }) => `${PLANTS[kind].name} at ${p.name}, ${moneyText(PLANTS[kind].price)}`)], 0, (i) => {
      const site = sites[i - 1];
      if (site) desk.act(companies.buildFor(c.name, site.p.id, site.kind));
    }));
    return out;
  }
}
