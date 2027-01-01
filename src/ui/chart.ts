import type { Port } from '../sim/land';
import { GOODS, PORT_TRADE } from '../sim/market';
import type { Ship } from '../sim/ship';
import type { World } from '../sim/world';
import { byId, make } from './dom';

const SPAN = 23000;
const LAND_PIXELS = 460;

/** Sea chart: where everything is, and where to go next. */
export class Chart {
  private readonly panel = byId('chart-panel');
  private readonly canvas = make('canvas');
  private readonly details = make('div', { class: 'details' });
  private readonly land: HTMLCanvasElement;
  private ship: Ship | null = null;
  private selected: Port | null = null;
  private shownFor = '';

  constructor(private readonly world: World, private readonly onCourse: (port: Port) => void) {
    this.land = this.paintLand();
    this.panel.append(
      make('header', {}, make('h2', { text: 'Chart' }), make('button', { text: 'Close', on: () => this.hide() })),
      make('div', { class: 'chart-body' }, this.canvas, this.details));
    this.canvas.addEventListener('pointerdown', (e) => {
      const r = this.canvas.getBoundingClientRect();
      const x = ((e.clientX - r.left) / r.width - 0.5) * SPAN;
      const z = ((e.clientY - r.top) / r.height - 0.5) * SPAN;
      const away = (p: Port): number => Math.hypot(p.centre.x - x, p.centre.z - z);
      const nearest = this.world.land!.ports.reduce((a, b) => (away(b) < away(a) ? b : a));
      if (away(nearest) < 1900) { this.selected = nearest; this.draw(); }
    });
  }

  get open(): boolean { return !this.panel.hidden; }
  show(ship: Ship): void {
    this.ship = ship;
    this.selected = ship.destination === null ? null : this.world.land!.ports[ship.destination]!;
    this.shownFor = '';
    this.panel.hidden = false;
    this.draw();
  }
  hide(): void { this.panel.hidden = true; }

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

  refresh(): void { if (this.open) this.draw(); }

  private draw(): void {
    const ship = this.ship!;
    const size = this.canvas.clientWidth || 500;
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    if (this.canvas.width !== Math.round(size * ratio)) this.canvas.width = this.canvas.height = Math.round(size * ratio);
    const g = this.canvas.getContext('2d')!;
    g.setTransform(ratio, 0, 0, ratio, 0, 0);
    g.drawImage(this.land, 0, 0, size, size);
    const at = (x: number, z: number): [number, number] => [(x / SPAN + 0.5) * size, (z / SPAN + 0.5) * size];

    for (const s of this.world.ships) {
      if (!s.waypoints || s.destination === null) continue;
      g.beginPath();
      g.moveTo(...at(s.position.x, s.position.z));
      for (const p of s.waypoints.slice(s.waypointIndex)) g.lineTo(...at(p.x, p.z));
      g.strokeStyle = s === ship ? '#ffb347' : 'rgb(255 255 255 / 45%)';
      g.lineWidth = 2;
      g.setLineDash([6, 5]);
      g.stroke();
      g.setLineDash([]);
    }
    g.font = '600 14px -apple-system, system-ui, sans-serif';
    for (const port of this.world.land!.ports) {
      const [x, y] = at(port.centre.x, port.centre.z);
      g.beginPath();
      g.arc(x, y, port === this.selected ? 9 : 6, 0, 7);
      g.fillStyle = port === this.selected ? '#ffb347' : '#f4f7f8';
      g.fill();
      g.strokeStyle = '#0b1c28';
      g.lineWidth = 2;
      g.stroke();
      const left = x > size * 0.72;
      g.textAlign = left ? 'right' : 'left';
      g.lineWidth = 3.5;
      g.strokeText(port.name, x + (left ? -13 : 13), y + 5);
      g.fillStyle = '#fff';
      g.fillText(port.name, x + (left ? -13 : 13), y + 5);
    }
    for (const s of this.world.ships) {
      const [x, y] = at(s.position.x, s.position.z);
      g.save();
      g.translate(x, y);
      g.rotate(s.heading);
      g.beginPath();
      g.moveTo(0, -11); g.lineTo(6, 8); g.lineTo(0, 4); g.lineTo(-6, 8);
      g.closePath();
      g.fillStyle = s === ship ? '#ffb347' : '#d8e4ea';
      g.fill();
      g.strokeStyle = '#0b1c28';
      g.lineWidth = 1.5;
      g.stroke();
      g.restore();
    }
    this.describe(ship);
  }

  private describe(ship: Ship): void {
    const port = this.selected;
    // Rebuilt only on change, so a tap is never lost to a redraw.
    const key = `${port?.id}|${ship.id}|${ship.dockedAt}|${ship.destination}`;
    if (key === this.shownFor) return;
    this.shownFor = key;
    if (!port) { this.details.replaceChildren(make('p', { text: 'Tap a port to see what it trades.' })); return; }
    const names = (ids: string[]): string => ids.map((id) => GOODS.find((g) => g.id === id)!.name).join(', ');
    const trade = PORT_TRADE[port.id]!;
    const direct = Math.hypot(port.centre.x - ship.position.x, port.centre.z - ship.position.z) / 1000;
    const tooLong = ship.spec.length > port.maxLength;
    const facts = [`${direct.toFixed(1)} km away`];
    if (port.shipyard) facts.push('Shipyard');
    if (port.maxLength < 400) facts.push(`Ships up to ${port.maxLength} m`);
    const label = ship.dockedAt === port.id ? 'You are here' : ship.destination === port.id ? 'On the way'
      : tooLong ? 'Ship too long' : 'Set course';
    this.details.replaceChildren(
      make('h3', { text: port.name }), make('p', { text: facts.join('  ·  ') }),
      make('p', {}, make('small', { text: 'Sells cheaply' }), make('b', { text: names(trade.makes) })),
      make('p', {}, make('small', { text: 'Pays well for' }), make('b', { text: names(trade.needs) })),
      make('button', { class: 'primary', text: label, disabled: label !== 'Set course', on: () => this.onCourse(port) }));
  }
}
