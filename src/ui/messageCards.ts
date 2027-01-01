import type { Desk, View } from './desk';
import { make, matches, segments } from './dom';
import type { Message, MessageLog, Place } from './messages';
import type { PoliticsCards } from './politicsCards';

export const ago = (seconds: number): string => (seconds < 60 ? 'just now' : seconds < 5400 ? `${Math.round(seconds / 60)} min ago` : `${(seconds / 3600).toFixed(1)} h ago`);

/** Everything that happened, the newest first. */
export class MessageCards implements View {
  private companies = false;
  readonly sorts = ['Newest first', 'Important first'];
  constructor(private readonly desk: Desk, private readonly log: MessageLog, private readonly politics: PoliticsCards, private readonly go: (at: Place) => void) {}

  title(): string { return 'Messages'; }
  deep(): boolean { return false; }
  back(): void { /* there is only the list */ }

  cards(query: string, sort: number): HTMLElement[] {
    const which = segments([[false, 'To you'], [true, 'About the companies']] as const, this.companies, (v) => { this.companies = v; this.desk.redraw(); });
    if (this.companies) return [which, ...this.politics.news()];
    const list = this.log.all.filter((m) => matches(query, m.text));
    if (sort === 1) list.sort((a, b) => Number(b.important) - Number(a.important));
    return [which, ...list.map((m) => this.row(m)), ...(list.length ? [] : [make('p', { text: query ? 'No message matches.' : 'No messages yet.' })])];
  }

  private row(m: Message): HTMLElement {
    const { world } = this.desk;
    const ship = world.ships.find((s) => s.id === m.at?.ship);
    const port = m.at?.port === undefined ? undefined : world.land!.ports[m.at.port];
    const leads = ship ? `Go to ${ship.foreign ? 'it on the map' : ship.name}` : port ? `See ${port.name}` : m.at?.contracts ? 'See contracts' : '';
    const inside = [make('b', { text: m.text, ...(m.important ? { icon: 'warning' as const } : {}) }),
      make('small', { text: `${ago(world.time - m.time)}${m.count > 1 ? `, ${m.count} times` : ''}${leads ? `  ·  ${leads}` : ''}` })];
    return leads ? make('button', { class: `item${m.important ? ' important' : ''}`, on: () => this.go(m.at!) }, ...inside) : make('div', { class: `item still${m.important ? ' important' : ''}` }, ...inside);
  }
}
