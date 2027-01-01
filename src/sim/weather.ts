import { Rng } from './math';
import type { World } from './world';

export type WeatherKind = 'fine' | 'cloudy' | 'rain' | 'fog' | 'storm';
export interface WeatherType {
  name: string;
  /** Position in SEA_STATES. */
  sea: number;
  /** How far the eye can see, as a share of a clear day. */
  sight: number;
  next: Partial<Record<WeatherKind, number>>;
}
/** Storms build up and blow over by way of rain; they never come out of a clear sky. */
export const WEATHER: Readonly<Record<WeatherKind, WeatherType>> = {
  fine: { name: 'Fine', sea: 0, sight: 1, next: { cloudy: 3, fog: 1 } },
  cloudy: { name: 'Cloudy', sea: 1, sight: 0.9, next: { fine: 3, rain: 2 } },
  rain: { name: 'Rain', sea: 1, sight: 0.55, next: { cloudy: 3, storm: 1.5 } },
  fog: { name: 'Fog', sea: 0, sight: 0.25, next: { fine: 1 } },
  storm: { name: 'Storm', sea: 2, sight: 0.45, next: { rain: 1 } },
};
const LASTS: Record<WeatherKind, [number, number]> = { fine: [1500, 3600], cloudy: [900, 2400], rain: [600, 1500], fog: [600, 1200], storm: [600, 1200] };

export interface WeatherState { changing: boolean; kind: WeatherKind; until: number; random: number }

export class Weather {
  /** Off: always fine. */
  changing = false;
  kind: WeatherKind = 'fine';
  private until = 1500; // a new player starts in fine weather
  /** Its own dice, so that the weather changes nothing else. */
  private readonly rng: Rng;

  constructor(private readonly world: World, seed: number) { this.rng = new Rng(seed + 77); }

  save(): WeatherState { return { changing: this.changing, kind: this.kind, until: this.until, random: this.rng.state }; }
  restore(s: WeatherState): void { this.changing = s.changing; this.kind = s.kind; this.until = s.until; this.rng.state = s.random; }

  get sight(): number { return WEATHER[this.kind].sight; }

  setChanging(on: boolean): void {
    this.changing = on;
    this.until = this.world.time + 600;
    if (!on) this.become('fine');
  }
  become(kind: WeatherKind): void {
    this.kind = kind;
    this.world.setSeaState(WEATHER[kind].sea);
  }

  /** Once a second. */
  step(): void {
    if (!this.changing || this.world.time < this.until) return;
    const options = Object.entries(WEATHER[this.kind].next) as [WeatherKind, number][];
    let pick = this.rng.next() * options.reduce((a, [, w]) => a + w, 0);
    const [kind] = options.find(([, w]) => (pick -= w) < 0) ?? options[0]!;
    this.become(kind);
    this.until = this.world.time + this.rng.range(...LASTS[kind]);
    const message = { fine: 'The sky is clearing.', cloudy: 'Clouds are coming over.', rain: 'It has started to rain.',
      fog: 'Fog is coming in. Ships are hard to make out.', storm: 'A storm is coming. Radar sees less in rough seas.' }[kind];
    this.world.report({ type: 'news', message, urgent: false });
  }
}
