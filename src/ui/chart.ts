import type { Ship } from '../sim/ship';
import type { Point } from '../sim/navigation';
import { moneyText, type Result } from '../sim/trade';
import type { World } from '../sim/world';
import type { Pictures } from './catalogue';
import { CompanyCards } from './companyCards';
import type { Choice, Desk, Section, View } from './desk';
import { byId, icon, make, watchTouch } from './dom';
import { HarbourCards } from './harbourCards';
import type { IconName } from './icons';
import { MessageCards } from './messageCards';
import type { MessageLog, Place } from './messages';
import { PoliticsCards } from './politicsCards';
import { PropertyCards } from './propertyCards';
import { RouteCards } from './routeCards';
import { SeaMap, type Picked } from './seaMap';
import { ShipCards } from './shipCards';
import { ShipShop } from './shipShop';

const SECTIONS: readonly [Section, string, IconName][] = [
  ['ships', 'Ships', 'ship'], ['ports', 'Harbours', 'harbour'], ['routes', 'Routes', 'route'], ['property', 'Property', 'property'],
  ['companies', 'Companies', 'companies'], ['council', 'Council', 'council'], ['contracts', 'Contracts', 'contracts'], ['messages', 'Messages', 'messages'],
];
/** Lists shorter than this need no searching. */
const LONG = 5;

export interface ChartActions {
  /** Steer this ship yourself. */
  sail(ship: Ship): void;
  /** Something worth saving has changed. */
  changed(): void;
  /** The ship being steered was given new orders. */
  ordered(ship: Ship): void;
  /** A ship was sent to a port. */
  sent(ship: Ship, message: string): void;
  closed(): void;
}

/** The fleet map: a chart of the whole sea, with a sheet at its side for ships, harbours, routes, property and companies. */
export class Chart implements Desk {
  private readonly panel = byId('chart-panel');
  private readonly map: SeaMap;
  private readonly rail = make('nav', { class: 'rail' });
  private readonly heading = make('h2');
  private readonly details = make('div', { class: 'details scroll' });
  private readonly notice = make('p', { class: 'result' });
  private readonly money = make('span', { class: 'money' });
  private readonly backButton = make('button', { class: 'square', icon: 'back', label: 'Back to the list', on: () => this.goBack() });
  private readonly search = make('input');
  private readonly sorting = make('select');
  private readonly tools = make('div', { class: 'tools' }, this.search, this.sorting);
  private readonly sheet = make('aside', { class: 'sheet' },
    make('header', {}, this.backButton, this.heading, make('button', { class: 'square', icon: 'close', label: 'Hide this list', on: () => { this.showSheet(false); } })),
    this.tools, this.details);
  private readonly zoom = make('div', { class: 'zoom' },
    make('button', { class: 'square', icon: 'plus', label: 'Larger', on: () => this.map.zoom(1.6) }), make('button', { class: 'square', icon: 'minus', label: 'Smaller', on: () => this.map.zoom(1 / 1.6) }));
  private readonly body = make('div', { class: 'chart-body' });
  private readonly shopWindow: ShipShop;
  private readonly views: Record<Section, View>;
  private readonly ships: ShipCards;
  private readonly routes: RouteCards;
  private readonly property: PropertyCards;
  private readonly order: Partial<Record<Section, number>> = {};
  private section: Section = 'ships';
  private shown = '';
  private shownRail = '';
  private readonly touching: () => boolean;

  readonly pick: Choice = { ship: null, contact: null, port: null, island: null, route: null, siting: null, draft: null };
  /** A port to point out to a new player. */
  hint: number | null = null;

