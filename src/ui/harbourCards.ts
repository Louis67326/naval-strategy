import type { Port } from '../sim/land';
import { GOODS } from '../sim/market';
import type { Ship } from '../sim/ship';
import { moneyText } from '../sim/trade';
import { seaway } from './deals';
import type { Desk, View } from './desk';
import { choose, make, matches } from './dom';

const names = (ids: readonly string[]): string => [...new Set(ids)].map((id) => GOODS.find((g) => g.id === id)!.name).join(', ');
const pair = (label: string, text: string): HTMLElement => make('p', {}, make('small', { text: label }), make('b', { text }));

/** Every harbour: what it trades, and a button to send a ship there. */
export class HarbourCards implements View {
  readonly sorts = ['Nearest to the ship first', 'By name', 'Largest first'];
  constructor(private readonly desk: Desk) {}

  title(): string { const { port } = this.desk.pick; return port === null ? 'Harbours' : this.desk.world.land!.ports[port]!.name; }
  deep(): boolean { return this.desk.pick.port !== null; }
  back(): void { this.desk.pick.port = null; }

  cards(query: string, sort: number): HTMLElement[] {
    const { pick, world } = this.desk;
    const { ports } = world.land!;
    if (pick.port !== null) return this.harbour(ports[pick.port]!);
    const { ship } = pick;
    const away = (p: Port): number => (ship ? Math.hypot(p.centre.x - ship.position.x, p.centre.z - ship.position.z) : 0);
    const by: ((a: Port, b: Port) => number)[] = [(a, b) => away(a) - away(b), (a, b) => a.name.localeCompare(b.name), (a, b) => b.maxLength - a.maxLength];
    const found = ports.filter((p) => matches(query, p.name, names(p.makes), names(p.needs), p.shipyard ? 'shipyard' : '')).sort(by[sort]);
    return [
      ...found.map((p) => make('button', { class: 'item', on: () => { pick.port = p.id; this.desk.visit('ports'); } },
        make('b', { text: `${p.name}${p.shipyard ? ', shipyard' : ''}` }), make('small', { text: `Sells ${names(p.makes).toLowerCase() || 'nothing cheaply'}` }),
        make('small', { text: `${ship?.dockedAt === p.id ? `${ship.name} is here` : `${(away(p) / 1000).toFixed(1)} km`}  ·  ${p.maxLength < 400 ? `ships up to ${p.maxLength} m` : 'ships of any size'}` }))),
      ...(found.length ? [] : [make('p', { text: 'No harbour matches. You can also search for goods, such as grain.' })]),
    ];
  }

  private harbour(port: Port): HTMLElement[] {
    const { pick, world } = this.desk;
    const ship = pick.ship!;
    const owner = world.estate!.harbourOwner(port.id);
    const due = owner ? Math.round(world.estate!.duesFor(ship.spec.length) * world.companies!.duesShare(port.id)) : 0;
    const facts = [...(port.shipyard ? ['Shipyard'] : []), port.maxLength < 400 ? `Ships up to ${port.maxLength} m` : 'Ships of any size'];
    const here = world.mine.filter((s) => s.dockedAt === port.id).map((s) => s.name);
    const km = ship.dockedAt !== null && ship.dockedAt !== port.id ? seaway(world, ship.dockedAt, port.id) : null;
    const label = this.label(ship, port);
    const out: HTMLElement[] = [make('p', { text: facts.join('  ·  ') })];
    if (world.mine.length > 1) {
      const ships = world.mine.filter((s) => !s.lost);
      out.push(choose('Ship', ships.map((s) => s.name), ships.indexOf(ship), (i) => { pick.ship = ships[i]!; this.desk.redraw(); }));
    }
    out.push(make('button', { class: 'primary send', text: label, disabled: !label.startsWith('Send'), on: () => {
      const result = world.setCourse(ship.id, port.id);
      if (this.desk.act(result, ship)) this.desk.sent(ship, result.message);
    } }));
    if (km) out.push(make('p', {}, make('small', { text: `${km.toFixed(1)} km by sea, about ${Math.ceil((km * 1000) / (0.9 * ship.spec.maxSpeed) / 60)} min at normal speed` })));
    if (owner) out.push(pair('Harbour', `${owner}, ${due ? `dues of ${moneyText(due)} for ${ship.name}` : `free for ${ship.name}`}`));
    out.push(pair('Sells cheaply', names(port.makes) || 'Nothing'), pair('Pays well for', names(port.needs) || 'Nothing'), pair('Your ships here', here.join(', ') || 'None'),
      make('button', { text: 'What you can buy and build here', icon: 'property', on: () => { pick.island = null; this.desk.visit('property'); } }));
    return out;
  }
  private label(ship: Ship, port: Port): string {
    return ship.dockedAt === port.id ? `${ship.name} is here` : ship.destination === port.id ? `${ship.name} is on the way`
      : ship.spec.length > port.maxLength ? `${ship.name} is too long` : `Send ${ship.name} here`;
  }
}
