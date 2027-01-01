import { Color, Vector3 } from 'three';

/** A day at normal speed takes this long, in seconds of game time. */
export const DAY_LENGTH = 4 * 3600;
/** Share of it with the sun up. */
const SUNLIT = 0.68;
/** New games start in the morning. */
const START = 0.12;
/** Where the clock stands when the player wants daylight all the time. */
export const MIDDAY = 0.2;

const MAX_HEIGHT = 0.62;

export interface Daylight {
  sun: Vector3;
  moon: Vector3;
  /** Whichever of the two lights the scene, and with what colour and strength. */
  light: Vector3;
  colour: Color;
  strength: number;
  /** Sky colours at the horizon, above it and overhead. */
  horizon: Color;
  middle: Color;
  top: Color;
  /** How bright things without light of their own are, 1 by day. */
  level: number;
  /** 0 by day, 1 when lamps are lit. */
  night: number;
  /** Warm glow round a low sun. */
  glow: number;
  exposure: number;
}

const smooth = (a: number, b: number, v: number): number => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const blend = (day: Color, dusk: Color, night: Color, d: number, k: number, n: number): Color =>
  new Color(0, 0, 0).add(day.clone().multiplyScalar(d)).add(dusk.clone().multiplyScalar(k)).add(night.clone().multiplyScalar(n));

/** East at 0, highest at 0.5, west at 1; below the horizon the other way round. */
const arc = (f: number): Vector3 => {
  const a = f * Math.PI;
  return new Vector3(Math.cos(a), Math.sin(a) * MAX_HEIGHT, Math.sin(a) * Math.sqrt(1 - MAX_HEIGHT ** 2)).normalize();
};

export const phaseAt = (time: number): number => (START + time / DAY_LENGTH) % 1;

/** Everything about the light at one moment of the day: 0 is sunrise, and sunset comes at 0.68. */
export function daylight(phase: number): Daylight {
  const up = phase < SUNLIT;
  const f = up ? phase / SUNLIT : (phase - SUNLIT) / (1 - SUNLIT);
  const over = arc(f);
  const under = arc(1 - f);
  under.y *= -1;
  const sun = up ? over : under.clone().setY(under.y * 0.8).normalize();
  const moon = up ? under : over;
  const s = sun.y;
  const night = 1 - smooth(-0.16, 0.03, s);
  const day = smooth(0.0, 0.3, s);
  const dusk = Math.max(0, 1 - night - day);
  const sunny = smooth(-0.01, 0.13, s);
  const moonlit = smooth(0.0, 0.14, moon.y);
  const bySun = s > -0.01;
  return {
    sun, moon, light: bySun ? sun : moon, night,
    colour: bySun ? new Color(1, 0.45, 0.18).lerp(new Color(1, 0.86, 0.66), smooth(0.03, 0.32, s)) : new Color(0.62, 0.76, 1),
    strength: bySun ? sunny : 0.13 * moonlit,
    horizon: blend(new Color(0.52, 0.66, 0.78), new Color(0.58, 0.36, 0.28), new Color(0.030, 0.046, 0.080), day, dusk, night),
    middle: blend(new Color(0.20, 0.40, 0.70), new Color(0.20, 0.24, 0.40), new Color(0.013, 0.023, 0.052), day, dusk, night),
    top: blend(new Color(0.06, 0.17, 0.42), new Color(0.05, 0.08, 0.20), new Color(0.004, 0.009, 0.026), day, dusk, night),
    level: day + 0.42 * dusk + 0.07 * night,
    glow: Math.max(0, smooth(-0.14, 0.02, s) - smooth(0.06, 0.4, s)),
    exposure: 1.05 + 0.75 * night,
  };
}
