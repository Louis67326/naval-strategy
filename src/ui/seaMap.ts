import type { Stop } from '../sim/fleet';
import type { Point } from '../sim/navigation';
import { armed } from '../sim/shipSpec';
import type { Ship } from '../sim/ship';
import type { World } from '../sim/world';
import { make } from './dom';

/** Metres across the part of the world that is charted. */
const SPAN = 23000;
const LAND_PIXELS = 900;
const SEA = '#16394d';
const ACCENT = '#ffb347';
const GOOD = '#8fe0a4';
const INK = '#0b1c28';
const FONT = '-apple-system, system-ui, sans-serif';

/** What is picked out on the map. */
export interface Picked {
  ship: Ship | null;
  /** Someone else's ship. */
  contact: number | null;
  port: number | null;
  island: number | null;
  stops: readonly Stop[];
  /** Ports of a route being drawn are numbered. */
  drawing: boolean;
  /** Islands are named, and what is being built is shown. */
  property: boolean;
  /** Port to point out to a new player. */
  hint: number | null;
}
export interface Insets { left: number; right: number; top: number; bottom: number }

/** The sea chart that fills the fleet map. One finger moves it, two make it larger or smaller. */
export class SeaMap {
  readonly canvas = make('canvas', { class: 'sea-map' });
  private readonly land = document.createElement('canvas');
  private painted = 0;
  private revision = -1;
  /** World place in the middle of the uncovered part, and pixels for a metre. */
  private x = 0;
  private z = 0;
  private scale = 0;
  private insets: Insets = { left: 0, right: 0, top: 0, bottom: 0 };
  private readonly legs = new Map<string, Point[] | null>();
  private last: Picked | null = null;

  constructor(private readonly world: World, private readonly onTap: (at: Point, metresPerPixel: number) => void) {
    this.land.width = this.land.height = LAND_PIXELS;
    this.bind();
  }

  // ---- The view ------------------------------------------------------------------

  private get room(): { w: number; h: number; cx: number; cy: number } {
    const { left, right, top, bottom } = this.insets;
    const w = Math.max(80, this.canvas.clientWidth - left - right);
    const h = Math.max(80, this.canvas.clientHeight - top - bottom);
    return { w, h, cx: left + w / 2, cy: top + h / 2 };
  }
  private get least(): number { const { w, h } = this.room; return Math.min(w, h) / SPAN; }
  private clampView(): void {
    const least = this.least;
    this.scale = Math.min(least * 9, Math.max(least, this.scale));
    const { w, h } = this.room;
    const reach = (size: number): number => Math.max(0, SPAN / 2 - size / 2 / this.scale);
    this.x = Math.min(reach(w), Math.max(-reach(w), this.x));
    this.z = Math.min(reach(h), Math.max(-reach(h), this.z));
  }
  /** Panels cover the edges; the map makes the best of what is left. */
  cover(insets: Insets): void {
    const whole = this.scale === 0 || this.scale <= this.least * 1.02;
    this.insets = insets;
    if (whole) this.scale = this.least;
    this.clampView();
  }
  /** Shows the whole sea. */
  whole(): void { this.scale = 0; this.clampView(); }
  zoom(factor: number, cx?: number, cy?: number): void {
    const { cx: mx, cy: my } = this.room;
    const [px, py] = [(cx ?? mx) - mx, (cy ?? my) - my];
    const before = this.scale;
    const least = this.least;
    this.scale = Math.min(least * 9, Math.max(least, this.scale * factor));
    this.x += px / before - px / this.scale;
    this.z += py / before - py / this.scale;
    this.clampView();
    this.redraw();
  }
  /** Brings a place into view if it is not. */
  reveal(p: Point): void {
    const { w, h } = this.room;
    if (Math.abs(p.x - this.x) * this.scale < w * 0.42 && Math.abs(p.z - this.z) * this.scale < h * 0.42) return;
    this.x = p.x;
    this.z = p.z;
    this.clampView();
  }

