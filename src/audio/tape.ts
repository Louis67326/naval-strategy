import type { Rng } from '../sim/math';

/** Samples a second of every sound made here. */
export const RATE = 32_000;
type Curve = number | ((t: number) => number);
export interface Layer {
  /** Seconds from the start, and how long it lasts. */
  from?: number;
  seconds: number;
  loud: number;
  /** Seconds until it is at its loudest, and how quickly it dies away after that (to about a third each time). */
  attack?: number;
  fall?: number;
  /** Loudness over time on top of that. */
  shape?: (t: number) => number;
  /** Pitch of a tone. Without it the layer is noise. */
  tone?: Curve;
  wave?: 'sine' | 'saw' | 'square' | 'triangle';
  filter?: 'low' | 'high' | 'band';
  /** Frequency of the filter. */
  at?: Curve;
  q?: number;
  /** Overdrive, which gives deep notes the overtones that a small loudspeaker can play. */
  drive?: number;
}
const value = (c: Curve, t: number): number => (typeof c === 'number' ? c : c(t));
/** From one value to another within so many seconds, evenly to the ear. */
export const sweep = (from: number, to: number, seconds: number) => (t: number): number => from * (to / from) ** Math.min(1, t / seconds);
/** Loudness that rolls up and down at random, like thunder. `pace` is changes a second. */
export function rolling(rng: Rng, pace: number, depth: number): (t: number) => number {
  const points = Array.from({ length: 64 }, () => 1 - depth * rng.next());
  return (t) => { const x = (t * pace) % 64; const i = Math.floor(x); const f = x - i; return points[i]! + (points[(i + 1) % 64]! - points[i]!) * f * f * (3 - 2 * f); };
}

/** Takes out notes too deep for any loudspeaker here, which would only use up strength, and brings the rest up. */
function settle(data: Float32Array): void {
  const a = Math.exp((-2 * Math.PI * 55) / RATE);
  let [x, y, top] = [data[0] ?? 0, 0, 1e-6];
  for (let i = 0; i < data.length; i++) { const v = data[i]!; y = a * (y + v - x); x = v; data[i] = y; top = Math.max(top, Math.abs(y)); }
  for (let i = 0; i < data.length; i++) data[i]! *= 0.95 / top;
}

/** A strip of sound on which layers are laid over each other. */
export class Tape {
  readonly data: Float32Array<ArrayBuffer>;
  constructor(readonly seconds: number, private readonly rng: Rng) { this.data = new Float32Array(Math.ceil(seconds * RATE)); }

  add(l: Layer): this {
    const { data, rng } = this;
    const start = Math.round((l.from ?? 0) * RATE);
    const n = Math.min(data.length - start, Math.round(l.seconds * RATE));
    const attack = l.attack ?? 0.002;
    let phase = rng.next();
    let [a, b] = [0, 0]; // state of the filter
    let [g, a1, a2, a3, k] = [0, 0, 0, 0, 0];
    let pitch = 0;
    let loud = 0;
    let step = 0;
    const end = Math.min(0.02 * RATE, n / 4);
    for (let i = 0; i < n; i++) {
      if (i % 16 === 0) {
        const t = i / RATE;
        const envelope = (t < attack ? t / attack : 1) * (l.fall ? Math.exp(-Math.max(0, t - attack) / l.fall) : 1) * (l.shape ? l.shape(t) : 1) * Math.min(1, (n - i) / end);
        step = (l.loud * envelope - loud) / 16;
        if (l.tone !== undefined) pitch = value(l.tone, t) / RATE;
        if (l.filter) {
          g = Math.tan((Math.PI * Math.min(0.45 * RATE, Math.max(10, value(l.at!, t)))) / RATE);
          k = 1 / (l.q ?? 0.7);
          a1 = 1 / (1 + g * (g + k));
          a2 = g * a1;
          a3 = g * a2;
        }
      }
      loud += step;
      let v: number;
      if (l.tone === undefined) v = rng.next() * 2 - 1;
      else {
        phase += pitch;
        phase -= Math.floor(phase);
        v = l.wave === 'saw' ? 2 * phase - 1 : l.wave === 'square' ? (phase < 0.5 ? 0.8 : -0.8) : l.wave === 'triangle' ? 4 * Math.abs(phase - 0.5) - 1 : Math.sin(2 * Math.PI * phase);
      }
      if (l.filter) {
        const v3 = v - b;
        const v1 = a1 * a + a2 * v3;
        const v2 = b + a2 * a + a3 * v3;
        a = 2 * v1 - a;
        b = 2 * v2 - b;
        v = l.filter === 'low' ? v2 : l.filter === 'band' ? k * v1 : v - k * v1 - v2;
      }
      if (l.drive) v = Math.tanh(v * l.drive);
      data[start + i]! += v * loud;
    }
    return this;
  }

  /** Struck metal: notes that do not belong together, the high ones dying first. */
  ring(from: number, pitch: number, loud: number, fall: number, notes = 7): this {
    for (let i = 0; i < notes; i++) {
      const f = pitch * (1 + i * 0.83 + 0.45 * this.rng.next() + 0.14 * i * i);
      if (f > 9000) break;
      const length = fall / (1 + 0.5 * i);
      this.add({ from, seconds: Math.min(this.seconds - from, 5 * length), tone: f, loud: (loud * (0.5 + 0.5 * this.rng.next())) / (1 + 0.35 * i), attack: 0.001, fall: length });
    }
    return this;
  }

  /** Repeats of everything so far that melt together, as inside a hull or between cliffs. */
  echo(size: number, loud: number, dull = 0.5): this {
    const dry = this.data.slice();
    for (const metres of [1, 1.27, 1.63, 1.91]) {
      const delay = Math.round(size * metres * RATE);
      const line = new Float32Array(delay);
      let low = 0;
      for (let i = 0, j = 0; i < dry.length; i++, j = j + 1 === delay ? 0 : j + 1) {
        const back = line[j]!;
        low += (back - low) * (1 - dull);
        line[j] = dry[i]! + low * 0.72;
        this.data[i]! += back * loud * 0.25;
      }
    }
    return this;
  }

  /** Brings it to full strength, without a click at either end. */
  finish(): Float32Array<ArrayBuffer> {
    const { data } = this;
    settle(data);
    const end = Math.min(data.length / 4, 0.03 * RATE);
    for (let i = data.length - Math.floor(end); i < data.length; i++) data[i]! *= (data.length - i) / end;
    return data;
  }

  /** The same for a sound that goes round and round: the last part melts into the beginning. */
  loop(overlap = 0.4): Float32Array<ArrayBuffer> {
    settle(this.data);
    const over = Math.round(overlap * RATE);
    const n = this.data.length - over;
    const out = this.data.slice(0, n);
    for (let i = 0; i < over; i++) {
      const f = i / over;
      out[i] = this.data[i]! * Math.sqrt(f) + this.data[n + i]! * Math.sqrt(1 - f);
    }
    let top = 1e-6;
    for (const v of out) top = Math.max(top, Math.abs(v));
    for (let i = 0; i < n; i++) out[i]! *= 0.95 / top;
    return out;
  }
}
