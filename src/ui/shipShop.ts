import { shipClass, type Group, type ShipClass } from '../sim/catalog';
import type { Ship } from '../sim/ship';
import { moneyText, type Result } from '../sim/trade';
import type { World } from '../sim/world';
import { Catalogue, type Pictures } from './catalogue';
import { choose, make, segments, watchTouch } from './dom';
import { PRICES, SORTS, compare, findShips, priceOf, type Wish } from './shopping';

const GROUPS: readonly (readonly [Group, string])[] = [['cargo', 'Cargo'], ['people', 'Passengers'], ['fishing', 'Fishing'], ['support', 'Support'], ['war', 'Warships']];

/** Buying a new ship: first which ship, with two side by side if wanted, then which yard builds it. In a harbour its own yard builds it. */
export class ShipShop {
  readonly page = make('div', { class: 'shop' });
  private readonly top = make('div', { class: 'shop-top' });
  private readonly list = make('div', { class: 'scroll offers' });
  private readonly catalogue: Catalogue;
  private readonly wish: Wish = { group: 'cargo', price: null, harbour: null, sort: 'price' };
  private chosen: ShipClass | null = null;
  /** One ship picked to compare, or two being compared. */
  private pair: string[] = [];
  private drawn = '';
  /** Yards are suggested by how near they are to this ship. */
  private ship: Ship | null = null;
  private readonly touching: () => boolean;

  /** `portId` is the yard to buy from, or null to choose among all. */
  constructor(private readonly world: World, pictures: Pictures, public portId: number | null, private readonly done: (result: Result | null) => void) {
    this.catalogue = new Catalogue(pictures);
    this.page.append(this.top, this.list);
    this.page.hidden = true;
    this.touching = watchTouch(this.page);
  }

  get open(): boolean { return !this.page.hidden; }
  show(ship: Ship | null): void { this.ship = ship; this.chosen = null; this.pair = []; this.page.hidden = false; this.draw(true); }
  hide(): void { this.page.hidden = true; }

  refresh(): void {
    if (!this.open) return;
    this.catalogue.paint();
    if (!this.touching() && !(document.activeElement instanceof HTMLSelectElement) && this.snapshot() !== this.drawn) this.draw();
  }

  private get found(): ShipClass[] { return findShips(this.world, this.wish, this.portId ?? undefined); }
  private snapshot(): string {
    const classes = this.pair.length === 2 ? this.pair.map(shipClass) : this.chosen ? [this.chosen] : this.found;
    return JSON.stringify([classes.map((c) => [c.id, this.problem(c), this.world.yards(c.id).map((y) => [y.port.id, Math.round(y.price)])])]);
  }
  private problem(c: ShipClass): string | null {
    if (this.portId !== null && c.spec.length > this.world.land!.ports[this.portId]!.maxLength) return 'Too long for this harbour.';
    return this.world.orderProblem(c.id, this.portId ?? undefined);
  }

  private draw(fromTop = false): void {
    this.drawn = this.snapshot();
    this.catalogue.clear();
    const scroll = this.list.scrollTop;
    const [top, list] = this.pair.length === 2 ? this.comparison() : this.chosen ? this.yards(this.chosen) : this.offers();
    this.top.replaceChildren(...top);
    this.list.replaceChildren(...list);
    this.list.scrollTop = fromTop ? 0 : scroll;
  }

  /** The button that buys, from this yard or the nearest. */
  private buy(c: ShipClass): HTMLElement[] {
    const problem = this.problem(c);
    const { money } = this.world.trade!;
    const yards = this.portId === null ? this.world.yards(c.id, this.ship?.position) : [];
    // The nearest may ask more than there is money for when another does not.
    const yard = yards.find((y) => y.price <= money) ?? yards[0];
    const portId = this.portId ?? yard?.port.id ?? null;
    const price = priceOf(this.world, c, portId ?? undefined);
    const text = !Number.isFinite(price) ? 'Not for sale' : problem ? moneyText(price) : `Buy for ${moneyText(price)}`;
    return [
      make('button', { class: 'primary', disabled: problem !== null, text, on: () => {
        if (portId !== null) this.done(this.world.orderShip(c.id, portId));
      } }),
      ...(problem ? [make('small', { text: problem })] : []),
      ...(!problem && yard ? [make('small', { text: `Built at ${yard.port.name}${this.ship ? `, ${(yard.away / 1000).toFixed(1)} km away` : ''}` })] : []),
      ...(!problem && yards.length > 1 ? [make('button', { text: 'Another yard', on: () => { this.pair = []; this.chosen = c; this.draw(true); } })] : [])];
  }

