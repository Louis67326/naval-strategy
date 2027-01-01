import { HARBOUR_PRICE, ISLAND_PRICE, PLANTS, PLANT_KINDS } from '../sim/estate';
import { newStop, MAX_STOPS, type Load, type Protected, type Route, type Stop } from '../sim/fleet';
import type { Port } from '../sim/land';
import { GOODS } from '../sim/market';
import type { Point } from '../sim/navigation';
import { shipClass, trades } from '../sim/catalog';
import { armed } from '../sim/shipSpec';
import type { Ship } from '../sim/ship';
import { moneyText, type Result } from '../sim/trade';
import type { World } from '../sim/world';
import { DUTY, activity } from './activity';
import { describeShip } from './raidPanel';
import { CompanyCards } from './companyCards';
import type { Pictures } from './catalogue';
import { byId, make } from './dom';
import { ShipShop } from './shipShop';

const SPAN = 23000;
const LAND_PIXELS = 460;
const RESERVES = [0, 25_000, 100_000, 500_000, 2_000_000];
/** Nearest a detour may pass to a coast. */
const DETOUR_ROOM = 400;

type Tab = 'port' | 'ships' | 'routes' | 'property' | 'companies';
const hourly = (m: number): string => `${moneyText(m)} an hour`;
export interface ChartActions {
  /** Steer this ship yourself. */
  sail(ship: Ship): void;
  /** Something worth saving has changed. */
  changed(): void;
  /** The ship being steered was given new orders. */
  ordered(ship: Ship): void;
  /** A ship was sent to a port. */
  sent(ship: Ship, message: string): void;
}

/** A menu of choices. Calls back with the position of the one picked. */
function choose(label: string, options: string[], selected: number, on: (index: number) => void): HTMLElement {
  const select = make('select');
  options.forEach((text, i) => {
    const option = make('option', { text });
    option.value = String(i);
    option.defaultSelected = i === selected;
    select.append(option);
  });
  select.addEventListener('change', () => { select.blur(); on(Number(select.value)); });
  return make('label', { text: label }, select);
}

/** The fleet map: where everything is, what every ship is doing, and the routes they work. */
export class Chart {
  private readonly panel = byId('chart-panel');
  private readonly canvas = make('canvas');
  private readonly tabs = make('div', { class: 'tabs' });
  private readonly details = make('div', { class: 'details scroll' });
  private readonly notice = make('p', { class: 'result' });
  private readonly money = make('span', { class: 'money' });
  private land: HTMLCanvasElement;
  private revision = 0;
  private tab: Tab = 'port';
  private ship: Ship | null = null;
  /** Someone else's ship picked on the map. */
  private contact: number | null = null;
  private port: Port | null = null;
  private routeId: number | null = null;
  /** Island picked in the property tab, when it is not a port. */
  private island: number | null = null;
  /** What the next tap on the map is to build. */
  private siting: 'island' | 'harbour' | null = null;
  /** A route being made or changed. */
  private draft: { id: number | null; stops: Stop[]; detour: number | null; open: number | null } | null = null;
  private shown = '';
  private shownTabs = '';
  /** A finger is down: replacing the button under it would lose the tap. */
  private pressed = false;
  private readonly companies: CompanyCards;
  private readonly legs = new Map<string, Point[] | null>();

  private readonly body = make('div', { class: 'chart-body' }, this.canvas, make('div', { class: 'side' }, this.tabs, this.details));
  private readonly shop: ShipShop;

  constructor(private readonly world: World, private readonly actions: ChartActions, pictures: Pictures) {
    this.shop = new ShipShop(world, pictures, (result) => {
      this.visitShop(false);
      this.tab = 'ships';
      if (result) this.act(result); else this.draw();
    });
    this.companies = new CompanyCards(world, { act: (r) => { this.act(r); }, redraw: () => { this.say(''); this.draw(); this.details.scrollTop = 0; }, choose });
    this.land = this.paintLand();
    this.panel.append(
      make('header', {}, make('h2', { text: 'Fleet map' }), this.money, this.notice, make('button', { text: 'Close', on: () => this.hide() })),
      this.body, this.shop.page);
    this.canvas.addEventListener('pointerdown', (e) => this.tap(e));
    // Touching anything else closes a menu, which lets the panel refresh again.
    this.panel.addEventListener('pointerdown', (e) => {
      this.pressed = true;
      const active = document.activeElement;
      if (active instanceof HTMLSelectElement && active !== e.target) active.blur();
    });
    for (const type of ['pointerup', 'pointercancel']) {
      window.addEventListener(type, () => setTimeout(() => { this.pressed = false; }, 300));
    }
  }

  /** A port to point out to a new player. */
  hint: number | null = null;
  get open(): boolean { return !this.panel.hidden; }
  get shopping(): boolean { return this.shop.open; }
  /** Port whose card is showing. */
  get chosen(): number | null { return this.tab === 'port' ? this.port?.id ?? null : null; }
  show(ship: Ship): void {
    this.survey();
    this.ship = ship;
    this.port = ship.destination === null ? null : this.world.land!.ports[ship.destination]!;
    this.tab = this.draft ? 'routes' : 'port';
    this.notice.textContent = '';
    this.panel.hidden = false;
    this.draw();
  }
  hide(): void { this.panel.hidden = true; this.siting = null; this.visitShop(false); }
  private visitShop(open: boolean): void {
    this.body.hidden = open;
    if (open) { this.say(''); this.shop.show(this.ship); } else this.shop.hide();
  }
  say(message: string): void { this.notice.textContent = message; }

  /** Whose harbour or factory this is, and what that means for the price. */
  private ownedBy(owner: string | null | undefined): string { return owner ? ` Belongs to ${owner}, which asks a quarter more than the usual price.` : ''; }

