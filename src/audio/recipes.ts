import { Rng } from '../sim/math';
import { RATE, Tape, rolling, sweep } from './tape';

type Recipe = (rng: Rng) => Float32Array<ArrayBuffer>;
const tape = (seconds: number, rng: Rng): Tape => new Tape(seconds, rng);

/** A gun from light (0) to the heaviest (1): a sharp crack, the blast, and a long rumble. */
function gun(rng: Rng, size: number): Tape {
  const mix = (a: number, b: number): number => a + (b - a) * size;
  const t = tape(mix(0.9, 4.2), rng);
  const long = mix(0.35, 1.1);
  return t
    .add({ seconds: 0.06, loud: mix(0.9, 0.7), filter: 'high', at: mix(2600, 1300), attack: 0.0006, fall: mix(0.007, 0.016) })
    .add({ seconds: long, loud: 1.1, filter: 'low', at: sweep(mix(7000, 2800), mix(900, 230), 0.5 * long), attack: 0.001, fall: mix(0.06, 0.26), drive: 2.6 })
    .add({ seconds: long * 1.3, loud: mix(0.3, 0.5), tone: sweep(mix(170, 100), mix(80, 42), 0.3 * long), fall: mix(0.05, 0.24), drive: 1.6 })
    .add({ from: 0.03, seconds: t.seconds - 0.03, loud: mix(0.45, 1.15), filter: 'low', at: sweep(mix(1100, 900), mix(260, 220), t.seconds), q: 0.9, attack: mix(0.03, 0.09), fall: mix(0.16, 0.95), shape: rolling(rng, 9, 0.75), drive: 1.8 });
}
/** The same gun miles away: no crack, only a dull roll. */
function faraway(rng: Rng, size: number): Tape {
  const long = 1.4 + 2.6 * size;
  return tape(long, rng)
    .add({ seconds: long, loud: 1, filter: 'low', at: sweep(760 - 260 * size, 230 - 50 * size, long), q: 1, attack: 0.05 + 0.08 * size, fall: 0.25 + 0.55 * size, shape: rolling(rng, 7, 0.8), drive: 2.4 })
    .add({ seconds: 0.9, loud: 0.5, tone: sweep(210 - 70 * size, 80, 0.5), attack: 0.03, fall: 0.2 + 0.15 * size, drive: 2 });
}
function blast(rng: Rng, size: number): Tape {
  const long = 2 + 2.4 * size;
  const t = tape(long, rng)
    .add({ seconds: 0.08, loud: 0.8, filter: 'high', at: 1200, attack: 0.0008, fall: 0.018 })
    .add({ seconds: 1.4, loud: 1.3, filter: 'low', at: sweep(4200, 160, 0.8), fall: 0.16 + 0.2 * size, drive: 3 })
    .add({ seconds: 1.2, loud: 0.5, tone: sweep(120, 40, 0.5), fall: 0.24, drive: 1.8 })
    .add({ from: 0.05, seconds: long - 0.05, loud: 0.85, filter: 'low', at: sweep(900, 170, long), attack: 0.08, fall: 0.45 + 0.5 * size, shape: rolling(rng, 11, 0.8), drive: 2 });
  // Pieces raining down.
  for (let i = 0; i < 9 * size; i++) t.add({ from: 0.35 + rng.next() * (long - 0.9), seconds: 0.07, loud: 0.05 + 0.1 * rng.next(), filter: 'band', at: 900 + 2600 * rng.next(), q: 4, fall: 0.02 });
  return t;
}
/** A column of water going up and falling back. */
function splash(rng: Rng, size: number): Tape {
  const long = 0.9 + 2 * size;
  return tape(long, rng)
    .add({ seconds: 0.35, loud: 0.5 + 0.5 * size, filter: 'low', at: sweep(900, 160, 0.3), attack: 0.004, fall: 0.07 + 0.08 * size, drive: 2 })
    .add({ seconds: long, loud: 0.6, filter: 'band', at: sweep(2400 - 900 * size, 900, long), q: 0.6, attack: 0.05 + 0.12 * size, fall: 0.2 + 0.4 * size })
    .add({ from: 0.25 * long, seconds: 0.75 * long, loud: 0.3, filter: 'high', at: 2600, attack: 0.2 * long, fall: 0.18 * long, shape: rolling(rng, 24, 0.8) });
}
const clank = (t: Tape, from: number, pitch: number, loud: number): Tape =>
  t.add({ from, seconds: 0.05, loud, filter: 'band', at: pitch * 2, q: 1, attack: 0.0008, fall: 0.012 }).ring(from, pitch, loud * 0.5, 0.09, 6);

