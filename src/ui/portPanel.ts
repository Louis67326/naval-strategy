import { SHIP_CLASSES, bulkIn } from '../sim/catalog';
import { GOODS } from '../sim/market';
import { STORE_NAME } from '../sim/ordnance';
import { PAINTS } from '../render/paints';
import type { StoreKind } from '../sim/shipSpec';
import type { Ship } from '../sim/ship';
import { moneyText } from '../sim/trade';
import type { World } from '../sim/world';
import { MAX_UPGRADES, UPGRADES, upgradeText } from '../sim/upgrades';
import { Catalogue, type Pictures } from './catalogue';
import { byId, make } from './dom';

const perTonne = (p: number): string => `$${p < 100 ? p.toFixed(1) : Math.round(p).toLocaleString('en-US')}`;
const tonnes = (t: number): string => `${Math.floor(t).toLocaleString('en-US')} t`;
const age = (seconds: number): string =>
  seconds < 90 ? 'now' : seconds < 5400 ? `${Math.round(seconds / 60)} min ago` : `${(seconds / 3600).toFixed(1)} h ago`;

type Tab = 'market' | 'yard' | 'ship' | 'repair' | 'arms' | 'law';

/** Market and shipyard of the port where the ship is tied up. */
export class PortPanel {
  private readonly panel = byId('port-panel');
  private tab: Tab = 'market';
  private readonly catalogue: Catalogue;
  private good = 0;
  private side: 'buy' | 'sell' = 'buy';
  private amount = 0;
  private ship: Ship | null = null;
  private touching = false;
  private drawn = '';
  /** Outcome of the last deal, shown beside the tabs. */
  private result = '';

  constructor(
    private readonly world: World,
    private readonly onDeal: () => void,
    private readonly onLeave: () => void,
    private readonly onSold: () => void,
    private readonly onMoney: () => void,
    pictures: Pictures,
  ) {
    this.catalogue = new Catalogue(pictures);
    // Replacing a button under a finger would lose the tap.
    this.panel.addEventListener('pointerdown', () => { this.touching = true; });
    for (const type of ['pointerup', 'pointercancel']) {
      window.addEventListener(type, () => setTimeout(() => { this.touching = false; }, 300));
    }
  }

  get open(): boolean { return !this.panel.hidden; }

  show(ship: Ship): void {
    this.ship = ship;
    this.result = '';
    this.tab = 'market';
    // Most useful first: if there is cargo aboard, offer to sell it.
    const lot = this.world.trade!.hold(ship.id)[0];
    this.side = lot ? 'sell' : 'buy';
    if (lot) this.good = lot.good;
    this.amount = this.limit();
    this.panel.hidden = false;
    this.draw();
  }
  /** Show a notice here, since the panel covers the usual place. */
  say(message: string): void { this.result = message; this.draw(); }
  hide(): void { this.panel.hidden = true; this.ship = null; }

  /** Prices drift while the panel is open. Redraws only when a shown figure has changed. */
  refresh(): void {
    if (!this.open) return;
    this.catalogue.paint();
    if (this.touching) return;
    if (this.snapshot() !== this.drawn) this.draw();
    // Other ships spend and earn all the time, so money alone must not rebuild the panel.
    else this.panel.querySelector('.money')!.textContent = moneyText(this.world.trade!.money);
  }

