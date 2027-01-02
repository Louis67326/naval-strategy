import { LIVERIES, PAINTS } from '../render/paints';
import { bulkIn, shipClass } from '../sim/catalog';
import { GOODS } from '../sim/market';
import { STORE_NAME } from '../sim/ordnance';
import type { Ship } from '../sim/ship';
import type { StoreKind } from '../sim/shipSpec';
import { moneyText } from '../sim/trade';
import { MAX_UPGRADES, UPGRADES, upgradeText } from '../sim/upgrades';
import type { World } from '../sim/world';
import type { Pictures } from './catalogue';
import { deals, type Deal } from './deals';
import { byId, make, segments, watchTouch } from './dom';
import { ShipShop } from './shipShop';

const perTonne = (p: number): string => `$${p < 100 ? p.toFixed(1) : Math.round(p).toLocaleString('en-US')}`;
const tonnes = (t: number): string => `${Math.floor(t).toLocaleString('en-US')} t`;
const age = (seconds: number): string =>
  seconds < 90 ? 'now' : seconds < 5400 ? `${Math.round(seconds / 60)} min ago` : `${(seconds / 3600).toFixed(1)} h ago`;
/** Estimates are shown without digits nobody can rely on. */
const rough = (m: number): string => { const s = 10 ** Math.max(0, Math.floor(Math.log10(Math.abs(m) || 1)) - 1); return moneyText(Math.round(m / s) * s); };
const keyOf = (d: Deal): string => `${d.good}|${d.portId}`;

type Tab = 'market' | 'yard' | 'ship' | 'repair' | 'arms' | 'law';
export interface PortActions {
  /** Something worth saving has changed. */
  changed(): void;
  /** Open the fleet map to choose where to go. */
  map(): void;
  /** Cast off for this port. */
  depart(ship: Ship, portId: number): void;
  sold(): void;
  money(): void;
}

/** Trade, repairs and shipyard of the port where the ship is tied up. */
export class PortPanel {
  private readonly panel = byId('port-panel');
  private tab: Tab = 'market';
  private readonly shop: ShipShop;
  /** Goods picked from the list, to buy or sell an exact amount. */
  private good: number | null = null;
  private side: 'buy' | 'sell' = 'buy';
  private amount = 0;
  private ship: Ship | null = null;
  private drawn = '';
  /** Outcome of the last deal. */
  private result = '';
  /** The trip on the large card stays there until another is chosen, even if prices drift. */
  private chosen: string | null = null;
  private found: { at: number; list: Deal[] } = { at: -Infinity, list: [] };
  private readonly touching: () => boolean;

  constructor(private readonly world: World, private readonly actions: PortActions, pictures: Pictures) {
    this.shop = new ShipShop(world, pictures, 0, (result) => { if (result) this.said(result.message); });
    this.touching = watchTouch(this.panel);
  }

  get open(): boolean { return !this.panel.hidden; }

  show(ship: Ship): void {
    this.ship = ship;
    this.result = '';
    this.tab = 'market';
    this.good = null;
    this.chosen = null;
    this.found.at = -Infinity;
    this.panel.hidden = false;
    this.draw(true);
  }
  /** Show a notice here, since the panel covers the usual place. */
  say(message: string): void { this.result = message; this.draw(); }
  hide(): void { this.panel.hidden = true; this.ship = null; this.shop.hide(); }
  private said(message: string): void { this.result = message; this.actions.changed(); this.found.at = -Infinity; this.draw(); }

  /** Prices drift while the panel is open. Redraws only when a shown figure has changed. */
  refresh(): void {
    if (!this.open) return;
    if (this.tab === 'yard') this.shop.refresh();
    if (this.touching()) return;
    if (this.snapshot() !== this.drawn) this.draw();
    // Other ships spend and earn all the time, so money alone must not rebuild the panel.
    else this.panel.querySelector('.money')!.textContent = moneyText(this.world.trade!.money);
  }

