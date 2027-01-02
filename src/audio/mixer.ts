import { clamp, type Vec3 } from '../sim/math';
import type { Bus, Cue, Scene } from './cues';

/** As many single sounds at once as an iPad plays without effort, and as many that go on. */
export const MOST_VOICES = 18;
export const MOST_HUMS = 12;
const SPEED_OF_SOUND = 340;
const SPEED_UNDER_WATER = 1500;
/** Quieter than this is not worth playing. */
const FAINTEST = 0.012;

/** Where the player listens: on board, a little towards the camera, facing the way the camera looks. */
export interface Ears { at: Vec3; right: { x: number; z: number }; under: boolean; /** 1 near the ship, less as the camera moves away. */ close: number }
export function earsOf({ ship, eye, right }: Scene): Ears {
  const p = ship.position;
  const away = Math.hypot(eye.x - p.x, eye.y - p.y, eye.z - p.z);
  const mix = (a: number, b: number): number => a + 0.15 * (b - a);
  return {
    at: { x: mix(p.x, eye.x), y: mix(Math.max(p.y, 0), eye.y), z: mix(p.z, eye.z) }, right, under: ship.submerged,
    close: 1 / (1 + Math.max(0, away - 2 * ship.spec.length - 100) / 600),
  };
}

export interface Heard { /** 0 to 1. */ gain: number; /** -1 left to 1 right. */ pan: number; /** Notes above this are lost on the way. */ cutoff: number; /** Seconds until it arrives. */ wait: number }

/** How a sound arrives: fainter, duller and later from far away, from its own side, and muffled through the surface of the sea. */
export function carry(cue: Pick<Cue, 'at' | 'loud' | 'reach' | 'wet' | 'bus'>, ears: Ears, detour = 0): Heard {
  const close = cue.bus === 'ship' ? ears.close : cue.bus === 'combat' ? Math.sqrt(ears.close) : 1;
  const muffled = ears.under && !cue.wet && cue.bus !== 'buttons' && cue.bus !== 'warning';
  const [dim, top] = muffled ? [0.35, 380] : [1, 18_000];
  if (!cue.at) return { gain: cue.loud * close * dim, pan: 0, cutoff: top, wait: 0 };
  const [x, y, z] = [cue.at.x - ears.at.x, cue.at.y - ears.at.y, cue.at.z - ears.at.z];
  const away = Math.hypot(x, y, z);
  const metres = away + detour;
  const flat = Math.hypot(x, z) || 1;
  const side = (x * ears.right.x + z * ears.right.z) / flat;
  // The camera looks to the left of its right-hand side. What is behind it is a little duller.
  const behind = (x * ears.right.z - z * ears.right.x) / flat < 0 && away > 150;
  const through = ears.under && cue.wet ? 3 : 1;
  const cutoff = (380 + 17_600 * Math.exp(-metres / (1300 * through))) * (behind ? 0.7 : 1);
  return {
    gain: (cue.loud * close * dim) / (1 + (metres / (cue.reach * through)) ** 1.3),
    pan: clamp(side * 0.9 * Math.min(1, away / 140), -1, 1),
    cutoff: Math.min(top, cutoff),
    wait: Math.max(0, metres - 90) / (through > 1 ? SPEED_UNDER_WATER : SPEED_OF_SOUND),
  };
}

/** Share of a distant gun that is a dull roll rather than a crack. */
export const farShare = (metres: number, reach: number): number => { const t = clamp((metres / reach - 1.2) / 3.5, 0, 1); return t * t * (3 - 2 * t); };
export const distance = (a: Vec3, b: Vec3): number => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