  /** Everything on the panel that can change by itself. */
  private snapshot(): string {
    const trade = this.world.trade!;
    const port = this.ship?.dockedAt ?? null;
    if (port === null) return '';
    const minute = (t: number): number => Math.round(t / 60);
    return JSON.stringify([
      Math.round((50 * this.limit()) / (this.world.classOf(this.ship!).capacity || 1)),
      trade.orders.map((o) => minute(o.readyAt - this.world.time)),
      SHIP_CLASSES.map((c) => this.world.orderProblem(c.id, port)),
      this.world.piracy!.wanted > 0, this.tab === 'law' && [this.world.piracy!.fine, this.world.piracy!.fine <= trade.money],
      this.tab === 'yard' && this.world.salePrice(this.ship!.id),
      this.tab === 'ship' && [this.ship!.upgrades, this.ship!.paint, this.ship!.name, UPGRADES.map((u) => this.world.upgradeProblem(this.ship!.id, u))],
      this.ship!.damage.damaged, this.world.ordnance.rearmCost(this.ship!.id), this.world.estate!.income, this.tab === 'repair' && [this.world.repairCost(this.ship!.id), this.world.repairCost(this.ship!.id) <= trade.money],
      this.tab === 'market' && trade.markets[port]!.stock.map((_, i) => perTonne(trade.markets[port]!.quote(i).buy)),
      this.tab === 'market' && trade.reports.map((r) => minute(this.world.time - r.time)),
    ]);
  }

  private limit(): number {
    const trade = this.world.trade!;
    const ship = this.ship!;
    return this.side === 'sell' ? trade.carrying(ship.id, this.good)
      : trade.maxBuy(ship.id, this.world.classOf(ship), ship.dockedAt!, this.good);
  }

  private choose(good: number, side = this.side): void {
    this.good = good;
    this.side = side;
    this.amount = this.limit();
    this.draw();
  }

  private draw(): void {
    const ship = this.ship;
    if (!ship || ship.dockedAt === null) { this.hide(); return; }
    this.drawn = this.snapshot();
    const trade = this.world.trade!;
    const port = trade.port(ship.dockedAt);
    const scroll = this.panel.querySelector('.scroll')?.scrollTop ?? 0;
    const type = this.world.classOf(ship);

    const tabs = make('div', { class: 'tabs' });
    const tab = (id: Tab, text: string): void => {
      tabs.append(make('button', { class: this.tab === id ? 'on' : '', text, on: () => { this.tab = id; this.draw(); } }));
    };
    tab('market', 'Market');
    if (port.shipyard) tab('yard', 'Shipyard');
    else if (this.tab === 'yard') this.tab = 'market';
    tab('ship', 'Ship');
    if (ship.damage.damaged) tab('repair', 'Repairs');
    else if (this.tab === 'repair') this.tab = 'market';
    if (this.world.ordnance.rearmCost(ship.id) > 0) tab('arms', 'Weapons');
    else if (this.tab === 'arms') this.tab = 'market';
    if (this.world.piracy!.wanted > 0) tab('law', 'Fine');
    else if (this.tab === 'law') this.tab = 'market';
    tabs.append(make('p', { class: 'result', text: this.result }));

    this.panel.replaceChildren(
      make('header', {},
        make('h2', { text: port.name }),
        make('div', { class: 'money', text: moneyText(trade.money) }),
        make('button', { text: 'Close', on: () => this.hide() })),
      make('p', { class: 'sub', text: type.capacity
        ? `${ship.name}: hold ${Math.min(100, Math.round((100 * trade.filled(ship.id, type)) / type.capacity))}% full, ${tonnes(trade.loaded(ship.id))} aboard. Room for ${tonnes(type.capacity)} in all.`
        : `${ship.name} carries no cargo` }),
      tabs,
      ...(this.tab === 'market' ? this.market(ship, port.id) : [this.tab === 'yard' ? this.yard(ship, port.id) : this.tab === 'ship' ? this.own(ship) : this.tab === 'law' ? this.law() : this.tab === 'arms' ? this.arms(ship) : this.repairs(ship)]),
    );
    const list = this.panel.querySelector('.scroll');
    if (list) list.scrollTop = scroll;
  }