  constructor(readonly world: World, private readonly actions: ChartActions, pictures: Pictures, private readonly log: MessageLog, private readonly go: (at: Place) => void) {
    this.map = new SeaMap(world, (at, scale) => this.tap(at, scale));
    this.shopWindow = new ShipShop(world, pictures, null, (result) => {
      this.visitShop(false);
      this.section = 'ships';
      this.ships.back();
      if (result) this.act(result); else this.redraw();
    });
    const politics = new PoliticsCards(this);
    this.ships = new ShipCards(this, pictures);
    this.routes = new RouteCards(this);
    this.property = new PropertyCards(this);
    const plain = (title: string, cards: () => HTMLElement[]): View => ({ title: () => title, deep: () => false, back: () => { /* one page only */ }, cards });
    this.views = {
      ships: this.ships, ports: new HarbourCards(this), routes: this.routes, property: this.property, companies: new CompanyCards(this, politics),
      council: plain('Council', () => politics.council()), contracts: plain('Contracts', () => politics.contracts()), messages: new MessageCards(this, log, politics, (at) => this.go(at)),
    };
    this.search.type = 'search';
    this.search.placeholder = 'Search';
    this.search.setAttribute('aria-label', 'Search');
    this.search.autocomplete = 'off';
    this.search.addEventListener('input', () => this.redraw());
    this.search.addEventListener('keydown', (e) => { if (e.key === 'Enter') this.search.blur(); });
    this.sorting.setAttribute('aria-label', 'Order');
    this.sorting.addEventListener('change', () => { this.order[this.section] = Number(this.sorting.value); this.sorting.blur(); this.redraw(); });
    this.body.append(this.map.canvas, this.zoom, this.rail, this.sheet,
      make('div', { class: 'chart-top' }, this.money, this.notice));
    this.panel.append(this.body, this.shopWindow.page);
    this.touching = watchTouch(this.panel);
    // Touching anything else closes a menu, which lets the panel refresh again.
    this.panel.addEventListener('pointerdown', (e) => {
      const active = document.activeElement;
      if ((active instanceof HTMLSelectElement || active instanceof HTMLInputElement) && active !== e.target) active.blur();
    });
    window.addEventListener('resize', () => { if (this.open) { this.layout(); this.drawMap(); } });
  }

  // ---- Opening and closing ------------------------------------------------------------

  get open(): boolean { return !this.panel.hidden; }
  get shopping(): boolean { return this.shopWindow.open; }
  /** Port whose card is showing. */
  get chosen(): number | null { return this.section === 'ports' ? this.pick.port : null; }

  show(ship: Ship, section: Section = this.pick.draft ? 'routes' : 'ships'): void {
    this.pick.ship = ship;
    this.pick.contact = null;
    this.pick.port = null;
    this.ships.back();
    this.section = section;
    this.say('');
    this.search.value = '';
    this.panel.hidden = false;
    this.visitShop(false);
    this.map.survey(Infinity);
    this.showSheet(true);
    this.map.reveal(ship.position);
    this.drawMap();
  }
  /** Opens at one harbour. */
  showPort(ship: Ship, port: number): void { this.show(ship, 'ports'); this.pick.port = port; this.map.reveal(this.world.land!.ports[port]!.centre); this.redraw(); }
  /** Opens at somebody else's ship, where it was last seen. */
  showContact(ship: Ship, id: number): void {
    this.show(ship, 'ships');
    this.pick.contact = id;
    const at = this.world.contacts!.list.get(id);
    if (at) this.map.reveal(at);
    this.redraw();
  }
  hide(): void { this.panel.hidden = true; this.pick.siting = null; this.visitShop(false); }
  shop(): void { this.visitShop(true); }

  private visitShop(open: boolean): void {
    this.body.hidden = open;
    if (open) { this.say(''); this.shopWindow.show(this.pick.ship); } else this.shopWindow.hide();
  }
  private showSheet(open: boolean): void {
    this.sheet.classList.toggle('away', !open);
    this.layout();
    this.redraw();
  }
  /** Tells the map how much of it is covered. */
  private layout(): void {
    const all = this.body.getBoundingClientRect();
    if (!all.width) return;
    const rail = this.rail.getBoundingClientRect();
    const upright = rail.width > rail.height;
    const away = this.sheet.classList.contains('away');
    const top = this.body.querySelector('.chart-top')!.getBoundingClientRect();
    this.map.cover({
      top: top.bottom - all.top,
      left: upright ? 0 : rail.right - all.left,
      right: upright || away ? 0 : this.sheet.offsetWidth + 12,
      bottom: upright ? all.bottom - rail.top + (away ? 0 : this.sheet.offsetHeight) : 0,
    });
  }

