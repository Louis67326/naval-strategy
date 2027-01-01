import { Color, Vector3 } from 'three';
import { halfBreadth, type ShipSpec } from '../sim/shipSpec';
import type { Builder, Point } from './builder';
import { DECK, HULL, SIDE } from './material';

export interface HullStyle {
  side: number;
  deck: number;
  /** How far the sides lean out towards the deck at the bow. */
  flare: number;
  /** How much higher the deck is at the bow. */
  sheer: number;
  /** Solid wall round the bow, from this share of the half-length on. */
  bulwark?: number;
  /** Rounded underwater nose of a merchant ship. */
  bulb?: boolean;
}

const RED = 0x6e2420;
const BLACK = 0x15181b;
/** Height of the painted waterline band. */
const BOOT = 0.7;

/** Skin wrapped round the same outline that the simulation floats, and places on deck for other parts. */
export class Hull {
  constructor(private readonly spec: ShipSpec, private readonly style: HullStyle) {}

  private bow(s: number): number { return Math.max(0, (s - 0.3) / 0.7); }

  /** Point on the skin: `s` runs from -1 at the stern to 1 at the bow, `y` is the height amidships. */
  private skin(s: number, y: number, sign: number): Vector3 {
    const { spec, style } = this;
    const bow = this.bow(s);
    const above = Math.max(0, y / spec.freeboard);
    const deep = Math.max(0, -y / spec.draft);
    // The stem leans forward above water.
    const x = (s * spec.length) / 2 + bow ** 4 * above * 5 - bow ** 6 * 3 * Math.min(1, deep * 2);
    let half = halfBreadth(spec, (s * spec.length) / 2);
    half += style.flare * above * 4 * bow * (1 - bow) * (spec.beam / 2);
    if (deep > 0.5) half *= 0.7 + 0.3 * Math.sqrt(Math.max(0, 1 - ((deep - 0.5) / 0.5) ** 2));
    return new Vector3(x, y + style.sheer * bow ** 2 * above ** 2, sign * half);
  }

  /** Edge of the deck on the starboard side. */
  edge(s: number): { x: number; y: number; z: number } { return this.skin(s, this.spec.freeboard, 1); }
  /** Half the width of the ship as drawn, at a place on its side. */
  widthAt(x: number, y: number): number {
    const s = Math.max(-1, Math.min(1, (2 * x) / this.spec.length));
    return this.skin(s, Math.max(-this.spec.draft, Math.min(this.spec.freeboard, y)), 1).z;
  }
  /** Deck height at a distance from amidships. */
  deckAt(x: number): number {
    return this.spec.freeboard + this.style.sheer * this.bow(Math.min(1, x / (this.spec.length / 2))) ** 2;
  }
  /** Line along the deck edge, `inset` metres in from it. */
  line(from: number, to: number, side: number, inset = 0.35): Point[] {
    const n = Math.max(2, Math.round((Math.abs(to - from) * this.spec.length) / 2 / 6));
    return Array.from({ length: n + 1 }, (_, i) => {
      const e = this.edge(from + ((to - from) * i) / n);
      return [e.x, e.y, side * Math.max(0, e.z - inset)] as const;
    });
  }