  private market(ship: Ship, portId: number): HTMLElement[] {
    const trade = this.world.trade!;
    const type = this.world.classOf(ship);
    const list = make('div', { class: 'scroll goods' });
    list.append(make('div', { class: 'row head' },
      make('span', { text: 'Goods' }), make('span', { text: 'Buy' }), make('span', { text: 'Sell' }),
      make('span', { text: 'Aboard' }), make('span', { text: 'Best sale elsewhere' })));
    GOODS.forEach((g, i) => {
      const q = trade.markets[portId]!.quote(i);
      const aboard = trade.carrying(ship.id, i);
      const refused = type.refuses.includes(g.id);
      // Best price the player has seen at a port this ship can use.
      let best = { sell: 0, port: -1 };
      trade.reports.forEach((r, p) => {
        if (p !== portId && trade.port(p).maxLength >= ship.spec.length && r.quotes[i]!.sell > best.sell) {
          best = { sell: r.quotes[i]!.sell, port: p };
        }
      });
      const gain = best.sell - q.buy;
      const row = make('button', { class: `row${i === this.good ? ' on' : ''}${refused && !aboard ? ' off' : ''}`,
        on: () => this.choose(i, trade.carrying(ship.id, i) ? 'sell' : 'buy') },
      make('span', { text: g.name }), make('span', { text: perTonne(q.buy) }), make('span', { text: perTonne(q.sell) }),
      make('span', { text: aboard ? tonnes(aboard) : '–' }),
      make('span', { class: gain > 0 ? 'good' : '' },
        make('b', { text: `${perTonne(best.sell)} ${trade.port(best.port).name}` }),
        make('small', { text: `seen ${age(this.world.time - trade.reports[best.port]!.time)}` })));
      list.append(row);
    });

    const g = GOODS[this.good]!;
    const bulk = bulkIn(type, this.good);
    const limit = this.limit();
    this.amount = Math.min(this.amount, limit);
    const market = trade.markets[portId]!;
    const buying = this.side === 'buy';
    const go = make('button', { class: 'primary' });
    const note = make('div', { class: 'note' });
    const describe = (): void => {
      const n = this.amount;
      const total = buying ? market.costOf(this.good, n) : trade.valueAt(ship.id, portId, this.good, n);
      go.disabled = n <= 0;
      go.textContent = n > 0 ? `${buying ? 'Buy' : 'Sell'} ${tonnes(n)} for ${moneyText(total)}` : buying ? 'Buy' : 'Sell';
      if (n <= 0) {
        note.textContent = !buying ? `No ${g.name.toLowerCase()} aboard`
          : type.refuses.includes(g.id) ? `This ship cannot carry ${g.name.toLowerCase()}`
            : type.capacity - trade.filled(ship.id, type) < bulk ? 'The hold is full' : 'Not enough money';
      } else if (buying) {
        note.textContent = `Average ${perTonne(total / n)} per tonne. Buying more raises the price.${bulk > 1 ? ` Bulky: 1 t takes the room of ${bulk} t.` : ''}${g.spoils ? ` ${Math.round(g.spoils * 100)}% spoils every minute at sea.` : ''}`;
      } else {
        const lot = trade.hold(ship.id).find((l) => l.good === this.good)!;
        const extra = Math.round(total - market.valueOf(this.good, n));
        const profit = Math.round(total - (lot.paid * n) / lot.tonnes);
        note.textContent = `You paid ${perTonne(lot.paid / lot.tonnes)} per tonne. ${profit >= 0 ? 'Profit' : 'Loss'} ${moneyText(Math.abs(profit))}.${extra > 0 ? ` ${moneyText(extra)} of it is extra pay.` : extra < 0 ? ` The price war costs you ${moneyText(-extra)}.` : ''}`;
      }
    };
    const slider = make('input');
    slider.type = 'range';
    slider.min = '0';
    slider.max = String(limit);
    slider.step = '1';
    slider.value = String(this.amount);
    slider.disabled = limit === 0;
    slider.setAttribute('aria-label', 'Tonnes');
    slider.addEventListener('input', () => { this.amount = Number(slider.value); describe(); });
    go.addEventListener('click', () => {
      const result = buying ? this.world.buyGoods(ship.id, this.good, this.amount)
        : this.world.sellGoods(ship.id, this.good, this.amount);
      this.result = result.message;
      this.onDeal();
      if (result.ok) this.onMoney();
      if (result.ok && !buying) {
        // Move on to the next lot to sell, or to buying.
        const next = trade.hold(ship.id)[0];
        this.choose(next ? next.good : this.good, next ? 'sell' : 'buy');
      } else { this.amount = result.ok ? 0 : this.amount; this.draw(); }
    });
    describe();
    const sides = make('div', { class: 'tabs' },
      make('button', { class: buying ? 'on' : '', text: 'Buy', on: () => this.choose(this.good, 'buy') }),
      make('button', { class: buying ? '' : 'on', text: 'Sell', on: () => this.choose(this.good, 'sell') }));
    return [list, make('div', { class: 'deal' },
      make('div', { class: 'line' }, make('strong', { text: g.name }), sides),
      slider, note,
      make('div', { class: 'line' }, go, make('button', { class: 'leave', text: 'Choose destination', on: () => { this.hide(); this.onLeave(); } })))];
  }