  private tap(e: PointerEvent): void {
    const r = this.canvas.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width - 0.5) * SPAN;
    const z = ((e.clientY - r.top) / r.height - 0.5) * SPAN;
    const away = (p: Point): number => Math.hypot(p.x - x, p.z - z);
    const reach = (28 / r.width) * SPAN;
    const port = this.world.land!.ports.reduce((a, b) => (away(b.centre) < away(a.centre) ? b : a));
    if (this.draft) { this.tapDraft(port, away(port.centre) < 1.6 * reach, { x, z }); this.draw(); return; }
    if (this.tab === 'property') {
      if (this.siting) this.site({ x, z });
      else if (away(port.centre) < 1.3 * reach) { this.port = port; this.island = null; } else {
        const { islands } = this.world.land!;
        const on = (i: number): number => Math.hypot((x - islands[i]!.x) / islands[i]!.rx, (z - islands[i]!.z) / islands[i]!.rz);
        const nearest = islands.reduce((a, _, i) => (on(i) < on(a) ? i : a), 0);
        if (on(nearest) < 1.15 || away(islands[nearest]!) < reach) { this.island = nearest; this.port = null; }
      }
      this.draw();
      return;
    }
    // A ship in harbour is picked from the list; on the map the port comes first.
    const atSea = this.world.mine.filter((s) => s.dockedAt === null && away(s.position) < reach);
    const ship = atSea.length ? atSea.reduce((a, b) => (away(b.position) < away(a.position) ? b : a)) : null;
    const known = [...this.world.contacts!.list.values()].filter((c) => away(c) < reach && !this.world.land!.harbourAt(c.x, c.z));
    const contact = known.length ? known.reduce((a, b) => (away(b) < away(a) ? b : a)) : null;
    this.contact = null;
    if (contact && away(contact) < Math.min(away(port.centre), ship ? away(ship.position) : Infinity)) {
      this.contact = contact.shipId;
      this.tab = 'ships';
    } else if (ship && away(ship.position) < away(port.centre)) { this.ship = ship; this.tab = 'ships'; }
    else if (away(port.centre) < 1.6 * reach) { this.port = port; this.tab = 'port'; }
    this.draw();
  }

  private site(at: Point): void {
    const estate = this.world.estate!;
    const plan = this.siting === 'harbour' ? estate.planHarbour(at.x, at.z) : null;
    const problem = this.siting === 'island' ? estate.islandProblem(at.x, at.z) : typeof plan === 'string' ? plan : null;
    if (problem) { this.say(problem); return; }
    const harbour = plan !== null && typeof plan !== 'string' ? plan : null;
    const price = harbour ? estate.buildPrice(HARBOUR_PRICE, harbour.island) : ISLAND_PRICE;
    if (!confirm(`Build ${harbour ? `a harbour called ${harbour.name}` : 'an island'} here for ${moneyText(price)}?`)) return;
    const result = harbour ? estate.buildHarbour(at.x, at.z) : estate.buildIsland(at.x, at.z);
    if (result.ok) this.siting = null;
    this.act(result);
  }

  private tapDraft(port: Port, onPort: boolean, at: Point): void {
    const draft = this.draft!;
    if (draft.detour !== null) {
      if (this.world.land!.shoreDistance(at.x, at.z) < DETOUR_ROOM || Math.max(Math.abs(at.x), Math.abs(at.z)) > 11_500) {
        this.say('Too close to land for a detour.');
        return;
      }
      const via = draft.stops[draft.detour]!.via;
      if (via.length < 5) via.push({ x: Math.round(at.x), z: Math.round(at.z) });
      this.say(`Detour point ${via.length} set.`);
    } else if (onPort) {
      if (draft.stops.at(-1)?.portId === port.id) this.say(`${port.name} is already the last stop.`);
      else if (draft.stops.length >= MAX_STOPS) this.say(`A route can have at most ${MAX_STOPS} stops.`);
      else { draft.stops.push(newStop(port.id)); this.say(''); }
    }
  }

  /** New land and harbours change the map and the ways round it. */
  private survey(): void {
    const { revision } = this.world.estate!;
    if (revision === this.revision) return;
    this.revision = revision;
    this.land = this.paintLand();
    this.legs.clear();
  }

  private paintLand(): HTMLCanvasElement {
    const c = document.createElement('canvas');
    c.width = c.height = LAND_PIXELS;
    const g = c.getContext('2d')!;
    const image = g.createImageData(LAND_PIXELS, LAND_PIXELS);
    for (let j = 0; j < LAND_PIXELS; j++) {
      for (let i = 0; i < LAND_PIXELS; i++) {
        const x = ((i + 0.5) / LAND_PIXELS - 0.5) * SPAN;
        const z = ((j + 0.5) / LAND_PIXELS - 0.5) * SPAN;
        const h = this.world.land!.height(x, z);
        const colour = h > 120 ? [150, 139, 103] : h > 30 ? [170, 160, 118] : h > 0 ? [193, 182, 137]
          : h > -14 ? [104, 152, 168] : h > -45 ? [60, 110, 133] : [36, 80, 104];
        image.data.set([...colour, 255], (j * LAND_PIXELS + i) * 4);
      }
    }
    g.putImageData(image, 0, 0);
    return c;
  }

  refresh(): void {
    if (!this.open) return;
    this.money.textContent = moneyText(this.world.trade!.money);
    this.survey();
    if (this.shop.open) { this.shop.refresh(this.pressed); return; }
    this.drawMap();
    if (!this.pressed) this.drawSide();
  }

  /** The sea path of one leg, remembered so that it is not searched for on every redraw. */
  private leg(from: number, to: number, via: readonly Point[]): Point[] | null {
    const key = `${from}|${to}|${JSON.stringify(via)}`;
    if (!this.legs.has(key)) {
      if (this.legs.size > 200) this.legs.clear();
      const ports = this.world.land!.ports;
      this.legs.set(key, from === to ? [] : this.world.passage(ports[from]!.centre, ports[to]!.centre, via));
    }
    return this.legs.get(key)!;
  }

  private draw(): void {
    this.drawMap();
    this.drawSide(true);
  }

  private drawMap(): void {
    const ship = this.ship;
    const size = this.canvas.clientWidth || 500;
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    if (this.canvas.width !== Math.round(size * ratio)) this.canvas.width = this.canvas.height = Math.round(size * ratio);
    const g = this.canvas.getContext('2d')!;
    g.setTransform(ratio, 0, 0, ratio, 0, 0);
    g.drawImage(this.land, 0, 0, size, size);
    const at = (p: Point): [number, number] => [(p.x / SPAN + 0.5) * size, (p.z / SPAN + 0.5) * size];
    const line = (from: Point, points: readonly Point[], colour: string, width: number, dash: number[]): void => {
      g.beginPath();
      g.moveTo(...at(from));
      for (const p of points) g.lineTo(...at(p));
      g.strokeStyle = colour;
      g.lineWidth = width;
      g.setLineDash(dash);
      g.stroke();
      g.setLineDash([]);
    };
    const { ports } = this.world.land!;

    const duty = ship?.duty?.kind === 'route' ? ship.duty.routeId : null;
    const stops = this.draft?.stops ?? this.world.fleet!.route((this.tab === 'routes' ? this.routeId : this.tab === 'ships' ? duty : null) ?? -1)?.stops ?? [];
    stops.forEach((s, i) => {
      const next = stops[(i + 1) % stops.length]!;
      line(ports[s.portId]!.centre, this.leg(s.portId, next.portId, s.via) ?? [], 'rgb(255 210 138 / 80%)', 3, []);
      for (const v of s.via) { const [x, y] = at(v); g.fillStyle = '#ffd28a'; g.fillRect(x - 4, y - 4, 8, 8); }
    });
    for (const s of this.world.mine) {
      if (!s.waypoints || s.destination === null) continue;
      line(s.position, s.waypoints.slice(s.waypointIndex), s === ship ? '#ffb347' : 'rgb(255 255 255 / 40%)', 2, [6, 5]);
    }
    g.font = '600 14px -apple-system, system-ui, sans-serif';
    for (const port of ports) {
      const [x, y] = at(port.centre);
      if (port.id === this.hint) {
        g.beginPath();
        g.arc(x, y, 18 + 4 * Math.sin(performance.now() / 200), 0, 7);
        g.strokeStyle = '#ffb347';
        g.lineWidth = 4;
        g.stroke();
      }
      const chosen = this.draft ? stops.some((s) => s.portId === port.id) : port === this.port && (this.tab === 'port' || this.tab === 'property');
      g.beginPath();
      g.arc(x, y, chosen ? 9 : 6, 0, 7);
      g.fillStyle = chosen ? '#ffb347' : this.world.estate!.ownsHarbour(port.id) ? '#8fe0a4' : '#f4f7f8';
      g.fill();
      g.strokeStyle = '#0b1c28';
      g.lineWidth = 2;
      g.stroke();
      const left = x > size * 0.72;
      const label = port.name + (this.draft && chosen ? `  ${stops.map((s, i) => (s.portId === port.id ? i + 1 : 0)).filter(Boolean).join(', ')}` : '');
      g.textAlign = left ? 'right' : 'left';
      g.lineWidth = 3.5;
      g.strokeText(label, x + (left ? -13 : 13), y + 5);
      g.fillStyle = '#fff';
      g.fillText(label, x + (left ? -13 : 13), y + 5);
      if (!port.shipyard) continue;
      g.font = '12px -apple-system, system-ui, sans-serif';
      g.lineWidth = 3;
      g.strokeText('Shipyard', x + (left ? -13 : 13), y + 19);
      g.fillStyle = '#ffd28a';
      g.fillText('Shipyard', x + (left ? -13 : 13), y + 19);
      g.font = '600 14px -apple-system, system-ui, sans-serif';
    }
    if (this.tab === 'property') this.drawProperty(g, at, size);
    for (const w of this.world.support!.wrecks) {
      const [x, y] = at(w);
      g.beginPath();
      g.moveTo(x - 6, y - 6); g.lineTo(x + 6, y + 6); g.moveTo(x + 6, y - 6); g.lineTo(x - 6, y + 6);
      for (const [colour, width] of [['#0b1c28', 6], ['#ffd28a', 3]] as const) { g.strokeStyle = colour; g.lineWidth = width; g.stroke(); }
      if (ship?.spec.work !== 'salvage') continue;
      g.textAlign = 'center';
      g.lineWidth = 3;
      g.strokeStyle = '#0b1c28';
      g.strokeText(w.name, x, y + 22);
      g.fillStyle = '#ffd28a';
      g.fillText(w.name, x, y + 22);
    }
    // Ships of others that are waiting for the player's help.
    const wards = this.world.politics!.contracts.flatMap((c) => (c.kind === 'escort' && c.taken ? [c.shipId] : []));
    for (const s of this.world.ships) {
      if (!s.foreign || s.lost || !wards.includes(s.id) && (s.foreign.broken === undefined || ship?.spec.work !== 'tow')) continue;
      const [x, y] = at(s.position);
      g.beginPath();
      g.arc(x, y, 11, 0, 7);
      g.strokeStyle = '#ffd28a';
      g.lineWidth = 2;
      g.stroke();
      g.textAlign = 'center';
      g.lineWidth = 3;
      g.strokeStyle = '#0b1c28';
      g.strokeText(s.name, x, y + 27);
      g.fillStyle = '#ffd28a';
      g.fillText(s.name, x, y + 27);
    }
    // Helicopters, and how far they see.
    for (const h of this.world.air.aloft) {
      const [x, y] = at(h.position);
      g.beginPath();
      g.arc(x, y, 3.5, 0, 7);
      g.moveTo(x - 8, y - 8); g.lineTo(x + 8, y + 8); g.moveTo(x + 8, y - 8); g.lineTo(x - 8, y + 8);
      g.strokeStyle = '#9fc3ff';
      g.lineWidth = 2;
      g.stroke();
    }
    // Where a ship that is only heard, not seen, may be.
    for (const c of this.world.contacts!.list.values()) {
      if (c.error < 100) continue;
      const [x, y] = at(c);
      g.beginPath();
      g.arc(x, y, (c.error / SPAN) * size, 0, 7);
      g.strokeStyle = 'rgb(255 255 255 / 45%)';
      g.lineWidth = 1.5;
      g.stroke();
    }
    // Other people's ships where they were last seen, fading as the news gets old.
    for (const c of this.world.contacts!.list.values()) {
      const other = this.world.ships.find((s) => s.id === c.shipId);
      if (!other) continue;
      const [x, y] = at(c);
      g.save();
      g.globalAlpha = Math.max(0.35, 1 - (this.world.time - c.seenAt) / 240);
      g.translate(x, y);
      g.rotate(c.heading);
      g.beginPath();
      g.moveTo(0, -8); g.lineTo(4.5, 6); g.lineTo(-4.5, 6);
      g.closePath();
      g.fillStyle = !c.identified ? '#8f9da5' : other.foreign?.prey != null ? '#ff5a3c' : other.foreign?.role === 'merchant' ? '#7fd6a0' : '#c58be8';
      g.fill();
      g.strokeStyle = c.shipId === this.contact ? '#fff' : '#0b1c28';
      g.lineWidth = c.shipId === this.contact ? 2.5 : 1.5;
      g.stroke();
      g.restore();
    }
    // The chosen ship last, so nothing hides it.
    for (const s of [...this.world.mine].sort((a, b) => Number(a === ship) - Number(b === ship))) {
      const [x, y] = at(s.position);
      const scale = s === ship ? 1 : 0.8;
      g.save();
      g.translate(x, y);
      g.rotate(s.heading);
      g.scale(scale, scale);
      g.beginPath();
      g.moveTo(0, -11); g.lineTo(6, 8); g.lineTo(0, 4); g.lineTo(-6, 8);
      g.closePath();
      g.fillStyle = s.lost || s.damage.active ? '#ff7a50' : s === ship ? '#ffb347' : armed(s.spec) ? '#9fc3ff' : '#d8e4ea';
      g.fill();
      g.strokeStyle = '#0b1c28';
      g.lineWidth = 1.5;
      g.stroke();
      g.restore();
    }
  }

  /** Islands by name, and what is being built where. */
  private drawProperty(g: CanvasRenderingContext2D, at: (p: Point) => [number, number], size: number): void {
    const estate = this.world.estate!;
    const { ports } = this.world.land!;
    g.textAlign = 'center';
    g.font = '600 13px -apple-system, system-ui, sans-serif';
    const crowded = size < 480;
    this.world.land!.islands.forEach((island, i) => {
      if (crowded && i !== this.island && ports.some((p) => p.island === i)) return;
      const [x, y] = at(island);
      g.lineWidth = 3;
      g.strokeStyle = '#0b1c28';
      g.strokeText(island.name, x, y);
      g.fillStyle = i === this.island ? '#ffb347' : estate.ownsIsland(i) ? '#8fe0a4' : '#fff';
      g.fillText(island.name, x, y);
    });
    for (const p of estate.projects) {
      if (p.what === 'plant') continue;
      const [x, y] = at(p.what === 'island' ? p.island : this.world.land!.survey(p.definition).quay);
      g.beginPath();
      g.arc(x, y, p.what === 'island' ? (p.island.rx / SPAN) * size : 7, 0, 7);
      g.setLineDash([5, 4]);
      g.strokeStyle = '#ffd28a';
      g.lineWidth = 2;
      g.stroke();
      g.setLineDash([]);
    }
  }

  /** Redrawn only when something on it has changed, and never under a finger or an open menu. */
  private drawSide(force = false): void {
    if (!force && (document.activeElement instanceof HTMLSelectElement && this.details.contains(document.activeElement))) return;
    if (this.ship && !this.world.mine.includes(this.ship)) this.ship = this.world.mine[0] ?? null;
    const next = make('div');
    next.append(...(this.tab === 'port' ? this.portCard() : this.tab === 'ships' ? this.shipCards() : this.tab === 'property' ? this.propertyCards() : this.tab === 'companies' ? this.companies.cards() : this.routeCards()));
    const tabs = ([['port', 'Port'], ['ships', `Ships ${this.world.mine.length}`], ['routes', 'Routes'], ['property', 'Property'], ['companies', 'Companies']] as [Tab, string][])
      .map(([id, text]) => make('button', { class: this.tab === id ? 'on' : '', text, on: () => { this.tab = id; this.siting = null; this.say(''); this.draw(); } }));
    const tabsHtml = tabs.map((t) => t.outerHTML).join('');
    if (tabsHtml !== this.shownTabs) { this.shownTabs = tabsHtml; this.tabs.replaceChildren(...tabs); }
    // Small print and money change all the time and are rewritten in place, leaving the buttons alone.
    const html = next.innerHTML.replace(/<small[^>]*>[^<]*<\/small>/g, '<small>').replace(/<b class="live">[^<]*/g, '');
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

  /** Carry out an order, say how it went, and show the result. */
  private act(result: Result | null, ship: Ship | null = null): boolean {
    if (result) this.say(result.message);
    if (!result || result.ok) { this.actions.changed(); if (ship) this.actions.ordered(ship); }
    this.drawMap();
    this.drawSide(true);
    return !result || result.ok;
  }

  // ---- Port -----------------------------------------------------------------------

  private portCard(): HTMLElement[] {
    const port = this.port;
    const ship = this.ship;
    if (!port || !ship) return [make('p', { text: 'Tap a port to see what it trades, or a ship to give it orders.' })];
    const names = (ids: readonly string[]): string => ids.map((id) => GOODS.find((g) => g.id === id)!.name).join(', ');
    const trade = port;
    const facts: string[] = [];
    const owner = this.world.estate!.harbourOwner(port.id);
    const due = owner ? Math.round(this.world.estate!.duesFor(ship.spec.length) * this.world.companies!.duesShare(port.id)) : 0;
    if (port.shipyard) facts.push('Shipyard');
    facts.push(port.maxLength < 400 ? `Ships up to ${port.maxLength} m` : 'Ships of any size');
    const here = this.world.mine.filter((s) => s.dockedAt === port.id).map((s) => s.name);
    const label = ship.dockedAt === port.id ? `${ship.name} is here` : ship.destination === port.id ? `${ship.name} is on the way`
      : ship.spec.length > port.maxLength ? `${ship.name} is too long` : `Send ${ship.name} here`;
    return [
      make('h3', { text: port.name }), make('p', { text: facts.join('  ·  ') }),
      ...(owner ? [make('p', {}, make('small', { text: 'Harbour' }), make('b', { text: `${owner}, ${due ? `dues of ${moneyText(due)} for ${ship.name}` : `free for ${ship.name}`}` }))] : []),
      make('p', {}, make('small', { text: 'Sells cheaply' }), make('b', { text: names(trade.makes) })),
      make('p', {}, make('small', { text: 'Pays well for' }), make('b', { text: names(trade.needs) })),
      make('p', {}, make('small', { text: 'In harbour' }), make('b', { text: here.join(', ') || 'No ships' })),
      make('button', { class: 'primary', text: label, disabled: !label.startsWith('Send'),
        on: () => {
          const result = this.world.setCourse(ship.id, port.id);
          if (this.act(result, ship)) this.actions.sent(ship, result.message);
        } }),
    ];
  }

  // ---- Ships ----------------------------------------------------------------------

  /** What is known of a ship picked on the map, and who could go after it. */
  private contactCard(): HTMLElement[] {
    const seen = this.world.contacts!.list.get(this.contact ?? -1);
    const target = seen && this.world.ships.find((s) => s.id === seen.shipId && s.foreign);
    if (!target) { this.contact = null; return []; }
    const { title, facts } = describeShip(this.world, target);
    const ago = Math.round((this.world.time - seen.seenAt) / 60);
    const warships = this.world.mine.filter((s) => s.spec.guns && !s.lost);
    const out: HTMLElement[] = [make('h3', { text: title }), ...facts.map((text) => make('p', { text })),
      make('p', {}, make('small', { text: ago < 1 ? seen.error > 50 ? `Heard, not seen. Somewhere within ${Math.ceil(seen.error / 100) * 100} m` : seen.submerged ? 'Found by sonar now' : 'On radar now' : `Last seen ${ago} min ago` }))];
    const mine = this.ship;
    if (mine && armed(mine.spec) && !mine.lost && mine.dockedAt === null) {
      out.push(make('button', { text: `Aim ${mine.name} at it`, on: () => {
        this.world.setAim(mine.id, { kind: 'ship', shipId: target.id });
        if (target.foreign!.role === 'merchant') this.world.setAimHeight(mine.id, 'deck');
        this.say(`${mine.name} has it in its sights.`);
        this.actions.sent(mine, `${mine.name} has it in its sights.`);
      } }));
    }
    if (target.foreign!.role === 'merchant' && !target.foreign!.robbed) {
      if (!warships.length) out.push(make('p', { text: 'You need a warship to rob it.' }));
      for (const s of warships) {
        out.push(make('button', { text: `Send ${s.name} after it`,
          on: () => { if (this.act(this.world.piracy!.raid(s.id, target.id), s)) this.ship = s; } }));
      }
    }
    return [make('div', { class: 'stop' }, ...out)];
  }

  private shipCards(): HTMLElement[] {
    return [...this.contactCard(), make('button', { class: 'primary buy-ship', text: 'Buy a new ship', on: () => this.visitShop(true) }), ...this.building(), ...this.ownCards(),
      make('p', {}, make('small', { text: `The navy has ${this.world.navy!.strength}, and ${moneyText(this.world.navy!.money)} to spend.` }))];
  }

  /** Ships on order. */
  private building(): HTMLElement[] {
    const { orders, land } = this.world.trade!;
    return orders.map((o) => {
      const left = Math.max(1, Math.ceil((o.readyAt - this.world.time) / 60));
      return make('p', { class: 'building' }, make('b', { text: `${shipClass(o.classId).spec.name}, being built at ${land.ports[o.portId]!.name}` }), make('small', { text: `${left} min left` }));
    });
  }

  private ownCards(): HTMLElement[] {
    return this.world.mine.flatMap((s) => {
      const item = make('button', { class: `item${s === this.ship ? ' on' : ''}`, on: () => { this.ship = s; this.say(''); this.draw(); } },
        make('b', { text: s.name }), make('small', { class: s.lost || s.damage.active ? 'bad' : '', text: this.summary(s) }));
      return s === this.ship && !s.lost ? [item, ...this.orders(s)] : [item];
    });
  }

  private summary(s: Ship): string {
    const parts = [activity(this.world, s)];
    if (s.damage.active && !s.lost) parts.push('Damaged');
    if (s.duty?.paused) parts.push(DUTY[s.duty.kind].interrupted);
    const type = this.world.classOf(s);
    const { capacity } = type;
    if (capacity) parts.push(`${Math.min(100, Math.round((100 * this.world.trade!.filled(s.id, type)) / capacity))}% full`);
    return parts.join('  ·  ');
  }

  private orders(ship: Ship): HTMLElement[] {
    const fleet = this.world.fleet!;
    const { duty } = ship;
    const out: HTMLElement[] = [make('button', { class: 'primary', text: `Sail ${ship.name} yourself`, on: () => this.actions.sail(ship) })];
    if (duty?.paused) {
      out.push(make('button', { text: DUTY[duty.kind].resume,
        on: () => { fleet.resume(ship.id); this.act(null, ship); } }));
    }
    if (duty?.kind === 'raid') {
      out.push(make('button', { text: 'Call off the chase',
        on: () => { fleet.release(ship); this.act({ ok: true, message: `${ship.name} has given up the chase.` }, ship); } }));
    }
    if (ship.spec.work) {
      const support = this.world.support!;
      const options = support.options(ship);
      const at = duty?.kind === 'service' ? options.findIndex((o) => o.targetId === duty.targetId) + 1 : 0;
      const [label, none] = { tow: ['Tow to harbour', 'Nobody'], salvage: ['Empty a wreck', 'None'], supply: ['Stay with and supply', 'Nobody'] }[ship.spec.work] as [string, string];
      out.push(choose(label, [none, ...options.map((o) => o.text)], at, (i) => {
        if (i === 0) { fleet.release(ship); this.act({ ok: true, message: `${ship.name} waits for orders.` }, ship); }
        else this.act(support.assign(ship.id, options[i - 1]!.targetId), ship);
      }));
      if (!options.length) out.push(make('p', {}, make('small', { text: ship.spec.work === 'salvage' ? 'No wrecks are known now. They appear on this map when found.' : 'No ship at sea can use it now.' })));
    } else if (trades(this.world.classOf(ship))) {
      const at = duty?.kind === 'route' ? fleet.routes.findIndex((r) => r.id === duty.routeId) + 1 : 0;
      out.push(choose('Route', ['None', ...fleet.routes.map((r) => r.name)], at, (i) => {
        if (i === 0) { fleet.release(ship); this.act({ ok: true, message: `${ship.name} has left its route.` }, ship); }
        else this.act(fleet.assignRoute(ship.id, fleet.routes[i - 1]!.id), ship);
      }));
      if (!fleet.routes.length) out.push(make('button', { text: 'Make a route', on: () => this.edit(null) }));
    } else {
      const targets: [string, Protected][] = [
        ...fleet.routes.map((r): [string, Protected] => [`Route: ${r.name}`, { kind: 'route', id: r.id }]),
        ...this.world.mine.filter((s) => s !== ship && !s.lost && s.duty?.kind !== 'escort')
          .map((s): [string, Protected] => [s.name, { kind: 'ship', id: s.id }]),
        // Ships of others that the player has promised to look after.
        ...this.world.politics!.contracts.flatMap((c): [string, Protected][] => {
          const ward = c.kind === 'escort' && c.taken ? this.world.ships.find((s) => s.id === c.shipId && !s.lost) : undefined;
          return ward ? [[`${ward.name} of ${c.company}`, { kind: 'ship', id: ward.id }]] : [];
        }),
      ];
      const at = duty?.kind === 'escort' ? targets.findIndex(([, t]) => t.kind === duty.target.kind && t.id === duty.target.id) + 1 : 0;
      out.push(choose('Escort', ['Nobody', ...targets.map(([name]) => name)], at, (i) => {
        if (i === 0) { fleet.release(ship); this.act({ ok: true, message: `${ship.name} has no escort duty.` }, ship); }
        else this.act(fleet.assignEscort(ship.id, targets[i - 1]![1]), ship);
      }));
    }
    return out;
  }

  // ---- Property ---------------------------------------------------------------------

  private propertyCards(): HTMLElement[] {
    const estate = this.world.estate!;
    const { money } = this.world.trade!;
    const out: HTMLElement[] = [make('p', {}, make('small', { text: 'You have' }), make('b', { class: 'live', text: moneyText(money) })),
      make('p', {}, make('small', { text: 'Your property earns' }), make('b', { text: hourly(estate.income) }))];
    const perks = [estate.freeFuel && 'Fuel is free.', estate.freeMunitions && 'Munitions are free.'].filter(Boolean).join(' ');
    if (perks) out.push(make('p', { class: 'good', text: perks }));
    for (const p of estate.projects) {
      if (p.owner) continue;
      const name = p.what === 'plant' ? `${PLANTS[p.kind].name}, ${this.world.trade!.port(p.portId).name}` : p.what === 'harbour' ? p.definition.name : p.island.name;
      const left = Math.ceil((p.readyAt - this.world.time) / 60);
      out.push(make('p', { class: 'building' }, make('b', { text: name }), make('small', { text: left > 0 ? `Ready in ${left} min` : 'Waiting for ships to move away' })));
    }
    if (this.siting) {
      out.push(make('p', { text: this.siting === 'island' ? 'Tap open sea, well away from land and harbours.' : 'Tap the coast where the harbour should be.' }),
        make('button', { text: 'Cancel', on: () => { this.siting = null; this.say(''); this.draw(); } }));
      return out;
    }
    if (this.port) out.push(...this.portProperty(this.port));
    else if (this.island !== null) out.push(...this.islandProperty(this.island));
    else out.push(make('p', { text: 'Tap a port or an island on the map to see what you can buy and build there.' }));
    out.push(make('button', { text: `Build a new island for ${moneyText(ISLAND_PRICE)}`, disabled: money < ISLAND_PRICE,
      on: () => { this.siting = 'island'; this.say(''); this.draw(); } }));
    return out;
  }

  /** One thing that can be owned, with a button to buy or sell it. */
  private lot(name: string, facts: string, price: number, mine: boolean, buy: () => Result, sell: () => Result): HTMLElement {
    const estate = this.world.estate!;
    const back = estate.sellingPrice(price);
    return make('div', { class: 'stop' }, make('b', { text: mine ? `${name} (yours)` : name }), make('p', { text: facts }),
      mine ? make('button', { text: `Sell for ${moneyText(back)}`, on: () => { if (confirm(`Sell ${name} for ${moneyText(back)}?`)) this.act(sell()); } })
        : make('button', { class: 'primary', text: `Buy for ${moneyText(price)}`, disabled: price > this.world.trade!.money, on: () => { this.act(buy()); } }));
  }

  private portProperty(port: Port): HTMLElement[] {
    const estate = this.world.estate!;
    const free = estate.freePlots(port);
    const out = [make('h3', { text: port.name }),
      this.lot('Harbour', `${hourly(estate.harbourIncome(port))}, and dues from every visiting ship.${this.ownedBy(estate.harbourOwner(port.id))}`, estate.harbourCost(port), estate.ownsHarbour(port.id),
        () => estate.buyHarbour(port.id), () => estate.sellHarbour(port.id)),
      ...estate.plantsAt(port.id).map((p) => {
        const type = PLANTS[p.kind];
        return this.lot(type.name, `${hourly(type.income)}. ${type.summary}${this.ownedBy(p.owner)}`, estate.plantCost(p), p.mine, () => estate.buyPlant(p.id), () => estate.sellPlant(p.id));
      })];
    const island = this.world.land!.islands[port.island]!;
    const kinds = PLANT_KINDS.filter((k) => k !== 'shipyard' || !port.shipyard);
    if (free > 0) {
      out.push(choose('Build something new', ['Choose', ...kinds.map((k) => `${PLANTS[k].name}, ${moneyText(estate.buildPrice(PLANTS[k].price, port.island))}`)], 0, (i) => {
        const kind = kinds[i - 1];
        if (!kind) return;
        const type = PLANTS[kind];
        const price = estate.buildPrice(type.price, port.island);
        if (price > this.world.trade!.money) this.say(`A ${type.name.toLowerCase()} costs ${moneyText(price)}.`);
        else if (confirm(`Build a ${type.name.toLowerCase()} at ${port.name} for ${moneyText(price)}? It will earn ${hourly(type.income)}. ${type.summary}`)) { this.act(estate.buildPlant(port.id, kind)); return; }
        this.draw();
      }), make('p', {}, make('small', { text: `Room for ${free} more. ${estate.ownsIsland(port.island) ? 'You own the land, so building costs a quarter less.' : `Building costs a quarter less if you own ${island.name}.`}` })));
    } else out.push(make('p', { text: 'There is no room to build more here.' }));
    out.push(make('button', { text: `See ${island.name}`, on: () => { this.island = port.island; this.port = null; this.say(''); this.draw(); } }));
    return out;
  }

  private islandProperty(index: number): HTMLElement[] {
    const estate = this.world.estate!;
    const island = this.world.land!.islands[index]!;
    const income = estate.islandIncome(index);
    const mine = estate.ownsIsland(index);
    const ports = this.world.land!.ports.filter((p) => p.island === index);
    const price = estate.buildPrice(HARBOUR_PRICE, index);
    return [
      this.lot(island.name, `${income ? `${hourly(income)} in rent.` : 'Nobody lives here yet.'} Building here costs the owner a quarter less, and only the owner can add harbours.`,
        estate.islandPrice(index), mine, () => estate.buyIsland(index), () => estate.sellIsland(index)),
      ...(mine ? [make('button', { class: 'primary', text: `Build a harbour for ${moneyText(price)}`, disabled: price > this.world.trade!.money,
        on: () => { this.siting = 'harbour'; this.say(''); this.draw(); } })] : []),
      ...ports.map((p) => make('button', { text: `See ${p.name}`, on: () => { this.port = p; this.island = null; this.say(''); this.draw(); } })),
    ];
  }

  // ---- Routes -----------------------------------------------------------------------

  private edit(route: Route | null): void {
    this.tab = 'routes';
    this.draft = { id: route?.id ?? null, stops: route ? JSON.parse(JSON.stringify(route.stops)) as Stop[] : [], detour: null, open: null };
    this.say(route ? '' : 'Tap ports on the map, in order.');
    this.draw();
  }

  private routeCards(): HTMLElement[] {
    if (this.draft) return this.editor(this.draft);
    const fleet = this.world.fleet!;
    const out: HTMLElement[] = [make('button', { class: 'primary', text: 'New route', on: () => this.edit(null) })];
    if (!fleet.routes.length) {
      out.push(make('p', { text: 'Ships on a route sail, sell and load by themselves, round and round.' }));
    }
    for (const r of fleet.routes) {
      const ships = fleet.shipsOn(r.id);
      const escorts = fleet.escortsOf({ kind: 'route', id: r.id });
      const rate = fleet.profitPerHour(r);
      const losing = fleet.losingMoney(r);
      const text = !ships.length ? 'No ships yet' : rate === null ? 'No sales yet'
        : `${rate < 0 ? '-' : ''}${moneyText(Math.abs(rate))} an hour${losing ? ': losing money' : ''}`;
      const facts = [`${ships.length} ${ships.length === 1 ? 'ship' : 'ships'}`];
      if (escorts.length) facts.push(`${escorts.length} ${escorts.length === 1 ? 'escort' : 'escorts'}`);
      if (r.shipsLost) facts.push(`${r.shipsLost} lost`);
      out.push(make('button', { class: `item${r.id === this.routeId ? ' on' : ''}`,
        on: () => { this.routeId = this.routeId === r.id ? null : r.id; this.say(''); this.draw(); } },
      make('b', { text: r.name }), make('small', { class: losing ? 'bad' : rate !== null && rate > 0 ? 'good' : '', text }),
      make('small', { class: r.shipsLost ? 'bad' : '', text: facts.join('  ·  ') })));
      if (r.id === this.routeId) out.push(...this.manage(r, ships, escorts));
    }
    const at = Math.max(0, RESERVES.indexOf(fleet.reserve));
    out.push(choose('Always keep in hand', RESERVES.map(moneyText), at, (i) => { fleet.reserve = RESERVES[i]!; this.act(null); }));
    return out;
  }

  private manage(route: Route, ships: Ship[], escorts: Ship[]): HTMLElement[] {
    const fleet = this.world.fleet!;
    const free = (wanted: boolean, already: Ship[]): Ship[] =>
      this.world.mine.filter((s) => !s.lost && (this.world.classOf(s).capacity > 0) === wanted && !already.includes(s));
    const add = (label: string, list: Ship[], order: (s: Ship) => Result): HTMLElement =>
      choose(label, [list.length ? 'Choose a ship' : 'No others', ...list.map((s) => s.name + (s.duty ? ' (busy)' : ''))], 0, (i) => {
        if (i > 0) this.act(order(list[i - 1]!), list[i - 1]!); else this.draw();
      });
    return [
      make('p', {}, make('small', { text: 'Ships' }), make('b', { text: [...ships, ...escorts].map((s) => s.name).join(', ') || 'None' })),
      make('div', { class: 'pair' },
        add('Add a cargo ship', free(true, ships), (s) => fleet.assignRoute(s.id, route.id)),
        add('Add an escort', free(false, escorts), (s) => fleet.assignEscort(s.id, { kind: 'route', id: route.id }))),
      make('div', { class: 'pair' },
        make('button', { text: 'Change', on: () => this.edit(route) }),
        make('button', { text: 'Delete', on: () => {
          if (!confirm(`Delete the route ${route.name}? Its ships will stop trading.`)) return;
          fleet.deleteRoute(route.id);
          this.routeId = null;
          this.act({ ok: true, message: 'Route deleted.' });
        } })),
    ];
  }

  private editor(draft: NonNullable<Chart['draft']>): HTMLElement[] {
    const ports = this.world.land!.ports;
    const out: HTMLElement[] = [make('h3', { text: draft.id === null ? 'New route' : 'Change route' })];
    if (!draft.stops.length) out.push(make('p', { text: 'Tap the ports on the map in the order ships should visit them. From the last stop they go back to the first.' }));
    draft.stops.forEach((stop, i) => {
      const redraw = (): void => this.draw();
      const loads: Load[] = ['best', 'none', ...GOODS.map((_, g) => g)];
      const card = make('div', { class: 'stop' },
        make('div', { class: 'line' }, make('b', { text: `${i + 1}. ${ports[stop.portId]!.name}` }),
          make('button', { text: 'Remove', on: () => { draft.stops.splice(i, 1); draft.detour = null; draft.open = null; redraw(); } })),
        choose('Load', ['Whatever pays best', 'Nothing', ...GOODS.map((g) => g.name)], loads.indexOf(stop.load),
          (n) => { stop.load = loads[n]!; redraw(); }));
      if (draft.open === i) card.append(...this.fineOrders(draft, stop, i));
      else card.append(make('button', { text: 'More orders', on: () => { draft.open = i; draft.detour = null; redraw(); } }));
      out.push(card);
    });
    out.push(make('div', { class: 'pair' },
      make('button', { text: 'Cancel', on: () => { this.draft = null; this.say(''); this.draw(); } }),
      make('button', { class: 'primary', text: 'Save route', disabled: draft.stops.length < 2, on: () => {
        const result = this.world.fleet!.saveRoute(draft.stops, draft.id);
        if (result.ok) { this.draft = null; this.routeId = result.routeId!; }
        this.act(result);
      } })));
    return out;
  }

  private fineOrders(draft: NonNullable<Chart['draft']>, stop: Stop, i: number): HTMLElement[] {
    const redraw = (): void => this.draw();
    const pays = [null, 1, 0.9, 0.8, 0.7];
    const floors = [null, 0.9, 1, 1.1, 1.25];
    const fills = [1, 0.75, 0.5, 0.25];
    const percent = (n: number): string => `${Math.round(n * 100)}%`;
    return [
      choose('Buy', ['While it makes a profit', ...pays.slice(1).map((p) => `Only below ${percent(p!)} of the normal price`)],
        Math.max(0, pays.indexOf(stop.payUpTo)), (n) => { stop.payUpTo = pays[n]!; redraw(); }),
      choose('Sell', ['At any price', ...floors.slice(1).map((p) => `Only above ${percent(p!)} of the normal price`)],
        Math.max(0, floors.indexOf(stop.sellFrom)), (n) => { stop.sellFrom = floors[n]!; redraw(); }),
      choose('Fill', ['The whole hold', ...fills.slice(1).map((f) => `${percent(f)} of the hold`)],
        Math.max(0, fills.indexOf(stop.fill)), (n) => { stop.fill = fills[n]!; redraw(); }),
      choose('Leave', ['Straight after loading', 'Only when all this is done'], Number(stop.wait), (n) => { stop.wait = n === 1; redraw(); }),
      make('div', { class: 'pair' },
        make('button', { class: draft.detour === i ? 'on' : '', text: draft.detour === i ? 'Tap the sea, then here' : 'Draw a detour',
          on: () => { draft.detour = draft.detour === i ? null : i; this.say(draft.detour === null ? '' : 'Tap the sea where ships should pass.'); redraw(); } }),
        make('button', { text: 'Clear detour', disabled: !stop.via.length, on: () => { stop.via = []; redraw(); } })),
      make('button', { text: 'Fewer orders', on: () => { draft.open = null; draft.detour = null; redraw(); } }),
    ];
  }
}
