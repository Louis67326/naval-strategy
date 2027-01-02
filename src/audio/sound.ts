import type { Ship } from '../sim/ship';
import type { Vec3 } from '../sim/math';
import type { SimEvent, World } from '../sim/world';

const KEY = 'naval-strategy-sound';
const MOST_VOICES = 14;
const SPEED_OF_SOUND = 340;

type Loop = { gain: GainNode; filter: BiquadFilterNode };
type Burst = { filter: BiquadFilterType; from: number; to: number; seconds: number; loud: number; q?: number };

/** Every sound is made on the spot from noise and simple tones, so there are no files to download. */
export class Sound {
  on = true;
  private context: AudioContext | null = null;
  private master!: GainNode;
  private noise!: AudioBuffer;
  private sea!: Loop;
  private wind!: Loop;
  private rain!: Loop;
  private wash!: Loop;
  private engine!: { gain: GainNode; tones: OscillatorNode[] };
  private voices = 0;
  private readonly lastAt = new Map<string, number>();
  private nextPing = 0;
  private docked: { ship: Ship; at: number | null } | null = null;

  constructor() {
    try { this.on = localStorage.getItem(KEY) !== 'off'; } catch { /* keep the default */ }
    // Safari only lets a page make sound after a touch, and may stop it again when the page is left.
    for (const type of ['pointerup', 'touchend', 'keydown']) window.addEventListener(type, () => this.wake());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) void this.context?.suspend().catch(() => {}); else if (this.context) this.wake();
    });
  }

  switch(on: boolean): void {
    this.on = on;
    try { localStorage.setItem(KEY, this.on ? 'on' : 'off'); } catch { /* not remembered */ }
    if (this.on) this.wake(); else void this.context?.suspend().catch(() => {});
  }

  private wake(): void {
    if (!this.on || document.hidden) return;
    try { if (!this.context) this.build(); } catch { this.on = false; return; }
    if (this.context!.state !== 'running') void this.context!.resume().catch(() => {});
  }

  private build(): void {
    const c = this.context = new AudioContext();
    this.master = c.createGain();
    this.master.gain.value = 0.7;
    const limiter = c.createDynamicsCompressor();
    this.master.connect(limiter).connect(c.destination);
    this.noise = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    this.sea = this.loop('lowpass', 420, 0.5);
    this.wind = this.loop('bandpass', 620, 1.4);
    this.rain = this.loop('highpass', 3200, 0.5);
    this.wash = this.loop('bandpass', 1100, 0.6);
    const gain = c.createGain();
    gain.gain.value = 0;
    const filter = c.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 160;
    filter.connect(gain).connect(this.master);
    const tones = [1, 1.5, 2.02].map((ratio) => {
      const tone = c.createOscillator();
      tone.type = 'sawtooth';
      tone.frequency.value = 26 * ratio;
      tone.connect(filter);
      tone.start();
      return tone;
    });
    this.engine = { gain, tones };
  }

  private loop(type: BiquadFilterType, frequency: number, q: number): Loop {
    const c = this.context!;
    const source = c.createBufferSource();
    source.buffer = this.noise;
    source.loop = true;
    const filter = c.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = frequency;
    filter.Q.value = q;
    const gain = c.createGain();
    gain.gain.value = 0;
    source.connect(filter).connect(gain).connect(this.master);
    source.start(0, Math.random() * 2);
    return { gain, filter };
  }

  // ---- Single sounds -----------------------------------------------------------------

  /** False if there are too many already, or the same one only just began. */
  private room(name: string, apart = 0.07): boolean {
    const c = this.context;
    if (!this.on || !c || c.state !== 'running' || this.voices >= MOST_VOICES) return false;
    if (c.currentTime - (this.lastAt.get(name) ?? -1) < apart) return false;
    this.lastAt.set(name, c.currentTime);
    return true;
  }
  private voice(source: AudioScheduledSourceNode, output: GainNode, start: number, seconds: number): void {
    this.voices++;
    output.connect(this.master);
    source.start(start);
    source.stop(start + seconds);
    source.onended = () => { this.voices--; output.disconnect(); };
  }

  private burst(b: Burst, loud: number, wait = 0): void {
    const c = this.context!;
    const t = c.currentTime + wait;
    const source = c.createBufferSource();
    source.buffer = this.noise;
    source.loop = true;
    const filter = c.createBiquadFilter();
    filter.type = b.filter;
    filter.Q.value = b.q ?? 0.7;
    filter.frequency.setValueAtTime(b.from, t);
    filter.frequency.exponentialRampToValueAtTime(b.to, t + b.seconds);
    const gain = c.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, b.loud * loud), t + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + b.seconds);
    source.connect(filter).connect(gain);
    this.voice(source, gain, t, b.seconds);
  }
  private tone(type: OscillatorType, from: number, to: number, seconds: number, loud: number, wait = 0, attack = 0.01): void {
    const c = this.context!;
    const t = c.currentTime + wait;
    const source = c.createOscillator();
    source.type = type;
    source.frequency.setValueAtTime(from, t);
    source.frequency.exponentialRampToValueAtTime(to, t + seconds);
    const gain = c.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, loud), t + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + seconds);
    source.connect(gain);
    this.voice(source, gain, t, seconds);
  }

  coins(): void {
    if (!this.room('coins', 0.3)) return;
    this.tone('sine', 1180, 1180, 0.16, 0.12);
    this.tone('sine', 1570, 1570, 0.4, 0.12, 0.09);
  }
  private horn(length: number): void {
    if (!this.room('horn', 3)) return;
    // Large ships have deep voices.
    const pitch = 420 / Math.sqrt(length / 10);
    for (const ratio of [1, 1.26]) this.tone('triangle', pitch * ratio, pitch * ratio * 0.985, 1.7, 0.16, 0, 0.08);
  }
  private alarm(): void {
    if (!this.room('alarm', 1.5)) return;
    for (let i = 0; i < 4; i++) this.tone('square', i % 2 ? 620 : 860, i % 2 ? 620 : 860, 0.16, 0.06, i * 0.18);
  }

  handle(event: SimEvent, listener: Vec3, own: (shipId: number) => boolean): void {
    if (event.type === 'incoming') { if (own(event.shipId)) this.alarm(); return; }
    if (event.type === 'sold') { this.coins(); return; }
    if (event.type === 'collision' || event.type === 'aground') { if (own(event.shipId) && this.room('crunch', 1)) this.burst({ filter: 'lowpass', from: 300, to: 60, seconds: 1.4, loud: 0.5 }, 1); return; }
    if (!('position' in event)) return;
    const p = event.position;
    const distance = Math.hypot(p.x - listener.x, p.y - listener.y, p.z - listener.z);
    const loud = 1 / (1 + distance / 450);
    if (loud < 0.03 || !this.room(event.type)) return;
    const wait = Math.min(5, distance / SPEED_OF_SOUND);
    // Far away only the low notes are left.
    const dull = Math.max(0.15, 1 - distance / 6000);
    if (event.type === 'fired') {
      const heavy = event.calibre > 200;
      if (event.calibre < 50) { this.burst({ filter: 'bandpass', from: 1900 * dull, to: 500, seconds: 0.13, loud: 0.45 }, loud, wait); return; }
      this.burst({ filter: 'lowpass', from: (heavy ? 1500 : 2600) * dull, to: heavy ? 50 : 120, seconds: heavy ? 1.9 : 0.55, loud: heavy ? 1.1 : 0.8 }, loud, wait);
      this.tone('sine', heavy ? 62 : 110, heavy ? 22 : 38, heavy ? 1.2 : 0.4, 0.7 * loud, wait);
    } else if (event.type === 'explosion' || event.type === 'hit') {
      const big = event.type === 'explosion' ? 1 : 0.6;
      this.burst({ filter: 'lowpass', from: 1500 * dull, to: 50, seconds: 2.2 * big, loud: big }, loud, wait);
      this.tone('sine', 75, 26, 1.2 * big, 0.9 * big * loud, wait);
    } else if (event.type === 'splash') {
      this.burst({ filter: 'bandpass', from: 1400 * dull, to: 350, seconds: 0.9, loud: 0.3 }, loud, wait);
    } else if (event.type === 'landfall' || event.type === 'burst' || event.type === 'depthcharge') {
      this.burst({ filter: 'lowpass', from: 900 * dull, to: 90, seconds: 0.6, loud: 0.45 }, loud, wait);
    } else if (event.type === 'launched') {
      const wet = event.kind === 'torpedo' || event.kind === 'heavy' || event.kind === 'hardkill';
      const small = event.kind === 'drone' || event.kind === 'scout' || event.kind === 'charge';
      this.burst({ filter: 'bandpass', from: wet ? 300 : 700, to: wet ? 120 : small ? 400 : 2200, seconds: small ? 0.6 : 1.5, loud: small ? 0.3 : 0.5 }, loud, wait);
    } else if (event.type === 'decoy') {
      this.burst({ filter: 'bandpass', from: 2500, to: 900, seconds: 0.35, loud: 0.3 }, loud, wait);
    }
  }

  // ---- Sounds that go on ----------------------------------------------------------------

  /** Each frame. `near` falls from 1 as the camera moves away from the ship. */
  update(world: World, ship: Ship, near: number, quiet: boolean): void {
    const c = this.context;
    if (!c || c.state !== 'running') return;
    const t = c.currentTime;
    const set = (p: AudioParam, value: number, slow = 0.4): void => { p.setTargetAtTime(value, t, slow); };
    const under = ship.submerged ? 0.25 : 1;
    const calm = quiet ? 0 : 1;
    const swell = 0.85 + 0.3 * Math.sin(t * 0.7) * Math.sin(t * 0.23);
    set(this.sea.gain.gain, calm * under * (0.05 + 0.06 * world.seaState) * swell);
    set(this.wind.gain.gain, calm * under * [0.004, 0.02, 0.07][world.seaState]!);
    set(this.wind.filter.frequency, 560 + 180 * Math.sin(t * 0.31) + 120 * world.seaState);
    const wet = { fine: 0, cloudy: 0, fog: 0, rain: 0.035, storm: 0.07 }[world.weather?.kind ?? 'fine'];
    set(this.rain.gain.gain, calm * under * wet);
    const share = Math.abs(ship.speed) / ship.spec.maxSpeed;
    set(this.wash.gain.gain, calm * under * near * 0.07 * share ** 1.5);
    const power = ship.lost ? 0 : ship.dockedAt !== null ? 0.05 : 0.15 + 0.85 * Math.abs(ship.throttle);
    set(this.engine.gain.gain, calm * near * 0.1 * power * (ship.spec.submarine ? 0.4 : 1));
    const pitch = (20 + 24 * power) * Math.sqrt(120 / ship.spec.length);
    this.engine.tones.forEach((tone, i) => set(tone.frequency, pitch * [1, 1.5, 2.02][i]!, 0.8));

    if (ship.pinging && !quiet && t > this.nextPing && this.room('ping', 2)) {
      this.nextPing = t + 3.5;
      this.tone('sine', 1480, 1440, 1.6, 0.1);
    }
    // A blast on the horn when leaving port.
    if (this.docked?.ship === ship && this.docked.at !== null && ship.dockedAt === null && !quiet) this.horn(ship.spec.length);
    this.docked = { ship, at: ship.dockedAt };
  }
}
