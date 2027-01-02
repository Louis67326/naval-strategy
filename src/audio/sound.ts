import type { SimEvent } from '../sim/world';
import { Watch, cuesFor, humsFor, type Bus, type Cue, type Scene } from './cues';
import { GROUPS, MOST_HUMS, Voices, carry, distance, earsOf, echoOf, farShare, passingPitch, strengthOf, type Ears, type Group, type Heard, type Level } from './mixer';
import type { Pressed } from './press';
import Press from './press?worker&inline';
import type { SoundName } from './recipes';
import { RATE } from './tape';

const KEY = 'naval-strategy-sound';
interface Playing { source: AudioBufferSourceNode; filter: BiquadFilterNode; gain: GainNode; pan: StereoPannerNode }

/**
 * Plays the sounds. What is heard is decided in `cues`, how it arrives in `mixer`; the sounds themselves are made when the
 * game starts, in `recipes`. Combat, ship and surroundings run together through a filter that a close explosion shuts for a
 * moment; warnings and buttons do not, and while a warning sounds the rest is turned down.
 */
export class Sound {
  on = true;
  private context: AudioContext | null = null;
  private readonly buses = {} as Record<Bus, GainNode>;
  private stunned!: BiquadFilterNode;
  private behindWarning!: GainNode;
  private readonly buffers = new Map<SoundName, AudioBuffer[]>();
  private readonly shots = new Map<number, Playing>();
  private readonly hums = new Map<string, Playing>();
  private readonly voices = new Voices();
  private readonly watch = new Watch();
  private readonly levels: Record<Group, Level> = { combat: 2, ship: 2, surroundings: 2, buttons: 2 };
  private ears: Ears | null = null;