  private get deals(): Deal[] {
    const now = performance.now();
    if (now - this.found.at > 1000) this.found = { at: now, list: deals(this.world, this.ship!) };
    return this.found.list;
  }

  /** Everything on the panel that can change by itself. */
  private snapshot(): string {
    const trade = this.world.trade!;
    const ship = this.ship!;
    const port = ship.dockedAt;
    if (port === null) return '';
    const { world } = this;
    const minute = (t: number): number => Math.round(t / 60);
    return JSON.stringify([
      trade.orders.map((o) => minute(o.readyAt - world.time)),
      world.piracy!.wanted > 0, this.tab === 'law' && [world.piracy!.fine, world.piracy!.fine <= trade.money],
      this.tab === 'ship' && [ship.upgrades, ship.paint, ship.livery, ship.name, UPGRADES.map((u) => world.upgradeProblem(ship.id, u)), world.salePrice(ship.id)],
      ship.damage.damaged, world.ordnance.rearmCost(ship.id), this.tab === 'repair' && [world.repairCost(ship.id), world.repairCost(ship.id) <= trade.money],
      this.tab === 'market' && [
        this.good !== null && Math.round((50 * this.limit(this.good)) / (world.classOf(ship).capacity || 1)),
        trade.markets[port]!.stock.map((_, i) => perTonne(trade.markets[port]!.quote(i).buy)),
        trade.reports.map((r) => minute(world.time - r.time)), this.deals.slice(0, 4).map((d) => [keyOf(d), d.tonnes, rough(d.profit)])],
    ]);
  }

  private limit(good: number): number {
    const trade = this.world.trade!;
    const ship = this.ship!;
    return this.side === 'sell' ? trade.carrying(ship.id, good) : trade.maxBuy(ship.id, this.world.classOf(ship), ship.dockedAt!, good);
  }

  private choose(good: number | null, side = this.side): void {
    this.good = good;
    this.side = side;
    this.amount = good === null ? 0 : this.limit(good);
    this.draw();
  }

  private draw(fromTop = false): void {
    const { ship, world } = this;
    if (!ship || ship.dockedAt === null) { this.hide(); return; }
    const trade = world.trade!;
    const port = trade.port(ship.dockedAt);
    const scroll = this.panel.querySelector('.scroll')?.scrollTop ?? 0;
    const type = world.classOf(ship);

    const tabs: [Tab, string][] = [['market', 'Trade']];
    if (port.shipyard) tabs.push(['yard', 'Shipyard']);
    if (ship.damage.damaged) tabs.push(['repair', 'Repairs']);
    if (world.ordnance.rearmCost(ship.id) > 0) tabs.push(['arms', 'Weapons']);
    if (world.piracy!.wanted > 0) tabs.push(['law', 'Fine']);
    tabs.push(['ship', 'Your ship']);
    if (!tabs.some(([id]) => id === this.tab)) this.tab = 'market';
    this.drawn = this.snapshot();
    if (this.tab !== 'yard') this.shop.hide();

    const hold = type.capacity ? `hold ${Math.min(100, Math.round((100 * trade.filled(ship.id, type)) / type.capacity))}% full, ${tonnes(trade.loaded(ship.id))} of ${tonnes(type.capacity)}` : type.cabins ? `cabins for ${type.cabins.toLocaleString('en-US')} passengers` : 'carries no cargo';
    this.panel.replaceChildren(
      make('header', {}, make('h2', { text: port.name }), make('div', { class: 'money', text: moneyText(trade.money) }),
        make('button', { class: 'square', icon: 'close', label: 'Close', on: () => this.hide() })),
      segments(tabs, this.tab, (id) => { this.tab = id; this.result = ''; if (id === 'yard') this.shop.hide(); this.draw(true); }, 'Parts of the harbour'),
      make('p', { class: 'result', text: this.result || `${ship.name}: ${hold}` }),
      ...(this.tab === 'market' ? this.market(ship, port.id) : this.tab === 'yard' ? this.yard(ship, port.id) : [this.tab === 'ship' ? this.own(ship) : this.tab === 'law' ? this.law() : this.tab === 'arms' ? this.arms(ship) : this.repairs(ship)]),
    );
    const list = this.panel.querySelector('.scroll');
    if (list) list.scrollTop = fromTop ? 0 : scroll;
  }

