import { shipClass, trades } from '../sim/catalog';
import type { Protected } from '../sim/fleet';
import { GOODS } from '../sim/market';
import { KNOT } from '../sim/math';
import { armed } from '../sim/shipSpec';
import type { Ship } from '../sim/ship';
import { moneyText } from '../sim/trade';
import type { World } from '../sim/world';
import { DUTY, activity } from './activity';
import type { Pictures } from './catalogue';
import type { Desk, View } from './desk';
import { choose, fact, make, matches } from './dom';
import { describeShip } from './raidPanel';

/** What a ship is doing and how it is, in one line. */
function summary(world: World, s: Ship): string {
  const parts = [activity(world, s)];
  if (s.damage.active && !s.lost) parts.push('Damaged');
  if (s.duty?.paused) parts.push(DUTY[s.duty.kind].interrupted);
  const type = world.classOf(s);
  if (type.capacity) parts.push(`${Math.min(100, Math.round((100 * world.trade!.filled(s.id, type)) / type.capacity))}% full`);
  return parts.join('  ·  ');
}
/** One ship in a list, with what it is doing. */
export function shipRow(world: World, s: Ship, on: () => void, chosen = false): HTMLElement {
  return make('button', { class: `item${chosen ? ' on' : ''}`, on }, make('b', { text: s.name }), make('small', { class: s.lost || s.damage.active || s.aground ? 'bad' : '', text: summary(world, s) }));
}

/** Own ships and their orders, and what is known of other people's. */
export class ShipCards implements View {
  /** A ship's own page is open, not the list. */
  private page = false;
  readonly sorts = ['In the order you got them', 'Needs attention first', 'By name', 'Largest hold first', 'Free ships first'];

  constructor(private readonly desk: Desk, private readonly pictures: Pictures) {}

  title(): string {
    const { contact, ship } = this.desk.pick;
    return contact !== null ? 'Ship in sight' : this.page && ship ? ship.name : 'Your ships';
  }
  deep(): boolean { return this.page || this.desk.pick.contact !== null; }
  back(): void { this.page = false; this.desk.pick.contact = null; }
  show(ship: Ship): void { this.desk.pick.ship = ship; this.desk.pick.contact = null; this.page = true; }

  cards(query: string, sort: number): HTMLElement[] {
    const { pick, world } = this.desk;
    if (pick.contact !== null) {
      const card = this.contact(pick.contact);
      if (card) return card;
      pick.contact = null;
    }
    if (this.page && pick.ship && world.mine.includes(pick.ship)) return this.ship(pick.ship);
    this.page = false;
    return this.list(query, sort);
  }

  private list(query: string, sort: number): HTMLElement[] {
    const { world } = this.desk;
    const { orders, land } = world.trade!;
    const trouble = (s: Ship): number => Number(!(s.lost || s.damage.active || s.aground)) * 2 + Number(!s.duty?.paused);
    const by: ((a: Ship, b: Ship) => number)[] = [() => 0, (a, b) => trouble(a) - trouble(b), (a, b) => a.name.localeCompare(b.name),
      (a, b) => world.classOf(b).capacity - world.classOf(a).capacity, (a, b) => Number(a.duty !== null || a.destination !== null) - Number(b.duty !== null || b.destination !== null)];
    const ships = world.mine.filter((s) => matches(query, s.name, s.spec.name, activity(world, s))).sort(by[sort]);
    return [
      make('button', { class: 'primary buy-ship', text: 'Buy a new ship', icon: 'plus', on: () => this.desk.shop() }),
      ...orders.map((o) => make('p', { class: 'building' }, make('b', { text: `${shipClass(o.classId).spec.name}, being built at ${land.ports[o.portId]!.name}` }),
        make('small', { text: `${Math.max(1, Math.ceil((o.readyAt - world.time) / 60))} min left` }))),
      ...ships.map((s) => shipRow(world, s, () => { this.show(s); this.desk.visit('ships'); })),
      ...(ships.length ? [] : [make('p', { text: 'No ship of yours matches.' })]),
      make('p', { class: 'quiet' }, make('small', { text: `The navy has ${world.navy!.strength}, and ${moneyText(world.navy!.money)} to spend.` })),
    ];
  }