  constructor() {
    try {
      this.on = localStorage.getItem(KEY) !== 'off';
      for (const [group] of GROUPS) { const v = localStorage.getItem(`${KEY}-${group}`); if (v !== null && /^[0-3]$/.test(v)) this.levels[group] = Number(v) as Level; }
    } catch { /* keep the defaults */ }
    // Safari only lets a page make sound after a touch, and may stop it again when the page is left.
    for (const type of ['pointerup', 'touchend', 'keydown']) window.addEventListener(type, () => this.wake());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) void this.context?.suspend().catch(() => {}); else if (this.context) this.wake();
    });
    document.addEventListener('click', (e) => { if (e.target instanceof Element && e.target.closest('button')) this.button('click', 0.22); }, true);
  }

  switch(on: boolean): void {
    this.on = on;
    try { localStorage.setItem(KEY, this.on ? 'on' : 'off'); } catch { /* not remembered */ }
    if (this.on) this.wake(); else void this.context?.suspend().catch(() => {});
  }
  level(group: Group): Level { return this.levels[group]; }
  setLevel(group: Group, level: Level): void {
    this.levels[group] = level;
    try { localStorage.setItem(`${KEY}-${group}`, String(level)); } catch { /* not remembered */ }
    if (this.context) this.buses[group].gain.setTargetAtTime(strengthOf(level), this.context.currentTime, 0.05);
  }

  private wake(): void {
    if (!this.on || document.hidden) return;
    try { if (!this.context) this.build(); } catch { this.on = false; return; }
    if (this.context!.state !== 'running') void this.context!.resume().catch(() => {});
  }

  private build(): void {
    const c = new AudioContext();
    const gain = (value: number, to: AudioNode): GainNode => { const g = c.createGain(); g.gain.value = value; g.connect(to); return g; };
    // Catches the very loudest moments, so that nothing crackles.
    const limiter = c.createDynamicsCompressor();
    Object.assign(limiter.threshold, { value: -4 });
    Object.assign(limiter.ratio, { value: 16 });
    Object.assign(limiter.attack, { value: 0.002 });
    Object.assign(limiter.release, { value: 0.12 });
    limiter.connect(c.destination);
    // Evens out a battle, where many sounds fall together.
    const even = c.createDynamicsCompressor();
    Object.assign(even.threshold, { value: -12 });
    Object.assign(even.ratio, { value: 3 });
    Object.assign(even.release, { value: 0.3 });
    even.connect(gain(0.85, limiter));
    this.behindWarning = gain(1, even);
    this.stunned = c.createBiquadFilter();
    this.stunned.type = 'lowpass';
    this.stunned.frequency.value = 18_000;
    this.stunned.connect(this.behindWarning);
    for (const group of ['combat', 'ship', 'surroundings'] as const) this.buses[group] = gain(strengthOf(this.levels[group]), gain(group === 'combat' ? 2 : group === 'ship' ? 1.1 : 0.8, this.stunned));
    this.buses.buttons = gain(strengthOf(this.levels.buttons), limiter);
    this.buses.warning = gain(0.9, limiter);
    this.context = c;
    const press = new Press();
    press.onmessage = ({ data: { name, data } }: MessageEvent<Pressed>) => {
      const buffer = c.createBuffer(1, data.length, RATE);
      buffer.copyToChannel(data, 0);
      this.buffers.set(name, [...(this.buffers.get(name) ?? []), buffer]);
    };
  }

  private start(name: SoundName, bus: Bus, h: Heard, rate: number, loop: boolean): Playing | null {
    const choice = this.buffers.get(name);
    if (!choice) return null; // not made yet, in the first second
    const c = this.context!;
    const source = c.createBufferSource();
    source.buffer = choice[Math.floor(Math.random() * choice.length)]!;
    source.loop = loop;
    source.playbackRate.value = rate;
    const filter = c.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.value = 0.5;
    filter.frequency.value = Math.min(h.cutoff, 0.45 * c.sampleRate);
    const gain = c.createGain();
    gain.gain.value = loop ? 0 : h.gain;
    const pan = c.createStereoPanner();
    pan.pan.value = h.pan;
    source.connect(filter).connect(gain).connect(pan).connect(this.buses[bus]);
    source.onended = () => { source.disconnect(); filter.disconnect(); gain.disconnect(); pan.disconnect(); };
    source.start(c.currentTime + h.wait, loop ? Math.random() * source.buffer.duration : 0);
    return { source, filter, gain, pan };
  }
  private fade(p: Playing, seconds: number): void {
    const t = this.context!.currentTime;
    p.gain.gain.cancelScheduledValues(t);
    p.gain.gain.setTargetAtTime(0, t, seconds / 4);
    p.source.stop(t + seconds);
  }

  /** One sound as it arrives, if there is room for it. Returns whether it will be heard. */
  private shot(name: SoundName, bus: Bus, h: Heard, rate: number, warp: number): boolean {
    const c = this.context!;
    const buffer = this.buffers.get(name)?.[0];
    if (!buffer) return false;
    // With time sped up, sounds from far away would arrive long after everything else is over.
    const heard = { ...h, wait: h.wait / warp, gain: warp > 1 ? 0.7 * h.gain : h.gain };
    const seconds = buffer.duration / rate;
    const voice = this.voices.ask(name, heard.gain, heard.wait, seconds, c.currentTime, warp, bus === 'warning');
    if (!voice) return false;
    for (const id of voice.instead) { const old = this.shots.get(id); if (old) this.fade(old, 0.04); }
    const playing = this.start(name, bus, heard, rate * (bus === 'combat' || bus === 'surroundings' ? 0.95 + 0.1 * Math.random() : 1), false);
    if (!playing) return false;
    this.shots.set(voice.id, playing);
    playing.source.addEventListener('ended', () => this.shots.delete(voice.id));
    return true;
  }
  private button(name: SoundName, gain: number): void {
    if (this.ready) this.shot(name, 'buttons', { gain, pan: 0, cutoff: 18_000, wait: 0 }, 1, 1);
  }
  private get ready(): boolean { return this.on && this.context?.state === 'running'; }
  coins(): void { this.button('coins', 0.4); }

  private play(cue: Cue, ears: Ears, scene: Scene): void {
    const h = carry(cue, ears);
    const rate = cue.rate ?? 1;
    const away = cue.at ? distance(cue.at, ears.at) : 0;
    const share = cue.far ? farShare(away, cue.reach) : 0;
    let heard = false;
    if (share < 0.95) heard = this.shot(cue.sound, cue.bus, { ...h, gain: h.gain * (1 - share) }, rate, scene.warp);
    if (share > 0.05) heard = this.shot(cue.far!, cue.bus, { ...h, gain: 1.5 * h.gain * share }, rate, scene.warp) || heard;
    if (!heard) return;
    const c = this.context!;
    const t = c.currentTime + h.wait / scene.warp;
    if (cue.bus === 'warning') {
      const { gain } = this.behindWarning;
      gain.cancelScheduledValues(t);
      gain.setTargetAtTime(0.4, t, 0.04);
      gain.setTargetAtTime(1, t + (this.buffers.get(cue.sound)![0]!.duration ?? 1), 0.25);
    }
    const stun = (cue.stun ?? 0) * Math.min(1, h.gain * 1.6);
    if (stun > 0.25) {
      // The blow itself is heard in full; what follows it is dull for a moment.
      const { frequency } = this.stunned;
      frequency.cancelScheduledValues(t);
      frequency.setTargetAtTime(2600 - 2100 * stun, t + 0.3, 0.06);
      frequency.setTargetAtTime(18_000, t + 0.3 + 1.4 * stun, 0.5);
    }
    if (scene.warp > 2) return;
    const back = echoOf(cue, ears, scene.world.land?.islands ?? []);
    if (back) this.shot(cue.far ?? cue.sound, cue.bus, back, rate * 0.96, scene.warp);
  }

  /** Each frame, with what has happened since the last one. */
  update(scene: Scene, events: readonly SimEvent[]): void {
    if (!this.ready) return;
    const clock = this.context!.currentTime;
    const ears = this.ears = earsOf(scene);
    for (const e of events) { this.watch.heard(e, clock); for (const cue of cuesFor(e, scene)) this.play(cue, ears, scene); }
    for (const cue of this.watch.look(scene, clock)) this.play(cue, ears, scene);
    this.keepHumming(scene, clock);
  }

  private keepHumming(scene: Scene, clock: number): void {
    const ears = this.ears!;
    const wanted = humsFor(scene, this.watch.bursts(clock)).flatMap((hum) => {
      const h = carry(hum, ears);
      const shift = hum.velocity && hum.at && scene.warp === 1 ? passingPitch(hum.at, hum.velocity, ears.at, hum.wet) : 1;
      // In sped-up time things fly past too quickly to be more than noise.
      if (shift === null || (hum.velocity && scene.warp > 3) || h.gain < 0.005) return [];
      return [{ id: `${hum.key} ${hum.sound}`, hum, h, rate: (hum.rate ?? 1) * shift }];
    }).sort((a, b) => b.h.gain - a.h.gain).slice(0, MOST_HUMS);
    for (const { id, hum, h, rate } of wanted) {
      let p = this.hums.get(id);
      if (!p) {
        const begun = this.start(hum.sound, hum.bus, { ...h, wait: 0 }, rate, true);
        if (!begun) continue;
        this.hums.set(id, p = begun);
      }
      const quick = hum.velocity || hum.sound === 'roar' || hum.sound === 'laser' ? 0.05 : 0.3;
      p.gain.gain.setTargetAtTime(h.gain, clock, quick);
      p.pan.pan.setTargetAtTime(h.pan, clock, 0.08);
      p.filter.frequency.setTargetAtTime(Math.min(h.cutoff, 0.45 * this.context!.sampleRate), clock, 0.15);
      p.source.playbackRate.setTargetAtTime(rate, clock, hum.velocity ? 0.06 : 0.5);
    }
    const keep = new Set(wanted.map((w) => w.id));
    for (const [id, p] of this.hums) if (!keep.has(id)) { this.fade(p, /roar|laser/.test(id) ? 0.15 : 0.8); this.hums.delete(id); }
  }
}
