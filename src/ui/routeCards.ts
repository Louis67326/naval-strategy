import { trades } from '../sim/catalog';
import { armed } from '../sim/shipSpec';
import { MAX_STOPS, newStop, type Load, type Route, type Stop } from '../sim/fleet';
import { GOODS } from '../sim/market';
import type { Point } from '../sim/navigation';
import type { Ship } from '../sim/ship';
import { moneyText, type Result } from '../sim/trade';
import type { Desk, Draft, View } from './desk';
import { choose, make, matches } from './dom';

const RESERVES = [0, 25_000, 100_000, 500_000, 2_000_000];
/** Nearest a detour may pass to a coast. */
const DETOUR_ROOM = 400;
const some = (n: number, one: string): string => `${n} ${one}${n === 1 ? '' : 's'}`;

/** Routes that ships work by themselves. */
export class RouteCards implements View {
  readonly sorts = ['In the order you made them', 'Highest profit first', 'Lowest profit first', 'By name'];
  constructor(private readonly desk: Desk) {}

  private get route(): Route | null { return this.desk.world.fleet!.route(this.desk.pick.route ?? -1) ?? null; }
  title(): string { const { draft } = this.desk.pick; return draft ? draft.id === null ? 'New route' : 'Change route' : this.route ? 'Route' : 'Routes'; }
  deep(): boolean { return this.desk.pick.draft !== null || this.route !== null; }
  back(): void { const { pick } = this.desk; if (pick.draft) pick.draft = null; else pick.route = null; }

  cards(query: string, sort: number): HTMLElement[] {
    const { pick } = this.desk;
    if (pick.draft) return this.editor(pick.draft);
    return this.route ? this.manage(this.route) : this.list(query, sort);
  }

  edit(route: Route | null): void {
    this.desk.pick.draft = { id: route?.id ?? null, stops: route ? JSON.parse(JSON.stringify(route.stops)) as Stop[] : [], detour: null, open: null };
    this.desk.say(route ? '' : 'Tap harbours on the map, in order.');
    this.desk.visit('routes');
  }

  private result(r: Route): { text: string; tone: string; rate: number } {
    const fleet = this.desk.world.fleet!;
    const rate = fleet.profitPerHour(r);
    const losing = fleet.losingMoney(r);
    return {
      rate: rate ?? 0, tone: losing ? 'bad' : rate !== null && rate > 0 ? 'good' : '',
      text: !fleet.shipsOn(r.id).length ? 'No ships yet' : rate === null ? 'No sales yet' : `${rate < 0 ? '−' : '+'}${moneyText(Math.abs(rate))} an hour${losing ? ': losing money' : ''}`,
    };
  }

  private list(query: string, sort: number): HTMLElement[] {
    const fleet = this.desk.world.fleet!;
    const out: HTMLElement[] = [make('button', { class: 'primary', text: 'New route', icon: 'plus', on: () => this.edit(null) })];
    if (!fleet.routes.length) out.push(make('p', { text: 'Ships on a route sail, sell and load by themselves, round and round.' }));
    const by: ((a: Route, b: Route) => number)[] = [() => 0, (a, b) => this.result(b).rate - this.result(a).rate, (a, b) => this.result(a).rate - this.result(b).rate, (a, b) => a.name.localeCompare(b.name)];
    for (const r of fleet.routes.filter((x) => matches(query, x.name, ...fleet.shipsOn(x.id).map((s) => s.name))).sort(by[sort])) {
      const escorts = fleet.escortsOf({ kind: 'route', id: r.id });
      const { text, tone } = this.result(r);
      const facts = [some(fleet.shipsOn(r.id).length, 'ship'), ...(escorts.length ? [some(escorts.length, 'escort')] : []), ...(r.shipsLost ? [`${r.shipsLost} lost`] : [])];
      out.push(make('button', { class: 'item', on: () => { this.desk.pick.route = r.id; this.desk.say(''); this.desk.visit('routes'); } },
        make('b', { text: r.name }), make('small', { class: tone, text }), make('small', { class: r.shipsLost ? 'bad' : '', text: facts.join('  ·  ') })));
    }
    out.push(choose('Money that routes must leave you', RESERVES.map(moneyText), Math.max(0, RESERVES.indexOf(fleet.reserve)), (i) => { fleet.reserve = RESERVES[i]!; this.desk.act(null); }));
    return out;
  }