  private bind(): void {
    const fingers = new Map<number, { x: number; y: number }>();
    let travelled = 0;
    const spread = (): { d: number; x: number; y: number } => {
      const [a, b] = [...fingers.values()];
      return a && b ? { d: Math.hypot(a.x - b.x, a.y - b.y), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } : { d: 0, x: 0, y: 0 };
    };
    this.canvas.addEventListener('pointerdown', (e) => {
      this.canvas.setPointerCapture(e.pointerId);
      travelled = fingers.size ? Infinity : 0;
      fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    });
    this.canvas.addEventListener('pointermove', (e) => {
      const f = fingers.get(e.pointerId);
      if (!f) return;
      const before = spread();
      const [dx, dy] = [e.clientX - f.x, e.clientY - f.y];
      travelled += Math.hypot(dx, dy);
      f.x = e.clientX;
      f.y = e.clientY;
      if (fingers.size > 1) {
        const now = spread();
        const r = this.canvas.getBoundingClientRect();
        if (before.d) this.zoom(now.d / before.d, now.x - r.left, now.y - r.top);
      } else if (travelled > 8) {
        this.x -= dx / this.scale;
        this.z -= dy / this.scale;
        this.clampView();
        this.redraw();
      }
    });
    this.canvas.addEventListener('pointerup', (e) => {
      if (!fingers.delete(e.pointerId) || travelled > 8) return;
      const r = this.canvas.getBoundingClientRect();
      const { cx, cy } = this.room;
      this.onTap({ x: this.x + (e.clientX - r.left - cx) / this.scale, z: this.z + (e.clientY - r.top - cy) / this.scale }, 1 / this.scale);
    });
    this.canvas.addEventListener('pointercancel', (e) => { fingers.delete(e.pointerId); });
    this.canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      const r = this.canvas.getBoundingClientRect();
      this.zoom(Math.exp(-e.deltaY * 0.0015), e.clientX - r.left, e.clientY - r.top);
    }, { passive: false });
  }

  // ---- Land ------------------------------------------------------------------------

  /** Paints some of the land, for at most this long. New islands and harbours start it again. */
  survey(ms: number): void {
    const { revision } = this.world.estate!;
    if (revision !== this.revision) { this.revision = revision; this.painted = 0; this.legs.clear(); }
    if (this.painted >= LAND_PIXELS) return;
    const g = this.land.getContext('2d')!;
    const began = performance.now();
    const { land } = this.world;
    const step = SPAN / LAND_PIXELS;
    while (this.painted < LAND_PIXELS && performance.now() - began < ms) {
      const rows = Math.min(6, LAND_PIXELS - this.painted);
      const image = g.createImageData(LAND_PIXELS, rows);
      for (let j = 0; j < rows; j++) {
        let west = -99;
        for (let i = 0; i < LAND_PIXELS; i++) {
          const h = land!.height((i + 0.5) * step - SPAN / 2, (this.painted + j + 0.5) * step - SPAN / 2);
          const light = h > 2 ? 1 + Math.max(-0.28, Math.min(0.28, ((h - west) / step) * 0.9)) : 1;
          west = h;
          const [r, gr, b] = h > 260 ? [168, 166, 158] : h > 120 ? [139, 138, 112] : h > 30 ? [118, 134, 98] : h > 5 ? [146, 152, 110] : h > 0 ? [203, 190, 146]
            : h > -14 ? [62, 118, 138] : h > -45 ? [36, 82, 103] : [22, 57, 77];
          image.data.set([r! * light, gr! * light, b! * light, 255], (j * LAND_PIXELS + i) * 4);
        }
      }
      g.putImageData(image, 0, this.painted);
      this.painted += rows;
    }
  }

  /** The sea path of one leg, remembered so that it is not searched for on every redraw. */
  private leg(from: number, to: number, via: readonly Point[]): Point[] | null {
    const key = `${from}|${to}|${JSON.stringify(via)}`;
    if (!this.legs.has(key)) {
      if (this.legs.size > 200) this.legs.clear();
      const { ports } = this.world.land!;
      this.legs.set(key, from === to ? [] : this.world.passage(ports[from]!.centre, ports[to]!.centre, via));
    }
    return this.legs.get(key)!;
  }

  // ---- Drawing -----------------------------------------------------------------------

  private redraw(): void { if (this.last) this.draw(this.last); }

  draw(picked: Picked): void {
    this.last = picked;
    const { canvas, world } = this;
    const { ship } = picked;
    const [width, height] = [canvas.clientWidth, canvas.clientHeight];
    if (!width || !height) return;
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    const [pw, ph] = [Math.round(width * ratio), Math.round(height * ratio)];
    if (canvas.width !== pw || canvas.height !== ph) { canvas.width = pw; canvas.height = ph; this.clampView(); }
    const g = canvas.getContext('2d')!;
    g.setTransform(ratio, 0, 0, ratio, 0, 0);
    g.fillStyle = SEA;
    g.fillRect(0, 0, width, height);
    const { cx, cy } = this.room;
    const at = (p: Point): [number, number] => [cx + (p.x - this.x) * this.scale, cy + (p.z - this.z) * this.scale];
    const [x0, y0] = at({ x: -SPAN / 2, z: -SPAN / 2 });
    g.imageSmoothingQuality = 'high';
    g.drawImage(this.land, x0, y0, SPAN * this.scale, SPAN * this.scale);
    this.grid(g, at, width, height);

    const words = (text: string, x: number, y: number, colour = '#fff', font = `600 14px ${FONT}`, align: CanvasTextAlign = 'center'): void => {
      g.font = font;
      g.textAlign = align;
      g.lineWidth = 3.5;
      g.lineJoin = 'round';
      g.strokeStyle = INK;
      g.strokeText(text, x, y);
      g.fillStyle = colour;
      g.fillText(text, x, y);
    };
    const line = (from: Point, points: readonly Point[], colour: string, thick: number, dash: number[]): void => {
      g.beginPath();
      g.moveTo(...at(from));
      for (const p of points) g.lineTo(...at(p));
      g.strokeStyle = colour;
      g.lineWidth = thick;
      g.setLineDash(dash);
      g.stroke();
      g.setLineDash([]);
    };
    const shape = (points: [number, number][], fill: string, edge: string, thick: number): void => {
      g.beginPath();
      points.forEach((p, i) => (i ? g.lineTo(...p) : g.moveTo(...p)));
      g.closePath();
      g.fillStyle = fill;
      g.fill();
      g.strokeStyle = edge;
      g.lineWidth = thick;
      g.stroke();
    };
    const { ports } = world.land!;
    const { stops } = picked;
    stops.forEach((s, i) => {
      const next = stops[(i + 1) % stops.length]!;
      line(ports[s.portId]!.centre, this.leg(s.portId, next.portId, s.via) ?? [], 'rgb(255 210 138 / 85%)', 3, []);
      for (const v of s.via) { const [x, y] = at(v); g.fillStyle = '#ffd28a'; g.fillRect(x - 4, y - 4, 8, 8); }
    });
    for (const s of world.mine) {
      if (!s.waypoints || s.destination === null) continue;
      line(s.position, s.waypoints.slice(s.waypointIndex), s === ship ? ACCENT : 'rgb(255 255 255 / 40%)', 2, [6, 5]);
    }

    const names: (() => void)[] = [];
    for (const port of ports) {
      const [x, y] = at(port.centre);
      if (port.id === picked.hint) {
        g.beginPath();
        g.arc(x, y, 18 + 4 * Math.sin(performance.now() / 200), 0, 7);
        g.strokeStyle = ACCENT;
        g.lineWidth = 4;
        g.stroke();
      }
      const chosen = picked.drawing ? stops.some((s) => s.portId === port.id) : port.id === picked.port;
      const owned = world.estate!.ownsHarbour(port.id);
      g.beginPath();
      g.arc(x, y, chosen ? 9 : 6.5, 0, 7);
      g.fillStyle = chosen ? ACCENT : owned ? GOOD : '#f4f7f8';
      g.fill();
      g.strokeStyle = INK;
      g.lineWidth = 2;
      g.stroke();
      if (owned) { g.beginPath(); g.arc(x, y, (chosen ? 9 : 6.5) + 4, 0, 7); g.strokeStyle = GOOD; g.stroke(); }
      const left = x > width - this.insets.right - 130;
      const side = left ? 'right' : 'left';
      const off = left ? -14 : 14;
      const numbers = picked.drawing && chosen ? `  ${stops.map((s, i) => (s.portId === port.id ? i + 1 : 0)).filter(Boolean).join(', ')}` : '';
      names.push(() => words(port.name + numbers, x + off, y + 5, '#fff', `600 14px ${FONT}`, side));
      if (port.shipyard) names.push(() => words('Shipyard', x + off, y + 19, '#ffd28a', `12px ${FONT}`, side));
    }
    if (picked.property) this.property(g, at, words, picked.island);

    for (const w of world.support!.wrecks) {
      const [x, y] = at(w);
      for (const [colour, thick] of [[INK, 6], ['#ffd28a', 3]] as const) {
        g.beginPath();
        g.moveTo(x - 6, y - 6); g.lineTo(x + 6, y + 6); g.moveTo(x + 6, y - 6); g.lineTo(x - 6, y + 6);
        g.strokeStyle = colour; g.lineWidth = thick; g.stroke();
      }
      if (ship?.spec.work === 'salvage') words(w.name, x, y + 22, '#ffd28a', `600 13px ${FONT}`);
    }
    // Where a fishing or survey ship can work.
    const spots = ship?.spec.work === 'fish' ? world.support!.jobs.grounds.map((p) => ({ ...p, share: p.fish })) : ship?.spec.work === 'survey' ? world.support!.jobs.areas.map((p) => ({ ...p, share: 1 })) : [];
    for (const p of spots) {
      const [x, y] = at(p);
      g.beginPath();
      g.arc(x, y, 11, 0, 7);
      g.fillStyle = `rgba(159, 195, 255, ${0.12 + 0.3 * p.share})`;
      g.fill();
      g.setLineDash([4, 4]);
      g.strokeStyle = '#9fc3ff';
      g.lineWidth = 2;
      g.stroke();
      g.setLineDash([]);
      words(p.name, x, y - 17, '#9fc3ff', `600 12px ${FONT}`);
    }
    // Ships of others that are waiting for the player's help.
    const wards = world.politics!.contracts.flatMap((c) => (c.kind === 'escort' && c.taken ? [c.shipId] : []));
    for (const s of world.ships) {
      if (!s.foreign || s.lost || !wards.includes(s.id) && (s.foreign.broken === undefined || !['tow', 'mend', 'carry'].includes(ship?.spec.work ?? ''))) continue;
      const [x, y] = at(s.position);
      g.beginPath();
      g.arc(x, y, 12, 0, 7);
      g.strokeStyle = '#ffd28a';
      g.lineWidth = 2;
      g.stroke();
      words(s.name, x, y + 27, '#ffd28a', `600 13px ${FONT}`);
    }
    for (const m of world.mines.list) {
      const [x, y] = at(m);
      g.beginPath();
      g.arc(x, y, 3.2, 0, 7);
      for (let i = 0; i < 4; i++) { const a = Math.PI / 4 + (i * Math.PI) / 2; g.moveTo(x + 3 * Math.cos(a), y + 3 * Math.sin(a)); g.lineTo(x + 6 * Math.cos(a), y + 6 * Math.sin(a)); }
      g.strokeStyle = m.ownerId === null ? '#ffd28a' : '#9fc3ff';
      g.lineWidth = 2;
      g.stroke();
    }
    // Drones: a small pair of wings
    for (const m of world.ordnance.items) {
      if (m.foreign || m.kind !== 'scout' && m.kind !== 'drone') continue;
      const [x, y] = at(m.position);
      const a = Math.atan2(m.velocity.z, m.velocity.x);
      g.beginPath();
      g.moveTo(x + 7 * Math.cos(a + 2.2), y + 7 * Math.sin(a + 2.2)); g.lineTo(x + 5 * Math.cos(a), y + 5 * Math.sin(a)); g.lineTo(x + 7 * Math.cos(a - 2.2), y + 7 * Math.sin(a - 2.2));
      g.strokeStyle = '#9fc3ff';
      g.lineWidth = 2;
      g.stroke();
    }
    for (const h of world.air.aloft) {
      const [x, y] = at(h.position);
      g.beginPath();
      g.arc(x, y, 3.5, 0, 7);
      g.moveTo(x - 8, y - 8); g.lineTo(x + 8, y + 8); g.moveTo(x + 8, y - 8); g.lineTo(x - 8, y + 8);
      g.strokeStyle = '#9fc3ff';
      g.lineWidth = 2;
      g.stroke();
    }
    for (const c of world.contacts!.list.values()) {
      const [x, y] = at(c);
      // Where a ship that is only heard, not seen, may be.
      if (c.error >= 100) {
        g.beginPath();
        g.arc(x, y, c.error * this.scale, 0, 7);
        g.strokeStyle = 'rgb(255 255 255 / 45%)';
        g.lineWidth = 1.5;
        g.stroke();
      }
      const other = world.ships.find((s) => s.id === c.shipId);
      if (!other) continue;
      // Other people's ships where they were last seen, fading as the news gets old. Each kind has a shape of its own.
      const hunting = other.foreign?.prey != null;
      const merchant = other.foreign?.role === 'merchant';
      g.save();
      g.globalAlpha = Math.max(0.35, 1 - (world.time - c.seenAt) / 240);
      g.translate(x, y);
      g.rotate(c.heading);
      const points: [number, number][] = !c.identified ? [[-4, -4], [4, -4], [4, 4], [-4, 4]] : merchant ? [[0, -8], [4.5, 6], [-4.5, 6]] : [[0, -9], [5, 0], [0, 7], [-5, 0]];
      const picking = c.shipId === picked.contact;
      shape(points, !c.identified ? '#9fb0ba' : hunting ? '#ff5a3c' : merchant ? '#7fd6a0' : '#c58be8', picking ? '#fff' : INK, picking ? 2.5 : 1.5);
      g.restore();
      if (picking && c.identified) words(other.name, x, y + 24, '#fff', `600 13px ${FONT}`);
    }
    names.forEach((write) => write());
    // The chosen ship last, so nothing hides it.
    for (const s of [...world.mine].sort((a, b) => Number(a === ship) - Number(b === ship))) {
      const [x, y] = at(s.position);
      const bad = s.lost || s.damage.active;
      g.save();
      g.translate(x, y);
      g.rotate(s.heading);
      const k = s === ship ? 1.1 : 0.85;
      g.scale(k, k);
      shape([[0, -11], [6, 8], [0, 4], [-6, 8]], bad ? '#ff7a50' : s === ship ? ACCENT : armed(s.spec) ? '#9fc3ff' : '#e6eef2', INK, 1.5);
      g.restore();
      if (bad) words('!', x + 12, y - 6, '#ff9f80', `700 17px ${FONT}`);
      if (s === ship && s.dockedAt === null) words(s.name, x, y + 26, ACCENT, `600 13px ${FONT}`);
    }
  }

  /** Lines every two kilometres, to judge distances by. */
  private grid(g: CanvasRenderingContext2D, at: (p: Point) => [number, number], width: number, height: number): void {
    g.beginPath();
    for (let k = -14; k <= 14; k++) {
      const [x, y] = at({ x: k * 2000, z: k * 2000 });
      g.moveTo(x, 0); g.lineTo(x, height);
      g.moveTo(0, y); g.lineTo(width, y);
    }
    g.strokeStyle = 'rgb(255 255 255 / 5%)';
    g.lineWidth = 1;
    g.stroke();
  }

  /** Islands by name, and what is being built where. */
  private property(g: CanvasRenderingContext2D, at: (p: Point) => [number, number], words: (text: string, x: number, y: number, colour?: string, font?: string) => void, chosen: number | null): void {
    const { estate, land } = this.world;
    const crowded = this.scale * SPAN < 480;
    land!.islands.forEach((island, i) => {
      if (crowded && i !== chosen && land!.ports.some((p) => p.island === i)) return;
      const [x, y] = at(island);
      words(island.name, x, y, i === chosen ? ACCENT : estate!.ownsIsland(i) ? GOOD : '#dfe8ec', `600 13px ${FONT}`);
    });
    for (const p of estate!.projects) {
      if (p.what === 'plant') continue;
      const [x, y] = at(p.what === 'island' ? p.island : land!.survey(p.definition).quay);
      g.beginPath();
      g.arc(x, y, p.what === 'island' ? p.island.rx * this.scale : 7, 0, 7);
      g.setLineDash([5, 4]);
      g.strokeStyle = '#ffd28a';
      g.lineWidth = 2;
      g.stroke();
      g.setLineDash([]);
    }
  }
}