  // ---- Trade ---------------------------------------------------------------------------

  /** The best thing to do from here, and a few others. */
  private trips(ship: Ship): HTMLElement[] {
    const { world } = this;
    const all = this.deals;
    const deal = all.find((d) => keyOf(d) === this.chosen) ?? all[0];
    if (!deal) {
      const text = world.trade!.hold(ship.id).length ? '' : world.classOf(ship).capacity ? 'Nothing here pays more elsewhere at the moment. Prices recover within minutes, or try another harbour.' : `${ship.name} is not a cargo ship. Give it orders on the fleet map.`;
      return text ? [make('p', { class: 'card', text })] : [];
    }
    this.chosen = keyOf(deal);
    const best = deal === all[0];
    const { name } = world.trade!.port(deal.portId);
    const what = deal.good === null ? 'the cargo' : GOODS[deal.good]!.name.toLowerCase();
    const title = deal.kind === 'here' ? 'Sell the cargo here' : deal.kind === 'people' ? `Passengers to ${name}` : deal.good === null ? `Take the cargo to ${name}` : `${GOODS[deal.good]!.name} to ${name}`;
    const word = deal.profit >= 0 ? 'Profit' : 'Loss';
    const facts = deal.kind === 'here' ? `The cargo cost ${moneyText(deal.cost)}.`
      : [`${Math.max(1, Math.ceil(deal.minutes))} min at normal speed`, deal.kind === 'people' ? `fares about ${rough(deal.value)}` : `sells for about ${rough(deal.value)}`, ...(deal.fuel > 1 ? [`fuel ${rough(deal.fuel)}`] : ['fuel is free']), ...(deal.dues ? [`dues ${moneyText(deal.dues)}`] : [])].join('  ·  ');
    const go = make('button', { class: 'primary', on: () => this.follow(ship, deal),
      text: deal.kind === 'here' ? `Sell everything for ${moneyText(deal.value)}` : deal.good === null ? `Set sail for ${name}` : `Buy ${tonnes(deal.tonnes)} for ${moneyText(deal.cost)}` });
    const seen = deal.kind === 'trip' && deal.good !== null ? world.time - world.trade!.reports[deal.portId]!.time : 0;
    const card = make('div', { class: 'card deal' },
      make('small', { text: best ? deal.kind === 'here' ? 'Best now' : 'Best trip from here: most money for the time' : 'Your choice' }),
      make('div', { class: 'line' }, make('h3', { text: title }), make('b', { class: `gain ${deal.profit >= 0 ? 'good' : 'bad'}`, text: `${word} ${deal.kind === 'here' ? moneyText(Math.abs(deal.profit)) : `about ${rough(Math.abs(deal.profit))}`}` })),
      make('small', { text: facts + (seen > 900 ? `  ·  prices for ${what} seen ${age(seen)}` : '') }), go);
    const others = all.filter((d) => d !== deal).slice(0, 3);
    return [card, ...(others.length ? [make('div', { class: 'others' }, ...others.map((d) => {
      const there = world.trade!.port(d.portId).name;
      return make('button', { class: 'item', on: () => { this.chosen = keyOf(d); this.draw(true); } },
        make('b', { text: d.kind === 'here' ? 'Sell here' : d.kind === 'people' ? `Passengers to ${there}` : d.good === null ? `To ${there}` : `${GOODS[d.good]!.name} to ${there}` }),
        make('small', { class: d.profit >= 0 ? 'good' : 'bad', text: `${d.profit >= 0 ? 'Profit' : 'Loss'} ${rough(Math.abs(d.profit))}${d.kind === 'here' ? '' : `, ${Math.max(1, Math.ceil(d.minutes))} min`}` }));
    }))] : [])];
  }