  private law(): HTMLElement {
    const piracy = this.world.piracy!;
    const { fine } = piracy;
    return make('div', { class: 'scroll yard' }, make('div', { class: 'ship' },
      make('div', {}, make('strong', { text: 'Clear your name' }),
        make('p', { text: 'Pay the fine and the navy goes home. Or stay out of sight: it forgets a little every minute.' }),
        make('small', { text: `The navy has ${this.world.navy!.strength}. It can only send ships it has paid for, and your fine helps to pay for more.` })),
      make('button', { class: 'primary', disabled: fine > this.world.trade!.money, text: `Pay ${moneyText(fine)}`,
        on: () => { this.result = piracy.payFine().message; this.onDeal(); this.draw(); } })));
  }

  private arms(ship: Ship): HTMLElement {
    const cost = this.world.rearmCost(ship.id);
    const full = ship.spec.stores!;
    const facts = (Object.keys(full) as StoreKind[]).filter((k) => full[k]).map((k) => `${STORE_NAME[k]} ${ship.stores![k]} of ${full[k]}`);
    return make('div', { class: 'scroll yard' }, make('div', { class: 'ship' },
      make('div', {}, make('strong', { text: `Load ${ship.name}` }), make('p', { text: facts.join('  ·  ') })),
      make('button', { class: 'primary', disabled: cost > this.world.trade!.money, text: cost ? `Fill up for ${moneyText(cost)}` : 'Fill up for free',
        on: () => { this.result = this.world.rearm(ship.id).message; this.onDeal(); this.draw(); } })));
  }

  private repairs(ship: Ship): HTMLElement {
    const cost = this.world.repairCost(ship.id);
    const { damage } = ship;
    const facts = damage.systems.filter((q) => q.health < 1).map((q) => `${q.name} ${Math.round(q.health * 100)}%`);
    const hull = Math.round((damage.wreck.reduce((a, b) => a + b, 0) / damage.count) * 100);
    if (hull > 0) facts.unshift(`Hull damage ${hull}%`);
    return make('div', { class: 'scroll yard' }, make('div', { class: 'ship' },
      make('div', {}, make('strong', { text: `Repair ${ship.name}` }), make('p', { text: facts.join('  ·  ') || 'Minor damage' }),
        make('small', { text: 'Harbour crews pump the ship out and close holes free of charge.' })),
      make('button', { class: 'primary', disabled: cost > this.world.trade!.money, text: cost ? `Repair for ${moneyText(cost)}` : 'Repair for free',
        on: () => { this.result = this.world.repair(ship.id).message; this.onDeal(); this.draw(); } })));
  }