/** Steel bending under a load: a moan whose pitch creeps. */
function groan(rng: Rng, seconds: number): Tape {
  const t = tape(seconds, rng);
  const base = rng.range(70, 115);
  const wander = rolling(rng, 3.5, 0.35);
  for (const [ratio, loud] of [[1, 1], [2.03, 0.6], [3.1, 0.45], [4.6, 0.3], [6.9, 0.15]] as const) {
    t.add({ seconds, loud, tone: (s) => base * ratio * (0.8 + 0.5 * wander(s)), wave: 'saw', filter: 'band', at: base * ratio * 1.1, q: 5, attack: 0.3 * seconds, fall: 0.25 * seconds, shape: rolling(rng, 16, 0.7) });
  }
  return t.echo(0.045, 0.9);
}

/** Notes one after the other. */
function tune(rng: Rng, seconds: number, notes: readonly (readonly [from: number, pitch: number, seconds: number])[], wave: 'sine' | 'square' | 'triangle', loud = 1, fall?: number): Tape {
  const t = tape(seconds, rng);
  for (const [from, pitch, long] of notes) {
    t.add({ from, seconds: long, loud, tone: pitch, wave, attack: 0.006, ...(fall ? { fall } : {}), ...(wave === 'square' ? { filter: 'low' as const, at: 3600 } : {}) });
  }
  return t;
}

/** Strokes of an engine, each a little different. */
function strokes(rng: Rng, seconds: number, rate: number, hit: (t: Tape, from: number, n: number) => void): Tape {
  const t = tape(seconds, rng);
  for (let n = 0; n / rate < seconds - 0.05; n++) hit(t, n / rate, n);
  return t;
}

