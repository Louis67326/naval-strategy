import type { ShipClass } from '../sim/catalog';
import { KNOT } from '../sim/math';
import type { ShipSpec } from '../sim/shipSpec';
import { moneyText } from '../sim/trade';
import { make } from './dom';
import { MEASURES, most } from './shopping';

/** Draws pictures of ships. */
export interface Pictures { ready(spec: ShipSpec): string | null; of(spec: ShipSpec): string }

/** Cards of ships on sale, with their pictures. */
export class Catalogue {
  /** Ships on the page whose pictures are still to be drawn. */
  private readonly blank: { spec: ShipSpec; img: HTMLImageElement }[] = [];

  constructor(private readonly pictures: Pictures) {}

  /** Forget the pictures still to come: the page is being made anew. */
  clear(): void { this.blank.length = 0; }
  /** One picture at a time, so that the sea keeps moving. */
  paint(): void {
    const next = this.blank.shift();
    if (next?.img.isConnected) next.img.src = this.pictures.of(next.spec);
  }

  picture(spec: ShipSpec): HTMLImageElement {
    const img = make('img');
    img.alt = '';
    const ready = this.pictures.ready(spec);
    if (ready) img.src = ready; else this.blank.push({ spec, img });
    return img;
  }

  offer(c: ShipClass, ...action: HTMLElement[]): HTMLElement {
    const facts = [...(c.capacity ? [`${c.capacity.toLocaleString('en-US')} t`] : []), ...(c.cabins ? [`${c.cabins.toLocaleString('en-US')} passengers`] : []), `${Math.round(c.spec.maxSpeed / KNOT)} knots`,
      `${c.spec.length} m`, c.fuel ? `fuel ${moneyText(c.fuel)}/km` : 'no fuel', `${Math.ceil(c.buildTime / 60)} min to build`].join('  ·  ');
    const bars = make('div', { class: 'bars' }, ...MEASURES[c.group].map(([name, of]) => {
      const bar = make('i');
      bar.style.setProperty('--share', String(of(c) / most(c.group, of)));
      return make('div', {}, make('span', { text: name }), bar);
    }));
    return make('div', { class: 'card offer' }, make('div', { class: 'look' }, this.picture(c.spec), ...action),
      make('div', { class: 'about' }, make('h3', { text: c.spec.name }), make('p', { text: c.summary }), make('small', { text: facts }), bars));
  }
}