  // ---- What the sections ask for ----------------------------------------------------------

  say(message: string): void { this.notice.textContent = message; }
  sail(ship: Ship): void { this.actions.sail(ship); }
  sent(ship: Ship, message: string): void { this.actions.sent(ship, message); }
  redraw(): void { this.drawMap(); this.drawSheet(true); }
  visit(section: Section): void {
    if (section !== this.section) this.search.value = '';
    this.section = section;
    this.sheet.classList.remove('away');
    this.layout();
    this.redraw();
    this.details.scrollTop = 0;
  }
  act(result: Result | null, ship: Ship | null = null): boolean {
    if (result) this.say(result.message);
    if (!result || result.ok) { this.actions.changed(); if (ship) this.actions.ordered(ship); }
    this.redraw();
    return !result || result.ok;
  }
  private goBack(): void {
    this.views[this.section].back();
    this.say('');
    this.redraw();
    this.details.scrollTop = 0;
  }

  // ---- The map ----------------------------------------------------------------------------

  private tap(at: Point, scale: number): void {
    const { pick, world } = this;
    const away = (p: Point): number => Math.hypot(p.x - at.x, p.z - at.z);
    const reach = 28 * scale;
    const port = world.land!.ports.reduce((a, b) => (away(b.centre) < away(a.centre) ? b : a));
    if (pick.draft) { this.routes.tap(at, port.id, away(port.centre) < 1.6 * reach); this.redraw(); return; }
    if (pick.siting) { this.property.site(at); this.redraw(); return; }
    if (this.section === 'property') {
      const { islands } = world.land!;
      const on = (i: number): number => Math.hypot((at.x - islands[i]!.x) / islands[i]!.rx, (at.z - islands[i]!.z) / islands[i]!.rz);
      const nearest = islands.reduce((a, _, i) => (on(i) < on(a) ? i : a), 0);
      if (away(port.centre) < 1.3 * reach) { pick.port = port.id; pick.island = null; this.visit('property'); }
      else if (on(nearest) < 1.15 || away(islands[nearest]!) < reach) { pick.island = nearest; pick.port = null; this.visit('property'); }
      return;
    }
    // A ship in harbour is picked from the list; on the map the port comes first.
    const atSea = world.mine.filter((s) => s.dockedAt === null && away(s.position) < reach);
    const ship = atSea.length ? atSea.reduce((a, b) => (away(b.position) < away(a.position) ? b : a)) : null;
    const known = [...world.contacts!.list.values()].filter((c) => away(c) < reach && !world.land!.harbourAt(c.x, c.z));
    const contact = known.length ? known.reduce((a, b) => (away(b) < away(a) ? b : a)) : null;
    if (contact && away(contact) < Math.min(away(port.centre), ship ? away(ship.position) : Infinity)) {
      pick.contact = contact.shipId;
      this.visit('ships');
    } else if (ship && away(ship.position) < away(port.centre)) { this.ships.show(ship); this.visit('ships'); }
    else if (away(port.centre) < 1.6 * reach) { pick.port = port.id; this.visit('ports'); }
  }

  private drawMap(): void {
    const { pick, section, world } = this;
    const duty = pick.ship?.duty?.kind === 'route' ? pick.ship.duty.routeId : null;
    const id = section === 'routes' ? pick.route : section === 'ships' ? duty : null;
    const picked: Picked = {
      ship: pick.ship, contact: section === 'ships' ? pick.contact : null, port: section === 'ports' || section === 'property' ? pick.port : null,
      island: pick.island, stops: pick.draft?.stops ?? world.fleet!.route(id ?? -1)?.stops ?? [], drawing: pick.draft !== null, property: section === 'property', hint: this.hint,
    };
    this.map.draw(picked);
  }