  /** Name, colour and upgrades of the ship in harbour. */
  private own(ship: Ship): HTMLElement {
    const { world } = this;
    const type = world.classOf(ship);
    const said = (message: string): void => { this.result = message; this.onDeal(); this.draw(); };
    const colours = make('div', { class: 'colours' });
    const swatch = (name: string, paint: number | null, colour: string | null): void => {
      const b = make('button', { class: ship.paint === paint ? 'on' : '', text: colour ? '' : name, on: () => { world.paint(ship.id, paint); said(`${ship.name} is painted.`); } });
      b.setAttribute('aria-label', name);
      if (colour) b.style.background = colour;
      colours.append(b);
    };
    swatch('As built', null, null);
    PAINTS.forEach((p, i) => swatch(p.name, i, `#${p.colour.toString(16).padStart(6, '0')}`));
    const list = make('div', { class: 'scroll yard' },
      make('div', { class: 'ship' }, make('div', {}, make('strong', { text: ship.name }), make('p', { text: type.spec.name })),
        make('button', { text: 'Change the name', on: () => {
          const name = prompt('Name of the ship', ship.name);
          if (name !== null) said(world.rename(ship.id, name).message);
        } })),
      make('div', { class: 'ship' }, make('div', {}, make('strong', { text: 'Hull colour' }), colours)),
      make('p', { class: 'sub', text: `Upgrades: ${ship.upgrades.length} of ${MAX_UPGRADES} fitted` }));
    for (const id of UPGRADES) {
      const text = upgradeText(type, id);
      if (!text) continue;
      const problem = world.upgradeProblem(ship.id, id);
      const cost = world.upgradeCost(ship.id, id);
      const price = cost ? moneyText(cost) : 'nothing';
      list.append(make('div', { class: 'ship' },
        make('div', {}, make('strong', { text: text.name }), make('p', { text: text.does }), ...(problem && problem !== 'Fitted' ? [make('small', { text: `${problem}.` })] : [])),
        make('button', { class: 'primary', disabled: problem !== null, text: problem === 'Fitted' ? 'Fitted' : problem ? price : `Fit for ${price}`, on: () => { const r = world.upgrade(ship.id, id); said(r.message); if (r.ok) this.onMoney(); } })));
    }
    return list;
  }

  private yard(ship: Ship, portId: number): HTMLElement {
    const trade = this.world.trade!;
    const list = make('div', { class: 'scroll yard' });
    for (const o of trade.orders) {
      const left = Math.max(0, o.readyAt - this.world.time);
      const name = SHIP_CLASSES.find((c) => c.id === o.classId)!.spec.name;
      list.append(make('p', { class: 'building', text: `${name} building at ${trade.port(o.portId).name}: ${Math.ceil(left / 60)} min left` }));
    }
    const price = this.world.salePrice(ship.id);
    list.append(make('div', { class: 'ship' },
      make('div', {}, make('strong', { text: `Sell ${ship.name}` }),
        make('p', { text: typeof price === 'string' ? price : 'The yard pays at most a quarter of what the ship and its upgrades cost.' })),
      make('button', { disabled: typeof price === 'string', text: typeof price === 'string' ? 'Sell' : `Sell for ${moneyText(price)}`,
        on: () => {
          if (!confirm(`Sell ${ship.name}?`)) return;
          const result = this.world.sellShip(ship.id);
          this.onDeal();
          if (result.ok) { this.hide(); this.onSold(); } else { this.result = result.message; this.draw(); }
        } })));
    list.append(this.catalogue.groups(() => this.draw()));
    this.catalogue.clear();
    for (const c of this.catalogue.classes) {
      const cost = this.world.estate!.shipPrice(c.price, portId);
      const tooLong = c.spec.length > trade.port(portId).maxLength;
      const problem = tooLong ? 'Too long for this port.' : this.world.orderProblem(c.id, portId);
      list.append(this.catalogue.offer(c, make('button', { class: 'primary', disabled: problem !== null, text: problem ? moneyText(cost) : `Buy for ${moneyText(cost)}`,
        on: () => {
          this.result = this.world.orderShip(c.id, portId).message;
          this.onDeal();
          this.draw();
        } }), ...(problem ? [make('small', { text: problem })] : [])));
    }
    return list;
  }
}
