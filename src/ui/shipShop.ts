import type { ShipClass } from '../sim/catalog';
import { moneyText, type Result } from '../sim/trade';
import type { Ship } from '../sim/ship';
import type { World } from '../sim/world';
import { Catalogue, type Pictures } from './catalogue';
import { make } from './dom';

/** Buying a new ship from anywhere: first which ship, then which yard builds it. */
export class ShipShop {
  readonly page = make('div', { class: 'scroll yard shop' });
  private readonly catalogue: Catalogue;
  private chosen: ShipClass | null = null;
  private drawn = '';
  /** Yards are suggested by how near they are to this ship. */
  private ship: Ship | null = null;

  constructor(private readonly world: World, pictures: Pictures, private readonly done: (result: Result | null) => void) {
    this.catalogue = new Catalogue(pictures);
    this.page.hidden = true;
  }

  get open(): boolean { return !this.page.hidden; }
  show(ship: Ship | null): void { this.ship = ship; this.chosen = null; this.page.hidden = false; this.draw(); this.page.scrollTop = 0; }
  hide(): void { this.page.hidden = true; }

  refresh(touching: boolean): void {
    if (!this.open) return;
    this.catalogue.paint();
    if (!touching && this.snapshot() !== this.drawn) this.draw();
  }

  private snapshot(): string {
    const classes = this.chosen ? [this.chosen] : this.catalogue.classes;
    return JSON.stringify([this.catalogue.group, this.chosen?.id, this.ship?.name,
      classes.map((c) => [this.world.orderProblem(c.id), this.world.yards(c.id).map((y) => [y.port.id, Math.round(y.price)])])]);
  }

  private draw(): void {
    this.drawn = this.snapshot();
    this.catalogue.clear();
    const scroll = this.page.scrollTop;
    this.page.replaceChildren(...(this.chosen ? this.yardPage(this.chosen) : this.shipPage()));
    this.page.scrollTop = scroll;
  }

  private go(chosen: ShipClass | null): void { this.chosen = chosen; this.draw(); this.page.scrollTop = 0; }

  private shipPage(): HTMLElement[] {
    return [
      make('div', { class: 'pair' }, make('button', { text: 'Back to the map', on: () => this.done(null) }),
        make('p', { text: 'Your ships can be anywhere. The new one waits for you at the yard that builds it.' })),
      this.catalogue.groups(() => this.go(null)),
      ...this.catalogue.classes.map((c) => {
        const problem = this.world.orderProblem(c.id);
        const least = Math.min(...this.world.yards(c.id).map((y) => y.price));
        return this.catalogue.offer(c,
          make('button', { class: 'primary', disabled: problem !== null, text: Number.isFinite(least) ? moneyText(least) : 'Not for sale', on: () => this.go(c) }),
          ...(problem ? [make('small', { text: problem })] : []));
      }),
    ];
  }

  private yardPage(c: ShipClass): HTMLElement[] {
    const yards = this.world.yards(c.id, this.ship?.position);
    const money = this.world.trade!.money;
    return [
      make('div', { class: 'pair' }, make('button', { text: 'Choose another ship', on: () => this.go(null) }), make('p', { text: 'Which yard should build it?' })),
      this.catalogue.offer(c),
      ...yards.map(({ port, price, away }, i) => {
        const near = this.ship ? `${(away / 1000).toFixed(1)} km from ${this.ship.name}` : '';
        return make('div', { class: 'ship' },
          make('div', {}, make('strong', { text: port.name }), make('p', { text: i === 0 && yards.length > 1 ? `Nearest, ${near}` : near })),
          make('button', { class: i === 0 ? 'primary' : '', disabled: price > money, text: price > money ? `${moneyText(price)} is too much` : `Buy for ${moneyText(price)}`, on: () => {
            const result = this.world.orderShip(c.id, port.id);
            this.done(result);
          } }));
      }),
    ];
  }
}
