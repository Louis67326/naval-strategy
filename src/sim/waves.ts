import { GRAVITY, Rng } from './math';

export const WAVE_COUNT = 12;

export interface WaveComponent {
  /** Unit direction of travel. */
  dirX: number; dirZ: number;
  /** Wave number (rad/m) and angular frequency (rad/s), tied by w^2 = g k. */
  k: number; omega: number;
  amplitude: number;
  phase: number;
}

export interface WaterSample { height: number; verticalVelocity: number }

/** Significant wave height of a fully developed sea (Pierson-Moskowitz). */
export const significantHeight = (wind: number): number => (0.21 * wind * wind) / GRAVITY;

/**
 * Sum of Gerstner waves. A surface point that rests at (x0, z0) is moved to
 *   x = x0 - dir * chop * a * sin(theta),  y = a * cos(theta),
 *   theta = k (dir . x0) - omega t + phase
 * The ocean shader evaluates exactly the same formula.
 */
export class WaveField {
  readonly components: WaveComponent[] = [];
  /** Horizontal displacement factor; 1 is physical, lowered if crests would fold over. */
  readonly chop: number;
  /** 0..1 multiplier on all amplitudes, used to fade between sea states. */
  gain = 1;

  constructor(readonly windSpeed: number, windBearing: number, seed = 1) {
    const rng = new Rng(seed);
    const peak = (0.855 * GRAVITY) / windSpeed;
    const lo = 0.75 * peak;
    const ratio = (2.6 / 0.75) ** (1 / WAVE_COUNT);
    for (let i = 0; i < WAVE_COUNT; i++) {
      const w0 = lo * ratio ** i;
      const omega = w0 * ratio ** rng.next();
      const width = w0 * (ratio - 1);
      const density = ((0.0081 * GRAVITY ** 2) / omega ** 5)
        * Math.exp(-0.74 * (GRAVITY / (windSpeed * omega)) ** 4);
      const bearing = windBearing + 0.45 * rng.gaussian();
      this.components.push({
        dirX: Math.sin(bearing), dirZ: -Math.cos(bearing),
        k: (omega * omega) / GRAVITY, omega,
        amplitude: Math.sqrt(2 * density * width),
        phase: rng.range(0, 2 * Math.PI),
      });
    }
    // Twelve bands only approximate the spectrum; restore its total energy.
    const energy = this.components.reduce((s, c) => s + c.amplitude ** 2 / 2, 0);
    const fix = significantHeight(windSpeed) / (4 * Math.sqrt(energy));
    for (const c of this.components) c.amplitude *= fix;
    const steepness = this.components.reduce((s, c) => s + c.k * c.amplitude, 0);
    this.chop = Math.min(1, 0.75 / steepness);
  }

  /** Water surface at a fixed world position. */
  /** No water is ever higher than this. */
  get crest(): number { return this.gain * this.components.reduce((a, c) => a + c.amplitude, 0); }

  sample(x: number, z: number, t: number): WaterSample {
    // Find the rest position that is displaced onto (x, z).
    let x0 = x;
    let z0 = z;
    const chop = this.chop * this.gain;
    for (let i = 0; i < 3; i++) {
      let dx = 0;
      let dz = 0;
      for (const c of this.components) {
        const s = chop * c.amplitude * Math.sin(c.k * (c.dirX * x0 + c.dirZ * z0) - c.omega * t + c.phase);
        dx -= c.dirX * s;
        dz -= c.dirZ * s;
      }
      x0 = x - dx;
      z0 = z - dz;
    }
    let height = 0;
    let verticalVelocity = 0;
    for (const c of this.components) {
      const theta = c.k * (c.dirX * x0 + c.dirZ * z0) - c.omega * t + c.phase;
      const a = c.amplitude * this.gain;
      height += a * Math.cos(theta);
      verticalVelocity += a * c.omega * Math.sin(theta);
    }
    return { height, verticalVelocity };
  }
}