  private follow(ship: Ship, deal: Deal): void {
    const { world } = this;
    if (deal.kind === 'here') {
      const before = world.trade!.money;
      let last = '';
      const lots = [...world.trade!.hold(ship.id)];
      for (const l of lots) last = world.sellGoods(ship.id, l.good, l.tonnes).message;
      this.chosen = null;
      this.actions.money();
      this.said(lots.length === 1 ? last : `Sold everything for ${moneyText(world.trade!.money - before)}.`);
    } else if (deal.good === null) this.actions.depart(ship, deal.portId);
    else {
      const result = world.buyGoods(ship.id, deal.good, Math.min(deal.tonnes, world.trade!.maxBuy(ship.id, world.classOf(ship), ship.dockedAt!, deal.good)));
      if (result.ok) { this.chosen = `null|${deal.portId}`; this.actions.money(); }
      this.said(result.message);
    }
    this.panel.querySelector('.scroll')?.scrollTo(0, 0);
  }

  private market(ship: Ship, portId: number): HTMLElement[] {
    const trade = this.world.trade!;
    const type = this.world.classOf(ship);
    const list = make('div', { class: 'scroll goods' }, ...this.trips(ship));
    if (type.cabins) {
      list.append(make('p', { class: 'card', text: 'Passengers come aboard as soon as you choose where to go, and pay when they arrive. Fast and comfortable ships earn more. Fares on one passage fall when many have just travelled, and rise again within minutes.' }));
      return [list, make('div', { class: 'foot line' }, make('button', { class: 'leave', text: 'Choose on the map', icon: 'map', on: () => { this.hide(); this.actions.map(); } }))];
    }
    list.append(make('div', { class: 'row head' },
      make('span', { text: 'Goods, $ per tonne' }), make('span', { text: 'Buy' }), make('span', { text: 'Sell' }),
      make('span', { text: 'Aboard' }), make('span', { text: 'Best sale elsewhere' })));
    GOODS.forEach((g, i) => {
      const q = trade.markets[portId]!.quote(i);
      const aboard = trade.carrying(ship.id, i);
      const refused = type.refuses.includes(g.id);
      // Best price the player has seen at a port this ship can use.
      let best = { sell: 0, port: -1 };
      trade.reports.forEach((r, p) => {
        if (p !== portId && trade.port(p).maxLength >= ship.spec.length && r.quotes[i]!.sell > best.sell) best = { sell: r.quotes[i]!.sell, port: p };
      });
      const gain = best.sell > q.buy;
      const aside = refused && !aboard;
      list.append(make('button', { class: `row${i === this.good ? ' on' : ''}${aside ? ' off' : ''}`, on: () => (i === this.good ? this.choose(null) : this.choose(i, aboard ? 'sell' : 'buy')) },
        make('span', { text: g.name }), make('span', { text: perTonne(q.buy) }), make('span', { text: perTonne(q.sell) }),
        make('span', { text: aboard ? tonnes(aboard) : '–' }),
        make('span', { class: gain && !aside ? 'good' : '' },
          make('b', { text: `${gain && !aside ? '▲ ' : ''}${perTonne(best.sell)} ${trade.port(best.port).name}` }),
          make('small', { text: aside ? 'not for this ship' : `seen ${age(this.world.time - trade.reports[best.port]!.time)}` }))));
    });
    const leave = make('button', { class: 'leave', text: 'Choose on the map', icon: 'map', on: () => { this.hide(); this.actions.map(); } });
    return [list, this.good === null
      ? make('div', { class: 'foot line' }, make('small', { text: 'Tap goods to buy or sell an exact amount.' }), leave)
      : this.exact(ship, portId, this.good, leave)];
  }