  private manage(route: Route): HTMLElement[] {
    const { desk } = this;
    const { world } = desk;
    const fleet = world.fleet!;
    const ships = fleet.shipsOn(route.id);
    const escorts = fleet.escortsOf({ kind: 'route', id: route.id });
    const free = (wanted: boolean, already: Ship[]): Ship[] => world.mine.filter((s) => !s.lost && (wanted ? trades(world.classOf(s)) : armed(s.spec)) && !already.includes(s));
    const add = (label: string, list: Ship[], order: (s: Ship) => Result): HTMLElement =>
      choose(label, [list.length ? 'Choose a ship' : 'No others', ...list.map((s) => s.name + (s.duty ? ' (busy)' : ''))], 0, (i) => {
        if (i > 0) desk.act(order(list[i - 1]!), list[i - 1]!); else desk.redraw();
      });
    const { text, tone } = this.result(route);
    return [
      make('h3', { text: route.name }), make('p', {}, make('small', { class: tone, text })),
      make('p', {}, make('small', { text: 'Ships' }), make('b', { text: [...ships, ...escorts].map((s) => s.name).join(', ') || 'None' })),
      ...(route.shipsLost ? [make('p', { class: 'bad', text: `${some(route.shipsLost, 'ship')} lost on this route` })] : []),
      add('Add a ship', free(true, ships), (s) => fleet.assignRoute(s.id, route.id)),
      add('Add an escort', free(false, escorts), (s) => fleet.assignEscort(s.id, { kind: 'route', id: route.id })),
      make('div', { class: 'pair' },
        make('button', { text: 'Change', on: () => this.edit(route) }),
        make('button', { text: 'Delete', on: () => {
          if (!confirm(`Delete the route ${route.name}? Its ships will stop trading.`)) return;
          fleet.deleteRoute(route.id);
          desk.pick.route = null;
          desk.act({ ok: true, message: 'Route deleted.' });
        } })),
    ];
  }

  /** The map was tapped while a route is being drawn. */
  tap(at: Point, portId: number, onPort: boolean): void {
    const draft = this.desk.pick.draft!;
    const { land } = this.desk.world;
    if (draft.detour !== null) {
      if (land!.shoreDistance(at.x, at.z) < DETOUR_ROOM || Math.max(Math.abs(at.x), Math.abs(at.z)) > 11_500) { this.desk.say('Too close to land for a detour.'); return; }
      const { via } = draft.stops[draft.detour]!;
      if (via.length < 5) via.push({ x: Math.round(at.x), z: Math.round(at.z) });
      this.desk.say(`Detour point ${via.length} set.`);
    } else if (onPort) {
      if (draft.stops.at(-1)?.portId === portId) this.desk.say(`${land!.ports[portId]!.name} is already the last stop.`);
      else if (draft.stops.length >= MAX_STOPS) this.desk.say(`A route can have at most ${MAX_STOPS} stops.`);
      else { draft.stops.push(newStop(portId)); this.desk.say(''); }
    }
  }

  private editor(draft: Draft): HTMLElement[] {
    const { desk } = this;
    const { ports } = desk.world.land!;
    const redraw = (): void => desk.redraw();
    const out: HTMLElement[] = [];
    if (!draft.stops.length) out.push(make('p', { text: 'Tap the harbours on the map in the order ships should visit them. From the last stop they go back to the first.' }));
    const loads: Load[] = ['best', 'none', ...GOODS.map((_, g) => g)];
    draft.stops.forEach((stop, i) => {
      const card = make('div', { class: 'card' },
        make('div', { class: 'line' }, make('b', { text: `${i + 1}. ${ports[stop.portId]!.name}` }),
          make('button', { icon: 'close', label: `Remove stop ${i + 1}`, class: 'small', on: () => { draft.stops.splice(i, 1); draft.detour = null; draft.open = null; redraw(); } })),
        choose('Load', ['Whatever pays best', 'Nothing', ...GOODS.map((g) => g.name)], loads.indexOf(stop.load), (n) => { stop.load = loads[n]!; redraw(); }));
      if (draft.open === i) card.append(...this.fineOrders(draft, stop, i));
      else card.append(make('button', { text: 'More orders', on: () => { draft.open = i; draft.detour = null; redraw(); } }));
      out.push(card);
    });
    out.push(make('div', { class: 'pair' },
      make('button', { text: 'Cancel', on: () => { desk.pick.draft = null; desk.say(''); redraw(); } }),
      make('button', { class: 'primary', text: 'Save route', disabled: draft.stops.length < 2, on: () => {
        const result = desk.world.fleet!.saveRoute(draft.stops, draft.id);
        if (result.ok) { desk.pick.draft = null; desk.pick.route = result.routeId!; }
        desk.act(result);
      } })));
    return out;
  }

  private fineOrders(draft: Draft, stop: Stop, i: number): HTMLElement[] {
    const { desk } = this;
    const redraw = (): void => desk.redraw();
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
          on: () => { draft.detour = draft.detour === i ? null : i; desk.say(draft.detour === null ? '' : 'Tap the sea where ships should pass.'); redraw(); } }),
        make('button', { text: 'Clear detour', disabled: !stop.via.length, on: () => { stop.via = []; redraw(); } })),
      make('button', { text: 'Fewer orders', on: () => { draft.open = null; draft.detour = null; redraw(); } }),
    ];
  }
}
