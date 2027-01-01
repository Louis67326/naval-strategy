import { SHIP_CLASSES, type Group, type ShipClass } from '../sim/catalog';
import { KNOT } from '../sim/math';
import type { ShipSpec } from '../sim/shipSpec';
import { moneyText } from '../sim/trade';
import { make } from './dom';

const GROUPS: [Group, string][] = [['cargo', 'Cargo ships'], ['support', 'Support ships'], ['war', 'Warships']];
/** Draws pictures of ships. */
export interface Pictures { ready(spec: ShipSpec): string | null; of(spec: ShipSpec): string }

const toughness = (c: ShipClass): number => Math.sqrt((c.spec.length * c.spec.beam * c.spec.draft) / (1 - 0.6 * (c.spec.armour ?? 0)));
/** What is worth comparing between ships of one group. */
const MEASURES: Record<Group, [string, (c: ShipClass) => number][]> = {
  cargo: [['Hold', (c) => c.capacity], ['Speed', (c) => c.spec.maxSpeed], ['Tonnes for the price', (c) => c.capacity / c.price], ['Tonnes for the fuel', (c) => c.capacity / c.fuel]],
  support: [['Speed', (c) => c.spec.maxSpeed], ['Toughness', toughness]],
  war: [
    ['Speed', (c) => c.spec.maxSpeed], ['Toughness', toughness],
    ['Guns', (c) => Math.sqrt((c.spec.guns ?? []).reduce((a, g) => a + (g.barrels * (g.calibre / 127) ** 2) / g.reload, 0))],
    ['Missiles', (c) => c.spec.stores?.missiles ?? 0], ['Torpedoes', (c) => c.spec.stores?.torpedoes ?? 0],
    ['Missile defence', (c) => c.spec.stores?.interceptors ?? 0], ['Sonar', (c) => c.spec.sonar ?? 0]],
};
const most = (group: Group, of: (c: ShipClass) => number): number => Math.max(...SHIP_CLASSES.filter((c) => c.group === group).map(of));

/** Ships on sale with their pictures, as shown at a shipyard and on the fleet map. */
export class Catalogue {
  group: Group = 'cargo';
  /** Ships on the page whose pictures are still to be drawn. */
  private readonly blank: { spec: ShipSpec; img: HTMLImageElement }[] = [];

  constructor(private readonly pictures: Pictures) {}

  get classes(): ShipClass[] { return SHIP_CLASSES.filter((c) => c.group === this.group); }

  /** Forget the pictures still to come: the page is being made anew. */
  clear(): void { this.blank.length = 0; }
  /** One picture at a time, so that the sea keeps moving. */
  paint(): void {
    const next = this.blank.shift();
    if (next?.img.isConnected) next.img.src = this.pictures.of(next.spec);
  }

  groups(redraw: () => void): HTMLElement {
    return make('div', { class: 'tabs groups' }, ...GROUPS.map(([id, text]) =>
      make('button', { class: this.group === id ? 'on' : '', text, on: () => { this.group = id; redraw(); } })));
  }

  offer(c: ShipClass, ...action: HTMLElement[]): HTMLElement {
    const facts = [...(c.capacity ? [`${c.capacity.toLocaleString('en-US')} t`] : []), `${Math.round(c.spec.maxSpeed / KNOT)} kn`,
      `${c.spec.length} m`, `fuel ${moneyText(c.fuel)}/km`, `${Math.ceil(c.buildTime / 60)} min to build`].join('  ·  ');
    const img = make('img');
    img.alt = '';
    const ready = this.pictures.ready(c.spec);
    if (ready) img.src = ready; else this.blank.push({ spec: c.spec, img });
    const bars = make('div', { class: 'bars' }, ...MEASURES[c.group].map(([name, of]) => {
      const bar = make('i');
      bar.style.setProperty('--share', String(of(c) / most(c.group, of)));
      return make('div', {}, make('span', { text: name }), bar);
    }));
    return make('div', { class: 'ship offer' }, make('div', { class: 'look' }, img, ...action),
      make('div', { class: 'about' }, make('strong', { text: c.spec.name }), make('p', { text: c.summary }), make('small', { text: facts }), bars));
  }
}
