import type { Ship } from '../sim/ship';
import type { World } from '../sim/world';
import { byId, make, watchTouch } from './dom';
import { shipRow } from './shipCards';

/** A short list for changing to another ship. */
export class ShipsPanel {
  private readonly panel = byId('ships-panel');
  private readonly list = make('div', { class: 'scroll details' });
  private ship: Ship | null = null;
  private shown = '';
  private readonly touching = watchTouch(this.panel);

  constructor(private readonly world: World, private readonly sail: (ship: Ship) => void, private readonly close: () => void) {
    this.panel.append(make('header', {}, make('h2', { text: 'Your ships' }), make('button', { class: 'square', icon: 'close', label: 'Close', on: () => this.close() })), this.list);
  }
  get open(): boolean { return !this.panel.hidden; }
  show(ship: Ship): void { this.ship = ship; this.shown = ''; this.panel.hidden = false; this.refresh(); this.list.scrollTop = 0; }
  hide(): void { this.panel.hidden = true; }
  refresh(): void {
    if (!this.open || this.touching()) return;
    const rows = this.world.mine.map((s) => shipRow(this.world, s, () => this.sail(s), s === this.ship));
    const html = rows.map((r) => r.outerHTML).join('');
    if (html === this.shown) return;
    this.shown = html;
    const { scrollTop } = this.list;
    this.list.replaceChildren(...rows);
    this.list.scrollTop = scrollTop;
  }
}