  /** Buy or sell a chosen amount of one kind of goods. */
  private exact(ship: Ship, portId: number, good: number, leave: HTMLElement): HTMLElement {
    const trade = this.world.trade!;
    const type = this.world.classOf(ship);
    const g = GOODS[good]!;
    const bulk = bulkIn(type, good);
    const limit = this.limit(good);
    this.amount = Math.min(this.amount, limit);
    const market = trade.markets[portId]!;
    const buying = this.side === 'buy';
    const go = make('button', { class: 'primary' });
    const note = make('div', { class: 'note' });
    const describe = (): void => {
      const n = this.amount;
      const total = buying ? market.costOf(good, n) : trade.valueAt(ship.id, portId, good, n);
      go.disabled = n <= 0;
      go.textContent = n > 0 ? `${buying ? 'Buy' : 'Sell'} ${tonnes(n)} for ${moneyText(total)}` : buying ? 'Buy' : 'Sell';
      if (n <= 0) {
        note.textContent = !buying ? `No ${g.name.toLowerCase()} aboard`
          : type.refuses.includes(g.id) ? `This ship cannot carry ${g.name.toLowerCase()}`
            : type.capacity - trade.filled(ship.id, type) < bulk ? 'The hold is full' : 'Not enough money';
      } else if (buying) {
        note.textContent = `Average ${perTonne(total / n)} per tonne. Buying more raises the price.${bulk > 1 ? ` Bulky: 1 t takes the room of ${bulk} t.` : ''}${g.spoils ? ` ${Math.round(g.spoils * 100)}% spoils every minute at sea.` : ''}`;
      } else {
        const lot = trade.hold(ship.id).find((l) => l.good === good)!;
        const extra = Math.round(total - market.valueOf(good, n));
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
      const result = buying ? this.world.buyGoods(ship.id, good, this.amount) : this.world.sellGoods(ship.id, good, this.amount);
      if (result.ok) { this.good = null; this.chosen = null; this.actions.money(); }
      this.said(result.message);
    });
    describe();
    return make('div', { class: 'foot' },
      make('div', { class: 'line' }, make('h3', { text: g.name }),
        segments([['buy', 'Buy'], ['sell', 'Sell']] as const, this.side, (s) => this.choose(good, s)),
        make('button', { class: 'square', icon: 'close', label: 'Back to all goods', on: () => this.choose(null) })),
      slider, note, make('div', { class: 'line' }, go, leave));
  }

  // ---- The other parts of the harbour ------------------------------------------------------

  private card(title: string, text: string, small: string, button: HTMLElement): HTMLElement {
    return make('div', { class: 'card line' }, make('div', {}, make('h3', { text: title }), ...(text ? [make('p', { text })] : []), ...(small ? [make('small', { text: small })] : [])), button);
  }

  private law(): HTMLElement {
    const piracy = this.world.piracy!;
    const { fine } = piracy;
    return make('div', { class: 'scroll offers' }, this.card('Clear your name', 'Pay the fine and the navy goes home. Or stay out of sight: it forgets a little every minute.',
      `The navy has ${this.world.navy!.strength}. It can only send ships it has paid for, and your fine helps to pay for more.`,
      make('button', { class: 'primary', disabled: fine > this.world.trade!.money, text: `Pay ${moneyText(fine)}`, on: () => this.said(piracy.payFine().message) })));
  }

  private arms(ship: Ship): HTMLElement {
    const cost = this.world.rearmCost(ship.id);
    const full = ship.spec.stores!;
    const facts = (Object.keys(full) as StoreKind[]).filter((k) => full[k]).map((k) => `${STORE_NAME[k]} ${ship.stores![k]} of ${full[k]}`);
    return make('div', { class: 'scroll offers' }, this.card(`Load ${ship.name}`, facts.join('  ·  '), '',
      make('button', { class: 'primary', disabled: cost > this.world.trade!.money, text: cost ? `Fill up for ${moneyText(cost)}` : 'Fill up for free', on: () => this.said(this.world.rearm(ship.id).message) })));
  }