  addTo(b: Builder): void {
    const { spec, style } = this;
    const stations = b.fine ? 110 : 30;
    const bands: [number, number, number, number][] = b.fine
      ? [[-spec.draft, -0.2, 9, RED], [-0.2, BOOT, 1, BLACK], [BOOT, spec.freeboard, 6, style.side]]
      : [[-spec.draft, -0.2, 3, RED], [-0.2, BOOT, 1, BLACK], [BOOT, spec.freeboard, 2, style.side]];
    const station = (i: number): number => -1 + (2 * i) / stations;
    const normal = (s: number, y: number, sign: number): Vector3 => {
      const e = 0.004;
      const along = this.skin(Math.min(1, s + e), y, sign).sub(this.skin(Math.max(-1, s - e), y, sign));
      const up = this.skin(s, Math.min(spec.freeboard, y + 0.05), sign).sub(this.skin(s, Math.max(-spec.draft, y - 0.05), sign));
      const n = along.cross(up).multiplyScalar(sign);
      return (n.lengthSq() > 1e-12 ? n : new Vector3(1, 0, 0)).normalize();
    };
    for (const [low, high, rows, paint] of bands) {
      b.of(paint === style.side ? SIDE : HULL, () => {
        const c = new Color(paint);
        for (const sign of [1, -1]) {
          const grid = Array.from({ length: rows + 1 }, (_, r) => Array.from({ length: stations + 1 }, (_, i) => {
            const y = low + ((high - low) * r) / rows;
            return { p: this.skin(station(i), y, sign), n: normal(station(i), y, sign) };
          }));
          for (let r = 0; r < rows; r++) for (let i = 0; i < stations; i++) {
            const q = [grid[r]![i]!, grid[r]![i + 1]!, grid[r + 1]![i]!, grid[r + 1]![i + 1]!] as const;
            for (const k of sign > 0 ? [0, 1, 2, 1, 3, 2] : [0, 2, 1, 1, 2, 3]) b.vertex(q[k]!.p, q[k]!.n, c);
          }
        }
        // Flat stern
        const inside = new Vector3(0, 0, 0);
        for (let r = 0; r < rows; r++) {
          const [y0, y1] = [low + ((high - low) * r) / rows, low + ((high - low) * (r + 1)) / rows];
          b.face([this.skin(-1, y0, -1), this.skin(-1, y0, 1), this.skin(-1, y1, 1), this.skin(-1, y1, -1)], inside, paint);
        }
      });
    }
    const flat = (y: number, color: number, up: number): void => {
      const c = new Color(color);
      const n = new Vector3(0, up, 0);
      for (let i = 0; i < stations; i++) {
        const q = [this.skin(station(i), y, 1), this.skin(station(i + 1), y, 1), this.skin(station(i), y, -1), this.skin(station(i + 1), y, -1)];
        for (const k of up > 0 ? [0, 1, 2, 1, 3, 2] : [0, 2, 1, 1, 2, 3]) b.vertex(q[k]!, n, c);
      }
    };
    b.of(HULL, () => flat(-spec.draft, RED, -1));
    b.of(DECK, () => flat(spec.freeboard, style.deck, 1));
    if (style.bulb) b.of(HULL, () => b.ball(spec.length * 0.485, -spec.draft * 0.58, 0, spec.length * 0.03, spec.draft * 0.28, spec.beam * 0.085, RED));
    if (style.bulwark !== undefined) this.wall(b, style.bulwark);
  }

  private wall(b: Builder, from: number): void {
    const n = b.fine ? 28 : 8;
    const c = new Color(this.style.side);
    const high = 1.25;
    b.of(SIDE, () => {
      for (const sign of [1, -1]) for (let i = 0; i < n; i++) {
        const [s, t] = [from + ((1 - from) * i) / n, from + ((1 - from) * (i + 1)) / n];
        const [p, q] = [this.edge(s), this.edge(t)];
        const rise = (k: number): number => high * Math.min(1, (k / n) * 6);
        const quad = [
          new Vector3(p.x, p.y, sign * p.z), new Vector3(q.x, q.y, sign * q.z),
          new Vector3(p.x, p.y + rise(i), sign * p.z), new Vector3(q.x, q.y + rise(i + 1), sign * q.z)];
        const out = new Vector3(-(q.z - p.z) * -1, 0, sign * (q.x - p.x)).normalize();
        out.x = Math.abs(out.x);
        for (const [order, normal] of [[[0, 1, 2, 1, 3, 2], out], [[0, 2, 1, 1, 2, 3], out.clone().negate()]] as const) {
          for (const k of sign > 0 ? order : [...order].reverse()) b.vertex(quad[k]!, normal, c);
        }
        if (b.fine) b.rod([quad[2]!.x, quad[2]!.y, quad[2]!.z], [quad[3]!.x, quad[3]!.y, quad[3]!.z], 0.1, this.style.side, 5);
      }
    });
  }
}