interface Shore { x: number; z: number; rx: number; rz: number }
/** What comes back from the island that answers soonest, or null if none is near enough. */
export function echoOf(cue: Cue, ears: Ears, islands: readonly Shore[]): Heard | null {
  if (!cue.at || !cue.echo || ears.under) return null;
  const direct = distance(cue.at, ears.at);
  let best: Heard | null = null;
  for (const island of islands) {
    const r = 0.8 * Math.min(island.rx, island.rz);
    const [dx, dz] = [ears.at.x - island.x, ears.at.z - island.z];
    const d = Math.hypot(dx, dz);
    if (d < r) continue;
    const wall = { x: island.x + (dx / d) * r, y: 20, z: island.z + (dz / d) * r };
    const way = distance(cue.at, wall) + d - r;
    // Anything sooner than this melts into the sound itself.
    if (way - direct < 200 || way > 7000) continue;
    const back = carry({ ...cue, at: wall, loud: cue.loud * 0.42 }, ears, way - distance(wall, ears.at));
    if (back.gain > FAINTEST && (!best || back.gain > best.gain)) best = { ...back, cutoff: Math.min(back.cutoff, 1100) };
  }
  return best;
}

/** How far a moving thing raises or lowers its pitch as it comes and goes. Null while it outruns its own sound. */
export function passingPitch(at: Vec3, velocity: Vec3, ears: Vec3, wet = false): number | null {
  const d = distance(at, ears) || 1;
  const towards = (velocity.x * (ears.x - at.x) + velocity.y * (ears.y - at.y) + velocity.z * (ears.z - at.z)) / d;
  const c = wet ? 300 : SPEED_OF_SOUND; // under water the change would be too small to notice
  return towards >= c ? null : clamp(c / (c - towards), 0.55, 1.9);
}

interface Voice { id: number; name: string; gain: number; from: number; until: number }
/** Decides which sounds are played, so that there are never more at once than the device can manage. */
export class Voices {
  private list: Voice[] = [];
  private readonly last = new Map<string, number>();
  private budget = 12;
  private at = 0;
  private next = 1;

  /** At this moment. */
  playing(now: number): number { return this.list.filter((v) => v.from <= now && v.until > now).length; }

  /** The number of the new voice and those that must make room for it, or null if it is not worth playing. */
  ask(name: string, gain: number, wait: number, seconds: number, now: number, warp: number, urgent = false): { id: number; instead: number[] } | null {
    if (gain < FAINTEST) return null;
    const from = now + wait;
    // The same sound again within a moment only makes it louder. In sped-up time that moment is longer.
    const gap = urgent ? 1.2 : Math.min(0.6, 0.045 * warp);
    if (Math.abs(from - (this.last.get(name) ?? -9)) < gap) return null;
    this.budget = Math.min(12, this.budget + (now - this.at) * (24 / warp ** 0.6));
    this.at = now;
    if (!urgent) { if (this.budget < 1) return null; this.budget--; }
    const until = from + seconds;
    this.list = this.list.filter((v) => v.until > now);
    // Sounds on their way from far away begin later, so each moment at which one begins is looked at.
    let rivals = this.list.filter((v) => v.from < until && v.until > from);
    const instead: number[] = [];
    for (const moment of [from, ...rivals.map((v) => v.from).filter((t) => t > from)]) {
      const together = rivals.filter((v) => v.from <= moment && v.until > moment);
      if (together.length < MOST_VOICES) continue;
      const faintest = together.reduce((a, b) => (b.gain < a.gain ? b : a));
      if (!urgent && faintest.gain >= gain) return null;
      instead.push(faintest.id);
      rivals = rivals.filter((v) => v !== faintest);
    }
    this.list = this.list.filter((v) => !instead.includes(v.id));
    this.last.set(name, from);
    const id = this.next++;
    this.list.push({ id, name, gain: urgent ? 9 : gain, from, until });
    return { id, instead };
  }
}

/** Volumes the player can choose. */
export const LEVELS = ['Off', 'Low', 'Normal', 'High'] as const;
export type Level = 0 | 1 | 2 | 3;
export const strengthOf = (level: Level): number => [0, 0.35, 0.8, 1.35][level]!;
export type Group = Exclude<Bus, 'warning'>;
export const GROUPS: readonly (readonly [Group, string])[] = [['combat', 'Combat'], ['ship', 'Your ship'], ['surroundings', 'Sea, weather and harbours'], ['buttons', 'Buttons and money']];