  refresh(): void {
    if (!this.open) return;
    this.map.survey(6);
    if (this.shopWindow.open) { this.shopWindow.refresh(); return; }
    this.money.textContent = moneyText(this.world.trade!.money);
    this.drawMap();
    if (!this.touching()) this.drawSheet();
  }

  // ---- The sheet ----------------------------------------------------------------------------

  /** Redrawn only when something on it has changed, and never under a finger or an open menu. */
  private drawSheet(force = false): void {
    const { pick, section, world } = this;
    if (!force && document.activeElement instanceof HTMLSelectElement && this.sheet.contains(document.activeElement)) return;
    if (pick.ship && !world.mine.includes(pick.ship)) pick.ship = world.mine[0] ?? null;
    this.drawRail();
    if (this.sheet.classList.contains('away')) return;
    const view = this.views[section];
    if (section === 'messages') this.log.see();
    const sort = this.order[section] ?? 0;
    const next = make('div');
    next.append(...view.cards(view.deep() ? '' : this.search.value.trim(), sort));
    // After the cards, which may find that what was open is no longer there.
    const deep = view.deep();
    const title = view.title();
    if (this.heading.textContent !== title) this.heading.textContent = title;
    this.backButton.hidden = !deep;
    this.tools.hidden = deep || !view.sorts || !(this.search.value || sort || document.activeElement === this.search || next.querySelectorAll('.item').length >= LONG);
    if (!this.tools.hidden && this.sorting.dataset.of !== section) {
      this.sorting.dataset.of = section;
      this.sorting.replaceChildren(...view.sorts!.map((text, i) => { const o = make('option', { text }); o.value = String(i); return o; }));
      this.sorting.value = String(sort);
    }
    // Small print and money change all the time and are rewritten in place, leaving the buttons alone.
    const html = next.innerHTML.replace(/<small[^>]*>[^<]*<\/small>/g, '<small>').replace(/<b class="live[^>]*>[^<]*/g, '');
    if (html === this.shown && !force) {
      const fresh = next.querySelectorAll('small, .live');
      this.details.querySelectorAll('small, .live').forEach((old, i) => {
        if (old.textContent !== fresh[i]!.textContent) old.textContent = fresh[i]!.textContent;
        old.className = fresh[i]!.className;
      });
      return;
    }
    this.shown = html;
    const scroll = this.details.scrollTop;
    this.details.replaceChildren(...next.childNodes);
    this.details.scrollTop = scroll;
  }

  private drawRail(): void {
    const { world, log } = this;
    const offers = world.politics!.contracts.filter((c) => !c.taken).length;
    const counts: Partial<Record<Section, number>> = { messages: log.unseen, contracts: offers };
    const key = JSON.stringify([this.section, counts, this.sheet.classList.contains('away')]);
    if (key === this.shownRail) return;
    this.shownRail = key;
    this.rail.replaceChildren(...SECTIONS.map(([id, text, name]) => {
      const on = id === this.section && !this.sheet.classList.contains('away');
      const b = make('button', { class: on ? 'on' : '', label: text, on: () => this.enter(id) }, make('span', { text }));
      b.prepend(icon(name));
      if (on) b.setAttribute('aria-current', 'page');
      const n = counts[id];
      if (n) b.append(make('i', { class: 'badge', text: n > 99 ? '99+' : String(n) }));
      return b;
    }), make('button', { class: 'shut', icon: 'close', label: 'Close the map', on: () => this.actions.closed() }, make('span', { text: 'Close' })));
  }
  /** A section chosen at the side always opens at its list. */
  private enter(id: Section): void {
    const { pick } = this;
    pick.siting = null;
    pick.contact = null;
    pick.port = null;
    pick.island = null;
    pick.route = null;
    if (id !== 'routes') pick.draft = null;
    const view = this.views[id];
    if (!pick.draft) for (let i = 0; i < 3 && view.deep(); i++) view.back();
    this.search.value = '';
    this.say('');
    this.visit(id);
  }
}