  private repairs(ship: Ship): HTMLElement {
    const cost = this.world.repairCost(ship.id);
    const { damage } = ship;
    const facts = damage.systems.filter((q) => q.health < 1).map((q) => `${q.name} ${Math.round(q.health * 100)}%`);
    const hull = Math.round((damage.wreck.reduce((a, b) => a + b, 0) / damage.count) * 100);
    if (hull > 0) facts.unshift(`Hull damage ${hull}%`);
    return make('div', { class: 'scroll offers' }, this.card(`Repair ${ship.name}`, facts.join('  ·  ') || 'Minor damage', 'Harbour crews pump the ship out and close holes free of charge.',
      make('button', { class: 'primary', disabled: cost > this.world.trade!.money, text: cost ? `Repair for ${moneyText(cost)}` : 'Repair for free', on: () => this.said(this.world.repair(ship.id).message) })));
  }

  /** Name, colour and upgrades of the ship in harbour, and selling it. */
  private own(ship: Ship): HTMLElement {
    const { world } = this;
    const type = world.classOf(ship);
    const colours = make('div', { class: 'colours' });
    const swatch = (name: string, paint: number | null, colour: string | null): void => {
      const b = make('button', { class: ship.paint === paint ? 'on' : '', text: colour ? '' : name, label: name, on: () => { world.paint(ship.id, paint); this.said(`${ship.name} is painted.`); } });
      if (colour) b.style.background = colour;
      colours.append(b);
    };
    swatch('As built', null, null);
    PAINTS.forEach((p, i) => swatch(p.name, i, `#${p.colour.toString(16).padStart(6, '0')}`));
    const list = make('div', { class: 'scroll offers' },
      this.card(ship.name, type.spec.name, '', make('button', { text: 'Change the name', on: () => {
        const name = prompt('Name of the ship', ship.name);
        if (name !== null) this.said(world.rename(ship.id, name).message);
      } })),
      make('div', { class: 'card' }, make('h3', { text: 'Hull colour' }), colours,
        make('h3', { text: 'Pattern' }), make('div', { class: 'colours patterns' }, ...LIVERIES.map((name, i) =>
          make('button', { class: ship.livery === i ? 'on' : '', text: name, on: () => { world.decorate(ship.id, i); this.said(`${ship.name} has a new pattern.`); } })))),
      make('h3', { class: 'part', text: `Upgrades: ${ship.upgrades.length} of ${MAX_UPGRADES} fitted` }));
    for (const id of UPGRADES) {
      const text = upgradeText(type, id);
      if (!text) continue;
      const problem = world.upgradeProblem(ship.id, id);
      const cost = world.upgradeCost(ship.id, id);
      const price = cost ? moneyText(cost) : 'nothing';
      list.append(this.card(text.name, text.does, problem && problem !== 'Fitted' ? `${problem}.` : '',
        make('button', { class: 'primary', disabled: problem !== null, text: problem === 'Fitted' ? 'Fitted' : problem ? price : `Fit for ${price}`, on: () => { const r = world.upgrade(ship.id, id); if (r.ok) this.actions.money(); this.said(r.message); } })));
    }
    const price = world.salePrice(ship.id);
    list.append(make('h3', { class: 'part', text: 'Selling' }), this.card(`Sell ${ship.name}`, typeof price === 'string' ? price : 'The yard pays at most a quarter of what the ship and its upgrades cost.', '',
      make('button', { disabled: typeof price === 'string', text: typeof price === 'string' ? 'Sell' : `Sell for ${moneyText(price)}`, on: () => {
        if (!confirm(`Sell ${ship.name}?`)) return;
        const result = world.sellShip(ship.id);
        this.actions.changed();
        if (result.ok) { this.hide(); this.actions.sold(); } else this.say(result.message);
      } })));
    return list;
  }

  private yard(ship: Ship, portId: number): HTMLElement[] {
    const { world } = this;
    this.shop.portId = portId;
    if (!this.shop.open) this.shop.show(ship);
    return [
      ...world.trade!.orders.map((o) => make('p', { class: 'building', text: `${shipClass(o.classId).spec.name}, being built at ${world.trade!.port(o.portId).name}: ${Math.ceil(Math.max(0, o.readyAt - world.time) / 60)} min left` })),
      this.shop.page];
  }
}