  private ship(s: Ship): HTMLElement[] {
    const { world } = this.desk;
    const type = world.classOf(s);
    const hold = world.trade!.hold(s.id);
    const out: HTMLElement[] = [];
    const src = this.pictures.ready(s.spec);
    if (src) { const img = make('img', { class: 'portrait' }); img.alt = ''; img.src = src; out.push(img); }
    out.push(make('p', {}, make('small', { class: s.lost || s.damage.active ? 'bad' : '', text: summary(world, s) })));
    if (s.lost) return out;
    out.push(...this.orders(s));
    out.push(make('h3', { text: 'The ship' }), fact('Kind', s.spec.name), fact('Speed now', `${Math.abs(s.speed / KNOT).toFixed(1)} of ${Math.round(s.spec.maxSpeed / KNOT)} knots`),
      fact('Condition', s.damage.damaged ? 'Damaged' : 'Sound', s.damage.damaged ? 'bad' : ''));
    if (type.cabins) out.push(fact('Passengers', s.people ? s.people.count.toLocaleString('en-US') : 'None aboard'));
    if (type.capacity) out.push(fact('Cargo', hold.map((l) => `${GOODS[l.good]!.name} ${l.tonnes.toLocaleString('en-US')} t`).join(', ') || 'None'));
    return out;
  }

  private orders(ship: Ship): HTMLElement[] {
    const { desk } = this;
    const { world } = desk;
    const fleet = world.fleet!;
    const { duty } = ship;
    const release = (message: string): void => { fleet.release(ship); desk.act({ ok: true, message }, ship); };
    const out: HTMLElement[] = [make('button', { class: 'primary', text: ship.dockedAt === null ? 'Steer it yourself' : 'Go to this ship', icon: 'ship', on: () => desk.sail(ship) })];
    if (duty?.paused) out.push(make('button', { text: DUTY[duty.kind].resume, on: () => { fleet.resume(ship.id); desk.act(null, ship); } }));
    if (duty?.kind === 'raid') out.push(make('button', { text: 'Call off the chase', on: () => release(`${ship.name} has given up the chase.`) }));
    const ports = world.land!.ports.filter((p) => p.id !== ship.dockedAt && p.maxLength >= ship.spec.length);
    out.push(choose('Send it to', ['Choose a harbour', ...ports.map((p) => p.name)], ports.findIndex((p) => p.id === ship.destination) + 1, (i) => {
      if (!i) { desk.redraw(); return; }
      const result = world.setCourse(ship.id, ports[i - 1]!.id);
      if (desk.act(result, ship)) desk.sent(ship, result.message);
    }));
    if (ship.spec.work) {
      const support = world.support!;
      const options = support.options(ship);
      const at = duty?.kind === 'service' ? options.findIndex((o) => o.targetId === duty.targetId) + 1 : 0;
      const [label, none] = { tow: ['Tow to harbour', 'Nobody'], salvage: ['Empty a wreck', 'None'], supply: ['Stay with and supply', 'Nobody'],
        fish: ['Go fishing at', 'Nowhere'], fight: ['Stay with and keep safe', 'Nobody'], mend: ['Stay with and repair', 'Nobody'], carry: ['Carry to harbour on deck', 'Nobody'],
        survey: ['Chart the sea floor', 'Nowhere'], dredge: ['Deepen a harbour', 'None'] }[ship.spec.work] as [string, string];
      out.push(choose(label, [none, ...options.map((o) => o.text)], at, (i) => {
        if (i === 0) release(`${ship.name} waits for orders.`); else desk.act(support.assign(ship.id, options[i - 1]!.targetId), ship);
      }));
      if (!options.length) out.push(make('p', {}, make('small', { text: {
        salvage: 'No wrecks are known now. They appear on this map when found.', survey: 'Everything is charted for now. The sea floor shifts, so look again later.',
        dredge: 'You own no harbour that is too small for large ships. You can buy one on this map.' }[ship.spec.work as string] ?? 'No ship at sea can use it now.' })));
    } else if (trades(world.classOf(ship))) {
      const at = duty?.kind === 'route' ? fleet.routes.findIndex((r) => r.id === duty.routeId) + 1 : 0;
      out.push(choose('Route', ['None', ...fleet.routes.map((r) => r.name)], at, (i) => {
        if (i === 0) release(`${ship.name} has left its route.`); else desk.act(fleet.assignRoute(ship.id, fleet.routes[i - 1]!.id), ship);
      }));
      if (!fleet.routes.length) {
        out.push(make('button', { text: 'Make a route', icon: 'route', on: () => { desk.pick.draft = { id: null, stops: [], detour: null, open: null }; desk.say('Tap harbours on the map, in order.'); desk.visit('routes'); } }));
      }
    } else {
      const targets: [string, Protected][] = [
        ...fleet.routes.map((r): [string, Protected] => [`Route: ${r.name}`, { kind: 'route', id: r.id }]),
        ...world.mine.filter((s) => s !== ship && !s.lost && s.duty?.kind !== 'escort').map((s): [string, Protected] => [s.name, { kind: 'ship', id: s.id }]),
        // Ships of others that the player has promised to look after.
        ...world.politics!.contracts.flatMap((c): [string, Protected][] => {
          const ward = c.kind === 'escort' && c.taken ? world.ships.find((s) => s.id === c.shipId && !s.lost) : undefined;
          return ward ? [[`${ward.name} of ${c.company}`, { kind: 'ship', id: ward.id }]] : [];
        }),
      ];
      const at = duty?.kind === 'escort' ? targets.findIndex(([, t]) => t.kind === duty.target.kind && t.id === duty.target.id) + 1 : 0;
      out.push(choose('Escort', ['Nobody', ...targets.map(([name]) => name)], at, (i) => {
        if (i === 0) release(`${ship.name} has no escort duty.`); else desk.act(fleet.assignEscort(ship.id, targets[i - 1]![1]), ship);
      }));
    }
    return out;
  }