  private offers(): [HTMLElement[], HTMLElement[]] {
    const { wish, world } = this;
    const again = (): void => this.draw(true);
    const { ports } = world.land!;
    const where: [Wish['harbour'], string][] = [[null, 'Any harbour'], ['all', 'All harbours'], ...ports.map((p): [number, string] => [p.id, p.name])];
    const filters = make('div', { class: 'filters' },
      choose('Price', PRICES.map(([, t]) => t), PRICES.findIndex(([v]) => v === wish.price), (i) => { wish.price = PRICES[i]![0]; again(); }),
      choose('Must fit', where.map(([, t]) => t), where.findIndex(([v]) => v === wish.harbour), (i) => { wish.harbour = where[i]![0]; again(); }),
      choose('Order', SORTS.map(([, t]) => t), SORTS.findIndex(([v]) => v === wish.sort), (i) => { wish.sort = SORTS[i]![0]; again(); }));
    const first = this.pair[0];
    const top = [
      ...(this.portId === null ? [make('header', {}, make('button', { class: 'square', icon: 'back', label: 'Back to the map', on: () => this.done(null) }), make('h2', { text: 'Buy a new ship' }), make('div', { class: 'money', text: moneyText(world.trade!.money) }))] : []),
      segments(GROUPS, wish.group, (g) => { wish.group = g; again(); }, 'Job'), filters,
      ...(first ? [make('div', { class: 'line note' }, make('p', { text: `Choose a ship to compare with the ${shipClass(first).spec.name}.` }), make('button', { text: 'Cancel', on: () => { this.pair = []; this.draw(); } }))] : []),
    ];
    const { found } = this;
    const list = found.map((c) => this.catalogue.offer(c, ...this.buy(c),
      make('button', { class: c.id === first ? 'on' : '', text: c.id === first ? 'Chosen' : first ? 'Compare with it' : 'Compare', on: () => {
        this.pair = c.id === first ? [] : [...this.pair, c.id];
        this.draw(this.pair.length === 2);
      } })));
    if (!found.length) {
      list.push(make('div', { class: 'card' }, make('p', { text: 'No ship fits all of that.' }), make('button', { text: 'Show all', on: () => { wish.price = null; wish.harbour = null; again(); } })));
    }
    return [top, list];
  }

  private yards(c: ShipClass): [HTMLElement[], HTMLElement[]] {
    const yards = this.world.yards(c.id, this.ship?.position);
    const { money } = this.world.trade!;
    return [
      [make('header', {}, make('button', { class: 'square', icon: 'back', label: 'Choose another ship', on: () => { this.chosen = null; this.draw(true); } }), make('h2', { text: 'Which yard should build it?' }), make('div', { class: 'money', text: moneyText(money) })),
        make('p', { text: 'Your ships can be anywhere. The new one waits for you at the yard.' })],
      [...yards.map(({ port, price, away }, i) => {
        const near = this.ship ? `${(away / 1000).toFixed(1)} km from ${this.ship.name}` : '';
        return make('div', { class: 'card line' },
          make('div', {}, make('h3', { text: port.name }), make('small', { text: i === 0 && yards.length > 1 ? `Nearest, ${near}` : near })),
          make('button', { class: i === 0 ? 'primary' : '', disabled: price > money, text: price > money ? `${moneyText(price)} is too much` : `Buy for ${moneyText(price)}`, on: () => this.done(this.world.orderShip(c.id, port.id)) }));
      }), this.catalogue.offer(c)],
    ];
  }

  private comparison(): [HTMLElement[], HTMLElement[]] {
    const [a, b] = this.pair.map(shipClass) as [ShipClass, ShipClass];
    const head = make('div', { class: 'versus heads' }, make('span'), ...[a, b].map((c) => make('div', { class: 'look' }, this.catalogue.picture(c.spec), make('h3', { text: c.spec.name }), ...this.buy(c))));
    return [
      [make('header', {}, make('button', { class: 'square', icon: 'back', label: 'Back to all ships', on: () => { this.pair = []; this.draw(true); } }), make('h2', { text: 'Side by side' }))],
      [head, ...compare(this.world, a, b).map((r) => make('div', { class: 'versus' }, make('span', { text: r.label }),
        ...r.values.map((v, i) => make('b', { class: r.better === i ? 'better' : '', text: r.better === i ? `${v} ✓` : v })))),
      make('small', { text: '✓ marks the better of the two.' })],
    ];
  }
}
