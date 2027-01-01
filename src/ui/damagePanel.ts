import type { Priority } from '../sim/damage';
import type { Ship } from '../sim/ship';
import type { World } from '../sim/world';
import { byId, make } from './dom';

const PRIORITIES: [Priority, string][] = [
  ['auto', 'Automatic'], ['fire', 'Fires first'], ['flooding', 'Flooding first'], ['systems', 'Systems first'],
];
const degrees = (a: number): number => Math.round((Math.abs(a) * 180) / Math.PI);

/** Side view of the ship's compartments, and orders for the repair teams. */
export class DamagePanel {
  private readonly panel = byId('damage-panel');
  private ship: Ship | null = null;
  private readonly title = make('h2');
  private readonly hull = make('div', { class: 'hull' });
  private readonly facts = make('div', { class: 'facts' });
  private readonly priorities = make('div', { class: 'segments' });
  private readonly level: HTMLButtonElement;
  private cells: { box: HTMLElement; water: HTMLElement; heat: HTMLElement; wreck: HTMLElement; holes: HTMLElement; crew: HTMLElement }[] = [];

  constructor(private readonly world: World) {
    this.level = make('button', { text: 'Flood the high side to level the ship',
      on: () => { const s = this.ship; if (s) { this.world.setLevelling(s.id, !s.damage.levelling); this.refresh(); } } });
    for (const [id, text] of PRIORITIES) {
      this.priorities.append(make('button', { text, on: () => {
        if (this.ship) { this.world.setPriority(this.ship.id, id); this.refresh(); }
      } }));
    }
    this.panel.append(
      make('header', {}, this.title, make('button', { class: 'square', icon: 'close', label: 'Close', on: () => this.hide() })),
      this.hull, make('div', { class: 'ends' }, make('span', { text: 'Stern' }),
        make('span', { text: 'Tap a compartment to send the teams there first' }), make('span', { text: 'Bow' })),
      this.priorities, this.level, this.facts);
  }

  get open(): boolean { return !this.panel.hidden; }
  hide(): void { this.panel.hidden = true; }

  show(ship: Ship): void {
    this.ship = ship;
    this.title.textContent = ship.name;
    // Buttons are kept and only repainted, so a tap is never lost to an update.
    this.cells = Array.from({ length: ship.damage.count }, (_, i) => {
      const part = (name: string): HTMLElement => make('div', { class: name });
      const cell = {
        water: part('water'), heat: part('heat'), wreck: part('wreck'),
        holes: make('span', { class: 'holes' }), crew: make('span', { class: 'crew' }),
      };
      const box = make('button', { on: () => { this.world.setFocus(ship.id, i); this.refresh(); } },
        cell.heat, cell.water, cell.wreck, cell.holes, cell.crew);
      box.setAttribute('aria-label', `Compartment ${i + 1}`);
      return { box, ...cell };
    });
    this.hull.replaceChildren(...this.cells.map((c) => c.box));
    this.panel.hidden = false;
    this.refresh();
  }

  refresh(): void {
    if (!this.open || !this.ship) return;
    const { damage } = this.ship;
    this.cells.forEach((c, i) => {
      c.water.style.height = `${Math.round(damage.filled(i) * 100)}%`;
      c.heat.style.opacity = damage.fire[i]! > 0 ? String(0.3 + 0.7 * damage.fire[i]!) : '0';
      c.wreck.style.transform = `scaleX(${damage.wreck[i]!})`;
      const holes = damage.holes.filter((h) => damage.compartmentAt(h.x) === i).length;
      c.holes.textContent = holes ? `${holes} ${holes === 1 ? 'hole' : 'holes'}` : '';
      const crew = damage.teams.filter((t) => t === i).length;
      c.crew.textContent = crew ? `${crew} ${crew === 1 ? 'team' : 'teams'}` : '';
      c.box.classList.toggle('focus', damage.focus === i);
    });
    PRIORITIES.forEach(([id], i) => this.priorities.children[i]!.classList.toggle('on', damage.priority === id));
    this.level.textContent = damage.levelling ? 'Stop levelling the ship' : 'Flood the high side to level the ship';
    const { roll, pitch } = this.ship;
    const rows: [string, string, boolean][] = [
      ['Buoyancy left', `${Math.round(damage.reserve * 100)}%`, damage.reserve < 0.5],
      ['Water aboard', `${Math.round(damage.totalWater).toLocaleString('en-US')} t`, damage.totalWater > 0],
      ['Coming in', `${damage.inflow.toFixed(1)} t/s`, damage.inflow > 0.05],
      ['List', `${degrees(roll)}°${degrees(roll) ? (roll > 0 ? ' starboard' : ' port') : ''}`, degrees(roll) > 9],
      ['Trim', `${degrees(pitch)}°${degrees(pitch) ? (pitch > 0 ? ' by stern' : ' by bow') : ''}`, degrees(pitch) > 2],
      ...damage.systems.map((s): [string, string, boolean] => {
        const works = damage.output(s.id) > 0;
        return [s.name, works ? `${Math.round(s.health * 100)}%` : 'Out', s.health < 0.7 || !works];
      }),
    ];
    this.facts.replaceChildren(...rows.map(([name, value, bad]) =>
      make('div', { class: bad ? 'bad' : '' }, make('span', { text: name }), make('b', { text: value }))));
  }
}