  /** What is known of a ship picked on the map, and who could go after it. */
  private contact(id: number): HTMLElement[] | null {
    const { desk } = this;
    const { world } = desk;
    const seen = world.contacts!.list.get(id);
    const target = seen && world.ships.find((s) => s.id === seen.shipId && s.foreign);
    if (!target) return null;
    const { title, facts } = describeShip(world, target);
    const ago = Math.round((world.time - seen.seenAt) / 60);
    const out: HTMLElement[] = [make('h3', { text: title }), ...facts.map((text) => make('p', { text })),
      make('p', {}, make('small', { text: ago < 1 ? seen.error > 50 ? `Heard, not seen. Somewhere within ${Math.ceil(seen.error / 100) * 100} m` : seen.submerged ? 'Found by sonar now' : 'On radar now' : `Last seen ${ago} min ago` }))];
    const mine = desk.pick.ship;
    if (mine && armed(mine.spec) && !mine.lost && mine.dockedAt === null) {
      out.push(make('button', { text: `Aim ${mine.name} at it`, icon: 'target', on: () => {
        world.setAim(mine.id, { kind: 'ship', shipId: target.id });
        if (target.foreign!.role === 'merchant') world.setAimHeight(mine.id, 'deck');
        const message = `${mine.name} has it in its sights.`;
        desk.say(message);
        desk.sent(mine, message);
      } }));
    }
    if (target.foreign!.role === 'merchant' && !target.foreign!.robbed) {
      const warships = world.mine.filter((s) => s.spec.guns && !s.lost);
      if (!warships.length) out.push(make('p', { text: 'You need a warship to rob it.' }));
      for (const s of warships) {
        out.push(make('button', { text: `Send ${s.name} after it`, on: () => { const r = world.piracy!.raid(s.id, target.id); if (r.ok) this.show(s); desk.act(r, s); } }));
      }
    }
    return out;
  }
}