/** Every sound of the game, made from noise and tones. */
export const RECIPES = {
  // ---- Guns ----
  gun35: (r) => clank(gun(r, 0), 0.05, 900, 0.18).finish(),
  gun76: (r) => gun(r, 0.28).finish(),
  gun127: (r) => gun(r, 0.5).finish(),
  gun406: (r) => gun(r, 1).finish(),
  // No powder: a crackle of electricity and the crack of something faster than any shell.
  railgun: (r) => tape(2.6, r)
    .add({ seconds: 0.05, loud: 1.4, filter: 'high', at: 3000, attack: 0.0004, fall: 0.01 })
    .add({ from: 0.004, seconds: 0.5, loud: 0.8, tone: sweep(2600, 90, 0.16), wave: 'saw', fall: 0.07, drive: 2 })
    .add({ seconds: 0.9, loud: 0.45, tone: 100, wave: 'square', filter: 'band', at: 2400, q: 1.2, fall: 0.13, shape: rolling(r, 90, 1) })
    .add({ from: 0.02, seconds: 2.5, loud: 0.7, filter: 'low', at: sweep(1800, 190, 1.4), attack: 0.02, fall: 0.5, shape: rolling(r, 9, 0.7), drive: 1.6 }).finish(),
  rockets: (r) => { const t = tape(2.4, r); for (let i = 0; i < 4; i++) t.add({ from: i * 0.14, seconds: 1.5, loud: 0.8, filter: 'band', at: sweep(900 + 200 * r.next(), 2600, 0.5), q: 0.7, attack: 0.02, fall: 0.3, drive: 1.6 }).add({ from: i * 0.14, seconds: 0.2, loud: 0.7, filter: 'low', at: 700, fall: 0.04, drive: 2 }); return t.finish(); },
  farSmall: (r) => faraway(r, 0.25).finish(),
  farBig: (r) => faraway(r, 1).finish(),
  /** Close-in guns: seventy-five rounds a second make one tearing roar. Goes round. */
  roar: (r) => strokes(r, 1.2, 75, (t, at) => t.add({ from: at, seconds: 0.022, loud: 0.8 + 0.3 * r.next(), filter: 'band', at: 900 + 500 * r.next(), q: 0.7, attack: 0.0006, fall: 0.005, drive: 2 }))
    .add({ seconds: 1.2, loud: 0.45, tone: 75, wave: 'saw', filter: 'low', at: 900, drive: 2 }).add({ seconds: 1.2, loud: 0.25, filter: 'high', at: 2200 }).loop(0.2),
  laser: (r) => tape(1.4, r).add({ seconds: 1.4, loud: 0.5, tone: (s) => 740 + 14 * Math.sin(s * 40), wave: 'saw', filter: 'band', at: 2200, q: 2 })
    .add({ seconds: 1.4, loud: 0.14, tone: 120, wave: 'square', filter: 'band', at: 1400 }).add({ seconds: 1.4, loud: 0.3, filter: 'high', at: 5000, shape: rolling(r, 50, 1) }).loop(0.3),

  // ---- Launches and flight ----
  launch: (r) => tape(3.4, r).add({ seconds: 0.5, loud: 1, filter: 'low', at: sweep(2600, 300, 0.3), fall: 0.09, drive: 2.5 })
    .add({ from: 0.05, seconds: 3.3, loud: 0.9, filter: 'band', at: sweep(500, 1500, 2), q: 0.5, attack: 0.18, fall: 0.8, shape: rolling(r, 30, 0.4), drive: 2 })
    .add({ from: 0.05, seconds: 3, loud: 0.6, filter: 'low', at: 300, attack: 0.1, fall: 0.6, drive: 2 }).finish(),
  launchFast: (r) => tape(2.4, r).add({ seconds: 0.4, loud: 1.1, filter: 'low', at: sweep(5000, 400, 0.25), fall: 0.07, drive: 3 })
    .add({ from: 0.02, seconds: 2.3, loud: 0.9, filter: 'band', at: sweep(900, 3800, 0.9), q: 0.6, attack: 0.05, fall: 0.4, shape: rolling(r, 40, 0.4), drive: 2.2 }).finish(),
  launchTube: (r) => tape(1.9, r).add({ seconds: 0.5, loud: 1, filter: 'low', at: sweep(1100, 200, 0.3), fall: 0.1, drive: 2.5 })
    .add({ seconds: 0.5, loud: 0.5, filter: 'high', at: 1800, attack: 0.02, fall: 0.1 }).add({ from: 0.5, seconds: 1.4, loud: 0.7, filter: 'band', at: sweep(1800, 800, 1), q: 0.6, attack: 0.05, fall: 0.3 }).finish(),
  thump: (r) => tape(0.9, r).add({ seconds: 0.5, loud: 1, tone: sweep(210, 75, 0.15), fall: 0.07, drive: 2.5 }).add({ seconds: 0.6, loud: 0.6, filter: 'low', at: sweep(1500, 250, 0.2), fall: 0.07, drive: 2 }).finish(),
  catapult: (r) => clank(tape(1.5, r).add({ seconds: 0.5, loud: 0.8, filter: 'band', at: sweep(600, 2200, 0.3), q: 1, attack: 0.05, fall: 0.1 })
    .add({ from: 0.15, seconds: 1.35, loud: 0.5, tone: sweep(95, 180, 0.5), wave: 'saw', filter: 'low', at: 1600, attack: 0.15, fall: 0.5 }), 0.3, 620, 0.5).finish(),
  rocketFlight: (r) => tape(2.4, r).add({ seconds: 2.4, loud: 0.9, filter: 'band', at: 750, q: 0.45, shape: rolling(r, 26, 0.45), drive: 2.2 }).add({ seconds: 2.4, loud: 0.5, filter: 'high', at: 2400, shape: rolling(r, 40, 0.5) }).loop(),
  jetFlight: (r) => tape(2.4, r).add({ seconds: 2.4, loud: 0.5, tone: 1310, wave: 'triangle' }).add({ seconds: 2.4, loud: 0.25, tone: 2740 }).add({ seconds: 2.4, loud: 0.8, filter: 'band', at: 900, q: 0.5, shape: rolling(r, 18, 0.3) }).loop(),
  droneFlight: (r) => tape(2, r).add({ seconds: 2, loud: 0.6, tone: (s) => 104 + 2 * Math.sin(s * 9), wave: 'saw', filter: 'low', at: 1900 }).add({ seconds: 2, loud: 0.5, tone: (s) => 156 + 3 * Math.sin(s * 7), wave: 'square', filter: 'low', at: 1500 }).loop(),
  /** A shell passing overhead. */
  passing: (r) => tape(1.1, r).add({ seconds: 1.1, loud: 0.9, filter: 'band', at: sweep(3400, 700, 0.8), q: 2.2, attack: 0.35, fall: 0.16 }).add({ from: 0.33, seconds: 0.05, loud: 0.8, filter: 'high', at: 2000, attack: 0.0006, fall: 0.01 }).finish(),
  /** Small fast propellers, as heard through the hull or by sonar. */
  torpedoRun: (r) => strokes(r, 53 / 22, 22, (t, at) => t.add({ from: at, seconds: 0.045, loud: 0.5 + 0.2 * r.next(), filter: 'band', at: 1500, q: 1.2, attack: 0.008, fall: 0.012 }))
    .add({ seconds: 2.4, loud: 0.35, tone: 620, wave: 'triangle' }).add({ seconds: 2.4, loud: 0.2, tone: 935 }).add({ seconds: 2.4, loud: 0.15, filter: 'band', at: 2600, q: 0.7 }).loop(9 / 22),
  rotor: (r) => strokes(r, 16 / 11, 11, (t, at) => t.add({ from: at, seconds: 0.08, loud: 1, filter: 'low', at: sweep(1100, 220, 0.05), attack: 0.006, fall: 0.02, drive: 2 }))
    .add({ seconds: 16 / 11, loud: 0.16, tone: 890, wave: 'triangle' }).add({ seconds: 16 / 11, loud: 0.25, filter: 'band', at: 1600, q: 0.6 }).loop(1 / 11),

  // ---- Hits ----
  hitSteel: (r) => blast(r, 0.15).ring(0.004, r.range(330, 520), 0.5, 0.42, 9).finish(),
  /** Heard from inside: the whole hull is the bell. */
  hitOwn: (r) => { const t = tape(2.6, r).add({ seconds: 0.5, loud: 1.2, filter: 'low', at: sweep(2400, 180, 0.2), fall: 0.09, drive: 3 }).add({ seconds: 0.8, loud: 0.8, tone: sweep(150, 52, 0.3), fall: 0.16, drive: 2.5 }).ring(0.002, r.range(150, 210), 0.38, 0.42, 10); for (let i = 0; i < 8; i++) clank(t, 0.2 + 1.2 * r.next() ** 1.5, 700 + 1400 * r.next(), 0.1); return t.echo(0.031, 1).finish(); },
  hitLand: (r) => { const t = tape(1.9, r).add({ seconds: 0.5, loud: 1.2, filter: 'low', at: sweep(900, 140, 0.25), fall: 0.11, drive: 3 }).add({ from: 0.05, seconds: 1.8, loud: 0.5, filter: 'low', at: 420, attack: 0.05, fall: 0.35, shape: rolling(r, 14, 0.8), drive: 1.6 }); for (let i = 0; i < 26; i++) t.add({ from: 0.25 + 1.3 * r.next(), seconds: 0.05, loud: 0.06 + 0.1 * r.next(), filter: 'band', at: 500 + 1300 * r.next(), q: 1.5, fall: 0.012 }); return t.finish(); },
  splashSmall: (r) => splash(r, 0).finish(),
  splash: (r) => splash(r, 0.5).finish(),
  splashBig: (r) => splash(r, 1).finish(),
  airburst: (r) => tape(1.6, r).add({ seconds: 0.05, loud: 1, filter: 'high', at: 1500, attack: 0.0006, fall: 0.012 }).add({ seconds: 0.7, loud: 1, filter: 'low', at: sweep(3000, 260, 0.3), fall: 0.11, drive: 2.5 }).add({ from: 0.04, seconds: 1.5, loud: 0.4, filter: 'low', at: 500, attack: 0.05, fall: 0.3, shape: rolling(r, 10, 0.7), drive: 1.5 }).finish(),
  explosion: (r) => blast(r, 1).finish(),
  /** Under a ship: a blow without a crack, a mountain of water, and its fall. */
  explosionUnder: (r) => tape(4.2, r).add({ seconds: 1.2, loud: 1.2, tone: sweep(230, 60, 0.5), attack: 0.004, fall: 0.26, drive: 3 }).add({ seconds: 1.3, loud: 1.3, filter: 'low', at: sweep(1700, 260, 0.6), fall: 0.26, drive: 3 })
    .add({ from: 0.15, seconds: 4, loud: 0.55, filter: 'band', at: sweep(900, 1700, 2), q: 0.5, attack: 0.6, fall: 0.75, shape: rolling(r, 16, 0.5) }).finish(),
  pop: (r) => { const t = tape(1.3, r); for (let i = 0; i < 5; i++) t.add({ from: i * 0.07 + 0.03 * r.next(), seconds: 0.2, loud: 0.8, filter: 'band', at: 1500 + 600 * r.next(), q: 0.8, attack: 0.001, fall: 0.022, drive: 2 }); return t.add({ from: 0.2, seconds: 1, loud: 0.15, filter: 'high', at: 3500, attack: 0.1, fall: 0.25 }).finish(); },
  bubbles: (r) => { const t = tape(2.6, r).add({ seconds: 2.6, loud: 0.16, filter: 'band', at: 700, q: 0.7, attack: 0.2, fall: 0.8 }); for (let i = 0; i < 46; i++) { const f = r.range(260, 900); t.add({ from: 2.3 * r.next() ** 1.3, seconds: 0.09, loud: 0.3 * r.next(), tone: sweep(f, f * 1.7, 0.08), attack: 0.008, fall: 0.025 }); } return t.finish(); },
  hiss: (r) => tape(2.6, r).add({ seconds: 2.6, loud: 0.9, filter: 'band', at: sweep(4200, 1500, 2.4), q: 0.6, attack: 0.12, fall: 0.8 }).finish(),
  crunch: (r) => { const t = tape(2.8, r).add({ seconds: 0.8, loud: 1, filter: 'low', at: sweep(900, 150, 0.5), fall: 0.2, drive: 3 }); for (let i = 0; i < 12; i++) t.add({ from: 0.05 + 1.5 * r.next(), seconds: 0.35, loud: 0.35 * r.next() + 0.1, tone: sweep(r.range(180, 700), r.range(140, 500), 0.3), wave: 'saw', filter: 'band', at: r.range(500, 1900), q: 2, attack: 0.02, fall: 0.09, shape: rolling(r, 60, 0.9) }); return t.ring(0.01, 140, 0.4, 0.5).echo(0.037, 0.8).finish(); },
  grind: (r) => tape(3.2, r).add({ seconds: 3.2, loud: 1, filter: 'low', at: 480, q: 1.2, attack: 0.15, fall: 1, shape: rolling(r, 22, 0.9), drive: 2.5 }).add({ from: 0.1, seconds: 3, loud: 0.25, filter: 'band', at: 1400, q: 1.5, attack: 0.2, fall: 0.8, shape: rolling(r, 45, 1) }).echo(0.041, 0.6).finish(),

  // ---- Damage ----
  fire: (r) => { const t = tape(3, r).add({ seconds: 3, loud: 0.5, filter: 'low', at: 420, shape: rolling(r, 9, 0.6), drive: 1.5 }).add({ seconds: 3, loud: 0.12, filter: 'high', at: 1800 }); for (let i = 0; i < 70; i++) t.add({ from: 2.95 * r.next(), seconds: 0.03, loud: 0.7 * r.next() ** 2, filter: 'band', at: 1200 + 3600 * r.next(), q: 1.2, attack: 0.0005, fall: 0.005 }); return t.loop(); },
  flood: (r) => { const t = tape(3, r).add({ seconds: 3, loud: 0.8, filter: 'band', at: 620, q: 0.5, shape: rolling(r, 12, 0.5), drive: 1.5 }).add({ seconds: 3, loud: 0.3, filter: 'high', at: 2200, shape: rolling(r, 20, 0.6) }); for (let i = 0; i < 24; i++) { const f = r.range(180, 420); t.add({ from: 2.8 * r.next(), seconds: 0.12, loud: 0.22, tone: sweep(f, f * 1.6, 0.1), attack: 0.01, fall: 0.03 }); } return t.loop(); },
  pumps: (r) => strokes(r, 2.2, 5, (t, at, n) => t.add({ from: at, seconds: 0.16, loud: n % 2 ? 0.7 : 1, filter: 'band', at: n % 2 ? 420 : 300, q: 1.4, attack: 0.02, fall: 0.04, drive: 2 })).add({ seconds: 2.2, loud: 0.25, tone: 149, wave: 'saw', filter: 'low', at: 700 }).loop(0.2),
  groan: (r) => groan(r, 2.6 + r.next()).finish(),
  /** A hull breaking up: blows, tearing plates, and the sea closing over it. */
  breakup: (r) => { const t = groan(r, 7); for (let i = 0; i < 9; i++) { const at = 0.2 + 4.6 * r.next(); t.add({ from: at, seconds: 0.5, loud: 0.5 + 0.5 * r.next(), filter: 'low', at: sweep(900, 150, 0.2), fall: 0.09, drive: 3 }).ring(at, r.range(120, 300), 0.3, 0.4, 7); } for (let i = 0; i < 6; i++) t.add({ from: 0.5 + 4 * r.next(), seconds: 1, loud: 0.3, tone: sweep(r.range(300, 800), r.range(150, 300), 0.9), wave: 'saw', filter: 'band', at: 900, q: 2, attack: 0.15, fall: 0.25, shape: rolling(r, 70, 0.9) }); return t.add({ from: 2, seconds: 5, loud: 0.55, filter: 'band', at: sweep(900, 400, 4), q: 0.5, attack: 2, fall: 0.8, shape: rolling(r, 12, 0.5) }).finish(); },

  // ---- Warnings, each with its own tune ----
  alarmMissile: (r) => tune(r, 1.5, [0, 1, 2, 3, 4, 5, 6, 7].map((i) => [i * 0.18, i % 2 ? 690 : 980, 0.16] as const), 'square').finish(),
  alarmTorpedo: (r) => { const t = tape(1.9, r); for (let i = 0; i < 3; i++) t.add({ from: i * 0.6, seconds: 0.52, loud: 1, tone: sweep(380, 960, 0.5), wave: 'square', filter: 'low', at: 3000, attack: 0.02 }); return t.finish(); },
  alarmFire: (r) => { const t = tape(1.8, r); for (let i = 0; i < 14; i++) t.add({ from: i * 0.1, seconds: 0.4, loud: 0.7, tone: 1420, attack: 0.001, fall: 0.07 }).add({ from: i * 0.1, seconds: 0.3, loud: 0.5, tone: 3170, attack: 0.001, fall: 0.04 }); return t.finish(); },
  alarmWater: (r) => tune(r, 1.9, [[0, 330, 0.5], [0.65, 330, 0.5], [1.3, 330, 0.5]], 'square').add({ seconds: 1.8, loud: 0.3, tone: 247, wave: 'square', filter: 'low', at: 1500, shape: (s) => (s % 0.65 < 0.5 ? 1 : 0) }).finish(),
  alarmGeneral: (r) => tune(r, 1.1, [[0, 784, 0.4], [0.22, 784, 0.4], [0.5, 587, 0.6]], 'triangle', 1, 0.16).finish(),

  // ---- The ship ----
  engineSmall: (r) => strokes(r, 36 / 17, 17, (t, at, n) => t.add({ from: at, seconds: 0.055, loud: [1, 0.7, 0.85, 0.75][n % 4]!, filter: 'low', at: 1300, attack: 0.003, fall: 0.014, drive: 2 })).add({ seconds: 36 / 17, loud: 0.2, tone: 68, wave: 'saw', filter: 'low', at: 500 }).add({ seconds: 36 / 17, loud: 0.14, filter: 'band', at: 1900, q: 1 }).loop(4 / 17),
  engineLarge: (r) => strokes(r, 3.5, 6, (t, at, n) => t.add({ from: at, seconds: 0.16, loud: [1, 0.75, 0.9][n % 3]!, filter: 'low', at: 620, attack: 0.008, fall: 0.04, drive: 2.6 })).add({ seconds: 3.5, loud: 0.16, tone: 41, wave: 'saw', filter: 'low', at: 700, drive: 2 }).add({ seconds: 3.5, loud: 0.2, filter: 'band', at: 700, q: 0.6 }).loop(0.5),
  engineTurbine: (r) => tape(2.6, r).add({ seconds: 2.6, loud: 0.5, filter: 'band', at: 520, q: 0.7, drive: 1.6 }).add({ seconds: 2.6, loud: 0.16, tone: 1046, wave: 'triangle' }).add({ seconds: 2.6, loud: 0.1, tone: 1580 }).add({ seconds: 2.6, loud: 0.35, tone: 87, wave: 'saw', filter: 'low', at: 420 }).loop(),
  engineElectric: (r) => tape(2.4, r).add({ seconds: 2.4, loud: 0.6, tone: 120, wave: 'triangle' }).add({ seconds: 2.4, loud: 0.3, tone: 241 }).add({ seconds: 2.4, loud: 0.16, filter: 'low', at: 300 }).loop(),
  sails: (r) => { const t = tape(4, r).add({ seconds: 4, loud: 0.35, filter: 'band', at: 480, q: 0.7, shape: rolling(r, 3, 0.8) }); for (let i = 0; i < 4; i++) t.add({ from: 3.4 * r.next(), seconds: 0.5, loud: 0.25, tone: sweep(r.range(260, 380), r.range(200, 420), 0.4), wave: 'saw', filter: 'band', at: 900, q: 3, attack: 0.12, fall: 0.12, shape: rolling(r, 60, 0.9) }); return t.loop(); },
  bowWave: (r) => tape(3.4, r).add({ seconds: 3.4, loud: 0.8, filter: 'band', at: 850, q: 0.45, shape: rolling(r, 2.4, 0.6) }).add({ seconds: 3.4, loud: 0.35, filter: 'high', at: 2400, shape: rolling(r, 3.1, 0.75) }).loop(),
  horn: (r) => { const t = tape(2.5, r); for (const [ratio, loud] of [[1, 1], [1.005, 0.7], [1.26, 0.7], [1.5, 0.35]] as const) t.add({ seconds: 2.3, loud, tone: (s) => 165 * ratio * (s < 0.12 ? 0.94 + 0.5 * s : 1), wave: 'saw', filter: 'low', at: 1300, attack: 0.09, shape: (s) => (s > 1.9 ? Math.exp(-(s - 1.9) / 0.1) : 1) }); return t.echo(0.11, 0.5).finish(); },
  reload: (r) => clank(clank(clank(tape(0.9, r), 0, 420, 0.8), 0.24, 610, 0.5), 0.42, 360, 1).add({ from: 0.05, seconds: 0.35, loud: 0.2, filter: 'band', at: 1100, q: 1, attack: 0.1 }).echo(0.023, 0.5).finish(),
  turret: (r) => tape(1.6, r).add({ seconds: 1.6, loud: 0.5, tone: 236, wave: 'saw', filter: 'band', at: 700, q: 1.3 }).add({ seconds: 1.6, loud: 0.3, tone: 472, wave: 'triangle' }).add({ seconds: 1.6, loud: 0.25, filter: 'low', at: 320, drive: 2 }).loop(),
  ping: (r) => tape(2.8, r).add({ seconds: 2, loud: 1, tone: sweep(1420, 1390, 1), attack: 0.008, fall: 0.28 }).add({ seconds: 1, loud: 0.3, tone: 2840, attack: 0.008, fall: 0.1 }).echo(0.17, 1.4, 0.25).finish(),

  // ---- Surroundings ----
  sea: (r) => tape(6, r).add({ seconds: 6, loud: 0.8, filter: 'low', at: 520, shape: rolling(r, 0.9, 0.65) }).add({ seconds: 6, loud: 0.35, filter: 'band', at: 1500, q: 0.5, shape: rolling(r, 1.3, 0.9) }).loop(1),
  wind: (r) => tape(7, r).add({ seconds: 7, loud: 0.8, filter: 'band', at: ((w) => (s: number) => 300 + 600 * w(s))(rolling(r, 0.8, 0.8)), q: 1.6, shape: rolling(r, 1, 0.6) }).add({ seconds: 7, loud: 0.3, filter: 'low', at: 300, shape: rolling(r, 0.7, 0.7) }).loop(1.2),
  rain: (r) => tape(3, r).add({ seconds: 3, loud: 0.5, filter: 'high', at: 2600, shape: rolling(r, 90, 0.35) }).add({ seconds: 3, loud: 0.35, filter: 'band', at: 1100, q: 0.5 }).loop(),
  thunder: (r) => tape(6, r).add({ seconds: 0.5, loud: 0.35, filter: 'high', at: 900, attack: 0.02, fall: 0.06, shape: rolling(r, 50, 1) }).add({ seconds: 6, loud: 1, filter: 'low', at: sweep(900, 140, 3), attack: 0.08, fall: 1.5, shape: rolling(r, 5, 0.9), drive: 2.4 }).finish(),
  gull: (r) => { const t = tape(1.9, r); const calls = 2 + Math.floor(3 * r.next()); const f = r.range(1250, 1650); for (let i = 0; i < calls; i++) for (const [ratio, loud] of [[1, 1], [2, 0.45], [3, 0.2]] as const) t.add({ from: i * 0.36, seconds: 0.3, loud: loud * (1 - 0.15 * i), tone: (s) => f * ratio * (0.82 + 0.34 * Math.sin(Math.min(1, s / 0.26) * 2.6)), wave: 'triangle', attack: 0.04, shape: (s) => Math.max(0, 1 - s / 0.3) }); return t.echo(0.09, 0.3).finish(); },
  harbour: (r) => { const t = tape(8, r).add({ seconds: 8, loud: 0.3, filter: 'low', at: 420, shape: rolling(r, 1.1, 0.4), drive: 1.5 }).add({ seconds: 8, loud: 0.04, tone: 100, wave: 'triangle' }); for (let i = 0; i < 7; i++) clank(t, 7.3 * r.next(), r.range(240, 620), 0.25 + 0.3 * r.next()); for (let i = 0; i < 5; i++) t.add({ from: 3.1 + i * 0.5, seconds: 0.24, loud: 0.09, tone: 1180, attack: 0.01 }); return t.echo(0.19, 0.9).loop(0.6); },

  // ---- Buttons ----
  click: (r) => tape(0.07, r).add({ seconds: 0.06, loud: 0.8, tone: sweep(1500, 800, 0.03), attack: 0.001, fall: 0.009 }).add({ seconds: 0.03, loud: 0.3, filter: 'high', at: 3000, attack: 0.0005, fall: 0.004 }).finish(),
  coins: (r) => { const t = tape(0.9, r); for (const [at, f] of [[0, 1175], [0.09, 1568]] as const) t.add({ from: at, seconds: 0.7, loud: 0.8, tone: f, fall: 0.13 }).add({ from: at, seconds: 0.4, loud: 0.25, tone: f * 2.76, fall: 0.06 }); return t.finish(); },
  done: (r) => tune(r, 1.3, [[0, 523, 0.6], [0.12, 659, 0.6], [0.24, 784, 1]], 'triangle', 0.8, 0.22).finish(),
} satisfies Record<string, Recipe>;

export type SoundName = keyof typeof RECIPES;
export const SOUNDS = Object.keys(RECIPES) as SoundName[];
/** Sounds heard often come in several versions, so that no two in a row are the same. */
const VERSIONS: Partial<Record<SoundName, number>> = { gun35: 3, gun76: 3, gun127: 3, gun406: 2, farSmall: 2, farBig: 2, hitSteel: 3, hitOwn: 2, splash: 3, splashBig: 2, splashSmall: 2, airburst: 2, explosion: 2, groan: 3, thunder: 2, gull: 3 };
export const versionsOf = (name: SoundName): number => VERSIONS[name] ?? 1;
/** Always the same samples for the same version. */
export const record = (name: SoundName, version = 0): Float32Array<ArrayBuffer> => RECIPES[name](new Rng(77 + 1000 * version + SOUNDS.indexOf(name)));
export const secondsOf = (data: Float32Array): number => data.length / RATE;
